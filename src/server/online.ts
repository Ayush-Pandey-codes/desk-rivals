import { randomBytes } from "crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { queueEntries, roomMembers, rooms, users, type UserRow } from "@/db/schema";
import { DESK_LIST } from "@/shared/pens";
import { levelForXp } from "@/shared/progression";
import type { MatchConfig, RoomMemberView, RoomView, SeatConfig } from "@/shared/types";
import { HttpError } from "./auth";
import { createConfiguredMatch, findActiveOnlineMatch, resolvePens, type ServerMatch } from "./matches";
import { presenceOf, publish } from "./realtime";

/* ---------------------------------------------------------- private rooms */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode(): string {
  return Array.from(randomBytes(6))
    .map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length])
    .join("");
}

async function membership(userId: string): Promise<{ member: typeof roomMembers.$inferSelect; room: typeof rooms.$inferSelect } | null> {
  const [row] = await db
    .select({ member: roomMembers, room: rooms })
    .from(roomMembers)
    .innerJoin(rooms, eq(roomMembers.roomId, rooms.id))
    .where(and(eq(roomMembers.userId, userId), eq(rooms.status, "open")))
    .orderBy(desc(rooms.createdAt))
    .limit(1);
  return row ?? null;
}

async function buildView(room: typeof rooms.$inferSelect, meId: string): Promise<RoomView> {
  const rows = await db
    .select({ member: roomMembers, user: users })
    .from(roomMembers)
    .innerJoin(users, eq(roomMembers.userId, users.id))
    .where(eq(roomMembers.roomId, room.id))
    .orderBy(asc(roomMembers.joinedAt));
  const members: RoomMemberView[] = rows.map(({ member, user }) => ({
    userId: user.id,
    username: user.username,
    avatar: user.avatar,
    level: levelForXp(user.xp),
    rating: user.rating,
    ready: member.ready || user.id === room.hostId,
    host: user.id === room.hostId,
    online: presenceOf(user.id).online,
  }));
  return {
    code: room.code,
    status: room.status as RoomView["status"],
    hostId: room.hostId,
    members,
    matchId: room.matchId,
    myRoom: rows.some((r) => r.user.id === meId) ? room.code : null,
    settings: (room.settings as NonNullable<RoomView["settings"]>) ?? {
      teamSize: 1,
      maxPlayers: 2,
      deskId: "oak",
      rounds: 1,
    },
  };
}

export async function getRoomView(me: UserRow, code?: string): Promise<RoomView | null> {
  if (code) {
    const [room] = await db.select().from(rooms).where(eq(rooms.code, code.trim().toUpperCase())).limit(1);
    if (!room) return null;
    return buildView(room, me.id);
  }
  const cur = await membership(me.id);
  return cur ? buildView(cur.room, me.id) : null;
}

export async function createRoom(me: UserRow, settings?: { teamSize?: number; maxPlayers?: number; deskId?: string; rounds?: number; stakes?: boolean }): Promise<RoomView> {
  if (me.isGuest) throw new HttpError(403, "Create an account to host a room");
  const existing = await membership(me.id);
  if (existing) return buildView(existing.room, me.id);
  await db.update(rooms).set({ status: "closed", updatedAt: new Date() }).where(and(eq(rooms.hostId, me.id), eq(rooms.status, "open")));
  let code = makeCode();
  for (let i = 0; i < 5; i++) {
    const [clash] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.code, code)).limit(1);
    if (!clash) break;
    code = makeCode();
  }
  const [room] = await db
    .insert(rooms)
    .values({
      code,
      hostId: me.id,
      status: "open",
      settings: {
        teamSize: settings?.teamSize ?? 1,
        maxPlayers: settings?.maxPlayers ?? 2,
        deskId: settings?.deskId ?? "oak",
        rounds: settings?.rounds ?? 1,
        stakes: settings?.stakes ?? false,
      },
    })
    .returning();
  await db.insert(roomMembers).values({ roomId: room.id, userId: me.id, ready: true });
  return buildView(room, me.id);
}

export async function updateRoomSettings(me: UserRow, settings: { teamSize?: number; maxPlayers?: number; deskId?: string; rounds?: number; stakes?: boolean }): Promise<RoomView> {
  const cur = await membership(me.id);
  if (!cur) throw new HttpError(404, "You are not in a room");
  if (cur.room.hostId !== me.id) throw new HttpError(403, "Only the host can change room settings");
  const current = cur.room.settings as { teamSize?: number; maxPlayers?: number; deskId?: string; rounds?: number; stakes?: boolean };
  const [room] = await db
    .update(rooms)
    .set({
      settings: {
        teamSize: Math.max(1, Math.min(5, settings.teamSize ?? current.teamSize ?? 1)),
        maxPlayers: Math.max(2, Math.min(4, settings.maxPlayers ?? current.maxPlayers ?? 2)),
        deskId: settings.deskId ?? current.deskId ?? "oak",
        rounds: Math.max(1, Math.min(5, settings.rounds ?? current.rounds ?? 1)),
        stakes: settings.stakes ?? current.stakes ?? false,
      },
      updatedAt: new Date(),
    })
    .where(eq(rooms.id, cur.room.id))
    .returning();
  return buildView(room, me.id);
}

