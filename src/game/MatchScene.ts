import * as Phaser from "phaser";
import { DESKS, PENS } from "@/shared/pens";
import { MAX_DRAG, MIN_POWER, TICK_HZ, decodeFrames, distanceToPen, grabParam, simulateTurn } from "@/shared/physics";
import { applySimToState, isMatchOver } from "@/shared/rules";
import type { DeskSpec, Flick, MatchConfig, MatchState, PenBodyState, PenSpec, SimEvent, TurnResult } from "@/shared/types";
import { audio } from "./audio";
import {
  PEN_TEX_SCALE,
  deskOrigin,
  renderDeskCanvas,
  renderDeskShadowCanvas,
  renderDotCanvas,
  renderGlowCanvas,
  renderPenCanvas,
  renderPenShadowCanvas,
  renderPenSpecCanvas,
  renderVignetteCanvas,
  renderWarmCanvas,
} from "./render";

export type Phase = "loading" | "aim" | "resolving" | "thinking" | "over";

export interface HudState {
  phase: Phase;
  power: number;
  aiming: boolean;
  paused: boolean;
}

export interface SceneCallbacks {
  onHud: (hud: HudState) => void;
  onFlick: (flick: Flick, turnNumber: number) => void;
  onTurnEnd: (turn: TurnResult) => void;
}

export interface SceneInit {
  config: MatchConfig;
  state: MatchState;
  mySeats: number[];
  reducedMotion: boolean;
  callbacks: SceneCallbacks;
}

interface PenView {
  id: string;
  index: number;
  seat: number;
  spec: PenSpec;
  body: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  shine: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image | null;
  alive: boolean;
  falling: boolean;
  x: number;
  y: number;
  angle: number;
  trail: { x: number; y: number }[];
}

interface Playback {
  turn: TurnResult;
  before: PenBodyState[];
  tracks: Float32Array[];
  events: SimEvent[];
  ticks: number;
  head: number;
  evIndex: number;
  slow: { from: number; to: number; scale: number }[];
  done: boolean;
}

interface Aim {
  pen: PenView;
  grabT: number;
  gx: number;
  gy: number;
  px: number;
  py: number;
  power: number;
  angle: number;
  valid: boolean;
}

interface Preview {
  points: { x: number; y: number; a: number }[];
  ghost: { x: number; y: number; angle: number };
  impact: { x: number; y: number } | null;
}

const SEAT_COLORS = [0xf2c14e, 0x5aa9ff, 0xff6b6b, 0x5fe0a0];
const DESK_TEX_SCALE = 2;
const LIGHT = { x: -0.55, y: -0.83 };

function cloneState(s: MatchState): MatchState {
  return { pens: s.pens.map((p) => ({ ...p })), turn: s.turn, turnNumber: s.turnNumber, winner: s.winner };
}

function statesMatch(a: PenBodyState[], b: PenBodyState[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].alive !== b[i].alive) return false;
    if (!a[i].alive) continue;
    if (Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y) > 1.5) return false;
    let da = Math.abs(a[i].angle - b[i].angle) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    if (da > 0.02) return false;
  }
  return true;
}

/**
 * The Phaser scene that renders a match. It owns no game rules: it shows the
 * authoritative state, lets the player aim, predicts the flick locally for
 * instant feedback and reconciles with the server result.
 */
export class MatchScene extends Phaser.Scene {
  private setup: SceneInit;
  private desk!: DeskSpec;
  private state!: MatchState;
  private pens: PenView[] = [];
  private phase: Phase = "loading";
  private paused = false;
  private ready = false;
  private reducedMotion = false;
  private aim: Aim | null = null;
  private aimDirty = false;
  private preview: Preview | null = null;
  private playback: Playback | null = null;
  private resolvedTurn = 0;
  private pending: TurnResult[] = [];
  private floor: Phaser.GameObjects.Image | null = null;
  private deskShadow!: Phaser.GameObjects.Image;
  private deskImg!: Phaser.GameObjects.Image;
  private warm!: Phaser.GameObjects.Image;
  private vignette!: Phaser.GameObjects.Image;
  private aimGfx!: Phaser.GameObjects.Graphics;
  private trailGfx!: Phaser.GameObjects.Graphics;
  private outlineGfx!: Phaser.GameObjects.Graphics;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private baseZoom = 1;
  private camY = 0;
  private slideLevel = 0;
  private hudScheduled = false;

