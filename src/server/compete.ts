import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  championships,
  dailyClaims,
  ratingHistory,
  userAchievements,
  userChallenges,
  userPens,
  users,
  type UserRow,
} from "@/db/schema";
import { PENS } from "@/shared/pens";
import {
  ACHIEVEMENTS,
  CHALLENGES,
  CHAMPIONSHIP_ROUNDS,
  DAILY_BONUS,
  dailyChallengesFor,
  levelForXp,
  tierForRating,
  todayUtc,
} from "@/shared/progression";
import type {
  ChampionshipRoundState,
  ChampionshipView,
  LeaderboardEntry,
  LeaderboardView,
  MatchConfig,
  PenOwnershipView,
  PenRequirement,
  SeatConfig,
} from "@/shared/types";
import { HttpError, ownedPenIds } from "./auth";
import { aiPens, createConfiguredMatch, dailyProgress, getMatch, grantAchievements, resolvePens } from "./matches";
import { friendIdsOf } from "./social";

/* ------------------------------------------------------------ pen shop */

function requirementMet(req: PenRequirement, u: UserRow, achievements: Set<string>): boolean {
  switch (req.type) {
    case "starter":
      return true;
    case "level":
      return levelForXp(u.xp) >= Number(req.value);
    case "wins":
      return u.wins >= Number(req.value);
    case "championship":
      return u.championships >= Number(req.value);
    case "achievement":
      return achievements.has(String(req.value));
    default:
      return false;
  }
}

export async function penCatalog(userId: string): Promise<PenOwnershipView[]> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new HttpError(404, "User not found");
  const [owned, ach] = await Promise.all([
    ownedPenIds(userId),
    db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId)),
  ]);
  const ownedSet = new Set(owned);
  const achSet = new Set(ach.map((a) => a.id));
  return Object.values(PENS).map((pen) => {
    const has = ownedSet.has(pen.id);
    const met = requirementMet(pen.requirement, u, achSet);
    return {
      ...pen,
      owned: has,
      equipped: u.equippedPen === pen.id,
      inLoadout: u.loadout.includes(pen.id),
      locked: !has && !met,
      lockReason: !has && !met ? pen.requirement.label : null,
      canBuy: !has && met && pen.price > 0,
    };
  });
}

export async function buyPen(user: UserRow, penId: string): Promise<{ coins: number }> {
  const pen = PENS[penId];
  if (!pen) throw new HttpError(404, "Pen not found");
  if (pen.price <= 0) throw new HttpError(400, "This pen cannot be purchased – it has to be earned");
  const [fresh] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
  if (!fresh) throw new HttpError(404, "User not found");
  const ach = await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, user.id));
  if (!requirementMet(pen.requirement, fresh, new Set(ach.map((a) => a.id)))) {
    throw new HttpError(403, `Locked: ${pen.requirement.label}`);
  }
  const coins = await db.transaction(async (tx) => {
    // Row lock so two concurrent purchases can never double-spend coins.
    await tx.execute(sql`select id from users where id = ${user.id} for update`);
    const [u] = await tx.select().from(users).where(eq(users.id, user.id)).limit(1);
    if (!u || u.coins < pen.price) throw new HttpError(400, "Not enough coins");
    const inserted = await tx
      .insert(userPens)
      .values({ userId: user.id, penId, source: "shop" })
      .onConflictDoNothing()
      .returning();
    if (!inserted.length) throw new HttpError(409, "You already own this pen");
    await tx.update(users).set({ coins: u.coins - pen.price }).where(eq(users.id, user.id));
    return u.coins - pen.price;
  });
  await grantAchievements(user.id);
  return { coins };
}

export async function equipPen(user: UserRow, penId: string): Promise<void> {
  if (!PENS[penId]) throw new HttpError(404, "Pen not found");
  const owned = new Set(await ownedPenIds(user.id));
  if (!owned.has(penId)) throw new HttpError(403, "You do not own this pen");
  await db.update(users).set({ equippedPen: penId }).where(eq(users.id, user.id));
}

export async function setLoadout(user: UserRow, penIds: string[]): Promise<string[]> {
  const unique = [...new Set(penIds)];
  if (unique.length < 1 || unique.length > 5) throw new HttpError(400, "A loadout holds 1 to 5 pens");
  const owned = new Set(await ownedPenIds(user.id));
  for (const id of unique) {
    if (!PENS[id]) throw new HttpError(400, "Unknown pen");
    if (!owned.has(id)) throw new HttpError(403, "You do not own one of these pens");
  }
  await db.update(users).set({ loadout: unique }).where(eq(users.id, user.id));
  return unique;
}

/* ------------------------------------------------------------ progression */

export interface ProgressionView {
  daily: Awaited<ReturnType<typeof dailyProgress>>;
  bonusClaimed: boolean;
  achievements: (typeof ACHIEVEMENTS)[number][];
  unlocked: string[];
  challenges: (typeof CHALLENGES)[number][];
  challengesDone: string[];
}

