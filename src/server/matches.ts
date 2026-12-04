import { randomUUID } from "crypto";
import { and, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  championships,
  dailyClaims,
  friendships,
  matchParticipants,
  matches,
  ratingHistory,
  seasons,
  trophies,
  userAchievements,
  userChallenges,
  userPens,
  users,
  type UserRow,
} from "@/db/schema";
import { DESKS, PENS, STARTER_PENS } from "@/shared/pens";
import { FRAME_STRIDE, encodeFrames, simulateTurn } from "@/shared/physics";
import {
  ACHIEVEMENTS,
  CHALLENGE_MAP,
  CHAMPIONSHIP_ROUNDS,
  CHAMPIONSHIP_TROPHY,
  OFFLINE_DAILY_COIN_CAP,
  SEASON_DAYS,
  START_RATING,
  achievementEarned,
  computeMatchReward,
  dailyChallengesFor,
  levelForXp,
  levelUpCoins,
  ratingDelta,
  todayUtc,
  type AchievementStats,
} from "@/shared/progression";
import {
  advanceTurn,
  aliveSeats,
  applySimToState,
  chooseAiFlick,
  createChallengeState,
  createInitialState,
  isMatchOver,
  mulberry32,
  pensLeft,
  validateFlick,
} from "@/shared/rules";
import type {
  AiDifficulty,
  DailyProgressView,
  Flick,
  MatchConfig,
  MatchHistoryItem,
  MatchMode,
  MatchState,
  MatchSummary,
  MatchStatus,
  MatchView,
  PlayerReward,
  SeatConfig,
  SeatResult,
  TurnResult,
} from "@/shared/types";
import { HttpError, logSecurity, ownedPenIds } from "./auth";
import { presenceOf, publish } from "./realtime";

/**
 * Authoritative match engine.
 *
 * Every flick in every mode (AI, pass-and-play and online) is validated and
 * simulated here on the server. Clients render the result and may predict it
 * locally, but never decide outcomes, eliminations or rewards.
 */

export interface ServerMatch {
  id: string;
  config: MatchConfig;
  state: MatchState;
  status: MatchStatus;
  ownerId: string | null;
  createdAt: number;
  updatedAt: number;
  turnDeadline: number;
  lastTurns: Map<number, TurnResult>;
  rematchVotes: Set<number>;
  summary: MatchSummary | null;
  elimBySeat: Record<number, number>;
  finalizing: Promise<MatchSummary> | null;
}

