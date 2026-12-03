import { DESKS, PENS } from "./pens";
import { MIN_POWER, TICK_HZ, simulateTurn } from "./physics";
import type {
  AiDifficulty,
  ChallengeDef,
  DeskSpec,
  Flick,
  MatchConfig,
  MatchState,
  PenBodyState,
  PenSpec,
  SimResult,
} from "./types";

/** Small deterministic PRNG so match setups can be reproduced from a seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Place every seat's pens on its side of the desk. */
export function createInitialState(config: MatchConfig, pens: Record<string, PenSpec> = PENS): MatchState {
  const rng = mulberry32(config.seed);
  const desk = DESKS[config.deskId] ?? DESKS.oak;
  const seatCount = config.seats.length;
  const out: PenBodyState[] = [];
  config.seats.forEach((seat, si) => {
    const n = seat.penIds.length;
    seat.penIds.forEach((penId, pi) => {
      const spec = pens[penId];
      const len = spec ? spec.stats.length : 150;
      const step = Math.min(190, len + 34, (desk.height - 160) / Math.max(1, n));
      const offset = (pi - (n - 1) / 2) * step;
      let x: number;
      let y: number;
      let angle: number;
      if (seatCount <= 2 || si < 2) {
        // Left / right sides, pens standing vertically.
        const side = si === 0 ? -1 : 1;
        x = side * (desk.width / 2 - 165);
        y = offset;
        angle = Math.PI / 2;
      } else {
        // Third and fourth seats take the top and bottom edges.
        const side = si === 2 ? -1 : 1;
        x = offset * 0.85;
        y = side * (desk.height / 2 - 120);
        angle = 0;
      }
      x += (rng() - 0.5) * 26;
      y += (rng() - 0.5) * 26;
      angle += (rng() - 0.5) * 0.5;
      out.push({ id: `${seat.seat}-${pi}`, seat: seat.seat, penId, x, y, angle, alive: true });
    });
  });
  return { pens: out, turn: config.firstSeat, turnNumber: 1, winner: null };
}

/** Build a state from an explicit placement (training challenges). */
export function createChallengeState(
  def: ChallengeDef,
  myPens: string[],
  theirPens: string[],
  firstSeat = 0,
): MatchState {
  const out: PenBodyState[] = [];
  myPens.forEach((penId, i) => {
    const pl = def.setup?.mine[i];
    out.push({
      id: `0-${i}`,
      seat: 0,
      penId,
      x: pl ? pl.x : -300 + i * 60,
      y: pl ? pl.y : -100 + i * 100,
      angle: pl ? pl.angle : 0,
      alive: true,
    });
  });
  theirPens.forEach((penId, i) => {
    const pl = def.setup?.theirs[i];
    out.push({
      id: `1-${i}`,
      seat: 1,
      penId,
      x: pl ? pl.x : 300,
      y: pl ? pl.y : -100 + i * 100,
      angle: pl ? pl.angle : Math.PI / 2,
      alive: true,
    });
  });
  return { pens: out, turn: firstSeat, turnNumber: 1, winner: null };
}

export function aliveSeats(state: MatchState): number[] {
  const seen = new Set<number>();
  for (const p of state.pens) if (p.alive) seen.add(p.seat);
  return [...seen].sort((a, b) => a - b);
}

export function pensLeft(state: MatchState, seat: number): number {
  let n = 0;
  for (const p of state.pens) if (p.alive && p.seat === seat) n++;
  return n;
}

export function nextSeat(state: MatchState, from: number): number {
  const alive = aliveSeats(state);
  if (alive.length === 0) return from;
  for (const s of alive) if (s > from) return s;
  return alive[0];
}

export function computeWinner(state: MatchState): number | null {
  const alive = aliveSeats(state);
  return alive.length === 1 ? alive[0] : null;
}

export function isMatchOver(state: MatchState): boolean {
  return aliveSeats(state).length <= 1;
}

/** Fold a completed simulation into the match state. */
export function applySimToState(state: MatchState, sim: SimResult): MatchState {
  const next: MatchState = {
    pens: sim.final.map((p) => ({ ...p })),
    turn: state.turn,
    turnNumber: state.turnNumber + 1,
    winner: null,
  };
  if (isMatchOver(next)) {
    next.winner = computeWinner(next);
    next.turn = state.turn;
  } else {
    next.turn = nextSeat(next, state.turn);
  }
  return next;
}

