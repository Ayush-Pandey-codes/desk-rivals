import { describe, expect, it } from "vitest";
import { DESKS, PENS } from "../src/shared/pens";
import {
  FRAME_STRIDE,
  GRAVITY,
  MAX_DRAG,
  MIN_POWER,
  TICK_HZ,
  decodeFrames,
  distanceToPen,
  encodeFrames,
  grabParam,
  simulateTurn,
} from "../src/shared/physics";
import {
  applySimToState,
  chooseAiFlick,
  createInitialState,
  mulberry32,
  nextSeat,
  pensLeft,
  validateFlick,
} from "../src/shared/rules";
import {
  computeMatchReward,
  dailyChallengesFor,
  levelForXp,
  ratingDelta,
  tierForRating,
  xpForLevel,
} from "../src/shared/progression";
import type { Flick, MatchConfig, MatchState, PenBodyState } from "../src/shared/types";

const desk = DESKS.oak;

function pen(id: string, seat: number, penId: string, x: number, y: number, angle: number, alive = true): PenBodyState {
  return { id, seat, penId, x, y, angle, alive };
}

function state(pens: PenBodyState[], turn = 0): MatchState {
  return { pens, turn, turnNumber: 1, winner: null };
}

function config(seatCount = 2, teamSize = 3): MatchConfig {
  return {
    mode: "single",
    teamSize,
    deskId: "oak",
    seed: 1234,
    firstSeat: 0,
    turnTimeMs: 30000,
    seats: Array.from({ length: seatCount }, (_, i) => ({
      seat: i,
      kind: i === 0 ? ("human" as const) : ("ai" as const),
      userId: i === 0 ? "u0" : null,
      name: `P${i}`,
      avatar: null,
      aiDifficulty: i === 0 ? null : ("medium" as const),
      penIds: Array.from({ length: teamSize }, (_, k) => ["classic_blue", "classic_red", "black_pro"][k % 3]),
    })),
  };
}