export async function progressionView(userId: string): Promise<ProgressionView> {
  const [daily, ach, ch] = await Promise.all([
    dailyProgress(userId),
    db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId)),
    db.select({ id: userChallenges.challengeId }).from(userChallenges).where(eq(userChallenges.userId, userId)),
  ]);
  const bonusClaimed = daily.length > 0 && daily.every((d) => d.claimed);
  return {
    daily,
    bonusClaimed,
    achievements: ACHIEVEMENTS,
    unlocked: ach.map((a) => a.id),
    challenges: CHALLENGES,
    challengesDone: ch.map((c) => c.id),
  };
}

export async function claimDaily(
  user: UserRow,
  challengeId: string,
): Promise<{ coins: number; xp: number; bonus: boolean; achievements: string[] }> {
  const date = todayUtc();
  const def = dailyChallengesFor(date).find((d) => d.id === challengeId);
  if (!def) throw new HttpError(400, "That challenge is no longer available");
  const progress = await dailyProgress(user.id, date);
  const entry = progress.find((d) => d.id === challengeId)!;
  if (entry.claimed) throw new HttpError(409, "Already claimed");
  if (!entry.complete) throw new HttpError(400, "Challenge not complete yet");
  const inserted = await db
    .insert(dailyClaims)
    .values({ userId: user.id, date, challengeId })
    .onConflictDoNothing()
    .returning();
  if (!inserted.length) throw new HttpError(409, "Already claimed");
  let coins = def.coins;
  let xp = def.xp;
  let bonus = false;
  if ((await dailyProgress(user.id, date)).every((d) => d.claimed)) {
    const bonusInsert = await db
      .insert(dailyClaims)
      .values({ userId: user.id, date, challengeId: `bonus:${date}` })
      .onConflictDoNothing()
      .returning();
    if (bonusInsert.length) {
      coins += DAILY_BONUS.coins;
      xp += DAILY_BONUS.xp;
      bonus = true;
    }
  }
  await db
    .update(users)
    .set({
      coins: sql`${users.coins} + ${coins}`,
      coinsEarned: sql`${users.coinsEarned} + ${coins}`,
      xp: sql`${users.xp} + ${xp}`,
      dailyClaims: sql`${users.dailyClaims} + 1`,
    })
    .where(eq(users.id, user.id));
  const achievements = await grantAchievements(user.id);
  return { coins, xp, bonus, achievements };
}

/* ----------------------------------------------------------- leaderboards */

function entry(rank: number, u: UserRow, gained: number, games: number): LeaderboardEntry {
  return {
    rank,
    userId: u.id,
    username: u.username,
    avatar: u.avatar,
    level: levelForXp(u.xp),
    rating: u.rating,
    tier: tierForRating(u.rating, u.placementLeft),
    wins: u.wins,
    losses: u.losses,
    gained,
    games,
    placementLeft: u.placementLeft,
  };
}

export async function leaderboard(scope: LeaderboardView["scope"], me: UserRow): Promise<LeaderboardView> {
  const entries: LeaderboardEntry[] = [];
  let mine: LeaderboardEntry | null = null;

  if (scope === "friends") {
    const ids = [me.id, ...(await friendIdsOf(me.id))];
    const rows = await db.select().from(users).where(inArray(users.id, ids)).orderBy(desc(users.rating), desc(users.wins));
    rows.forEach((u, i) => entries.push(entry(i + 1, u, 0, u.matches)));
    mine = entries.find((e) => e.userId === me.id) ?? null;
  } else if (scope === "global") {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.isGuest, false))
      .orderBy(desc(users.rating), desc(users.wins))
      .limit(50);
    rows.forEach((u, i) => entries.push(entry(i + 1, u, 0, u.matches)));
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(
        and(
          eq(users.isGuest, false),
          or(sql`${users.rating} > ${me.rating}`, and(sql`${users.rating} = ${me.rating}`, sql`${users.wins} > ${me.wins}`)),
        ),
      );
    mine = entry((r?.n ?? 0) + 1, me, 0, me.matches);
  } else {
    const cutoff = new Date(Date.now() - (scope === "weekly" ? 7 : 30) * 86400_000);
    const agg = await db
      .select({
        userId: ratingHistory.userId,
        gained: sql<number>`sum(${ratingHistory.delta})::int`,
        games: sql<number>`count(*)::int`,
      })
      .from(ratingHistory)
      .where(gte(ratingHistory.createdAt, cutoff))
      .groupBy(ratingHistory.userId)
      .orderBy(desc(sql`sum(${ratingHistory.delta})`))
      .limit(50);
    const ids = agg.map((a) => a.userId);
    const us = ids.length ? await db.select().from(users).where(inArray(users.id, ids)) : [];
    const byId = new Map(us.map((u) => [u.id, u]));
    agg.forEach((a, i) => {
      const u = byId.get(a.userId);
      if (u) entries.push(entry(i + 1, u, a.gained, a.games));
    });
    const [own] = await db
      .select({ gained: sql<number>`coalesce(sum(${ratingHistory.delta}), 0)::int`, games: sql<number>`count(*)::int` })
      .from(ratingHistory)
      .where(and(eq(ratingHistory.userId, me.id), gte(ratingHistory.createdAt, cutoff)));
    const gained = own?.gained ?? 0;
    const games = own?.games ?? 0;
    const inList = entries.find((e) => e.userId === me.id);
    if (inList) {
      mine = inList;
    } else {
      const rank = await db.execute(
        sql`select count(*)::int as n from (select user_id, sum(delta)::int as gained from rating_history where created_at >= ${cutoff} group by user_id) t where t.gained > ${gained}`,
      );
      const n = Number((rank.rows[0] as { n?: number } | undefined)?.n ?? 0);
      mine = entry(n + 1, me, gained, games);
    }
  }
  return { scope, entries, me: mine };
}

