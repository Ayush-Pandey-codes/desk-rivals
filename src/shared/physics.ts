import Matter from "matter-js";
import type { DeskSpec, Flick, MatchState, PenBodyState, PenSpec, SimEvent, SimResult } from "./types";

/**
 * Desk Rivals physics core.
 *
 * A deterministic, fixed-timestep top-down rigid-body simulation built on
 * Matter.js. The exact same code runs in the browser (client-side prediction
 * and rendering) and on the server (authoritative validation of every flick),
 * which is what makes the game server-authoritative without trusting clients.
 *
 * World units are desk units (~1mm). The desk is centred on the origin.
 */

export const TICK_HZ = 240;
export const DT = 1 / TICK_HZ;
export const DT_MS = 1000 / TICK_HZ;
/** Gravitational acceleration in desk units/s^2 – drives sliding friction. */
export const GRAVITY = 9800;
export const MAX_TICKS = TICK_HZ * 6;
/** Angular velocity clamp (rad/s) so an off-centre flick cannot spin forever. */
export const MAX_SPIN = 18;
/** Fraction of the physical lever arm a finger actually applies. */
export const SPIN_ARM = 0.42;
/** Multiplier on the theoretical rod spin-down torque. */
export const SPIN_FRICTION = 1.15;
export const STOP_SPEED = 6;
export const STOP_SPIN = 0.1;
export const REST_TICKS = 8;
export const MIN_POWER = 0.05;
/** Maximum pull-back distance (desk units) that maps to 100% power. */
export const MAX_DRAG = 210;
/** Ticks between network frame samples. */
export const FRAME_STRIDE = 8;

const { Engine, Bodies, Body, Composite, Events } = Matter;

interface Entry {
  index: number;
  state: PenBodyState;
  spec: PenSpec;
  body: Matter.Body;
  alive: boolean;
  exitX: number;
  exitY: number;
}

export interface SimOptions {
  maxTicks?: number;
  record?: boolean;
}

function addRails(world: Matter.World, desk: DeskSpec): void {
  const hw = desk.width / 2;
  const hh = desk.height / 2;
  const T = 60;
  const opts = { isStatic: true, friction: 3, frictionStatic: 0.5, restitution: 0.55, label: "rail" };
  if (desk.rails.left) Composite.add(world, Bodies.rectangle(-hw - T / 2, 0, T, desk.height + T * 2, opts));
  if (desk.rails.right) Composite.add(world, Bodies.rectangle(hw + T / 2, 0, T, desk.height + T * 2, opts));
  if (desk.rails.top) Composite.add(world, Bodies.rectangle(0, -hh - T / 2, desk.width + T * 2, T, opts));
  if (desk.rails.bottom) Composite.add(world, Bodies.rectangle(0, hh + T / 2, desk.width + T * 2, T, opts));
}

/** Physical collision width: never thinner than the visual barrel. */
export function bodyWidth(spec: PenSpec): number {
  return Math.max(spec.stats.width, 13) + 1;
}

function makePenBody(p: PenBodyState, spec: PenSpec): Matter.Body {
  const L = spec.stats.length;
  const W = bodyWidth(spec);
  const body = Bodies.rectangle(p.x, p.y, L, W, {
    angle: p.angle,
    chamfer: { radius: Math.min(W / 2 - 0.5, 6) },
    // Matter's contact friction is expressed per base step; 3.0 corresponds to
    // roughly 0.19 of tangential slip removed per 1/60s at our 240Hz tick.
    friction: 3,
    frictionStatic: 0.5,
    restitution: spec.stats.restitution,
    frictionAir: 0,
    slop: 0.02,
    label: p.id,
  });
  Body.setMass(body, spec.stats.mass);
  // Matter scales velocities by body.deltaTime; make sure it matches our tick
  // before the first engine step so setVelocity() uses the right units.
  (body as unknown as { deltaTime: number }).deltaTime = DT_MS;
  return body;
}

function applyFlick(e: Entry, flick: Flick): void {
  const b = e.body;
  const s = e.spec.stats;
  const v0 = s.power * flick.power;
  const dx = Math.cos(flick.angle);
  const dy = Math.sin(flick.angle);
  // Launch velocity (pens are always at rest when flicked).
  const vx = b.velocity.x * 60 + dx * v0;
  const vy = b.velocity.y * 60 + dy * v0;
  Body.setVelocity(b, { x: vx / 60, y: vy / 60 });
  // Off-centre grabs impart spin: dOmega = (r x J) / I.
  const half = s.length / 2;
  const rx = Math.cos(b.angle) * half * flick.grabT;
  const ry = Math.sin(b.angle) * half * flick.grabT;
  const inertia = (s.mass * (s.length * s.length + s.width * s.width)) / 12;
  const cross = rx * dy - ry * dx;
  let w = b.angularVelocity * 60 + (cross * s.mass * v0 * SPIN_ARM) / inertia;
  if (w > MAX_SPIN) w = MAX_SPIN;
  if (w < -MAX_SPIN) w = -MAX_SPIN;
  Body.setAngularVelocity(b, w / 60);
}