describe("physics core", () => {
  it("slides a pen to rest at the distance Coulomb friction predicts", () => {
    const s = state([pen("a", 0, "classic_blue", -500, 0, 0)]);
    const flick: Flick = { penId: "a", grabT: 0, angle: 0, power: 0.6 };
    const sim = simulateTurn(s, flick, desk, PENS);
    const spec = PENS.classic_blue.stats;
    const v0 = spec.power * flick.power;
    const expected = (v0 * v0) / (2 * spec.friction * GRAVITY);
    const travelled = sim.final[0].x + 500;
    // Air drag and the discrete stop threshold shorten the slide slightly.
    expect(travelled).toBeGreaterThan(expected * 0.86);
    expect(travelled).toBeLessThan(expected * 1.02);
    expect(sim.ticks).toBeLessThan(TICK_HZ * 3);
    expect(sim.final[0].alive).toBe(true);
    expect(Math.abs(sim.final[0].angle)).toBeLessThan(1e-6);
  });

  it("is deterministic for identical inputs", () => {
    const s = state([
      pen("a", 0, "classic_blue", -300, 40, 0.4),
      pen("b", 1, "heavy_metal", -60, -30, 1.1),
      pen("c", 1, "carbon_fiber", 120, 90, -0.3),
    ]);
    const flick: Flick = { penId: "a", grabT: 0.5, angle: 0.12, power: 1 };
    const a = simulateTurn(s, flick, desk, PENS);
    const b = simulateTurn(s, flick, desk, PENS);
    expect(a.ticks).toBe(b.ticks);
    expect(Array.from(a.tracks[1])).toEqual(Array.from(b.tracks[1]));
    expect(a.events).toEqual(b.events);
    expect(a.final).toEqual(b.final);
  });

  it("transfers momentum in a head-on collision and records a hit event", () => {
    const s = state([pen("a", 0, "classic_blue", -200, 0, Math.PI / 2), pen("b", 1, "classic_blue", 0, 0, Math.PI / 2)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.8 }, desk, PENS);
    const hit = sim.events.find((e) => e.type === "hit");
    expect(hit).toBeDefined();
    expect(hit?.a).toBe("a");
    expect(hit?.b).toBe("b");
    expect(sim.final[1].x).toBeGreaterThan(100);
    expect(sim.final[0].x).toBeLessThan(sim.final[1].x);
  });

  it("a heavier pen wins a head-on exchange", () => {
    const run = (targetPen: string) => {
      const s = state([pen("a", 0, "classic_blue", -200, 0, Math.PI / 2), pen("b", 1, targetPen, 0, 0, Math.PI / 2)]);
      return simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.7 }, desk, PENS);
    };
    const light = run("transparent_gel");
    const heavy = run("heavy_metal");
    expect(heavy.final[1].x).toBeLessThan(light.final[1].x);
  });

  it("an off-centre flick spins the pen", () => {
    const s = state([pen("a", 0, "classic_blue", -300, 0, 0)]);
    // A flick through the centre of mass only translates the pen...
    const straight = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.7 }, desk, PENS);
    expect(Math.abs(straight.final[0].angle)).toBeLessThan(1e-6);
    // ...while the same flick grabbed near the tip spins it.
    const sim = simulateTurn(s, { penId: "a", grabT: 0.9, angle: Math.PI / 4, power: 0.7 }, desk, PENS);
    expect(Math.abs(sim.final[0].angle)).toBeGreaterThan(0.3);
    const spin = Math.abs(sim.tracks[0][3 * 4 + 2] - sim.tracks[0][2]);
    expect(spin).toBeGreaterThan(0.01);
  });

  it("eliminates a pen whose centre of mass crosses the desk edge", () => {
    const s = state([pen("a", 0, "classic_blue", 0, 0, 0), pen("b", 1, "classic_red", 300, 0, Math.PI / 2)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 1 }, desk, PENS);
    const out = sim.events.find((e) => e.type === "out");
    expect(out).toBeDefined();
    // The struck pen is the one that leaves the desk; the shooter stops short.
    expect(out?.a).toBe("b");
    expect(sim.final[1].alive).toBe(false);
    expect(sim.events.find((e) => e.type === "hit")?.strength).toBeGreaterThan(1500);
    const after = applySimToState(s, sim);
    expect(after.winner).toBe(0);
    expect(after.turnNumber).toBe(2);
    expect(pensLeft(after, 0)).toBe(1);
    expect(pensLeft(after, 1)).toBe(0);
  });

  it("eliminates a lone pen flicked off the edge", () => {
    const s = state([pen("a", 0, "classic_blue", 420, 0, 0), pen("b", 1, "classic_red", -300, 0, Math.PI / 2)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.5 }, desk, PENS);
    expect(sim.final[0].alive).toBe(false);
    expect(sim.events.find((e) => e.type === "out")?.a).toBe("a");
    expect(applySimToState(s, sim).winner).toBe(1);
  });

  it("keeps a pen on the desk when it stops short of the edge", () => {
    const s = state([pen("a", 0, "classic_blue", -200, 0, 0)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.2 }, desk, PENS);
    expect(sim.final[0].alive).toBe(true);
    expect(sim.events.some((e) => e.type === "out")).toBe(false);
  });

  it("rails bounce pens back onto the desk", () => {
    const s = state([pen("a", 0, "classic_blue", -300, 0, 0)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: Math.PI, power: 1 }, DESKS.walnut, PENS);
    expect(sim.final[0].alive).toBe(true);
    expect(sim.events.some((e) => e.type === "rail")).toBe(true);
    expect(sim.final[0].x).toBeGreaterThan(-DESKS.walnut.width / 2);
  });

  it("never lets a pen tunnel through another at full power", () => {
    // Shoot straight at a pen standing in the path at a range of offsets.
    for (let i = 0; i < 40; i++) {
      const off = (i - 20) * 0.6;
      const s = state([pen("a", 0, "classic_blue", -400, off, Math.PI / 2), pen("b", 1, "classic_blue", 0, 0, Math.PI / 2)]);
      const sim = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 1 }, desk, PENS);
      // The shooter must never end up beyond the target without a collision.
      if (sim.final[0].x > sim.final[1].x) {
        expect(sim.events.some((e) => e.type === "hit")).toBe(true);
      }
    }
  });

  it("round-trips frames through the network encoding", () => {
    const s = state([pen("a", 0, "classic_blue", -300, 40, 0.4), pen("b", 1, "black_pro", 60, -30, 1.1)]);
    const sim = simulateTurn(s, { penId: "a", grabT: 0.3, angle: 0.1, power: 0.9 }, desk, PENS);
    const frames = encodeFrames(sim.tracks, sim.ticks, FRAME_STRIDE);
    const decoded = decodeFrames(frames, 2, sim.ticks, FRAME_STRIDE);
    expect(decoded.length).toBe(2);
    for (let p = 0; p < 2; p++) {
      const last = sim.ticks * 3;
      expect(decoded[p][last]).toBeCloseTo(sim.tracks[p][last], 1);
      expect(decoded[p][last + 2]).toBeCloseTo(sim.tracks[p][last + 2], 3);
    }
  });

  it("exposes picking helpers", () => {
    const p = pen("a", 0, "classic_blue", 0, 0, 0);
    expect(distanceToPen(p, PENS.classic_blue, 0, 3)).toBeCloseTo(3, 5);
    expect(distanceToPen(p, PENS.classic_blue, 500, 0)).toBeCloseTo(500 - 75, 5);
    expect(grabParam(p, PENS.classic_blue, 30, 0)).toBeCloseTo(0.4, 5);
    expect(grabParam(p, PENS.classic_blue, 999, 0)).toBe(1);
  });
});