export function advanceTurn(state: MatchState): MatchState {
  return { pens: state.pens.map((p) => ({ ...p })), turn: nextSeat(state, state.turn), turnNumber: state.turnNumber + 1, winner: null };
}

/** Server-side legality check. Returns an error message or null. */
export function validateFlick(state: MatchState, seat: number, flick: Flick): string | null {
  if (!flick || typeof flick !== "object") return "Malformed flick";
  const pen = state.pens.find((p) => p.id === flick.penId);
  if (!pen) return "Unknown pen";
  if (!pen.alive) return "That pen is already off the desk";
  if (pen.seat !== seat) return "That pen does not belong to you";
  if (typeof flick.power !== "number" || !Number.isFinite(flick.power)) return "Invalid flick strength";
  if (flick.power < MIN_POWER || flick.power > 1) return "Flick strength out of range";
  if (typeof flick.angle !== "number" || !Number.isFinite(flick.angle)) return "Invalid flick direction";
  if (typeof flick.grabT !== "number" || !Number.isFinite(flick.grabT) || flick.grabT < -1 || flick.grabT > 1) {
    return "Invalid grab position";
  }
  return null;
}

/** 0 (safe) .. 1 (centre of mass on the edge) for an open edge. */
export function edgeDanger(p: PenBodyState, desk: DeskSpec): number {
  const hw = desk.width / 2;
  const hh = desk.height / 2;
  let d = Infinity;
  if (!desk.rails.left) d = Math.min(d, p.x + hw);
  if (!desk.rails.right) d = Math.min(d, hw - p.x);
  if (!desk.rails.top) d = Math.min(d, p.y + hh);
  if (!desk.rails.bottom) d = Math.min(d, hh - p.y);
  if (!Number.isFinite(d)) return 0;
  const k = Math.max(0, Math.min(1, 1 - d / 380));
  return k * k;
}

function evaluateShot(before: MatchState, after: PenBodyState[], seat: number, desk: DeskSpec): number {
  let score = 0;
  let myAlive = 0;
  let oppAlive = 0;
  for (const p of after) {
    if (!p.alive) {
      score += p.seat === seat ? -1400 : 1000;
      continue;
    }
    const danger = edgeDanger(p, desk);
    if (p.seat === seat) {
      myAlive++;
      score -= danger * 110;
    } else {
      oppAlive++;
      score += danger * 80;
    }
  }
  if (oppAlive === 0 && myAlive > 0) score += 6000;
  if (myAlive === 0) score -= 6000;
  let moved = 0;
  for (let i = 0; i < after.length; i++) {
    const a = before.pens[i];
    const b = after[i];
    if (a && b && a.alive && b.alive) moved += Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  }
  return score + Math.min(moved, 400) * 0.02;
}

function nearestOpenEdge(p: PenBodyState, desk: DeskSpec): { x: number; y: number } {
  const hw = desk.width / 2;
  const hh = desk.height / 2;
  let best = { x: p.x, y: p.y };
  let bestD = Infinity;
  const consider = (x: number, y: number) => {
    const d = Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2);
    if (d < bestD) {
      bestD = d;
      best = { x, y };
    }
  };
  if (!desk.rails.left) consider(-hw, p.y);
  if (!desk.rails.right) consider(hw, p.y);
  if (!desk.rails.top) consider(p.x, -hh);
  if (!desk.rails.bottom) consider(p.x, hh);
  return best;
}

export interface AiParams {
  candidates: number;
  noise: number;
  budgetMs: number;
  blunderChance: number;
  simTicks: number;
}

export const AI_PARAMS: Record<AiDifficulty, AiParams> = {
  easy: { candidates: 9, noise: 2200, budgetMs: 120, blunderChance: 0.25, simTicks: TICK_HZ * 2 },
  medium: { candidates: 30, noise: 380, budgetMs: 320, blunderChance: 0.04, simTicks: TICK_HZ * 3 },
  hard: { candidates: 90, noise: 45, budgetMs: 800, blunderChance: 0, simTicks: TICK_HZ * 4 },
};

