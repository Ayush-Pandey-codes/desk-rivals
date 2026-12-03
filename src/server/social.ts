import { and, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  friendships,
  invites,
  matchParticipants,
  roomMembers,
  rooms,
  trophies,
  userAchievements,
  userPens,
  users,
  type UserRow,
} from "@/db/schema";
import { PENS } from "@/shared/pens";
import { levelForXp, tierForRating } from "@/shared/progression";
import type { FriendRequestView, FriendView, InviteView, PublicProfile } from "@/shared/types";
import { HttpError, logSecurity } from "./auth";
import { grantAchievements, listHistory } from "./matches";
import { joinRoom } from "./online";
import { presenceOf, publish } from "./realtime";

type Relation = "none" | "pending_out" | "pending_in" | "friends" | "self";

async function relationMap(meId: string, ids: string[]): Promise<Map<string, Relation>> {
  const map = new Map<string, Relation>();
  if (!ids.length) return map;
  const rows = await db
    .select()
    .from(friendships)
    .where(
      and(
        or(eq(friendships.requesterId, meId), eq(friendships.addresseeId, meId)),
        or(inArray(friendships.requesterId, ids), inArray(friendships.addresseeId, ids)),
      ),
    );
  for (const f of rows) {
    const other = f.requesterId === meId ? f.addresseeId : f.requesterId;
    if (!ids.includes(other)) continue;
    if (f.status === "accepted") map.set(other, "friends");
    else map.set(other, f.requesterId === meId ? "pending_out" : "pending_in");
  }
  return map;
}

export async function friendIdsOf(userId: string): Promise<string[]> {
  const rows = await db
    .select({ requesterId: friendships.requesterId, addresseeId: friendships.addresseeId })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)),
      ),
    );
  return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
}

export async function searchUsers(
  me: UserRow,
  query: string,
): Promise<{ id: string; username: string; avatar: string; level: number; rating: number; tier: string; friendship: Relation }[]> {
  const term = query.trim().slice(0, 30);
  if (term.length < 2) throw new HttpError(400, "Enter at least 2 characters");
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.isGuest, false), ne(users.id, me.id), ilike(users.username, `%${term}%`)))
    .limit(10);
  const rel = await relationMap(
    me.id,
    rows.map((r) => r.id),
  );
  return rows.map((u) => ({
    id: u.id,
    username: u.username,
    avatar: u.avatar,
    level: levelForXp(u.xp),
    rating: u.rating,
    tier: tierForRating(u.rating, u.placementLeft),
    friendship: rel.get(u.id) ?? "none",
  }));
}

export async function sendFriendRequest(me: UserRow, toUserId: string): Promise<{ status: "sent" | "accepted" }> {
  if (toUserId === me.id) throw new HttpError(400, "You cannot add yourself");
  const [target] = await db.select().from(users).where(eq(users.id, toUserId)).limit(1);
  if (!target || target.isGuest) throw new HttpError(404, "Player not found");
  if (!target.settings.allowRequests) throw new HttpError(403, "This player is not accepting friend requests");
  const [existing] = await db
    .select()
    .from(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, toUserId)),
        and(eq(friendships.requesterId, toUserId), eq(friendships.addresseeId, me.id)),
      ),
    )
    .limit(1);
  if (existing) {
    if (existing.status === "accepted") throw new HttpError(409, "You are already friends");
    if (existing.requesterId === me.id) throw new HttpError(409, "Friend request already sent");
    // They already asked us – accept it.
    await db.update(friendships).set({ status: "accepted", updatedAt: new Date() }).where(eq(friendships.id, existing.id));
    publish(`user:${toUserId}`, "friend:accept", { userId: me.id, username: me.username, avatar: me.avatar });
    await Promise.all([grantAchievements(me.id), grantAchievements(toUserId)]);
    return { status: "accepted" };
  }
  await db.insert(friendships).values({ requesterId: me.id, addresseeId: toUserId, status: "pending" });
  publish(`user:${toUserId}`, "friend:request", { userId: me.id, username: me.username, avatar: me.avatar });
  return { status: "sent" };
}

export async function respondToRequest(me: UserRow, requestId: string, accept: boolean): Promise<void> {
  const [f] = await db.select().from(friendships).where(eq(friendships.id, requestId)).limit(1);
  if (!f || f.addresseeId !== me.id || f.status !== "pending") throw new HttpError(404, "Request not found");
  if (accept) {
    await db.update(friendships).set({ status: "accepted", updatedAt: new Date() }).where(eq(friendships.id, f.id));
    publish(`user:${f.requesterId}`, "friend:accept", { userId: me.id, username: me.username, avatar: me.avatar });
    await Promise.all([grantAchievements(me.id), grantAchievements(f.requesterId)]);
  } else {
    await db.delete(friendships).where(eq(friendships.id, f.id));
  }
}