export interface CreateMatchInput {
  mode: "single" | "local" | "practice" | "challenge" | "online";
  teamSize?: number;
  deskId?: string;
  difficulty?: AiDifficulty;
  penIds?: string[];
  localPlayers?: { name?: string; penIds?: string[] }[];
  aiOpponents?: AiDifficulty[];
  challengeId?: string;
  stakes?: boolean;
  mirror?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFFLINE_MODES: MatchMode[] = ["single", "local", "challenge", "championship"];
const LEGENDARY_IDS = Object.values(PENS)
  .filter((p) => p.rarity === "legendary")
  .map((p) => p.id);

const TURN_TIME: Record<MatchMode, number> = {
  single: 45000,
  local: 45000,
  practice: 0,
  challenge: 45000,
  online: 30000,
  ranked: 25000,
  championship: 40000,
};

const g = globalThis as typeof globalThis & { __drMatches?: Map<string, ServerMatch> };
function store(): Map<string, ServerMatch> {
  return (g.__drMatches ??= new Map());
}

function isOffline(mode: MatchMode): boolean {
  return OFFLINE_MODES.includes(mode);
}

export function aiPens(difficulty: AiDifficulty, n: number, rng: () => number): string[] {
  const pools: Record<AiDifficulty, string[]> = {
    easy: ["classic_blue", "classic_red", "black_pro", "transparent_gel"],
    medium: ["transparent_gel", "premium_silver", "heavy_metal", "carbon_fiber"],
    hard: ["carbon_fiber", "vintage_fountain", "midnight_sapphire", "titanium_bolt", "gold_limited"],
  };
  const pool = pools[difficulty];
  return Array.from({ length: n }, (_, i) => pool[(Math.floor(rng() * pool.length) + i) % pool.length]);
}

/** Validate that every pen exists and is owned; pads short lists. */
export async function resolvePens(user: UserRow, requested: string[] | undefined, teamSize: number): Promise<string[]> {
  const owned = await ownedPenIds(user.id);
  const ownedSet = new Set(owned);
  const out: string[] = [];
  for (const id of requested ?? user.loadout) {
    if (out.length >= teamSize) break;
    if (!PENS[id]) throw new HttpError(400, "Unknown pen selected");
    if (!ownedSet.has(id)) throw new HttpError(403, "You do not own one of the selected pens");
    if (!out.includes(id)) out.push(id);
  }
  for (const id of [...owned, ...STARTER_PENS]) {
    if (out.length >= teamSize) break;
    if (!out.includes(id)) out.push(id);
  }
  if (out.length < teamSize) throw new HttpError(400, "Not enough pens for this match size");
  return out;
}

export async function createConfiguredMatch(
  config: MatchConfig,
  ownerId: string | null,
  state?: MatchState,
): Promise<ServerMatch> {
  // Keep the in-memory store bounded.
  const now = Date.now();
  for (const [id, m] of store()) {
    if (now - m.updatedAt > 20 * 60_000) store().delete(id);
  }
  const id = randomUUID();
  const initial = state ?? createInitialState(config);
  const m: ServerMatch = {
    id,
    config,
    state: initial,
    status: "active",
    ownerId,
    createdAt: now,
    updatedAt: now,
    turnDeadline: now + config.turnTimeMs,
    lastTurns: new Map(),
    rematchVotes: new Set(),
    summary: null,
    elimBySeat: {},
    finalizing: null,
  };
  store().set(id, m);
  const when = new Date(now);
  await db.insert(matches).values({
    id,
    mode: config.mode,
    status: "active",
    config,
    state: initial,
    createdBy: ownerId,
    createdAt: when,
    updatedAt: when,
  });
  await db.insert(matchParticipants).values(
    config.seats.map((s) => ({
      matchId: id,
      userId: s.userId,
      seat: s.seat,
      isAi: s.kind === "ai",
      name: s.name,
      avatar: s.avatar,
      penIds: s.penIds,
    })),
  );
  return m;
}

export async function createMatch(user: UserRow, input: CreateMatchInput): Promise<ServerMatch> {
  let active = 0;
  for (const m of store().values()) if (m.status === "active" && m.ownerId === user.id) active++;
  if (active >= 4) throw new HttpError(429, "You already have several matches in progress – finish or abandon one");

  const rng = mulberry32((Math.random() * 2 ** 31) | 0);
  const seed = Math.floor(rng() * 2 ** 31);
  const seats: SeatConfig[] = [];
  let teamSize = [1, 3, 5].includes(Number(input.teamSize)) ? Number(input.teamSize) : 3;
  let deskId = DESKS[input.deskId ?? ""] ? (input.deskId as string) : "oak";
  let mode = input.mode;
  let challengeId: string | undefined;
  let challengeState: MatchState | undefined;
  let firstSeat: number;

  if (mode === "challenge") {
    const def = CHALLENGE_MAP[input.challengeId ?? ""];
    if (!def) throw new HttpError(400, "Unknown training challenge");
    challengeId = def.id;
    teamSize = def.teamSize;
    deskId = def.deskId;
    const myPens = await resolvePens(user, input.penIds, teamSize);
    if (def.allowedRarities && !myPens.every((p) => def.allowedRarities!.includes(PENS[p].rarity))) {
      throw new HttpError(400, "This challenge only allows certain rarities");
    }
    seats.push({
      seat: 0,
      kind: "human",
      userId: user.id,
      name: user.username,
      avatar: user.avatar,
      aiDifficulty: null,
      penIds: myPens,
    });
    const theirPens = def.setup
      ? def.setup.theirs.map((p, i) => p.penId ?? ["classic_red", "black_pro", "classic_blue"][i % 3])
      : aiPens(def.difficulty, teamSize, rng);
    seats.push({
      seat: 1,
      kind: "ai",
      userId: null,
      name: def.setup ? "Training Dummy" : `Training Rival (${def.difficulty})`,
      avatar: "preset:dummy",
      aiDifficulty: def.difficulty,
      penIds: theirPens,
    });
    if (def.setup) challengeState = createChallengeState(def, [myPens[0]], theirPens, 0);
    firstSeat = 0;
  } else if (mode === "local") {
    const extra = (input.localPlayers ?? []).slice(0, 3);
    if (extra.length < 1) throw new HttpError(400, "Local multiplayer needs at least two players");
    const mine = await resolvePens(user, input.penIds, teamSize);
    seats.push({
      seat: 0,
      kind: "human",
      userId: user.id,
      name: user.username,
      avatar: user.avatar,
      aiDifficulty: null,
      penIds: mine,
    });
    for (const p of extra) {
      const pens = await resolvePens(user, p.penIds, teamSize);
      const name = (p.name ?? "").trim().slice(0, 18) || `Player ${seats.length + 1}`;
      seats.push({ seat: seats.length, kind: "human", userId: null, name, avatar: "preset:local", aiDifficulty: null, penIds: pens });
    }
    for (const d of (input.aiOpponents ?? []).slice(0, 4 - seats.length)) {
      seats.push({
        seat: seats.length,
        kind: "ai",
        userId: null,
        name: `CPU (${d})`,
        avatar: "preset:cpu",
        aiDifficulty: d,
        penIds: aiPens(d, teamSize, rng),
      });
    }
    firstSeat = Math.floor(rng() * seats.length);
  } else {
    const difficulty: AiDifficulty = ["easy", "medium", "hard"].includes(input.difficulty ?? "")
      ? (input.difficulty as AiDifficulty)
      : "medium";
    const mine = await resolvePens(user, input.penIds, teamSize);
    seats.push({
      seat: 0,
      kind: "human",
      userId: user.id,
      name: user.username,
      avatar: user.avatar,
      aiDifficulty: null,
      penIds: mine,
    });
    seats.push({
      seat: 1,
      kind: "ai",
      userId: null,
      name: mode === "practice" ? `Practice Rival (${difficulty})` : `CPU (${difficulty})`,
      avatar: "preset:cpu",
      aiDifficulty: difficulty,
      penIds: aiPens(difficulty, teamSize, rng),
    });
    firstSeat = mode === "practice" ? 0 : Math.floor(rng() * 2);
  }

  const config: MatchConfig = {
    mode,
    teamSize,
    deskId,
    seats,
    seed,
    firstSeat,
    turnTimeMs: TURN_TIME[mode],
    ...(input.stakes !== undefined ? { stakes: input.stakes } : {}),
    ...(input.mirror !== undefined ? { mirror: input.mirror } : {}),
    ...(challengeId ? { challengeId } : {}),
  };
  return createConfiguredMatch(config, user.id, challengeState);
}

export async function getMatch(id: string): Promise<ServerMatch | null> {
  if (!UUID_RE.test(id)) return null;
  const cached = store().get(id);
  if (cached) return cached;
  const [row] = await db.select().from(matches).where(eq(matches.id, id)).limit(1);
  if (!row) return null;
  const m: ServerMatch = {
    id: row.id,
    config: row.config,
    state: row.state,
    status: row.status as MatchStatus,
    ownerId: row.createdBy,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    turnDeadline: row.updatedAt.getTime() + row.config.turnTimeMs,
    lastTurns: new Map(),
    rematchVotes: new Set(),
    summary: row.summary ?? null,
    elimBySeat: {},
    finalizing: null,
  };
  if (m.status === "active" && Date.now() - m.updatedAt > 15 * 60_000) {
    // Stale matches are abandoned so players are never stuck.
    m.status = "abandoned";
    await db.update(matches).set({ status: "abandoned", updatedAt: new Date() }).where(eq(matches.id, m.id));
  }
  store().set(id, m);
  return m;
}

async function requireActive(id: string): Promise<ServerMatch> {
  const m = await getMatch(id);
  if (!m) throw new HttpError(404, "Match not found");
  if (m.status === "finished") throw new HttpError(409, "This match is over");
  if (m.status === "abandoned") throw new HttpError(410, "This match was abandoned");
  return m;
}

export function controlledSeats(m: ServerMatch, userId: string): number[] {
  return m.config.seats
    .filter((s) => s.kind === "human" && (s.userId === userId || (m.config.mode === "local" && m.ownerId === userId)))
    .map((s) => s.seat);
}

function canControl(m: ServerMatch, userId: string, seat: SeatConfig | undefined): boolean {
  if (!seat || seat.kind !== "human") return false;
  return seat.userId === userId || (m.config.mode === "local" && m.ownerId === userId);
}

export async function getMatchView(id: string, userId: string): Promise<MatchView> {
  const m = await getMatch(id);
  if (!m) throw new HttpError(404, "Match not found");
  const mySeats = controlledSeats(m, userId);
  if (!mySeats.length) throw new HttpError(403, "You are not a player in this match");
  if (m.finalizing) await m.finalizing.catch(() => undefined);
  return {
    id: m.id,
    config: m.config,
    state: m.state,
    status: m.status,
    serverTime: Date.now(),
    turnDeadline: m.turnDeadline,
    mySeats,
    rematchVotes: [...m.rematchVotes],
    summary: m.summary,
    lastTurn: m.lastTurns.get(m.state.turnNumber - 1) ?? null,
    players: m.config.seats.map((s) => {
      const p = s.userId ? presenceOf(s.userId) : null;
      return { seat: s.seat, userId: s.userId, online: p ? p.online && p.matchId === m.id : false };
    }),
  };
}

function resolveFlick(m: ServerMatch, seat: number, flick: Flick): TurnResult {
  const desk = DESKS[m.config.deskId] ?? DESKS.oak;
  const before = m.state;
  const sim = simulateTurn(before, flick, desk, PENS);
  const after = applySimToState(before, sim);
  let newlyOut = 0;
  for (let i = 0; i < after.pens.length; i++) {
    if (before.pens[i].alive && !after.pens[i].alive) newlyOut++;
  }
  m.elimBySeat[seat] = (m.elimBySeat[seat] ?? 0) + newlyOut;
  const result: TurnResult = {
    turnNumber: before.turnNumber,
    seat,
    flick,
    ticks: sim.ticks,
    stride: FRAME_STRIDE,
    frames: encodeFrames(sim.tracks, sim.ticks, FRAME_STRIDE),
    events: sim.events,
    pens: after.pens,
    turn: after.turn,
    winner: after.winner,
    matchOver: isMatchOver(after),
  };
  if (!result.matchOver && m.config.mode === "challenge" && m.config.challengeId) {
    const def = CHALLENGE_MAP[m.config.challengeId];
    if (def?.turnLimit && after.turnNumber > def.turnLimit) {
      // Out of flicks: the challenge is lost.
      result.matchOver = true;
      result.winner = seat === 0 ? 1 : 0;
      after.winner = result.winner;
      after.turn = seat;
    }
  }
  m.state = after;
  m.lastTurns.set(result.turnNumber, result);
  for (const key of m.lastTurns.keys()) {
    if (key < result.turnNumber - 2) m.lastTurns.delete(key);
  }
  m.turnDeadline = Date.now() + m.config.turnTimeMs;
  m.updatedAt = Date.now();
  if (result.matchOver) m.status = "finished";
  return result;
}

async function commitTurn(m: ServerMatch, result: TurnResult): Promise<void> {
  const now = new Date();
  await db
    .update(matches)
    .set({
      state: m.state,
      status: m.status,
      updatedAt: now,
      ...(m.status === "finished" ? { finishedAt: now, winnerSeat: m.state.winner } : {}),
    })
    .where(eq(matches.id, m.id));
  publish(`match:${m.id}`, "turn", { turn: result, status: m.status });
  if (m.status === "finished") await finalize(m);
}

export async function applyFlick(matchId: string, user: UserRow, turnNumber: number, flick: Flick): Promise<TurnResult> {
  const m = await requireActive(matchId);
  const cached = m.lastTurns.get(turnNumber);
  if (cached) return cached; // Idempotent retry of an already resolved turn.
  if (turnNumber !== m.state.turnNumber) {
    logSecurity("turn_mismatch", { matchId, userId: user.id, turnNumber, expected: m.state.turnNumber });
    throw new HttpError(409, "It is not your turn");
  }
  const seat = m.config.seats.find((s) => s.seat === m.state.turn);
  if (!canControl(m, user.id, seat)) {
    logSecurity("unauthorized_flick", { matchId, userId: user.id, seat: seat?.seat });
    throw new HttpError(403, "It is not your turn");
  }
  const error = validateFlick(m.state, seat!.seat, flick);
  if (error) {
    logSecurity("invalid_flick", { matchId, userId: user.id, error });
    throw new HttpError(400, error);
  }
  const result = resolveFlick(m, seat!.seat, flick);
  await commitTurn(m, result);
  return result;
}

export async function aiTurn(matchId: string, user: UserRow): Promise<TurnResult> {
  const m = await requireActive(matchId);
  const seat = m.config.seats.find((s) => s.seat === m.state.turn);
  if (!seat || seat.kind !== "ai") throw new HttpError(409, "It is not the AI's turn");
  if (m.ownerId !== user.id) throw new HttpError(403, "Not your match");
  const desk = DESKS[m.config.deskId] ?? DESKS.oak;
  const flick = chooseAiFlick(m.state, seat.seat, seat.aiDifficulty ?? "medium", desk, PENS, Math.random);
  if (!flick) throw new HttpError(409, "The AI has no pens left");
  const result = resolveFlick(m, seat.seat, flick);
  await commitTurn(m, result);
  return result;
}

export async function passTurn(matchId: string, user: UserRow): Promise<void> {
  const m = await requireActive(matchId);
  const seat = m.config.seats.find((s) => s.seat === m.state.turn);
  if (canControl(m, user.id, seat)) {
    const voluntary = ["local", "practice", "single", "challenge"].includes(m.config.mode);
    if (!voluntary && m.config.turnTimeMs > 0 && Date.now() < m.turnDeadline) {
      throw new HttpError(409, "You still have time on the clock");
    }
  } else {
    const participant = m.config.seats.some((s) => s.userId === user.id);
    if (!participant) throw new HttpError(403, "Not your match");
    if (m.config.turnTimeMs <= 0 || Date.now() < m.turnDeadline + 2000) {
      throw new HttpError(409, "The turn timer has not expired");
    }
  }
  m.state = advanceTurn(m.state);
  m.turnDeadline = Date.now() + m.config.turnTimeMs;
  m.updatedAt = Date.now();
  await db.update(matches).set({ state: m.state, updatedAt: new Date() }).where(eq(matches.id, m.id));
  publish(`match:${m.id}`, "sync", { state: m.state });
}

function endMatch(m: ServerMatch, winner: number | null): void {
  m.state = { ...m.state, winner, turn: m.state.turn };
  m.status = "finished";
  m.updatedAt = Date.now();
}

/** Give up: the forfeiting seat loses all pens. */
export async function forfeit(matchId: string, user: UserRow): Promise<void> {
  const m = await requireActive(matchId);
  const mine = controlledSeats(m, user.id);
  if (!mine.length) throw new HttpError(403, "Not your match");
  const target = mine[mine.length - 1];
  m.state = {
    ...m.state,
    pens: m.state.pens.map((p) => (p.seat === target ? { ...p, alive: false } : p)),
  };
  const alive = aliveSeats(m.state);
  const now = new Date();
  if (alive.length <= 1) {
    endMatch(m, alive.length === 1 ? alive[0] : null);
    await db
      .update(matches)
      .set({ state: m.state, status: "finished", winnerSeat: m.state.winner, finishedAt: now, updatedAt: now })
      .where(eq(matches.id, m.id));
    publish(`match:${m.id}`, "sync", { state: m.state, status: "finished" });
    await finalize(m);
  } else {
    m.updatedAt = Date.now();
    await db.update(matches).set({ state: m.state, updatedAt: now }).where(eq(matches.id, m.id));
    publish(`match:${m.id}`, "sync", { state: m.state });
  }
}

/** Claim a win because the opponent disconnected and the clock ran out. */
export async function claimTimeout(matchId: string, user: UserRow): Promise<void> {
  const m = await requireActive(matchId);
  if (m.config.mode !== "online" && m.config.mode !== "ranked") throw new HttpError(409, "Not an online match");
  const me = m.config.seats.find((s) => s.userId === user.id);
  const opp = m.config.seats.find((s) => s.userId && s.userId !== user.id);
  if (!me || !opp || !opp.userId) throw new HttpError(403, "Not your match");
  const p = presenceOf(opp.userId);
  if (p.online && p.matchId === m.id) throw new HttpError(409, "Your opponent is still connected");
  if (Date.now() < m.turnDeadline + 30_000) throw new HttpError(409, "Wait for the turn timer to expire first");
  m.state = { ...m.state, pens: m.state.pens.map((x) => (x.seat === opp.seat ? { ...x, alive: false } : x)) };
  endMatch(m, me.seat);
  const now = new Date();
  await db
    .update(matches)
    .set({ state: m.state, status: "finished", winnerSeat: me.seat, finishedAt: now, updatedAt: now })
    .where(eq(matches.id, m.id));
  publish(`match:${m.id}`, "sync", { state: m.state, status: "finished" });
  await finalize(m);
}

/** Leave a match without a result (offline modes only). */
export async function abandonMatch(matchId: string, user: UserRow): Promise<void> {
  const m = await requireActive(matchId);
  if (m.config.mode === "online" || m.config.mode === "ranked") {
    throw new HttpError(409, "Use forfeit in online matches");
  }
  if (m.ownerId !== user.id) throw new HttpError(403, "Not your match");
  m.status = "abandoned";
  m.updatedAt = Date.now();
  await db.update(matches).set({ status: "abandoned", updatedAt: new Date() }).where(eq(matches.id, m.id));
  publish(`match:${m.id}`, "sync", { state: m.state, status: "abandoned" });
}

export async function requestRematch(
  matchId: string,
  user: UserRow,
): Promise<{ status: "pending" | "created"; matchId: string | null; votes: number[] }> {
  const m = await getMatch(matchId);
  if (!m) throw new HttpError(404, "Match not found");
  if (m.status !== "finished") throw new HttpError(409, "The match is still in progress");
  if (m.config.mode === "championship") throw new HttpError(409, "Championship matches cannot be rematched");
  const humans = m.config.seats.filter((s) => s.kind === "human" && s.userId);
  const mine = controlledSeats(m, user.id);
  if (!mine.length) throw new HttpError(403, "Not your match");
  if (m.config.mode === "online" || m.config.mode === "ranked") {
    for (const s of mine) m.rematchVotes.add(s);
    const needed = humans.map((s) => s.seat);
    if (!needed.every((s) => m.rematchVotes.has(s))) {
      const votes = [...m.rematchVotes];
      publish(`match:${m.id}`, "rematch", { votes, matchId: null });
      return { status: "pending", matchId: null, votes };
    }
  }
  const config: MatchConfig = {
    ...m.config,
    seed: Math.floor(Math.random() * 2 ** 31),
    firstSeat: (m.config.firstSeat + 1) % m.config.seats.length,
    challengeId: m.config.challengeId,
  };
  const next = await createConfiguredMatch(config, m.ownerId);
  const votes = [...m.rematchVotes];
  publish(`match:${m.id}`, "rematch", { votes, matchId: next.id });
  return { status: "created", matchId: next.id, votes };
}

/* ----------------------------------------------------------- finalisation */

async function loadUser(id: string | null): Promise<UserRow | null> {
  if (!id) return null;
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return u ?? null;
}

export async function ensureSeason(): Promise<{ number: number }> {
  const [latest] = await db.select().from(seasons).orderBy(desc(seasons.number)).limit(1);
  const now = new Date();
  if (latest && latest.endsAt > now) return { number: latest.number };
  const number = (latest?.number ?? 0) + 1;
  const endsAt = new Date(now.getTime() + SEASON_DAYS * 86400_000);
  await db.insert(seasons).values({ number, startsAt: now, endsAt }).onConflictDoNothing();
  // Seasonal soft reset: keep half the distance from the start rating.
  await db
    .update(users)
    .set({ rating: sql`round(${START_RATING} + (${users.rating} - ${START_RATING}) * 0.5)::int`, placementLeft: 2 })
    .where(ne(users.rating, START_RATING));
  return { number };
}

async function offlineCoinsToday(userId: string): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${matchParticipants.coins}), 0)::int` })
    .from(matchParticipants)
    .innerJoin(matches, eq(matchParticipants.matchId, matches.id))
    .where(
      and(
        eq(matchParticipants.userId, userId),
        gte(matches.createdAt, start),
        inArray(matches.mode, OFFLINE_MODES),
      ),
    );
  return row?.total ?? 0;
}

/** Progress of today's challenges, derived from finished matches. */
export async function dailyProgress(userId: string, date = todayUtc()): Promise<DailyProgressView[]> {
  const defs = dailyChallengesFor(date);
  const start = new Date(`${date}T00:00:00.000Z`);
  const rows = await db
    .select({ p: matchParticipants, m: matches })
    .from(matchParticipants)
    .innerJoin(matches, eq(matchParticipants.matchId, matches.id))
    .where(and(eq(matchParticipants.userId, userId), gte(matches.createdAt, start), eq(matches.status, "finished")));
  const metrics: Record<string, number> = {
    matches: 0,
    wins: 0,
    eliminations: 0,
    perfect: 0,
    hard_ai: 0,
    online: 0,
    common_wins: 0,
    quick_wins: 0,
  };
  for (const { p, m } of rows) {
    if (m.mode === "practice") continue;
    metrics.matches++;
    metrics.eliminations += p.eliminations;
    if (m.mode === "online" || m.mode === "ranked") metrics.online++;
    if (p.result !== "win") continue;
    metrics.wins++;
    if (p.pensLost === 0) metrics.perfect++;
    const opp = m.config.seats.find((s) => s.seat !== p.seat);
    if (opp?.aiDifficulty === "hard" && (m.mode === "single" || m.mode === "championship")) metrics.hard_ai++;
    if (p.penIds.length > 0 && p.penIds.every((id) => PENS[id]?.rarity === "common")) metrics.common_wins++;
    if (m.finishedAt && m.finishedAt.getTime() - m.createdAt.getTime() < 120_000) metrics.quick_wins++;
  }
  const claims = await db
    .select({ id: dailyClaims.challengeId })
    .from(dailyClaims)
    .where(and(eq(dailyClaims.userId, userId), eq(dailyClaims.date, date)));
  const claimed = new Set(claims.map((c) => c.id));
  return defs.map((d) => {
    const progress = Math.min(d.target, metrics[d.metric] ?? 0);
    return { ...d, progress, claimed: claimed.has(d.id), complete: progress >= d.target };
  });
}

/** Unlock every achievement the player now qualifies for. Idempotent. */
export async function grantAchievements(userId: string): Promise<string[]> {
  const u = await loadUser(userId);
  if (!u) return [];
  const have = new Set(
    (await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId))).map(
      (r) => r.id,
    ),
  );
  const [friendRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)),
      ),
    );
  const [legendRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(userPens)
    .where(and(eq(userPens.userId, userId), inArray(userPens.penId, LEGENDARY_IDS)));
  const stats: AchievementStats = {
    wins: u.wins,
    losses: u.losses,
    matches: u.matches,
    eliminations: u.eliminations,
    perfectWins: u.perfectWins,
    hardAiWins: u.hardAiWins,
    rankedWins: u.rankedWins,
    bestStreak: u.bestStreak,
    championships: u.championships,
    challengesDone: u.challengesDone,
    dailyClaims: u.dailyClaims,
    level: levelForXp(u.xp),
    coinsEarned: u.coinsEarned,
    friends: friendRow?.n ?? 0,
    legendaryPens: legendRow?.n ?? 0,
  };
  const unlocked: string[] = [];
  let coins = 0;
  let xp = 0;
  for (const a of ACHIEVEMENTS) {
    if (have.has(a.id) || !achievementEarned(a.id, stats)) continue;
    const inserted = await db
      .insert(userAchievements)
      .values({ userId, achievementId: a.id })
      .onConflictDoNothing()
      .returning();
    if (inserted.length) {
      unlocked.push(a.id);
      coins += a.coins;
      xp += a.xp;
    }
  }
  if (unlocked.length) {
    await db
      .update(users)
      .set({ coins: u.coins + coins, coinsEarned: u.coinsEarned + coins, xp: u.xp + xp })
      .where(eq(users.id, userId));
    publish(`user:${userId}`, "achievement", { ids: unlocked, coins, xp });
  }
  return unlocked;
}

function basicSummary(m: ServerMatch): MatchSummary {
  const winner = m.state.winner;
  return {
    matchId: m.id,
    mode: m.config.mode,
    winnerSeat: winner,
    seats: m.config.seats.map((s) => ({
      seat: s.seat,
      name: s.name,
      userId: s.userId,
      kind: s.kind,
      avatar: s.avatar,
      penIds: s.penIds,
      result: winner === null ? "draw" : winner === s.seat ? "win" : "loss",
      eliminations: m.elimBySeat[s.seat] ?? 0,
      pensLost: s.penIds.length - pensLeft(m.state, s.seat),
      pensLeft: pensLeft(m.state, s.seat),
      ratingBefore: null,
      ratingAfter: null,
      ratingDelta: null,
    })),
    rewards: [],
    durationMs: m.updatedAt - m.createdAt,
    turns: m.state.turnNumber - 1,
    finishedAt: new Date(m.updatedAt).toISOString(),
  };
}

export async function finalize(m: ServerMatch): Promise<MatchSummary> {
  if (m.summary) return m.summary;
  if (!m.finalizing) {
    m.finalizing = doFinalize(m).catch((err) => {
      console.error("[match] finalize failed", m.id, err);
      m.summary = basicSummary(m);
      return m.summary;
    });
  }
  try {
    return await m.finalizing;
  } finally {
    m.finalizing = null;
  }
}

async function progressChampionship(
  m: ServerMatch,
  won: boolean,
  seasonNumber: number,
): Promise<MatchSummary["championship"] | undefined> {
  const id = m.config.championshipId;
  if (!id) return undefined;
  const [c] = await db.select().from(championships).where(eq(championships.id, id)).limit(1);
  if (!c || c.status !== "active") return undefined;
  const bracket = structuredClone(c.bracket);
  const idx = m.config.round ?? 0;
  const round = bracket.rounds[idx];
  if (!round) return undefined;
  round.matchId = m.id;
  round.status = won ? "won" : "lost";
  let champion = false;
  if (won && idx < bracket.rounds.length - 1) {
    bracket.current = idx + 1;
    bracket.rounds[idx + 1].status = "active";
  } else {
    bracket.current = idx;
    champion = won;
  }
  const status = champion ? "won" : won ? "active" : "lost";
  await db
    .update(championships)
    .set({ status, round: bracket.current, bracket, updatedAt: new Date() })
    .where(eq(championships.id, c.id));
  if (champion) {
    await db.update(users).set({ championships: sql`${users.championships} + 1` }).where(eq(users.id, c.userId));
    await db
      .insert(trophies)
      .values({ userId: c.userId, name: CHAMPIONSHIP_TROPHY.name, kind: CHAMPIONSHIP_TROPHY.kind, season: seasonNumber });
    publish(`user:${c.userId}`, "trophy", { name: CHAMPIONSHIP_TROPHY.name });
  }
  return { id: c.id, round: idx, won, champion, coins: round.coins, xp: round.xp };
}

async function doFinalize(m: ServerMatch): Promise<MatchSummary> {
  const cfg = m.config;
  const winner = m.state.winner;
  const seatResults: SeatResult[] = cfg.seats.map((s) => {
    const left = pensLeft(m.state, s.seat);
    return {
      seat: s.seat,
      name: s.name,
      userId: s.userId,
      kind: s.kind,
      avatar: s.avatar,
      penIds: s.penIds,
      result: winner === null ? "draw" : winner === s.seat ? "win" : "loss",
      eliminations: m.elimBySeat[s.seat] ?? 0,
      pensLost: s.penIds.length - left,
      pensLeft: left,
      ratingBefore: null,
      ratingAfter: null,
      ratingDelta: null,
    };
  });
  const rewards: PlayerReward[] = [];
  let challengeInfo: MatchSummary["challenge"];
  let championshipInfo: MatchSummary["championship"];

  // Ranked ratings are computed from the players' current ratings.
  const ratingMap = new Map<string, { before: number; after: number; delta: number }>();
  let seasonNumber = 1;
  if (cfg.mode === "ranked" && cfg.seats.length === 2) {
    const season = await ensureSeason();
    seasonNumber = season.number;
    const [a, b] = cfg.seats;
    const [ua, ub] = await Promise.all([loadUser(a.userId), loadUser(b.userId)]);
    if (ua && ub) {
      const aWon = winner === a.seat;
      const da = ratingDelta(ua.rating, ub.rating, aWon, ua.placementLeft > 0);
      const db = ratingDelta(ub.rating, ua.rating, winner !== null && !aWon, ub.placementLeft > 0);
      ratingMap.set(ua.id, { before: ua.rating, after: ua.rating + da, delta: da });
      ratingMap.set(ub.id, { before: ub.rating, after: ub.rating + db, delta: db });
    }
  }

  if (cfg.mode === "championship") {
    const human = cfg.seats.find((s) => s.kind === "human");
    championshipInfo = await progressChampionship(m, winner !== null && winner === human?.seat, seasonNumber);
  }

  for (const s of cfg.seats) {
    if (s.kind !== "human" || !s.userId) continue;
    const u = await loadUser(s.userId);
    const sr = seatResults.find((x) => x.seat === s.seat)!;
    const rating = ratingMap.get(s.userId);
    if (rating) {
      sr.ratingBefore = rating.before;
      sr.ratingAfter = rating.after;
      sr.ratingDelta = rating.delta;
    }
    if (!u) continue;
    const won = winner === s.seat;
    const lostMatch = winner !== null && !won;
    const elim = sr.eliminations;
    const perfect = won && sr.pensLost === 0;
    const opp = cfg.seats.find((x) => x.seat !== s.seat);
    const difficulty = opp?.aiDifficulty ?? null;
    const practice = cfg.mode === "practice";
    let { xp, coins } = computeMatchReward({ mode: cfg.mode, won, eliminations: elim, difficulty });
    let capped = false;
    let challengeDone = false;

    if (!practice) {
      if (isOffline(cfg.mode)) {
        const earned = await offlineCoinsToday(u.id);
        if (earned + coins > OFFLINE_DAILY_COIN_CAP) {
          coins = Math.max(0, OFFLINE_DAILY_COIN_CAP - earned);
          capped = true;
        }
      }
      if (cfg.mode === "championship" && won) {
        const rd = CHAMPIONSHIP_ROUNDS[cfg.round ?? 0];
        if (rd) {
          coins += rd.coins;
          xp += rd.xp;
        }
      }
      if (cfg.mode === "challenge" && cfg.challengeId) {
        const def = CHALLENGE_MAP[cfg.challengeId];
        if (def) {
          const rarityOk =
            !def.allowedRarities || s.penIds.every((p) => def.allowedRarities!.includes(PENS[p]?.rarity));
          const completed = won && (!def.perfect || perfect) && rarityOk;
          let firstTime = false;
          if (completed) {
            const inserted = await db
              .insert(userChallenges)
              .values({ userId: u.id, challengeId: def.id })
              .onConflictDoNothing()
              .returning();
            firstTime = inserted.length > 0;
            if (firstTime) {
              coins += def.reward.coins;
              xp += def.reward.xp;
              challengeDone = true;
            }
          }
          challengeInfo = {
            id: def.id,
            name: def.name,
            completed,
            firstTime,
            coins: firstTime ? def.reward.coins : 0,
            xp: firstTime ? def.reward.xp : 0,
          };
        }
      }
    }

    const levelBefore = levelForXp(u.xp);
    const newXp = u.xp + xp;
    const levelAfter = levelForXp(newXp);
    for (let l = levelBefore + 1; l <= levelAfter; l++) coins += levelUpCoins(l);

    await db
      .update(users)
      .set({
        xp: newXp,
        coins: u.coins + coins,
        coinsEarned: u.coinsEarned + coins,
        ...(practice
          ? {}
          : {
              wins: u.wins + (won ? 1 : 0),
              losses: u.losses + (lostMatch ? 1 : 0),
              matches: u.matches + 1,
              eliminations: u.eliminations + elim,
              perfectWins: u.perfectWins + (perfect ? 1 : 0),
              streak: won ? u.streak + 1 : lostMatch ? 0 : u.streak,
              bestStreak: Math.max(u.bestStreak, won ? u.streak + 1 : 0),
              hardAiWins: u.hardAiWins + (won && cfg.mode === "single" && difficulty === "hard" ? 1 : 0),
              rankedWins: u.rankedWins + (won && cfg.mode === "ranked" ? 1 : 0),
              challengesDone: u.challengesDone + (challengeDone ? 1 : 0),
            }),
        ...(rating ? { rating: rating.after, placementLeft: Math.max(0, u.placementLeft - 1) } : {}),
      })
      .where(eq(users.id, u.id));

    await db
      .update(matchParticipants)
      .set({
        result: sr.result,
        eliminations: elim,
        pensLost: sr.pensLost,
        ratingBefore: rating?.before ?? null,
        ratingAfter: rating?.after ?? null,
        ratingDelta: rating?.delta ?? null,
        xp,
        coins,
      })
      .where(and(eq(matchParticipants.matchId, m.id), eq(matchParticipants.seat, s.seat)));

    if (rating) {
      await db.insert(ratingHistory).values({ userId: u.id, matchId: m.id, rating: rating.after, delta: rating.delta });
    }

    if (practice) {
      rewards.push({
        userId: u.id,
        xp: 0,
        coins: 0,
        levelBefore,
        levelAfter: levelBefore,
        achievements: [],
        dailyCompleted: [],
        capped: false,
      });
      continue;
    }

    const unlocked = await grantAchievements(u.id);
    const daily = (await dailyProgress(u.id)).filter((d) => d.complete && !d.claimed).map((d) => d.id);
    rewards.push({ userId: u.id, xp, coins, levelBefore, levelAfter, achievements: unlocked, dailyCompleted: daily, capped });
  }

  // Pen stakes: winner takes a transferable pen from each loser.
  if (cfg.stakes && winner !== null) {
    const winnerSeat = cfg.seats.find((s) => s.seat === winner);
    const winnerUserId = winnerSeat?.userId ?? null;
    if (winnerUserId) {
      for (const s of cfg.seats) {
        if (s.kind !== "human" || !s.userId || s.seat === winner) continue;
        const loserPens = await db
          .select({ penId: userPens.penId })
          .from(userPens)
          .where(eq(userPens.userId, s.userId));
        const transferable = loserPens
          .map((p) => p.penId)
          .filter((id) => !STARTER_PENS.includes(id) && PENS[id]);
        if (transferable.length > 0) {
          const taken = transferable[Math.floor(Math.random() * transferable.length)];
          await db.delete(userPens).where(and(eq(userPens.userId, s.userId), eq(userPens.penId, taken)));
          const alreadyOwned = await db
            .select({ id: userPens.id })
            .from(userPens)
            .where(and(eq(userPens.userId, winnerUserId), eq(userPens.penId, taken)))
            .limit(1);
          if (!alreadyOwned.length) {
            await db.insert(userPens).values({ userId: winnerUserId, penId: taken, source: "won" });
          }
        }
      }
    }
  }

  const now = new Date();
  const summary: MatchSummary = {
    matchId: m.id,
    mode: cfg.mode,
    winnerSeat: winner,
    seats: seatResults,
    rewards,
    durationMs: m.updatedAt - m.createdAt,
    turns: m.state.turnNumber - 1,
    finishedAt: now.toISOString(),
    ...(challengeInfo ? { challenge: challengeInfo } : {}),
    ...(championshipInfo ? { championship: championshipInfo } : {}),
  };
  m.summary = summary;
  await db
    .update(matches)
    .set({ status: "finished", state: m.state, summary, winnerSeat: winner, finishedAt: now, updatedAt: now })
    .where(eq(matches.id, m.id));
  for (const r of rewards) {
    publish(`user:${r.userId}`, "match:finished", { matchId: m.id, won: seatResults.some((s) => s.userId === r.userId && s.result === "win") });
  }
  return summary;
}

export async function listHistory(userId: string, limit = 20): Promise<MatchHistoryItem[]> {
  const rows = await db
    .select({ p: matchParticipants, m: matches })
    .from(matchParticipants)
    .innerJoin(matches, eq(matchParticipants.matchId, matches.id))
    .where(and(eq(matchParticipants.userId, userId), eq(matches.status, "finished")))
    .orderBy(desc(matches.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.m.id);
  const others = await db.select().from(matchParticipants).where(inArray(matchParticipants.matchId, ids));
  return rows.map(({ p, m }) => ({
    id: m.id,
    mode: m.mode as MatchMode,
    createdAt: m.createdAt.toISOString(),
    result: (p.result ?? "draw") as "win" | "loss" | "draw",
    opponents: others.filter((o) => o.matchId === m.id && o.seat !== p.seat).map((o) => o.name),
    myPenIds: p.penIds,
    eliminations: p.eliminations,
    ratingDelta: p.ratingDelta,
    xp: p.xp,
    coins: p.coins,
  }));
}

export function findActiveOnlineMatch(userId: string): ServerMatch | null {
  for (const m of store().values()) {
    if (m.status !== "active") continue;
    if (m.config.mode !== "online" && m.config.mode !== "ranked") continue;
    if (m.config.seats.some((s) => s.userId === userId)) return m;
  }
  return null;
}