function buildCandidates(
  state: MatchState,
  seat: number,
  difficulty: AiDifficulty,
  desk: DeskSpec,
  pens: Record<string, PenSpec>,
  rng: () => number,
): Flick[] {
  const mine = state.pens.filter((p) => p.alive && p.seat === seat);
  const theirs = state.pens.filter((p) => p.alive && p.seat !== seat);
  const out: Flick[] = [];
  if (!mine.length || !theirs.length) return out;
  const clampT = (t: number) => Math.max(-0.95, Math.min(0.95, t));

  const push = (src: PenBodyState, aimX: number, aimY: number, power: number, grabT: number, jitter: number) => {
    const angle = Math.atan2(aimY - src.y, aimX - src.x) + jitter;
    out.push({ penId: src.id, grabT: clampT(grabT), angle, power: Math.max(MIN_POWER, Math.min(1, power)) });
  };

  if (difficulty === "easy") {
    for (let i = 0; i < AI_PARAMS.easy.candidates; i++) {
      const src = mine[Math.floor(rng() * mine.length)];
      const tgt = theirs[Math.floor(rng() * theirs.length)];
      push(src, tgt.x, tgt.y, 0.4 + rng() * 0.6, (rng() - 0.5) * 1.8, (rng() - 0.5) * 1.3);
    }
    return out;
  }

  const grabs = difficulty === "hard" ? [-0.7, 0, 0.7] : [(rng() - 0.5) * 0.8, 0];
  const powers = difficulty === "hard" ? [0.55, 0.8, 1] : [0.65, 0.95];
  for (const src of mine) {
    const srcSpec = pens[src.penId];
    for (const tgt of theirs) {
      const tgtSpec = pens[tgt.penId];
      const edge = nearestOpenEdge(tgt, desk);
      const ex = edge.x - tgt.x;
      const ey = edge.y - tgt.y;
      const el = Math.sqrt(ex * ex + ey * ey) || 1;
      // Aim so the contact point sits on the side of the target that will
      // drive it towards its closest open edge.
      const off = ((tgtSpec?.stats.width ?? 14) + (srcSpec?.stats.width ?? 14)) / 2;
      const aims =
        difficulty === "hard"
          ? [
              [tgt.x, tgt.y],
              [tgt.x - (ex / el) * off, tgt.y - (ey / el) * off],
              [tgt.x - (ex / el) * off * 2.2, tgt.y - (ey / el) * off * 2.2],
            ]
          : [[tgt.x, tgt.y]];
      for (const aim of aims) {
        for (const power of powers) {
          for (const grabT of grabs) {
            push(src, aim[0], aim[1], power, grabT, 0);
          }
        }
      }
    }
  }
  // A few exploratory shots so the AI is not fully predictable.
  const extra = difficulty === "hard" ? 10 : 6;
  for (let i = 0; i < extra; i++) {
    const src = mine[Math.floor(rng() * mine.length)];
    const tgt = theirs[Math.floor(rng() * theirs.length)];
    push(src, tgt.x, tgt.y, 0.5 + rng() * 0.5, (rng() - 0.5) * 1.6, (rng() - 0.5) * 0.5);
  }
  // Shuffle so the time budget samples the whole space.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out.slice(0, AI_PARAMS[difficulty].candidates);
}

/**
 * Pick a flick for an AI seat. The AI only ever produces a legal Flick which
 * is then simulated by the same authoritative physics as a human flick – it
 * gets no physics advantages of any kind.
 */
export function chooseAiFlick(
  state: MatchState,
  seat: number,
  difficulty: AiDifficulty,
  desk: DeskSpec,
  pens: Record<string, PenSpec>,
  rng: () => number,
): Flick | null {
  const mine = state.pens.filter((p) => p.alive && p.seat === seat);
  const theirs = state.pens.filter((p) => p.alive && p.seat !== seat);
  if (!mine.length) return null;
  if (!theirs.length) {
    return { penId: mine[0].id, grabT: 0, angle: rng() * Math.PI * 2, power: 0.3 };
  }
  const params = AI_PARAMS[difficulty];
  const candidates = buildCandidates(state, seat, difficulty, desk, pens, rng);
  if (!candidates.length) return null;

  if (rng() < params.blunderChance) {
    const src = mine[Math.floor(rng() * mine.length)];
    const tgt = theirs[Math.floor(rng() * theirs.length)];
    return {
      penId: src.id,
      grabT: (rng() - 0.5) * 1.6,
      angle: Math.atan2(tgt.y - src.y, tgt.x - src.x) + (rng() - 0.5) * 1.6,
      power: 0.35 + rng() * 0.65,
    };
  }

  const start = Date.now();
  let best: Flick = candidates[0];
  let bestScore = -Infinity;
  for (const c of candidates) {
    if (Date.now() - start > params.budgetMs) break;
    const sim = simulateTurn(state, c, desk, pens, { record: false, maxTicks: params.simTicks });
    const score = evaluateShot(state, sim.final, seat, desk) + (rng() - 0.5) * params.noise;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