export async function removeFriend(me: UserRow, friendshipId: string): Promise<void> {
  const [f] = await db.select().from(friendships).where(eq(friendships.id, friendshipId)).limit(1);
  if (!f || (f.requesterId !== me.id && f.addresseeId !== me.id)) throw new HttpError(404, "Friendship not found");
  await db.delete(friendships).where(eq(friendships.id, f.id));
  const other = f.requesterId === me.id ? f.addresseeId : f.requesterId;
  publish(`user:${other}`, "friend:remove", { userId: me.id });
}

export async function listFriends(me: UserRow): Promise<FriendView[]> {
  const rows = await db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id)),
      ),
    );
  if (!rows.length) return [];
  const ids = rows.map((r) => (r.requesterId === me.id ? r.addresseeId : r.requesterId));
  const us = await db.select().from(users).where(inArray(users.id, ids));
  const byId = new Map(us.map((u) => [u.id, u]));
  return rows
    .map((r) => {
      const otherId = r.requesterId === me.id ? r.addresseeId : r.requesterId;
      const u = byId.get(otherId);
      if (!u) return null;
      const p = presenceOf(u.id);
      const visible = u.settings.showStatus;
      return {
        id: u.id,
        username: u.username,
        avatar: u.avatar,
        level: levelForXp(u.xp),
        rating: u.rating,
        tier: tierForRating(u.rating, u.placementLeft),
        wins: u.wins,
        losses: u.losses,
        online: visible && p.online,
        status: visible ? p.status : null,
        matchId: visible ? p.matchId : null,
        friendshipId: r.id,
      } satisfies FriendView;
    })
    .filter((x): x is FriendView => x !== null)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
}

export async function listRequests(me: UserRow): Promise<{ incoming: FriendRequestView[]; outgoing: FriendRequestView[] }> {
  const rows = await db
    .select()
    .from(friendships)
    .where(and(eq(friendships.status, "pending"), or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id))))
    .orderBy(desc(friendships.createdAt));
  const ids = rows.map((r) => (r.requesterId === me.id ? r.addresseeId : r.requesterId));
  const us = ids.length ? await db.select().from(users).where(inArray(users.id, ids)) : [];
  const byId = new Map(us.map((u) => [u.id, u]));
  const view = (r: (typeof rows)[number]): FriendRequestView | null => {
    const otherId = r.requesterId === me.id ? r.addresseeId : r.requesterId;
    const u = byId.get(otherId);
    if (!u) return null;
    return { id: r.id, userId: u.id, username: u.username, avatar: u.avatar, level: levelForXp(u.xp), createdAt: r.createdAt.toISOString() };
  };
  return {
    incoming: rows.filter((r) => r.addresseeId === me.id).map(view).filter((x): x is FriendRequestView => x !== null),
    outgoing: rows.filter((r) => r.requesterId === me.id).map(view).filter((x): x is FriendRequestView => x !== null),
  };
}

export async function listRecentPlayers(me: UserRow): Promise<{ id: string; username: string; avatar: string; level: number }[]> {
  const mine = await db
    .select({ matchId: matchParticipants.matchId })
    .from(matchParticipants)
    .where(eq(matchParticipants.userId, me.id))
    .orderBy(desc(matchParticipants.createdAt))
    .limit(25);
  if (!mine.length) return [];
  const ids = mine.map((m) => m.matchId);
  const others = await db
    .select({ userId: matchParticipants.userId, createdAt: matchParticipants.createdAt })
    .from(matchParticipants)
    .where(and(inArray(matchParticipants.matchId, ids), ne(matchParticipants.userId, me.id)));
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const o of others) {
    if (!o.userId || seen.has(o.userId)) continue;
    seen.add(o.userId);
    ordered.push(o.userId);
  }
  if (!ordered.length) return [];
  const friends = new Set(await friendIdsOf(me.id));
  const us = await db.select().from(users).where(inArray(users.id, ordered));
  const byId = new Map(us.map((u) => [u.id, u]));
  return ordered
    .filter((id) => !friends.has(id))
    .map((id) => byId.get(id))
    .filter((u): u is UserRow => !!u && !u.isGuest)
    .slice(0, 8)
    .map((u) => ({ id: u.id, username: u.username, avatar: u.avatar, level: levelForXp(u.xp) }));
}

export async function listInvites(me: UserRow): Promise<InviteView[]> {
  const cutoff = new Date(Date.now() - 30 * 60_000);
  const rows = await db
    .select({ invite: invites, from: users })
    .from(invites)
    .innerJoin(users, eq(invites.fromUserId, users.id))
    .where(and(eq(invites.toUserId, me.id), eq(invites.status, "pending"), sql`${invites.createdAt} > ${cutoff}`))
    .orderBy(desc(invites.createdAt));
  return rows.map(({ invite, from }) => ({
    id: invite.id,
    fromUserId: from.id,
    fromUsername: from.username,
    fromAvatar: from.avatar,
    roomCode: invite.roomCode,
    createdAt: invite.createdAt.toISOString(),
  }));
}