describe("match rules", () => {
  it("creates a balanced starting layout for 2-4 seats", () => {
    for (const seats of [2, 3, 4]) {
      for (const size of [1, 3, 5]) {
        const s = createInitialState(config(seats, size));
        expect(s.pens.length).toBe(seats * size);
        expect(s.turn).toBe(0);
        for (const p of s.pens) {
          expect(Math.abs(p.x)).toBeLessThan(desk.width / 2);
          expect(Math.abs(p.y)).toBeLessThan(desk.height / 2);
        }
      }
    }
  });

  it("rotates turns and skips eliminated seats", () => {
    const s = state([pen("a", 0, "classic_blue", 0, 0, 0), pen("b", 1, "classic_red", 0, 100, 0), pen("c", 2, "black_pro", 0, 200, 0)], 0);
    expect(nextSeat(s, 0)).toBe(1);
    expect(nextSeat(s, 2)).toBe(0);
    s.pens[1].alive = false;
    expect(nextSeat(s, 0)).toBe(2);
  });

  it("rejects illegal flicks", () => {
    const s = state([pen("a", 0, "classic_blue", 0, 0, 0), pen("b", 1, "classic_red", 0, 100, 0, false)]);
    expect(validateFlick(s, 0, { penId: "a", grabT: 0, angle: 0, power: 0.5 })).toBeNull();
    expect(validateFlick(s, 1, { penId: "a", grabT: 0, angle: 0, power: 0.5 })).toMatch(/belong/);
    expect(validateFlick(s, 1, { penId: "b", grabT: 0, angle: 0, power: 0.5 })).toMatch(/off the desk/);
    expect(validateFlick(s, 0, { penId: "zzz", grabT: 0, angle: 0, power: 0.5 })).toMatch(/Unknown/);
    expect(validateFlick(s, 0, { penId: "a", grabT: 0, angle: 0, power: 1.5 })).toMatch(/range/);
    expect(validateFlick(s, 0, { penId: "a", grabT: 0, angle: 0, power: MIN_POWER / 2 })).toMatch(/range/);
    expect(validateFlick(s, 0, { penId: "a", grabT: 1.2, angle: 0, power: 0.5 })).toMatch(/grab/);
    expect(validateFlick(s, 0, { penId: "a", grabT: 0, angle: Number.NaN, power: 0.5 })).toMatch(/direction/);
  });

  it("flick strength scales with drag distance", () => {
    expect(MAX_DRAG).toBeGreaterThan(100);
    const s = state([pen("a", 0, "classic_blue", -500, 0, 0)]);
    const weak = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 0.3 }, desk, PENS);
    const strong = simulateTurn(s, { penId: "a", grabT: 0, angle: 0, power: 1 }, desk, PENS);
    expect(strong.final[0].x).toBeGreaterThan(weak.final[0].x + 300);
  });
});

