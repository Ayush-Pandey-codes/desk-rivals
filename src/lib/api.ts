"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeEvent } from "@/shared/types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const TOKEN_KEY = "dr_session_token";
const COOKIE_KEY = "dr_cookie_ok";

/**
 * Session token fallback. The server sets an HTTP-only session cookie, but
 * some browsers refuse cookies for embedded previews or in strict privacy
 * modes, which used to leave players stuck on "Sign in to continue". When the
 * cookie is missing the client sends this token as a bearer header instead.
 */
export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable – cookies still work
  }
}

export function setCookieOk(ok: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COOKIE_KEY, ok ? "1" : "0");
  } catch {
    // ignore
  }
}

function cookieOk(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(COOKIE_KEY) !== "0";
  } catch {
    return true;
  }
}

function authHeaders(): Record<string, string> {
  const token = getSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Typed fetch helper for the JSON API. */
export async function api<T>(
  path: string,
  init?: { method?: string; body?: unknown; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() };
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
    signal: init?.signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // A rejected bearer token is stale: drop it so the next request falls back
    // to the cookie (or the user is prompted to sign in again).
    if (res.status === 401 && !path.startsWith("/api/auth")) setSessionToken(null);
    throw new ApiError(res.status, (data as { error?: string })?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

/** Small data-fetching hook with reload support. */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]): {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);
  useEffect(() => {
    const controller = new AbortController();
    fnRef
      .current(controller.signal)
      .then((d) => {
        if (controller.signal.aborted) return;
        setData(d);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof Error ? err.message : "Something went wrong");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

/* ------------------------------------------------------------- realtime */

type Handler = (event: RealtimeEvent) => void;

/**
 * Realtime client. Prefers a Server-Sent Events stream and transparently
 * falls back to polling when the stream is unavailable (proxy buffering,
 * serverless limits). Both transports deliver the same ordered events.
 */
class RealtimeClient {
  private channels = new Map<string, Set<Handler>>();
  private cursors = new Map<string, number>();
  private es: EventSource | null = null;
  private mode: "sse" | "poll" = "sse";
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private helloTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private gotHello = false;
  private polling = false;

  subscribe(channel: string, handler: Handler): () => void {
    let set = this.channels.get(channel);
    if (!set) {
      set = new Set();
      this.channels.set(channel, set);
    }
    set.add(handler);
    this.schedule();
    return () => {
      const s = this.channels.get(channel);
      if (!s) return;
      s.delete(handler);
      if (!s.size) {
        this.channels.delete(channel);
        this.cursors.delete(channel);
      }
      this.schedule();
    };
  }

  private schedule(): void {
    if (this.connectTimer) return;
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      this.connect();
    }, 80);
  }

  private teardown(): void {
    if (this.es) {
      this.es.onmessage = null;
      this.es.onerror = null;
      this.es.close();
      this.es = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.helloTimer) {
      clearTimeout(this.helloTimer);
      this.helloTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private dispatch(event: RealtimeEvent): void {
    if (event.seq <= (this.cursors.get(event.channel) ?? 0)) return;
    this.cursors.set(event.channel, event.seq);
    const handlers = this.channels.get(event.channel);
    if (handlers) for (const h of [...handlers]) h(event);
  }

  private emitReset(channel: string): void {
    const handlers = this.channels.get(channel);
    if (handlers) {
      for (const h of [...handlers]) h({ seq: 0, channel, type: "reset", data: null, ts: Date.now() });
    }
  }

  private sinceParam(names: string[]): string {
    const since: Record<string, number> = {};
    for (const n of names) since[n] = this.cursors.get(n) ?? 0;
    return encodeURIComponent(JSON.stringify(since));
  }

  private connect(): void {
    this.teardown();
    const names = [...this.channels.keys()];
    if (!names.length || typeof window === "undefined") return;
    if (this.mode === "poll") {
      this.startPolling(names);
      return;
    }
    const token = cookieOk() ? null : getSessionToken();
    const url = `/api/realtime/stream?channels=${encodeURIComponent(names.join(","))}&since=${this.sinceParam(names)}${
      token ? `&token=${encodeURIComponent(token)}` : ""
    }`;
    const es = new EventSource(url);
    this.es = es;
    this.gotHello = false;
    this.helloTimer = setTimeout(() => {
      if (!this.gotHello && this.es === es) {
        this.mode = "poll";
        this.connect();
      }
    }, 5000);
    es.onmessage = (ev: MessageEvent) => {
      let msg: { type?: string; channel?: string; channels?: Record<string, number>; seq?: number; data?: unknown; ts?: number };
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      if (msg.type === "hello" && msg.channels) {
        this.gotHello = true;
        if (this.helloTimer) clearTimeout(this.helloTimer);
        for (const [ch, seq] of Object.entries(msg.channels)) {
          const cur = this.cursors.get(ch) ?? 0;
          if (seq < cur) {
            // The server restarted: resynchronise from scratch.
            this.cursors.set(ch, seq);
            this.emitReset(ch);
          } else if (cur === 0) {
            this.cursors.set(ch, seq);
          }
        }
        return;
      }
      if (msg.type === "reset" && msg.channel) {
        this.cursors.set(msg.channel, 0);
        this.emitReset(msg.channel);
        return;
      }
      this.dispatch(msg as RealtimeEvent);
    };
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        this.mode = "poll";
        this.connect();
      }
    };
  }

  private startPolling(names: string[]): void {
    const poll = async () => {
      if (this.polling || !names.length) return;
      this.polling = true;
      try {
        const res = await fetch(
          `/api/realtime/poll?channels=${encodeURIComponent(names.join(","))}&since=${this.sinceParam(names)}`,
          { credentials: "same-origin", cache: "no-store", headers: authHeaders() },
        );
        if (res.ok) {
          const body = (await res.json()) as {
            channels: Record<string, { seq: number; events: RealtimeEvent[]; reset: boolean }>;
          };
          for (const [ch, data] of Object.entries(body.channels)) {
            if (!this.channels.has(ch)) continue;
            if (data.reset) {
              this.cursors.set(ch, data.seq);
              this.emitReset(ch);
              continue;
            }
            for (const e of data.events) this.dispatch(e);
            if (data.seq > (this.cursors.get(ch) ?? 0)) this.cursors.set(ch, data.seq);
          }
        }
      } catch {
        // Network hiccup – the next poll retries.
      } finally {
        this.polling = false;
      }
    };
    void poll();
    this.pollTimer = setInterval(() => void poll(), 1200);
    // Periodically try to upgrade back to the push stream.
    this.retryTimer = setTimeout(() => {
      this.mode = "sse";
      this.connect();
    }, 60_000);
  }
}

export const realtime = new RealtimeClient();

/** Subscribe to realtime channels for the lifetime of the component. */
export function useRealtime(channels: string[], onEvent: Handler): void {
  const ref = useRef(onEvent);
  useEffect(() => {
    ref.current = onEvent;
  }, [onEvent]);
  const key = channels.join(",");
  useEffect(() => {
    if (!key) return;
    const names = key.split(",").filter(Boolean);
    const unsubs = names.map((c) => realtime.subscribe(c, (e) => ref.current(e)));
    return () => {
      for (const u of unsubs) u();
    };
  }, [key]);
}