/* ------------------------------------------------------------ championship */

type BracketRow = typeof championships.$inferSelect;

function freshBracket(): { rounds: ChampionshipRoundState[]; current: number } {
  return {
    rounds: CHAMPIONSHIP_ROUNDS.map((d, i) => ({ ...d, matchId: null, status: i === 0 ? "active" : "pending" })),
    current: 0,
  };
}

async function toView(c: BracketRow): Promise<ChampionshipView> {
  const rounds = c.bracket.rounds as ChampionshipRoundState[];
  let nextMatchId: string | null = null;
  const cur = rounds[c.bracket.current];
  if (c.status === "active" && cur?.matchId) {
    const m = await getMatch(cur.matchId);
    if (m && m.status === "active") nextMatchId = m.id;
  }
  return {
    id: c.id,
    status: c.status as ChampionshipView["status"],
    current: c.bracket.current,
    rounds,
    nextMatchId,
    createdAt: c.createdAt.toISOString(),
  };
}

async function createRoundMatch(user: UserRow, c: BracketRow, roundIdx: number): Promise<void> {
  const def = CHAMPIONSHIP_ROUNDS[roundIdx];
  const pens = await resolvePens(user, user.loadout, 3);
  const seats: SeatConfig[] = [
    {
      seat: 0,
      kind: "human",
      userId: user.id,
      name: user.username,
      avatar: user.avatar,
      aiDifficulty: null,
      penIds: pens,
    },
    {
      seat: 1,
      kind: "ai",
      userId: null,
      name: def.rivalName,
      avatar: def.rivalAvatar,
      aiDifficulty: def.difficulty,
      penIds: aiPens(def.difficulty, 3, Math.random),
    },
  ];
  const config: MatchConfig = {
    mode: "championship",
    teamSize: 3,
    deskId: "oak",
    seats,
    seed: Math.floor(Math.random() * 2 ** 31),
    firstSeat: Math.floor(Math.random() * 2),
    turnTimeMs: 40000,
    championshipId: c.id,
    round: roundIdx,
  };
  const m = await createConfiguredMatch(config, user.id);
  const bracket = structuredClone(c.bracket);
  bracket.rounds[roundIdx].matchId = m.id;
  await db.update(championships).set({ bracket, updatedAt: new Date() }).where(eq(championships.id, c.id));
}

async function activeChampionship(userId: string): Promise<BracketRow | null> {
  const [c] = await db
    .select()
    .from(championships)
    .where(and(eq(championships.userId, userId), eq(championships.status, "active")))
    .orderBy(desc(championships.createdAt))
    .limit(1);
  return c ?? null;
}

export async function championshipView(userId: string): Promise<ChampionshipView | null> {
  const [c] = await db
    .select()
    .from(championships)
    .where(and(eq(championships.userId, userId), inArray(championships.status, ["active", "won", "lost"])))
    .orderBy(desc(championships.createdAt))
    .limit(1);
  return c ? toView(c) : null;
}

export async function startChampionship(user: UserRow): Promise<ChampionshipView> {
  if (await activeChampionship(user.id)) throw new HttpError(409, "You already have a championship in progress");
  const bracket = freshBracket();
  const [c] = await db.insert(championships).values({ userId: user.id, status: "active", round: 0, bracket }).returning();
  await createRoundMatch(user, c, 0);
  const [fresh] = await db.select().from(championships).where(eq(championships.id, c.id)).limit(1);
  return toView(fresh);
}

export async function nextChampionshipMatch(user: UserRow): Promise<ChampionshipView> {
  const c = await activeChampionship(user.id);
  if (!c) throw new HttpError(404, "No championship in progress");
  const cur = c.bracket.rounds[c.bracket.current];
  if (!cur) throw new HttpError(409, "This championship is complete");
  if (cur.matchId) {
    const m = await getMatch(cur.matchId);
    if (m && m.status === "active") return toView(c);
    throw new HttpError(409, "This round has already been played");
  }
  await createRoundMatch(user, c, c.bracket.current);
  const [fresh] = await db.select().from(championships).where(eq(championships.id, c.id)).limit(1);
  return toView(fresh);
}

export async function abandonChampionship(user: UserRow): Promise<void> {
  const c = await activeChampionship(user.id);
  if (!c) return;
  await db.update(championships).set({ status: "abandoned", updatedAt: new Date() }).where(eq(championships.id, c.id));
}
