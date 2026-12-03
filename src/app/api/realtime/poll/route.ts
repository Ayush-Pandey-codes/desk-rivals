import { getUser, userByToken } from "@/server/auth";
import { controlledSeats, getMatch } from "@/server/matches";
import { getRoomView } from "@/server/online";
import { channelSeq, eventsSince, presenceConnect, presenceDisconnect, setStatus } from "@/server/realtime";
import type { RealtimeEvent } from "@/shared/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Polling fallback for the realtime stream. Clients pass their per-channel
 * cursors and receive every event they have not seen yet, in order.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const user = (await getUser()) ?? (await userByToken(url.searchParams.get("token")));
  if (!user) return Response.json({ error: "Sign in" }, { status: 401 });
  const requested = (url.searchParams.get("channels") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  const allowed: string[] = [];
  let matchId: string | null = null;
  for (const ch of requested) {
    if (ch === `user:${user.id}`) {
      allowed.push(ch);
    } else if (ch.startsWith("match:")) {
      const m = await getMatch(ch.slice(6));
      if (m && controlledSeats(m, user.id).length) {
        allowed.push(ch);
        matchId = m.id;
      }
    } else if (ch.startsWith("room:")) {
      const view = await getRoomView(user, ch.slice(5));
      if (view) allowed.push(ch);
    }
  }
  let cursors: Record<string, number> = {};
  try {
    cursors = JSON.parse(url.searchParams.get("since") ?? "{}");
  } catch {
    cursors = {};
  }
  const out: Record<string, { seq: number; events: RealtimeEvent[]; reset: boolean }> = {};
  for (const ch of allowed) {
    const cursor = Number(cursors[ch] ?? 0) || 0;
    const seq = channelSeq(ch);
    if (cursor > seq) {
      out[ch] = { seq, events: [], reset: true };
      continue;
    }
    const events = eventsSince(ch, cursor);
    out[ch] = events === null ? { seq, events: [], reset: true } : { seq, events, reset: false };
  }
  // Polling clients are considered present while they keep polling.
  presenceConnect(user.id);
  setStatus(user.id, matchId ? "in_match" : null, matchId);
  setTimeout(() => presenceDisconnect(user.id), 15000);
  return Response.json({ channels: out, serverTime: Date.now() });
}
