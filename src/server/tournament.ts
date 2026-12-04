import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { tournaments, tournamentParticipants, users, userPens, matches } from "@/db/schema";
import type { UserRow } from "@/db/schema";
import { createMatch } from "./matches";
import { HttpError } from "./auth";
import { randomUUID } from "crypto";

const TOURNAMENT_SIZES = [4, 8, 16] as const;

type BracketMatch = { matchId: string | null; seatA: string | null; seatB: string | null; winner: string | null; status: "pending" | "active" | "finished" };
type BracketRound = { round: number; matches: BracketMatch[] };
type Bracket = { rounds: BracketRound[] };

function generateBracket(size: number, participants: { userId: string; username: string; seed: number }[]) {
  const rounds: Array<{
    round: number;
    matches: Array<{
      matchId: string | null;
      seatA: string | null;
      seatB: string | null;
      winner: string | null;
      status: "pending" | "active" | "finished";
    }>;
  }> = [];

  let current = [...participants].sort((a, b) => a.seed - b.seed);
  let roundNum = 1;

  while (current.length > 1) {
    const roundMatches: Array<{
      matchId: string | null;
      seatA: string | null;
      seatB: string | null;
      winner: string | null;
      status: "pending" | "active" | "finished";
    }> = [];

    const next: typeof current = [];

    for (let i = 0; i < current.length; i += 2) {
      const a = current[i];
      const b = current[i + 1];
      roundMatches.push({
        matchId: null,
        seatA: a.userId,
        seatB: b.userId,
        winner: null,
        status: "pending",
      });
      // Winner placeholder - will be filled when match completes
      next.push(a); // placeholder
    }

    rounds.push({ round: roundNum, matches: roundMatches });
    current = next;
    roundNum++;
  }

  // Champion round
  rounds.push({ round: roundNum, matches: [] });

  return rounds;
}

export async function createTournament(host: UserRow, name: string, size: 4 | 8 | 16) {
  if (!TOURNAMENT_SIZES.includes(size)) throw new HttpError(400, "Tournament size must be 4, 8, or 16");

  const existing = await db
    .select()
    .from(tournaments)
    .where(and(eq(tournaments.hostId, host.id), eq(tournaments.status, "registration")))
    .limit(1);
  if (existing.length) throw new HttpError(409, "You already have a tournament open for registration");

  const bracket = generateBracket(size, []);

  const [tournament] = await db
    .insert(tournaments)
    .values({
      name,
      hostId: host.id,
      size,
      status: "registration",
      currentRound: 0,
      bracket: { rounds: bracket },
    })
    .returning();

  await db.insert(tournamentParticipants).values({
    tournamentId: tournament.id,
    userId: host.id,
    seed: 1,
  });

  return { tournamentId: tournament.id, bracket };
}

export async function joinTournament(user: UserRow, tournamentId: string) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tournamentId)).limit(1);
  if (!t) throw new HttpError(404, "Tournament not found");
  if (t.status !== "registration") throw new HttpError(409, "Tournament is not open for registration");

  const participants = await db.select().from(tournamentParticipants).where(eq(tournamentParticipants.tournamentId, tournamentId));
  if (participants.some((p) => p.userId === user.id)) throw new HttpError(409, "Already registered");
  if (participants.length >= t.size) throw new HttpError(409, "Tournament is full");

  const seed = participants.length + 1;

  await db.insert(tournamentParticipants).values({
    tournamentId,
    userId: user.id,
    seed,
  });

  // Regenerate bracket with participants
  const parts = participants.map((p, i) => ({ userId: p.userId, username: p.userId, seed: i + 1 }));
  parts.push({ userId: user.id, username: user.username, seed });

  const bracket = generateBracket(t.size, parts);

  await db
    .update(tournaments)
    .set({ bracket: { rounds: bracket }, updatedAt: new Date() })
    .where(eq(tournaments.id, tournamentId));

  return { tournamentId, seed };
}

export async function getTournament(tournamentId: string, userId: string) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tournamentId)).limit(1);
  if (!t) throw new HttpError(404, "Tournament not found");

  const participants = await db
    .select({ p: tournamentParticipants, u: users })
    .from(tournamentParticipants)
    .innerJoin(users, eq(tournamentParticipants.userId, users.id))
    .where(eq(tournamentParticipants.tournamentId, tournamentId))
    .orderBy(asc(tournamentParticipants.seed));

  const myParticipation = participants.find((p) => p.u.id === userId);

  return {
    tournament: {
      id: t.id,
      name: t.name,
      hostId: t.hostId,
      size: t.size,
      status: t.status,
      currentRound: t.currentRound,
      bracket: t.bracket,
      createdAt: t.createdAt,
    },
    participants: participants.map((p) => ({
      userId: p.u.id,
      username: p.u.username,
      avatar: p.u.avatar,
      seed: p.p.seed,
      eliminated: p.p.eliminated,
      placement: p.p.placement,
    })),
    isHost: t.hostId === userId,
    isRegistered: !!myParticipation,
  };
}