export async function joinRoom(me: UserRow, code: string): Promise<RoomView> {
  const clean = (code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(clean)) throw new HttpError(400, "Room codes are 6 characters");
  const [room] = await db.select().from(rooms).where(eq(rooms.code, clean)).limit(1);
  if (!room) throw new HttpError(404, "Room not found");
  if (room.status !== "open") {
    throw new HttpError(409, room.status === "in_match" ? "That room is already in a match" : "That room is closed");
  }
  const members = await db.select().from(roomMembers).where(eq(roomMembers.roomId, room.id));
  if (members.some((m) => m.userId === me.id)) return buildView(room, me.id);
  const maxPlayers = (room.settings as { maxPlayers?: number } | null)?.maxPlayers ?? 4;
  if (members.length >= maxPlayers) throw new HttpError(409, "That room is full");
  const current = await membership(me.id);
  if (current) await leaveRoom(me);
  await db.insert(roomMembers).values({ roomId: room.id, userId: me.id, ready: false }).onConflictDoNothing();
  publish(`room:${clean}`, "room:update", { code: clean });
  return buildView(room, me.id);
}

export async function leaveRoom(me: UserRow): Promise<void> {
  const cur = await membership(me.id);
  if (!cur) return;
  await db.delete(roomMembers).where(and(eq(roomMembers.roomId, cur.room.id), eq(roomMembers.userId, me.id)));
  const rest = await db.select().from(roomMembers).where(eq(roomMembers.roomId, cur.room.id)).orderBy(asc(roomMembers.joinedAt));
  if (rest.length) {
    if (cur.room.hostId === me.id) {
      await db.update(rooms).set({ hostId: rest[0].userId, updatedAt: new Date() }).where(eq(rooms.id, cur.room.id));
    }
  } else {
    await db.update(rooms).set({ status: "closed", updatedAt: new Date() }).where(eq(rooms.id, cur.room.id));
  }
  publish(`room:${cur.room.code}`, "room:update", { code: cur.room.code });
}

export async function setReady(me: UserRow, ready: boolean): Promise<RoomView> {
  const cur = await membership(me.id);
  if (!cur) throw new HttpError(404, "You are not in a room");
  await db
    .update(roomMembers)
    .set({ ready })
    .where(and(eq(roomMembers.roomId, cur.room.id), eq(roomMembers.userId, me.id)));
  publish(`room:${cur.room.code}`, "room:update", { code: cur.room.code });
  return buildView(cur.room, me.id);
}

async function buildOnlineMatch(users: UserRow[], settings: { teamSize: number; deskId: string; rounds: number; stakes: boolean }, ranked: boolean): Promise<ServerMatch> {
  const order = [...users].sort(() => Math.random() - 0.5);
  const seats: SeatConfig[] = [];
  for (let i = 0; i < order.length; i++) {
    const u = order[i];
    seats.push({
      seat: i,
      kind: "human",
      userId: u.id,
      name: u.username,
      avatar: u.avatar,
      aiDifficulty: null,
      penIds: await resolvePens(u, u.loadout, settings.teamSize),
    });
  }
  const config: MatchConfig = {
    mode: ranked ? "ranked" : "online",
    teamSize: settings.teamSize,
    deskId: settings.deskId,
    seats,
    seed: Math.floor(Math.random() * 2 ** 31),
    firstSeat: Math.floor(Math.random() * seats.length),
    turnTimeMs: ranked ? 25000 : 30000,
    ...(settings.rounds > 1 ? { rounds: settings.rounds } : {}),
    ...(settings.stakes ? { stakes: true } : {}),
  };
  return createConfiguredMatch(config, null);
}

export async function startRoomMatch(me: UserRow): Promise<{ matchId: string }> {
  const cur = await membership(me.id);
  if (!cur) throw new HttpError(404, "You are not in a room");
  if (cur.room.hostId !== me.id) throw new HttpError(403, "Only the host can start the match");
  const rows = await db
    .select({ member: roomMembers, user: users })
    .from(roomMembers)
    .innerJoin(users, eq(roomMembers.userId, users.id))
    .where(eq(roomMembers.roomId, cur.room.id))
    .orderBy(asc(roomMembers.joinedAt));
  if (rows.length < 2) throw new HttpError(409, "A room needs at least two players");
  if (rows.some((r) => !r.member.ready && r.user.id !== cur.room.hostId)) {
    throw new HttpError(409, "All players must be ready");
  }
  const settings = cur.room.settings as { teamSize: number; maxPlayers: number; deskId: string; rounds: number; stakes: boolean };
  const m = await buildOnlineMatch(rows.map((r) => r.user), { teamSize: settings.teamSize, deskId: settings.deskId, rounds: settings.rounds, stakes: settings.stakes }, false);
  await db.update(rooms).set({ status: "in_match", matchId: m.id, updatedAt: new Date() }).where(eq(rooms.id, cur.room.id));
  publish(`room:${cur.room.code}`, "room:update", { code: cur.room.code, matchId: m.id });
  return { matchId: m.id };
}

