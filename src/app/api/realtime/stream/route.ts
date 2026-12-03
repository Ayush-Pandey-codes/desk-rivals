import { getUser, userByToken } from "@/server/auth";
import { controlledSeats, getMatch } from "@/server/matches";
import { getRoomView } from "@/server/online";
import { channelSeq, eventsSince, presenceConnect, presenceDisconnect, setStatus, subscribe } from "@/server/realtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const encoder = new TextEncoder();

/** Push realtime events for the authorised channels over Server-Sent Events. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // EventSource cannot send headers, so a token query parameter is accepted
  // for browsers where the session cookie is unavailable.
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
  if (!allowed.length) return Response.json({ error: "No channels" }, { status: 403 });

  let cursors: Record<string, number> = {};
  try {
    cursors = JSON.parse(url.searchParams.get("since") ?? "{}");
  } catch {
    cursors = {};
  }

  let cleanup: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (obj: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const unsubs: Array<() => void> = [];
      const hello: Record<string, number> = {};
      for (const ch of allowed) {
        const cursor = Number(cursors[ch] ?? 0) || 0;
        hello[ch] = channelSeq(ch);
        if (cursor > 0) {
          const missed = eventsSince(ch, cursor);
          if (missed === null) send({ type: "reset", channel: ch });
          else for (const e of missed) send(e);
        }
        unsubs.push(subscribe(ch, send));
      }
      send({ type: "hello", channels: hello });

      presenceConnect(user.id);
      setStatus(user.id, matchId ? "in_match" : null, matchId);

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          closed = true;
        }
      }, 15000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        for (const u of unsubs) u();
        presenceDisconnect(user.id);
        try {
          controller.close();
        } catch {
          // already closed by the runtime
        }
      };
      req.signal.addEventListener("abort", () => cleanup?.());
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