export async function startTournament(tournamentId: string, hostId: string) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tournamentId)).limit(1);
  if (!t) throw new HttpError(404, "Tournament not found");
  if (t.hostId !== hostId) throw new HttpError(403, "Only the host can start the tournament");
  if (t.status !== "registration") throw new HttpError(409, "Tournament already started");

  const participants = await db.select().from(tournamentParticipants).where(eq(tournamentParticipants.tournamentId, tournamentId));
  if (participants.length < 2) throw new HttpError(409, "Need at least 2 participants");

  const bracket = generateBracket(t.size, participants.map((p, i) => ({ userId: p.userId, username: p.userId, seed: p.seed })));

  // Create matches for round 1
  const round1 = bracket[0];
  for (const match of round1.matches) {
    if (match.seatA && match.seatB) {
      const [a, b] = await Promise.all([
        db.select().from(users).where(eq(users.id, match.seatA)).limit(1),
        db.select().from(users).where(eq(users.id, match.seatB)).limit(1),
      ]);
      if (a[0] && b[0]) {
        const m = await createMatch(a[0], {
          mode: "online",
          teamSize: 1,
          deskId: "oak",
          stakes: true,
          penIds: [a[0].equippedPen],
        });
        match.matchId = m.id;
        match.status = "active";
      }
    }
  }

  await db
    .update(tournaments)
    .set({ status: "active", currentRound: 1, bracket: { rounds: bracket }, updatedAt: new Date() })
    .where(eq(tournaments.id, tournamentId));

  return { tournamentId, bracket };
}

export async function submitTournamentMatchResult(tournamentId: string, matchId: string, winnerId: string, userId: string) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tournamentId)).limit(1);
  if (!t) throw new HttpError(404, "Tournament not found");

  const bracket = t.bracket as Bracket;

  // Find and update the match
  let matchFound = false;
  for (const round of bracket.rounds) {
    for (const match of round.matches) {
      if (match.matchId === matchId) {
        match.winner = winnerId;
        match.status = "finished";
        matchFound = true;
        break;
      }
    }
    if (matchFound) break;
  }

  if (!matchFound) throw new HttpError(404, "Match not found in tournament bracket");

  await db
    .update(tournaments)
    .set({ bracket, updatedAt: new Date() })
    .where(eq(tournaments.id, tournamentId));

  // Check if round is complete
  const currentRound = bracket.rounds.find((r) => r.round === t.currentRound);
  if (currentRound && currentRound.matches.every((m) => m.status === "finished")) {
    // Advance to next round
    const winners = currentRound.matches.map((m) => m.winner).filter(Boolean) as string[];
    const nextRoundNum = t.currentRound + 1;
    const nextRound = bracket.rounds.find((r) => r.round === nextRoundNum);

    if (nextRound) {
      // Fill next round with winners
      let wi = 0;
      for (const match of nextRound.matches) {
        if (wi < winners.length) {
          match.seatA = winners[wi++];
        }
        if (wi < winners.length) {
          match.seatB = winners[wi++];
        }
        match.status = "pending";
        match.winner = null;
      }

      // Create matches for next round
      for (const match of nextRound.matches) {
        if (match.seatA && match.seatB && !match.matchId) {
          const [a, b] = await Promise.all([
            db.select().from(users).where(eq(users.id, match.seatA)).limit(1),
            db.select().from(users).where(eq(users.id, match.seatB)).limit(1),
          ]);
          if (a[0] && b[0]) {
            const m = await createMatch(a[0], {
              mode: "online",
              teamSize: 1,
              deskId: "oak",
              stakes: true,
              penIds: [a[0].equippedPen],
            });
            match.matchId = m.id;
            match.status = "active";
          }
        }
      }

      await db
        .update(tournaments)
        .set({ currentRound: nextRoundNum, bracket, updatedAt: new Date() })
        .where(eq(tournaments.id, tournamentId));
    } else {
      // Tournament complete - champion is the winner of the final
      const finalRound = bracket.rounds[bracket.rounds.length - 2]; // semi-final or final depending on structure
      const champion = currentRound.matches[0]?.winner;
      if (champion) {
        await db
          .update(tournaments)
          .set({ status: "completed", updatedAt: new Date() })
          .where(eq(tournaments.id, tournamentId));

        // Award champion pen prize
        const [champUser] = await db.select().from(users).where(eq(users.id, champion)).limit(1);
        if (champUser) {
          await db.update(users).set({ championships: (champUser.championships ?? 0) + 1 }).where(eq(users.id, champion));
        }
      }
    }
  }

  return { tournamentId, bracket };
}

export async function listTournaments() {
  const rows = await db
    .select({ t: tournaments, u: users })
    .from(tournaments)
    .innerJoin(users, eq(tournaments.hostId, users.id))
    .orderBy(desc(tournaments.createdAt))
    .limit(20);

  return rows.map((r) => ({
    id: r.t.id,
    name: r.t.name,
    hostUsername: r.u.username,
    size: r.t.size,
    status: r.t.status,
    currentRound: r.t.currentRound,
    createdAt: r.t.createdAt,
  }));
}
