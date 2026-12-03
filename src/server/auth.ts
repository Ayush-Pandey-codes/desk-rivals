import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { ZodError } from "zod";
import { db } from "@/db";
import { sessions, userPens, users, type UserRow } from "@/db/schema";
import { STARTER_PENS } from "@/shared/pens";
import { levelForXp, tierForRating } from "@/shared/progression";
import type { UserSummary } from "@/shared/types";

export const SESSION_COOKIE = "dr_session";
const SESSION_DAYS = 30;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------- passwords */

function scryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [algo, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const key = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Human-friendly one-time recovery code, e.g. RIVALS-7KQ2-9M4X-3T8P. */
export function generateRecoveryCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const group = () =>
    Array.from(randomBytes(4))
      .map((b) => alphabet[b % alphabet.length])
      .join("");
  return `RIVALS-${group()}-${group()}-${group()}`;
}

export function randomGuestName(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = () => alphabet[randomBytes(1)[0] % alphabet.length];
  return `Guest-${pick()}${pick()}${pick()}${pick()}${pick()}`;
}

/* -------------------------------------------------------------- sessions */

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

export function withSessionCookie(res: NextResponse, token: string, expiresAt: Date, req: Request): NextResponse {
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : proto === "https",
    path: "/",
    expires: expiresAt,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}

/**
 * Read the session token from the HTTP-only cookie, falling back to an
 * `Authorization: Bearer` header. The header fallback keeps sign-in working
 * when the browser refuses cookies (embedded previews, strict privacy modes).
 */
export async function readSessionToken(): Promise<string | null> {
  const store = await cookies();
  const cookie = store.get(SESSION_COOKIE)?.value;
  if (cookie) return cookie;
  const auth = (await headers()).get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

export async function hasSessionCookie(): Promise<boolean> {
  return !!(await cookies()).get(SESSION_COOKIE)?.value;
}

/** Look up the user a session token belongs to (null when invalid or expired). */
export async function userByToken(token: string | null | undefined): Promise<UserRow | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const user = rows[0]?.user ?? null;
  if (user && Date.now() - user.lastSeenAt.getTime() > 30_000) {
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, user.id));
  }
  return user;
}

/** Resolve the signed-in user (null when signed out). */
export async function getUser(): Promise<UserRow | null> {
  return userByToken(await readSessionToken());
}

export async function requireUser(): Promise<UserRow> {
  const user = await getUser();
  if (!user) throw new HttpError(401, "Sign in to continue");
  return user;
}

export async function destroyCurrentSession(): Promise<void> {
  const token = await readSessionToken();
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

/** Create a guest account with starter pens and a session. */
export async function createGuest(): Promise<{ user: UserRow; token: string; expiresAt: Date }> {
  const username = randomGuestName();
  const [user] = await db
    .insert(users)
    .values({ username, usernameLower: username.toLowerCase(), isGuest: true })
    .returning();
  await db
    .insert(userPens)
    .values(STARTER_PENS.map((penId) => ({ userId: user.id, penId, source: "starter" })))
    .onConflictDoNothing();
  const session = await createSession(user.id);
  return { user, ...session };
}

export async function ownedPenIds(userId: string): Promise<string[]> {
  const rows = await db.select({ penId: userPens.penId }).from(userPens).where(eq(userPens.userId, userId));
  return rows.map((r) => r.penId);
}

export function toSummary(user: UserRow, owned: string[]): UserSummary {
  return {
    id: user.id,
    username: user.username,
    isGuest: user.isGuest,
    avatar: user.avatar,
    bio: user.bio,
    level: levelForXp(user.xp),
    xp: user.xp,
    coins: user.coins,
    wins: user.wins,
    losses: user.losses,
    matches: user.matches,
    eliminations: user.eliminations,
    bestStreak: user.bestStreak,
    rating: user.rating,
    tier: tierForRating(user.rating, user.placementLeft),
    placementLeft: user.placementLeft,
    equippedPen: user.equippedPen,
    loadout: user.loadout,
    ownedPens: owned,
    settings: user.settings,
    createdAt: user.createdAt.toISOString(),
  };
}

/* ------------------------------------------------------------- hardening */

const globalRate = globalThis as typeof globalThis & {
  __drRate?: Map<string, { count: number; reset: number }>;
};

/** In-memory sliding window limiter. Use a shared store (Redis) when scaling out. */
export function rateLimit(key: string, limit: number, windowMs: number): void {
  const store = (globalRate.__drRate ??= new Map());
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || entry.reset < now) {
    store.set(key, { count: 1, reset: now + windowMs });
  } else {
    entry.count++;
    if (entry.count > limit) throw new HttpError(429, "Too many requests – please slow down");
  }
  if (store.size > 5000) {
    for (const [k, v] of store) if (v.reset < now) store.delete(k);
  }
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip"))?.trim() || "unknown";
}

function registrableDomain(host: string): string {
  const parts = host.split(".").filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join(".") : host;
}

/**
 * Reject cross-site state-changing requests (defence in depth next to
 * SameSite). Behind proxies the public host can differ from the internal one,
 * so forwarded hosts are checked too; bearer-token requests are not ambient
 * credentials and therefore cannot be forged cross-site.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Invalid Origin header");
  }
  const candidates = [
    req.headers.get("x-forwarded-host"),
    req.headers.get("x-original-host"),
    req.headers.get("host"),
  ]
    .filter((h): h is string => !!h)
    .flatMap((h) => h.split(","))
    .map((h) => h.trim())
    .filter(Boolean);
  const bearer = (req.headers.get("authorization") ?? "").toLowerCase().startsWith("bearer ");
  const sameSite = candidates.some(
    (h) => h === originHost || registrableDomain(h) === registrableDomain(originHost),
  );
  if (!sameSite && !bearer) {
    logSecurity("cross_origin_blocked", { origin, candidates });
    throw new HttpError(403, "Cross-origin request blocked");
  }
}

export function logSecurity(event: string, details: Record<string, unknown>): void {
  console.warn(JSON.stringify({ level: "security", event, time: new Date().toISOString(), ...details }));
}

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

/** Wrap a route handler so every failure becomes a clean JSON error. */
export function handleApi<T>(fn: () => Promise<T | NextResponse>): Promise<NextResponse> {
  return fn()
    .then((result) => (result instanceof NextResponse ? result : NextResponse.json(result)))
    .catch((err: unknown) => {
      if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err instanceof ZodError) {
        const issue = err.issues[0];
        const path = issue?.path?.join(".") ?? "";
        return NextResponse.json({ error: `${path ? `${path}: ` : ""}${issue?.message ?? "Invalid input"}` }, { status: 400 });
      }
      console.error("[api] unhandled error", err);
      return NextResponse.json({ error: "Something went wrong on our side" }, { status: 500 });
    });
}
