import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships } from "@/db/schema";
import type { RealtimeEvent } from "@/shared/types";

/**
 * Realtime event bus.
 *
 * The platform runtime serves the Next.js app as a single Node process, so a
 * custom Socket.IO server cannot be attached. Instead every channel keeps a
 * short replay log that is pushed over Server-Sent Events and can also be
 * polled, which gives the same ordered, resumable delivery guarantees.
 */

interface Channel {
  seq: number;
  log: RealtimeEvent[];
  listeners: Set<(event: RealtimeEvent) => void>;
}

interface Bus {
  channels: Map<string, Channel>;
}

interface Presence {
  count: number;
  status: string | null;
  matchId: string | null;
}

const g = globalThis as typeof globalThis & {
  __drBus?: Bus;
  __drPresence?: Map<string, Presence>;
};

const LOG_LIMIT = 80;

function bus(): Bus {
  return (g.__drBus ??= { channels: new Map() });
}

function channel(name: string): Channel {
  const b = bus();
  let ch = b.channels.get(name);
  if (!ch) {
    ch = { seq: 0, log: [], listeners: new Set() };
    b.channels.set(name, ch);
  }
  return ch;
}

export function publish(name: string, type: string, data: unknown): RealtimeEvent {
  const ch = channel(name);
  const event: RealtimeEvent = { seq: ++ch.seq, channel: name, type, data, ts: Date.now() };
  ch.log.push(event);
  if (ch.log.length > LOG_LIMIT) ch.log.splice(0, ch.log.length - LOG_LIMIT);
  for (const listener of [...ch.listeners]) {
    try {
      listener(event);
    } catch {
      // A broken subscriber must never break delivery for the others.
    }
  }
  return event;
}

export function subscribe(name: string, listener: (event: RealtimeEvent) => void): () => void {
  const ch = channel(name);
  ch.listeners.add(listener);
  return () => {
    ch.listeners.delete(listener);
  };
}

export function channelSeq(name: string): number {
  return channel(name).seq;
}

/** Events after `seq`, or null when the replay log no longer covers the gap. */
export function eventsSince(name: string, seq: number): RealtimeEvent[] | null {
  const ch = channel(name);
  if (seq >= ch.seq) return [];
  if (!ch.log.length) return null;
  const oldest = ch.log[0].seq;
  if (oldest > seq + 1) return null;
  return ch.log.filter((e) => e.seq > seq);
}

/* -------------------------------------------------------------- presence */

function presenceMap(): Map<string, Presence> {
  return (g.__drPresence ??= new Map());
}

export function presenceOf(userId: string): { online: boolean; status: string | null; matchId: string | null } {
  const p = presenceMap().get(userId);
  if (!p || p.count <= 0) return { online: false, status: null, matchId: null };
  return { online: true, status: p.status, matchId: p.matchId };
}

async function friendIds(userId: string): Promise<string[]> {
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

function broadcastPresence(userId: string): void {
  const p = presenceOf(userId);
  friendIds(userId)
    .then((ids) => {
      for (const id of ids) publish(`user:${id}`, "presence", { userId, ...p });
    })
    .catch(() => undefined);
}

export function presenceConnect(userId: string): void {
  const map = presenceMap();
  const p = map.get(userId) ?? { count: 0, status: null, matchId: null };
  p.count++;
  map.set(userId, p);
  if (p.count === 1) broadcastPresence(userId);
}

export function presenceDisconnect(userId: string): void {
  const map = presenceMap();
  const p = map.get(userId);
  if (!p) return;
  p.count = Math.max(0, p.count - 1);
  if (p.count === 0) {
    p.status = null;
    p.matchId = null;
    broadcastPresence(userId);
  }
}

export function setStatus(userId: string, status: string | null, matchId: string | null): void {
  const map = presenceMap();
  const p = map.get(userId);
  if (!p) return;
  if (p.status === status && p.matchId === matchId) return;
  p.status = status;
  p.matchId = matchId;
  broadcastPresence(userId);
}