  constructor(setup: SceneInit) {
    super({ key: "MatchScene" });
    this.setup = setup;
  }

  preload(): void {
    this.load.image("wood:oak", "/assets/desks/oak.jpg");
    this.load.image("floor", "/assets/desks/floor.jpg");
  }

  create(): void {
    this.desk = DESKS[this.setup.config.deskId] ?? DESKS.oak;
    this.state = cloneState(this.setup.state);
    this.reducedMotion = this.setup.reducedMotion;
    this.buildTextures();

    if (this.textures.exists("floor")) {
      this.floor = this.add.image(0, 0, "floor").setScrollFactor(0).setDepth(-20).setTint(0x5f574e);
    } else {
      this.add.rectangle(0, 0, 10, 10, 0x1c1712).setScrollFactor(0).setDepth(-20);
    }
    this.deskShadow = this.add.image(24, 42, `deskshadow:${this.desk.id}`).setDepth(-10).setAlpha(0.62).setScale(1);
    const origin = deskOrigin(this.desk);
    this.deskImg = this.add
      .image(0, 0, `desk:${this.desk.id}`)
      .setOrigin(origin.x, origin.y)
      .setDepth(0)
      .setScale(1 / DESK_TEX_SCALE);

    const s = 1 / PEN_TEX_SCALE;
    this.state.pens.forEach((p, index) => {
      const spec = PENS[p.penId];
      if (!spec) return;
      const body = this.add.image(p.x, p.y, `pen:${p.penId}`).setScale(s).setRotation(p.angle).setDepth(10);
      const shadow = this.add
        .image(p.x + 5, p.y + 8, `penshadow:${p.penId}`)
        .setScale(s)
        .setRotation(p.angle)
        .setDepth(5)
        .setAlpha(0.4);
      const shine = this.add.image(p.x, p.y, `penspec:${p.penId}`).setScale(s).setRotation(p.angle).setDepth(11);
      let glow: Phaser.GameObjects.Image | null = null;
      if (spec.visual.glow) {
        glow = this.add
          .image(p.x, p.y, "fx:glow")
          .setRotation(p.angle)
          .setDepth(8)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(Phaser.Display.Color.HexStringToColor(spec.visual.glow).color)
          .setAlpha(0.28)
          .setDisplaySize(spec.stats.length * 1.5, spec.stats.width * 5);
      }
      const pv: PenView = {
        id: p.id,
        index,
        seat: p.seat,
        spec,
        body,
        shadow,
        shine,
        glow,
        alive: p.alive,
        falling: false,
        x: p.x,
        y: p.y,
        angle: p.angle,
        trail: [],
      };
      this.pens.push(pv);
      if (!p.alive) {
        body.setVisible(false);
        shadow.setVisible(false);
        shine.setVisible(false);
        glow?.setVisible(false);
      }
      this.posePen(pv, p.x, p.y, p.angle);
    });

    this.trailGfx = this.add.graphics().setDepth(6);
    this.outlineGfx = this.add.graphics().setDepth(12);
    this.aimGfx = this.add.graphics().setDepth(20);
    this.sparks = this.add
      .particles(0, 0, "fx:dot", {
        speed: { min: 60, max: 380 },
        angle: { min: 0, max: 360 },
        scale: { start: 0.55, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 220, max: 480 },
        blendMode: "ADD",
        emitting: false,
      })
      .setDepth(30);
    this.warm = this.add
      .image(0, 0, "fx:warm")
      .setScrollFactor(0)
      .setDepth(40)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.5);
    this.vignette = this.add.image(0, 0, "fx:vignette").setScrollFactor(0).setDepth(50);