/* ------------------------------------------------------------ matchmaking */

export type QueueKind = "casual" | "ranked";

interface QueueItem {
  userId: string;
  kind: QueueKind;
  rating: number;
  joinedAt: number;
  settings: { teamSize?: number; deskId?: string; rounds?: number; stakes?: boolean };
}

const g = globalThis as typeof globalThis & {
  __drQueue?: Map<string, QueueItem>;
  __drRecent?: Map<string, { matchId: string; ts: number }>;
};

const queue = () => (g.__drQueue ??= new Map<string, QueueItem>());
const recent = () => (g.__drRecent ??= new Map<string, { matchId: string; ts: number }>());

const QUEUE_TIMEOUT = 120_000;

function pruneQueue(): void {
  const now = Date.now();
  for (const [id, item] of queue()) {
    if (now - item.joinedAt > QUEUE_TIMEOUT) queue().delete(id);
  }
  for (const [id, r] of recent()) {
    if (now - r.ts > 90_000) recent().delete(id);
  }
}

export async function enqueue(
  me: UserRow,
  kind: QueueKind,
  settings?: { teamSize?: number; deskId?: string; rounds?: number; stakes?: boolean },
): Promise<{ status: "searching" | "matched"; matchId: string | null; since: number }> {
  if (kind === "ranked" && me.isGuest) throw new HttpError(403, "Create an account to play ranked");
  if (findActiveOnlineMatch(me.id)) throw new HttpError(409, "Finish your current online match first");
  pruneQueue();
  const now = Date.now();
  const normalized = {
    teamSize: Math.max(1, Math.min(5, settings?.teamSize ?? 1)),
    deskId: settings?.deskId ?? "oak",
    rounds: Math.max(1, Math.min(5, settings?.rounds ?? 1)),
    stakes: kind === "ranked" ? false : !!settings?.stakes,
  };
  let partner: QueueItem | null = null;
  for (const item of queue().values()) {
    if (item.userId === me.id || item.kind !== kind) continue;
    // Ranked pairs by rating; the window widens after 20 seconds of waiting.
    if (kind === "ranked" && Math.abs(item.rating - me.rating) > 400 && now - item.joinedAt < 20_000) continue;
    if (!partner || Math.abs(item.rating - me.rating) < Math.abs(partner.rating - me.rating)) partner = item;
  }
  if (partner) {
    const [other] = await db.select().from(users).where(eq(users.id, partner.userId)).limit(1);
    queue().delete(partner.userId);
    queue().delete(me.id);
    await db.delete(queueEntries).where(inArray(queueEntries.userId, [me.id, partner.userId]));
    if (other && (kind !== "ranked" || !other.isGuest)) {
      // Use the partner's (longer-waiting) settings as the match baseline.
      const matchSettings = {
        teamSize: partner.settings.teamSize ?? normalized.teamSize,
        deskId: partner.settings.deskId ?? normalized.deskId,
        rounds: partner.settings.rounds ?? normalized.rounds,
        stakes: partner.settings.stakes ?? normalized.stakes,
      };
      const m = await buildOnlineMatch([me, other], matchSettings, kind === "ranked");
      recent().set(me.id, { matchId: m.id, ts: now });
      recent().set(other.id, { matchId: m.id, ts: now });
      publish(`user:${me.id}`, "queue:matched", { matchId: m.id });
      publish(`user:${other.id}`, "queue:matched", { matchId: m.id });
      return { status: "matched", matchId: m.id, since: now };
    }
  }
  const existing = queue().get(me.id);
  const since = existing && existing.kind === kind ? existing.joinedAt : now;
  queue().set(me.id, { userId: me.id, kind, rating: me.rating, joinedAt: since, settings: normalized });
  await db
    .insert(queueEntries)
    .values({ userId: me.id, kind, rating: me.rating, joinedAt: new Date(since), settings: normalized })
    .onConflictDoUpdate({ target: queueEntries.userId, set: { kind, rating: me.rating, joinedAt: new Date(since), settings: normalized } });
  return { status: "searching", matchId: null, since };
}

export async function dequeue(me: UserRow): Promise<void> {
  queue().delete(me.id);
  recent().delete(me.id);
  await db.delete(queueEntries).where(eq(queueEntries.userId, me.id));
}

export function queueStatus(me: UserRow): { status: "idle" | "searching" | "matched"; matchId: string | null; since: number | null; kind: QueueKind | null; settings: { teamSize?: number; deskId?: string; rounds?: number; stakes?: boolean } | null } {
  pruneQueue();
  const r = recent().get(me.id);
  if (r) return { status: "matched", matchId: r.matchId, since: r.ts, kind: null, settings: null };
  const item = queue().get(me.id);
  if (item) return { status: "searching", matchId: null, since: item.joinedAt, kind: item.kind, settings: item.settings };
  return { status: "idle", matchId: null, since: null, kind: null, settings: null };
}