/** Coulomb sliding friction against the desk plus a little air drag. */
function applyDeskFriction(b: Matter.Body, spec: PenSpec): void {
  const s = spec.stats;
  const vx = b.velocity.x * 60;
  const vy = b.velocity.y * 60;
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (speed > 0) {
    let ns = speed * (1 - s.airDrag * DT) - s.friction * GRAVITY * DT;
    if (ns < STOP_SPEED) ns = 0;
    const k = ns / speed;
    Body.setVelocity(b, { x: (vx * k) / 60, y: (vy * k) / 60 });
  }
  const w = b.angularVelocity * 60;
  if (w !== 0) {
    const alpha = (3 * s.friction * GRAVITY * SPIN_FRICTION) / s.length;
    let nw = w * (1 - s.airDrag * DT) - (w > 0 ? alpha : -alpha) * DT;
    if (nw < STOP_SPIN && nw > -STOP_SPIN) nw = 0;
    Body.setAngularVelocity(b, nw / 60);
  }
}

/**
 * Simulate a single flick from a resting state until every pen settles.
 * Pure: the same (state, flick, desk) always produces the same result.
 */
export function simulateTurn(
  state: MatchState,
  flick: Flick,
  desk: DeskSpec,
  pens: Record<string, PenSpec>,
  opts: SimOptions = {},
): SimResult {
  const maxTicks = opts.maxTicks ?? MAX_TICKS;
  const record = opts.record ?? true;
  const engine = Engine.create({ enableSleeping: false, positionIterations: 8, velocityIterations: 6 });
  engine.gravity.x = 0;
  engine.gravity.y = 0;
  engine.gravity.scale = 0;
  addRails(engine.world, desk);

  const byBody = new Map<number, Entry>();
  const entries: (Entry | null)[] = [];
  const tracks: Float32Array[] = [];
  const n = state.pens.length;
  for (let i = 0; i < n; i++) {
    const p = state.pens[i];
    const spec = pens[p.penId];
    const tr = record ? new Float32Array((maxTicks + 1) * 3) : new Float32Array(0);
    tracks.push(tr);
    if (!p.alive || !spec) {
      entries.push(null);
      continue;
    }
    const body = makePenBody(p, spec);
    Composite.add(engine.world, body);
    const e: Entry = { index: i, state: p, spec, body, alive: true, exitX: p.x, exitY: p.y };
    entries.push(e);
    byBody.set(body.id, e);
    if (record) {
      tr[0] = p.x;
      tr[1] = p.y;
      tr[2] = p.angle;
    }
  }

  const events: SimEvent[] = [];
  let tick = 0;
  Events.on(engine, "collisionStart", (ev) => {
    for (const pair of ev.pairs) {
      const a = byBody.get(pair.bodyA.id);
      const b = byBody.get(pair.bodyB.id);
      const normal = pair.collision.normal;
      // During collisionStart Matter still exposes per-step velocities, so read
      // them through getVelocity() which normalises to the 60Hz base step.
      const va = Body.getVelocity(pair.bodyA);
      const vb = Body.getVelocity(pair.bodyB);
      const rel = ((va.x - vb.x) * normal.x + (va.y - vb.y) * normal.y) * 60;
      const strength = Math.abs(rel);
      if (strength < 30) continue;
      const c = pair.collision as unknown as { supports: Array<Matter.Vector | null>; supportCount: number };
      const pt = c.supportCount > 0 ? c.supports[0] : null;
      const x = pt ? pt.x : (pair.bodyA.position.x + pair.bodyB.position.x) / 2;
      const y = pt ? pt.y : (pair.bodyA.position.y + pair.bodyB.position.y) / 2;
      const first = a ?? b;
      if (!first) continue;
      events.push({
        type: a && b ? "hit" : "rail",
        tick,
        a: first.state.id,
        b: a && b ? b.state.id : undefined,
        x,
        y,
        strength,
      });
    }
  });

  const target = entries[state.pens.findIndex((p) => p.id === flick.penId)];
  if (!target) {
    return { ticks: 0, tracks, events, final: state.pens.map((p) => ({ ...p })) };
  }
  applyFlick(target, flick);

  const hw = desk.width / 2;
  const hh = desk.height / 2;
  let rest = 0;
  let ticks = 0;
  for (let t = 1; t <= maxTicks; t++) {
    tick = t;
    ticks = t;
    for (const e of entries) {
      if (e && e.alive) applyDeskFriction(e.body, e.spec);
    }
    Engine.update(engine, DT_MS);
    let moving = false;
    for (const e of entries) {
      if (!e) continue;
      const b = e.body;
      if (e.alive) {
        const x = b.position.x;
        const y = b.position.y;
        if (x < -hw || x > hw || y < -hh || y > hh) {
          // Centre of mass has crossed the edge: the pen tips off the desk.
          e.alive = false;
          e.exitX = x;
          e.exitY = y;
          events.push({
            type: "out",
            tick: t,
            a: e.state.id,
            x,
            y,
            strength: Math.sqrt(b.velocity.x * b.velocity.x + b.velocity.y * b.velocity.y) * 60,
            vx: b.velocity.x * 60,
            vy: b.velocity.y * 60,
          });
          Composite.remove(engine.world, b);
        } else if (b.velocity.x !== 0 || b.velocity.y !== 0 || b.angularVelocity !== 0) {
          moving = true;
        }
      }
      if (record) {
        const tr = tracks[e.index];
        const o = t * 3;
        tr[o] = e.alive ? b.position.x : e.exitX;
        tr[o + 1] = e.alive ? b.position.y : e.exitY;
        tr[o + 2] = b.angle;
      }
    }
    if (!moving) {
      if (++rest >= REST_TICKS) break;
    } else {
      rest = 0;
    }
  }

  const final: PenBodyState[] = state.pens.map((p, i) => {
    const e = entries[i];
    if (!e) return { ...p };
    const angle = e.body.angle;
    if (e.alive) {
      return { id: p.id, seat: p.seat, penId: p.penId, x: e.body.position.x, y: e.body.position.y, angle, alive: true };
    }
    return { id: p.id, seat: p.seat, penId: p.penId, x: e.exitX, y: e.exitY, angle, alive: false };
  });

  return {
    ticks,
    tracks: record ? tracks.map((tr) => tr.slice(0, (ticks + 1) * 3)) : tracks,
    events,
    final,
  };
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Downsample simulation tracks for network transmission. */
export function encodeFrames(tracks: Float32Array[], ticks: number, stride: number): number[] {
  const n = tracks.length;
  const out: number[] = [];
  const samples = Math.floor(ticks / stride) + 1;
  for (let s = 0; s < samples; s++) {
    const o = s * stride * 3;
    for (let i = 0; i < n; i++) {
      const tr = tracks[i];
      out.push(r2(tr[o]), r2(tr[o + 1]), r4(tr[o + 2]));
    }
  }
  return out;
}

/** Rebuild per-tick tracks from network frames (interpolating between samples). */
export function decodeFrames(frames: number[], penCount: number, ticks: number, stride: number): Float32Array[] {
  const samples = Math.floor(ticks / stride) + 1;
  const lastTick = (samples - 1) * stride;
  const out: Float32Array[] = [];
  for (let i = 0; i < penCount; i++) {
    const tr = new Float32Array((ticks + 1) * 3);
    for (let s = 0; s < samples; s++) {
      const o = (s * penCount + i) * 3;
      const t = s * stride;
      tr[t * 3] = frames[o] ?? 0;
      tr[t * 3 + 1] = frames[o + 1] ?? 0;
      tr[t * 3 + 2] = frames[o + 2] ?? 0;
    }
    for (let t = 0; t <= ticks; t++) {
      if (t % stride === 0) continue;
      const s0 = Math.min(Math.floor(t / stride) * stride, lastTick);
      const s1 = Math.min(s0 + stride, lastTick);
      const f = s1 > s0 ? (t - s0) / (s1 - s0) : 0;
      for (let k = 0; k < 3; k++) {
        tr[t * 3 + k] = tr[s0 * 3 + k] + (tr[s1 * 3 + k] - tr[s0 * 3 + k]) * f;
      }
    }
    out.push(tr);
  }
  return out;
}

/** Distance from a world point to a pen's centre line. */
export function distanceToPen(p: PenBodyState, spec: PenSpec, x: number, y: number): number {
  const half = spec.stats.length / 2;
  const ax = Math.cos(p.angle);
  const ay = Math.sin(p.angle);
  const t = Math.max(-half, Math.min(half, (x - p.x) * ax + (y - p.y) * ay));
  const cx = p.x + ax * t;
  const cy = p.y + ay * t;
  return Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
}

/** Normalised grab position (-1..1) of a world point along a pen. */
export function grabParam(p: PenBodyState, spec: PenSpec, x: number, y: number): number {
  const half = spec.stats.length / 2;
  const t = ((x - p.x) * Math.cos(p.angle) + (y - p.y) * Math.sin(p.angle)) / half;
  return Math.max(-1, Math.min(1, t));
}