describe("ai opponents", () => {
  it("produces legal flicks on every difficulty and obeys the same physics", () => {
    const s = createInitialState(config(2, 3));
    for (const difficulty of ["easy", "medium", "hard"] as const) {
      const flick = chooseAiFlick(s, 1, difficulty, desk, PENS, mulberry32(99));
      expect(flick).not.toBeNull();
      expect(validateFlick(s, 1, flick!)).toBeNull();
      const sim = simulateTurn(s, flick!, desk, PENS);
      expect(sim.ticks).toBeGreaterThan(0);
    }
  });

  it("hard ai finds a knockout that easy ai usually misses", () => {
    // A rival pen perched next to the edge, straight in front of the AI.
    let hardWins = 0;
    let easyWins = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = state([pen("a", 0, "classic_blue", 0, -200, 0), pen("b", 1, "classic_blue", 60, 150, Math.PI / 2)], 1);
      const hard = chooseAiFlick(s, 1, "hard", desk, PENS, mulberry32(seed));
      const easy = chooseAiFlick(s, 1, "easy", desk, PENS, mulberry32(seed));
      if (hard && !simulateTurn(s, hard, desk, PENS).final[0].alive) hardWins++;
      if (easy && !simulateTurn(s, easy, desk, PENS).final[0].alive) easyWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(10);
    expect(hardWins).toBeGreaterThanOrEqual(easyWins);
  });
});

describe("progression", () => {
  it("has a monotonic level curve", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(xpForLevel(5))).toBe(5);
    expect(levelForXp(xpForLevel(5) - 1)).toBe(4);
    expect(xpForLevel(10)).toBeGreaterThan(xpForLevel(9));
  });

  it("generates three deterministic daily challenges per date", () => {
    const a = dailyChallengesFor("2026-03-01");
    const b = dailyChallengesFor("2026-03-01");
    const c = dailyChallengesFor("2026-03-02");
    expect(a.map((d) => d.id)).toEqual(b.map((d) => d.id));
    expect(new Set(a.map((d) => d.id)).size).toBe(3);
    expect(c.length).toBe(3);
  });

  it("rewards wins more than losses and ranked more than single", () => {
    const win = computeMatchReward({ mode: "single", won: true, eliminations: 3, difficulty: "hard" });
    const loss = computeMatchReward({ mode: "single", won: false, eliminations: 0, difficulty: "hard" });
    const ranked = computeMatchReward({ mode: "ranked", won: true, eliminations: 3 });
    expect(win.coins).toBeGreaterThan(loss.coins);
    expect(ranked.xp).toBeGreaterThan(win.xp);
    expect(computeMatchReward({ mode: "practice", won: true, eliminations: 3 }).coins).toBe(0);
  });

  it("rating deltas are symmetric and tiered", () => {
    const d = ratingDelta(1200, 1200, true, false);
    expect(d).toBe(16);
    expect(ratingDelta(1200, 1200, false, false)).toBe(-16);
    expect(ratingDelta(1500, 1200, true, false)).toBeLessThan(16);
    expect(tierForRating(1200, 3)).toBe("Unranked");
    expect(tierForRating(1200, 0)).toBe("Gold");
    expect(tierForRating(2050, 0)).toBe("Legend");
  });
});