    this.scale.on("resize", this.onResize, this);
    this.onResize();

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => this.onDown(pointer));
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => this.onMove(pointer));
    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => this.onUp(pointer));
    this.input.on("pointerupoutside", (pointer: Phaser.Input.Pointer) => this.onUp(pointer));

    this.ready = true;
    this.phase = this.state.winner !== null ? "over" : this.isAiTurn() ? "thinking" : "aim";
    this.emitHud();
    const queued = this.pending;
    this.pending = [];
    for (const t of queued) this.applyAuthoritativeTurn(t);
  }

  private buildTextures(): void {
    const tex = this.textures;
    const wood = tex.exists("wood:oak") ? (tex.get("wood:oak").getSourceImage() as HTMLImageElement) : null;
    const deskKey = `desk:${this.desk.id}`;
    if (!tex.exists(deskKey)) tex.addCanvas(deskKey, renderDeskCanvas(this.desk, DESK_TEX_SCALE, wood));
    const shadowKey = `deskshadow:${this.desk.id}`;
    if (!tex.exists(shadowKey)) tex.addCanvas(shadowKey, renderDeskShadowCanvas(this.desk, 1));
    for (const p of this.state.pens) {
      const spec = PENS[p.penId];
      if (!spec || tex.exists(`pen:${p.penId}`)) continue;
      tex.addCanvas(`pen:${p.penId}`, renderPenCanvas(spec));
      tex.addCanvas(`penshadow:${p.penId}`, renderPenShadowCanvas(spec));
      tex.addCanvas(`penspec:${p.penId}`, renderPenSpecCanvas(spec));
    }
    if (!tex.exists("fx:dot")) tex.addCanvas("fx:dot", renderDotCanvas());
    if (!tex.exists("fx:glow")) tex.addCanvas("fx:glow", renderGlowCanvas());
    if (!tex.exists("fx:vignette")) tex.addCanvas("fx:vignette", renderVignetteCanvas());
    if (!tex.exists("fx:warm")) tex.addCanvas("fx:warm", renderWarmCanvas());
  }

  private onResize(): void {
    const vw = this.scale.width;
    const vh = this.scale.height;
    const portrait = vh > vw;
    const top = portrait ? 132 : 96;
    const bottom = portrait ? 150 : 104;
    const zoom = Math.min(vw / (this.desk.width + 110), (vh - top - bottom) / (this.desk.height + 64));
    this.baseZoom = Math.max(0.12, zoom);
    this.camY = (bottom - top) / (2 * this.baseZoom);
    const cam = this.cameras.main;
    this.tweens.killTweensOf(cam);
    cam.setZoom(this.baseZoom);
    cam.centerOn(0, this.camY);
    this.floor?.setPosition(vw / 2, vh / 2).setDisplaySize(vw / this.baseZoom + 30, vh / this.baseZoom + 30);
    this.vignette.setPosition(vw / 2, vh / 2).setDisplaySize(vw / this.baseZoom + 4, vh / this.baseZoom + 4);
    this.warm
      .setPosition(vw * 0.3, vh * 0.28)
      .setDisplaySize((vw / this.baseZoom) * 1.4, (vh / this.baseZoom) * 1.4);
  }

  private posePen(pv: PenView, x: number, y: number, angle: number): void {
    pv.x = x;
    pv.y = y;
    pv.angle = angle;
    pv.body.setPosition(x, y).setRotation(angle);
    pv.shadow.setPosition(x + 5, y + 8).setRotation(angle);
    // The specular streak slides across the barrel with the light direction.
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const dot = nx * LIGHT.x + ny * LIGHT.y;
    const off = (pv.spec.stats.width / 2 - pv.spec.stats.width * 0.24) * dot;
    pv.shine
      .setPosition(x + nx * off, y + ny * off)
      .setRotation(angle)
      .setAlpha(Math.min(0.6, Math.pow(Math.abs(dot), 0.8) * 0.6));
    pv.glow?.setPosition(x, y).setRotation(angle);
  }

  private isAiTurn(): boolean {
    return this.setup.config.seats.find((s) => s.seat === this.state.turn)?.kind === "ai";
  }

  private emitHud(): void {
    this.setup.callbacks.onHud({
      phase: this.phase,
      power: this.aim?.power ?? 0,
      aiming: !!this.aim,
      paused: this.paused,
    });
  }

  /** Throttle HUD updates to one per animation frame so rapid pointer moves don't
   *  force React to reconcile the whole match view at input rate. */
  private emitHudThrottled(): void {
    if (this.hudScheduled) return;
    this.hudScheduled = true;
    requestAnimationFrame(() => {
      this.hudScheduled = false;
      this.emitHud();
    });
  }

  /* ------------------------------------------------------------ input */

  private pick(pointer: Phaser.Input.Pointer): PenView | null {
    const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    let best: PenView | null = null;
    let bestD = Infinity;
    for (const pv of this.pens) {
      if (!pv.alive || pv.seat !== this.state.turn) continue;
      const d = distanceToPen(
        { id: pv.id, seat: pv.seat, penId: pv.spec.id, x: pv.x, y: pv.y, angle: pv.angle, alive: true },
        pv.spec,
        wp.x,
        wp.y,
      );
      const limit = pv.spec.stats.width / 2 + (pointer.wasTouch ? 22 : 10) / this.baseZoom;
      if (d < limit && d < bestD) {
        best = pv;
        bestD = d;
      }
    }
    return best;
  }

  private onDown(pointer: Phaser.Input.Pointer): void {
    audio.unlock();
    if (!this.ready || this.paused || this.phase !== "aim") return;
    if (!this.setup.mySeats.includes(this.state.turn)) return;
    const pv = this.pick(pointer);
    if (!pv) return;
    const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const half = pv.spec.stats.length / 2;
    const grabT = grabParam(
      { id: pv.id, seat: pv.seat, penId: pv.spec.id, x: pv.x, y: pv.y, angle: pv.angle, alive: true },
      pv.spec,
      wp.x,
      wp.y,
    );
    this.aim = {
      pen: pv,
      grabT,
      gx: pv.x + Math.cos(pv.angle) * half * grabT,
      gy: pv.y + Math.sin(pv.angle) * half * grabT,
      px: wp.x,
      py: wp.y,
      power: 0,
      angle: 0,
      valid: false,
    };
    this.preview = null;
    this.emitHud();
  }

  private onMove(pointer: Phaser.Input.Pointer): void {
    const aim = this.aim;
    if (!aim) {
      if (this.ready && this.phase === "aim" && this.setup.mySeats.includes(this.state.turn)) {
        this.game.canvas.style.cursor = this.pick(pointer) ? "grab" : "default";
      } else {
        this.game.canvas.style.cursor = "default";
      }
      return;
    }
    const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const dx = wp.x - aim.gx;
    const dy = wp.y - aim.gy;
    const len = Math.hypot(dx, dy);
    const power = Math.min(1, len / MAX_DRAG);
    if (Math.abs(power - aim.power) > 0.01) this.emitHudThrottled();
    aim.px = wp.x;
    aim.py = wp.y;
    aim.power = power;
    aim.valid = power >= MIN_POWER;
    if (len > 0.001) aim.angle = Math.atan2(-dy, -dx);
    this.aimDirty = true;
    this.game.canvas.style.cursor = "grabbing";
  }

  private onUp(_pointer: Phaser.Input.Pointer): void {
    const aim = this.aim;
    if (!aim) return;
    this.aim = null;
    this.preview = null;
    this.game.canvas.style.cursor = "default";
    if (!aim.valid || this.paused || this.phase !== "aim") {
      this.emitHud();
      return;
    }
    const flick: Flick = { penId: aim.pen.id, grabT: aim.grabT, angle: aim.angle, power: aim.power };
    this.predict(flick);
    this.setup.callbacks.onFlick(flick, this.state.turnNumber);
  }

  private computePreview(aim: Aim): Preview | null {
    if (!aim.valid) return null;
    const flick: Flick = {
      penId: aim.pen.id,
      grabT: aim.grabT,
      angle: aim.angle,
      power: Math.max(MIN_POWER, aim.power),
    };
    const sim = simulateTurn(this.state, flick, this.desk, PENS, { maxTicks: 72 });
    const firstHit = sim.events.find((e) => e.type === "hit" || e.type === "rail");
    const endTick = Math.max(0, Math.min(sim.ticks, firstHit ? firstHit.tick : sim.ticks));
    const tr = sim.tracks[aim.pen.index];
    if (!tr || tr.length < 3) return null;
    const points: Preview["points"] = [];
    for (let t = 6; t <= endTick; t += 6) {
      points.push({ x: tr[t * 3], y: tr[t * 3 + 1], a: 0.85 - 0.5 * (t / 72) });
    }
    return {
      points,
      ghost: { x: tr[endTick * 3], y: tr[endTick * 3 + 1], angle: tr[endTick * 3 + 2] },
      impact: firstHit ? { x: firstHit.x, y: firstHit.y } : null,
    };
  }

  /* --------------------------------------------------------- playback */

  private predict(flick: Flick): void {
    const sim = simulateTurn(this.state, flick, this.desk, PENS);
    const after = applySimToState(this.state, sim);
    const local: TurnResult = {
      turnNumber: this.state.turnNumber,
      seat: this.state.turn,
      flick,
      ticks: sim.ticks,
      stride: 1,
      frames: [],
      events: sim.events,
      pens: after.pens,
      turn: after.turn,
      winner: after.winner,
      matchOver: after.winner !== null || isMatchOver(after),
    };
    this.startPlayback(local, sim.tracks, sim.events, sim.ticks);
  }

  private startPlayback(turn: TurnResult, tracks: Float32Array[], events: SimEvent[], ticks: number): void {
    this.phase = "resolving";
    this.aim = null;
    this.preview = null;
    const outs = events.filter((e) => e.type === "out");
    const slow: Playback["slow"] = [];
    outs.forEach((e, i) => {
      const final = turn.matchOver && i === outs.length - 1;
      slow.push(
        final
          ? { from: e.tick - 110, to: e.tick + 170, scale: 0.22 }
          : { from: e.tick - 45, to: e.tick + 80, scale: 0.4 },
      );
    });
    this.playback = {
      turn,
      before: this.state.pens.map((p) => ({ ...p })),
      tracks,
      events,
      ticks,
      head: 0,
      evIndex: 0,
      slow,
      done: false,
    };
    audio.flick(turn.flick.power);
    this.emitHud();
  }

  private zoomTo(factor: number, duration: number, hold = 0): void {
    if (this.reducedMotion) return;
    const cam = this.cameras.main;
    this.tweens.killTweensOf(cam);
    this.tweens.add({
      targets: cam,
      zoom: this.baseZoom * factor,
      duration,
      hold,
      yoyo: factor > 1,
      ease: "Sine.easeInOut",
    });
  }

  private stepPlayback(pb: Playback, delta: number): void {
    let scale = 1;
    for (const s of pb.slow) {
      if (pb.head >= s.from && pb.head <= s.to) scale = Math.min(scale, s.scale);
    }
    const dt = Math.min(delta, 50) / 1000;
    pb.head += dt * TICK_HZ * scale;
    const h = Math.min(pb.head, pb.ticks);
    const i0 = Math.floor(h);
    const i1 = Math.min(i0 + 1, pb.ticks);
    const f = h - i0;
    let maxSpeed = 0;
    for (const pv of this.pens) {
      if (!pv.alive) continue;
      const tr = pb.tracks[pv.index];
      if (!tr || tr.length < 3) continue;
      const o0 = i0 * 3;
      const o1 = i1 * 3;
      const x = tr[o0] + (tr[o1] - tr[o0]) * f;
      const y = tr[o0 + 1] + (tr[o1 + 1] - tr[o0 + 1]) * f;
      const a = tr[o0 + 2] + (tr[o1 + 2] - tr[o0 + 2]) * f;
      const speed = Math.hypot(x - pv.x, y - pv.y) * TICK_HZ;
      if (speed > maxSpeed) maxSpeed = speed;
      this.posePen(pv, x, y, a);
    }
    this.slideLevel = maxSpeed / 2600;
    while (pb.evIndex < pb.events.length && pb.events[pb.evIndex].tick <= pb.head) {
      this.fireEvent(pb.events[pb.evIndex], pb.turn, pb.events, pb.evIndex);
      pb.evIndex++;
    }
    if (pb.head >= pb.ticks) this.finishPlayback(pb);
  }

  private fireEvent(e: SimEvent, turn: TurnResult, events: SimEvent[], index: number): void {
    if (e.type === "out") {
      const pv = this.pens.find((p) => p.id === e.a);
      if (pv) this.fallOff(pv, e);
      audio.fall();
      const isLastOut = events.findIndex((x) => x.type === "out") === events.lastIndexOf(e);
      if (turn.matchOver && isLastOut) {
        if (!this.reducedMotion) this.cameras.main.shake(280, 0.008);
        this.zoomTo(1.1, 520, 500);
        this.floatText("KNOCKOUT!", e.x, e.y - 30, 44);
      }
      return;
    }
    const k = Math.min(1, e.strength / 2200);
    this.sparks.explode(Math.round(4 + k * 14), e.x, e.y);
    if (!this.reducedMotion) this.cameras.main.shake(90 + k * 140, 0.0015 + k * 0.006);
    const a = this.pens.find((p) => p.id === e.a);
    const b = e.b ? this.pens.find((p) => p.id === e.b) : undefined;
    const metal = [a?.spec, b?.spec].some((s) => s && (s.visual.material === "metal" || s.visual.material === "gold"));
    audio.hit(e.strength, e.type === "rail" || metal ? "metal" : "plastic");
    if (!this.reducedMotion) {
      const ring = this.add.graphics({ x: e.x, y: e.y }).setDepth(28);
      ring.lineStyle(3, 0xfff0c8, 0.85);
      ring.strokeCircle(0, 0, 10);
      this.tweens.add({
        targets: ring,
        scale: 3 + k * 5,
        alpha: 0,
        duration: 260,
        onComplete: () => ring.destroy(),
      });
    }
  }

  private floatText(text: string, x: number, y: number, size = 30): void {
    if (this.reducedMotion) return;
    const label = this.add
      .text(x, y, text, {
        fontFamily: "Cinzel, Georgia, serif",
        fontSize: `${size}px`,
        fontStyle: "bold",
        color: "#ffd978",
        stroke: "#1a1208",
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(35)
      .setScale(1 / this.baseZoom);
    this.tweens.add({
      targets: label,
      y: y - 70,
      alpha: 0,
      duration: 1100,
      ease: "Cubic.easeOut",
      onComplete: () => label.destroy(),
    });
  }

  private fallOff(pv: PenView, e: SimEvent | null): void {
    if (!pv.alive) return;
    pv.alive = false;
    pv.falling = true;
    pv.trail.length = 0;
    let dx = e?.vx ?? 0;
    let dy = e?.vy ?? 0;
    let len = Math.hypot(dx, dy);
    if (len < 1) {
      dx = pv.x;
      dy = pv.y;
      len = Math.hypot(dx, dy) || 1;
    }
    dx /= len;
    dy /= len;
    const dist = 120 + Math.min(170, (e?.strength ?? 300) * 0.08);
    const spin = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random());
    const moving = [pv.body, pv.shine];
    this.tweens.add({
      targets: moving,
      x: `+=${dx * dist}`,
      y: `+=${dy * dist + 70}`,
      rotation: `+=${spin}`,
      scale: "*=0.5",
      alpha: 0,
      duration: 950,
      ease: "Cubic.easeIn",
      onComplete: () => {
        pv.falling = false;
        for (const t of moving) t.setVisible(false);
      },
    });
    this.tweens.add({
      targets: pv.shadow,
      x: `+=${dx * dist * 1.5 + 14}`,
      y: `+=${dy * dist * 1.5 + 110}`,
      scale: "*=0.42",
      alpha: 0,
      duration: 950,
      ease: "Cubic.easeIn",
      onComplete: () => pv.shadow.setVisible(false),
    });
    if (pv.glow) {
      this.tweens.add({
        targets: pv.glow,
        alpha: 0,
        duration: 400,
        onComplete: () => pv.glow?.setVisible(false),
      });
    }
    this.floatText("OUT!", pv.x, pv.y);
  }

  private showPen(pv: PenView, p: PenBodyState): void {
    const s = 1 / PEN_TEX_SCALE;
    this.tweens.killTweensOf([pv.body, pv.shadow, pv.shine, pv.glow].filter(Boolean));
    pv.alive = p.alive;
    pv.falling = false;
    pv.trail.length = 0;
    pv.body.setVisible(p.alive).setAlpha(1).setScale(s);
    pv.shadow.setVisible(p.alive).setAlpha(0.4).setScale(s);
    pv.shine.setVisible(p.alive).setScale(s);
    if (pv.glow) pv.glow.setVisible(p.alive).setAlpha(0.28);
    if (p.alive) this.posePen(pv, p.x, p.y, p.angle);
  }

  private restorePoses(pens: PenBodyState[]): void {
    for (const pv of this.pens) {
      const p = pens[pv.index];
      if (p) this.showPen(pv, p);
    }
  }

  private finishPlayback(pb: Playback): void {
    pb.done = true;
    this.playback = null;
    this.slideLevel = 0;
    const t = pb.turn;
    this.state = {
      pens: t.pens.map((p) => ({ ...p })),
      turn: t.turn,
      turnNumber: t.turnNumber + 1,
      winner: t.winner,
    };
    for (const pv of this.pens) {
      const p = this.state.pens[pv.index];
      if (!p) continue;
      if (!p.alive) {
        if (pv.alive) this.fallOff(pv, null);
        continue;
      }
      if (!pv.alive || pv.falling) {
        this.showPen(pv, p);
        continue;
      }
      const d = Math.hypot(p.x - pv.x, p.y - pv.y);
      if (d > 0.5 || Math.abs(p.angle - pv.angle) > 0.005) {
        const from = { x: pv.x, y: pv.y, angle: pv.angle };
        const proxy = { k: 0 };
        this.tweens.add({
          targets: proxy,
          k: 1,
          duration: Math.min(380, 140 + d * 4),
          ease: "Sine.easeOut",
          onUpdate: () => {
            if (!pv.alive) return;
            this.posePen(
              pv,
              from.x + (p.x - from.x) * proxy.k,
              from.y + (p.y - from.y) * proxy.k,
              from.angle + (p.angle - from.angle) * proxy.k,
            );
          },
        });
      } else {
        this.posePen(pv, p.x, p.y, p.angle);
      }
    }
    this.phase = t.matchOver ? "over" : this.isAiTurn() ? "thinking" : "aim";
    this.zoomTo(1, 400);
    this.emitHud();
    this.setup.callbacks.onTurnEnd(t);
  }

  /* ------------------------------------------------------ public API */

  /** Reconcile an authoritative turn result from the server. */
  applyAuthoritativeTurn(turn: TurnResult): void {
    if (!this.ready) {
      this.pending.push(turn);
      return;
    }
    if (turn.turnNumber <= this.resolvedTurn) return;
    this.resolvedTurn = turn.turnNumber;
    const pb = this.playback;
    if (pb && !pb.done && pb.turn.turnNumber === turn.turnNumber) {
      if (statesMatch(pb.turn.pens, turn.pens)) {
        // Our prediction agrees with the server – keep the smooth playback.
        pb.turn = turn;
        return;
      }
      // Different engine rounding produced a different outcome: replay the
      // authoritative frames so the player always sees the server's truth.
      this.restorePoses(pb.before);
      this.startPlayback(
        turn,
        decodeFrames(turn.frames, turn.pens.length, turn.ticks, turn.stride),
        turn.events,
        turn.ticks,
      );
      return;
    }
    if (pb && !pb.done) this.finishPlayback(pb);
    if (this.state.turnNumber !== turn.turnNumber) {
      // We missed a turn (e.g. we were offline): rebuild from the frames.
      const tracks = decodeFrames(turn.frames, turn.pens.length, turn.ticks, turn.stride);
      this.restorePoses(this.pens.map((pv) => ({ ...turn.pens[pv.index], x: tracks[pv.index][0], y: tracks[pv.index][1], angle: tracks[pv.index][2] })));
      this.startPlayback(turn, tracks, turn.events, turn.ticks);
      return;
    }
    const sim = simulateTurn(this.state, turn.flick, this.desk, PENS);
    if (statesMatch(sim.final, turn.pens)) {
      this.startPlayback(turn, sim.tracks, sim.events, sim.ticks);
    } else {
      this.startPlayback(turn, decodeFrames(turn.frames, turn.pens.length, turn.ticks, turn.stride), turn.events, turn.ticks);
    }
  }

  /** Drop any local prediction and snap to an authoritative state. */
  syncState(state: MatchState, status: string): void {
    if (!this.ready) return;
    this.playback = null;
    this.aim = null;
    this.preview = null;
    this.slideLevel = 0;
    this.state = cloneState(state);
    this.resolvedTurn = Math.max(this.resolvedTurn, state.turnNumber - 1);
    this.restorePoses(state.pens);
    this.phase = status !== "active" || state.winner !== null ? "over" : this.isAiTurn() ? "thinking" : "aim";
    this.zoomTo(1, 300);
    this.emitHud();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.slideLevel = 0;
    this.emitHud();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  /* ------------------------------------------------------------ frame */

  private drawOutlines(time: number): void {
    this.outlineGfx.clear();
    if (this.phase !== "aim" || this.paused || !this.setup.mySeats.includes(this.state.turn)) return;
    const pulse = 0.45 + 0.3 * Math.sin(time * 0.006);
    const color = SEAT_COLORS[this.state.turn % SEAT_COLORS.length];
    for (const pv of this.pens) {
      if (!pv.alive || pv.seat !== this.state.turn || this.aim?.pen === pv) continue;
      const L = pv.spec.stats.length + 9;
      const W = pv.spec.stats.width + 9;
      this.outlineGfx.lineStyle(2.4 / this.baseZoom, color, pulse);
      this.outlineGfx.save();
      this.outlineGfx.translateCanvas(pv.x, pv.y);
      this.outlineGfx.rotateCanvas(pv.angle);
      this.outlineGfx.strokeRoundedRect(-L / 2, -W / 2, L, W, W / 2);
      this.outlineGfx.restore();
    }
  }

  private drawAim(): void {
    this.aimGfx.clear();
    const a = this.aim;
    if (!a) return;
    if (this.aimDirty) {
      this.aimDirty = false;
      this.preview = this.computePreview(a);
    }
    const g = this.aimGfx;
    const z = this.baseZoom;
    g.lineStyle(2 / z, 0xffffff, 0.4);
    g.lineBetween(a.gx, a.gy, a.px, a.py);
    g.lineStyle(2 / z, 0xffffff, 0.85);
    g.strokeCircle(a.px, a.py, 9 / z);
    const color = a.power < 0.5 ? 0x6fe38a : a.power < 0.85 ? 0xf2c14e : 0xff5a4d;
    g.lineStyle(3 / z, color, 0.9);
    g.strokeCircle(a.gx, a.gy, (16 + a.power * 12) / z);
    const pv = this.preview;
    if (!pv) return;
    for (const pt of pv.points) {
      g.fillStyle(0xffffff, pt.a);
      g.fillCircle(pt.x, pt.y, 2.8 / z);
    }
    const L = a.pen.spec.stats.length;
    const W = a.pen.spec.stats.width;
    g.lineStyle(1.6 / z, color, 0.8);
    g.save();
    g.translateCanvas(pv.ghost.x, pv.ghost.y);
    g.rotateCanvas(pv.ghost.angle);
    g.strokeRoundedRect(-L / 2, -W / 2, L, W, W / 2);
    g.restore();
    if (pv.impact) {
      g.lineStyle(2 / z, 0xffffff, 0.95);
      g.strokeCircle(pv.impact.x, pv.impact.y, 7 / z);
    }
  }

  private drawTrails(): void {
    this.trailGfx.clear();
    if (this.reducedMotion) return;
    for (const pv of this.pens) {
      const trail = pv.trail;
      if (!pv.alive) {
        trail.length = 0;
        continue;
      }
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(pv.x - last.x, pv.y - last.y) > 5) {
        trail.push({ x: pv.x, y: pv.y });
        if (trail.length > 14) trail.shift();
      } else if (trail.length > 1 && last) {
        const speed = Math.hypot(pv.x - last.x, pv.y - last.y) * 60;
        if (speed < 200) trail.shift();
      }
      for (let i = 1; i < trail.length; i++) {
        const k = i / trail.length;
        this.trailGfx.lineStyle(pv.spec.stats.width * 0.8 * k, 0xfff1d0, 0.2 * k);
        this.trailGfx.lineBetween(trail[i - 1].x, trail[i - 1].y, trail[i].x, trail[i].y);
      }
    }
  }

  update(time: number, delta: number): void {
    if (!this.ready) return;
    this.drawOutlines(time);
    this.drawAim();
    const pb = this.playback;
    if (pb && !pb.done && !this.paused) this.stepPlayback(pb, delta);
    this.drawTrails();
    for (const pv of this.pens) {
      if (pv.glow && pv.alive) pv.glow.setAlpha(0.22 + 0.1 * Math.sin(time * 0.004));
    }
    audio.setSlide(this.paused ? 0 : this.slideLevel);
  }
}