export async function inviteToRoom(me: UserRow, toUserId: string): Promise<void> {
  const [membership] = await db
    .select({ room: rooms })
    .from(roomMembers)
    .innerJoin(rooms, eq(roomMembers.roomId, rooms.id))
    .where(and(eq(roomMembers.userId, me.id), eq(rooms.status, "open")))
    .limit(1);
  if (!membership) throw new HttpError(409, "Create a private room first");
  const friends = await friendIdsOf(me.id);
  if (!friends.includes(toUserId)) throw new HttpError(403, "You can only invite friends");
  const [invite] = await db
    .insert(invites)
    .values({ fromUserId: me.id, toUserId, roomCode: membership.room.code, status: "pending" })
    .returning();
  publish(`user:${toUserId}`, "invite:match", {
    id: invite.id,
    fromUserId: me.id,
    fromUsername: me.username,
    fromAvatar: me.avatar,
    roomCode: membership.room.code,
  });
}

export async function respondToInvite(me: UserRow, inviteId: string, accept: boolean): Promise<{ roomCode: string | null }> {
  const [invite] = await db.select().from(invites).where(eq(invites.id, inviteId)).limit(1);
  if (!invite || invite.toUserId !== me.id || invite.status !== "pending") throw new HttpError(404, "Invite not found");
  if (!accept) {
    await db.update(invites).set({ status: "declined" }).where(eq(invites.id, invite.id));
    return { roomCode: null };
  }
  await db.update(invites).set({ status: "accepted" }).where(eq(invites.id, invite.id));
  try {
    await joinRoom(me, invite.roomCode);
    return { roomCode: invite.roomCode };
  } catch (err) {
    if (err instanceof HttpError) return { roomCode: null };
    throw err;
  }
}

async function favoritePen(userId: string, fallback: string): Promise<string> {
  const rows = await db
    .select({ penIds: matchParticipants.penIds })
    .from(matchParticipants)
    .where(eq(matchParticipants.userId, userId))
    .orderBy(desc(matchParticipants.createdAt))
    .limit(100);
  const count = new Map<string, number>();
  for (const r of rows) {
    for (const p of r.penIds) if (PENS[p]) count.set(p, (count.get(p) ?? 0) + 1);
  }
  let best = fallback;
  let bestN = 0;
  for (const [pen, n] of count) {
    if (n > bestN) {
      best = pen;
      bestN = n;
    }
  }
  return best;
}

export async function getProfile(me: UserRow, username: string): Promise<PublicProfile> {
  const [u] = await db
    .select()
    .from(users)
    .where(eq(users.usernameLower, username.trim().toLowerCase()))
    .limit(1);
  if (!u) throw new HttpError(404, "Player not found");
  const [owned, ach, tr, history, rel, favorite] = await Promise.all([
    db.select({ penId: userPens.penId }).from(userPens).where(eq(userPens.userId, u.id)),
    db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, u.id)),
    db.select().from(trophies).where(eq(trophies.userId, u.id)).orderBy(desc(trophies.awardedAt)),
    listHistory(u.id, 10),
    relationMap(me.id, [u.id]),
    favoritePen(u.id, u.equippedPen),
  ]);
  const p = presenceOf(u.id);
  const matchesPlayed = u.wins + u.losses;
  return {
    id: u.id,
    username: u.username,
    avatar: u.avatar,
    bio: u.bio,
    level: levelForXp(u.xp),
    xp: u.xp,
    wins: u.wins,
    losses: u.losses,
    matches: u.matches,
    winRate: matchesPlayed > 0 ? Math.round((u.wins / matchesPlayed) * 100) : 0,
    eliminations: u.eliminations,
    perfectWins: u.perfectWins,
    bestStreak: u.bestStreak,
    rating: u.rating,
    tier: tierForRating(u.rating, u.placementLeft),
    placementLeft: u.placementLeft,
    favoritePen: favorite,
    ownedPens: owned.map((o) => o.penId),
    achievements: ach.map((a) => a.id),
    trophies: tr.map((t) => ({ id: t.id, name: t.name, kind: t.kind, season: t.season, awardedAt: t.awardedAt.toISOString() })),
    history,
    createdAt: u.createdAt.toISOString(),
    friendship: u.id === me.id ? "self" : (rel.get(u.id) ?? "none"),
    online: u.settings.showStatus && p.online,
  };
}

export function auditSocial(me: UserRow, action: string, details: Record<string, unknown>): void {
  logSecurity(`social_${action}`, { userId: me.id, ...details });
}
