import { eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  HttpError,
  assertSameOrigin,
  clientIp,
  clearSessionCookie,
  createGuest,
  createSession,
  destroyCurrentSession,
  generateRecoveryCode,
  getUser,
  handleApi,
  hasSessionCookie,
  hashPassword,
  json,
  logSecurity,
  ownedPenIds,
  rateLimit,
  sha256,
  toSummary,
  verifyPassword,
  withSessionCookie,
} from "@/server/auth";

export const dynamic = "force-dynamic";

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const registerSchema = z.object({
  action: z.literal("register"),
  username: z.string().regex(USERNAME_RE, "Username must be 3-20 letters, numbers or underscores"),
  email: z.string().max(120).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  action: z.literal("login"),
  identifier: z.string().min(2).max(120),
  password: z.string().min(1).max(128),
});

const recoverSchema = z.object({
  action: z.literal("recover"),
  identifier: z.string().min(2).max(120),
  recoveryCode: z.string().min(8).max(40),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const changeSchema = z.object({
  action: z.literal("changePassword"),
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const bodySchema = z.discriminatedUnion("action", [
  registerSchema,
  loginSchema,
  recoverSchema,
  changeSchema,
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("guest") }),
]);

async function sessionResponse(userId: string, req: Request, extra: Record<string, unknown> = {}) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const owned = await ownedPenIds(userId);
  const session = await createSession(userId);
  // The token is also returned in the body so the client can authenticate with
  // a bearer header when the browser will not store the cookie.
  return withSessionCookie(
    json({ user: toSummary(user, owned), token: session.token, ...extra }),
    session.token,
    session.expiresAt,
    req,
  );
}

export async function GET(req: Request) {
  return handleApi(async () => {
    const url = new URL(req.url);
    const allowGuest = url.searchParams.get("guest") !== "0";
    let user = await getUser();
    let fresh: { token: string; expiresAt: Date } | null = null;
    if (!user && allowGuest) {
      const guest = await createGuest();
      user = guest.user;
      fresh = { token: guest.token, expiresAt: guest.expiresAt };
    }
    if (!user) return json({ user: null, token: null, cookie: false });
    const owned = await ownedPenIds(user.id);
    const res = json({
      user: toSummary(user, owned),
      token: fresh?.token ?? null,
      cookie: await hasSessionCookie(),
    });
    return fresh ? withSessionCookie(res, fresh.token, fresh.expiresAt, req) : res;
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const body = bodySchema.parse(await req.json());
    const ip = clientIp(req);

    if (body.action === "logout") {
      await destroyCurrentSession();
      return clearSessionCookie(json({ ok: true }));
    }

    if (body.action === "guest") {
      rateLimit(`guest:${ip}`, 10, 60_000);
      await destroyCurrentSession();
      const guest = await createGuest();
      const owned = await ownedPenIds(guest.user.id);
      return withSessionCookie(
        json({ user: toSummary(guest.user, owned), token: guest.token }),
        guest.token,
        guest.expiresAt,
        req,
      );
    }

    if (body.action === "register") {
      rateLimit(`register:${ip}`, 6, 60_000);
      const current = await getUser();
      if (current && !current.isGuest) throw new HttpError(409, "You are already signed in");
      const usernameLower = body.username.toLowerCase();
      const email = body.email?.trim().toLowerCase() || null;
      if (email && !EMAIL_RE.test(email)) throw new HttpError(400, "Enter a valid email address");
      const [clash] = await db
        .select({ id: users.id })
        .from(users)
        .where(email ? or(eq(users.usernameLower, usernameLower), eq(users.email, email)) : eq(users.usernameLower, usernameLower))
        .limit(1);
      if (clash && clash.id !== current?.id) {
        throw new HttpError(409, "That username or email is already taken");
      }
      const passwordHash = await hashPassword(body.password);
      const recoveryCode = generateRecoveryCode();
      const recoveryHash = sha256(recoveryCode);
      if (current) {
        // Upgrade the guest account in place so progress carries over.
        await db
          .update(users)
          .set({ username: body.username, usernameLower, email, passwordHash, recoveryHash, isGuest: false })
          .where(eq(users.id, current.id));
        const owned = await ownedPenIds(current.id);
        const [updated] = await db.select().from(users).where(eq(users.id, current.id)).limit(1);
        const session = await createSession(current.id);
        return withSessionCookie(
          json({ user: toSummary(updated, owned), recoveryCode, token: session.token }),
          session.token,
          session.expiresAt,
          req,
        );
      }
      const [user] = await db
        .insert(users)
        .values({ username: body.username, usernameLower, email, passwordHash, recoveryHash, isGuest: false })
        .returning();
      const { userPens } = await import("@/db/schema");
      const { STARTER_PENS } = await import("@/shared/pens");
      await db.insert(userPens).values(STARTER_PENS.map((penId) => ({ userId: user.id, penId, source: "starter" })));
      return sessionResponse(user.id, req, { recoveryCode });
    }

    if (body.action === "login") {
      rateLimit(`login:${ip}`, 12, 60_000);
      const id = body.identifier.trim().toLowerCase();
      const [user] = await db
        .select()
        .from(users)
        .where(or(eq(users.usernameLower, id), eq(users.email, id)))
        .limit(1);
      if (!user || user.isGuest || !(await verifyPassword(body.password, user.passwordHash))) {
        logSecurity("login_failed", { ip, identifier: id });
        throw new HttpError(401, "Incorrect username or password");
      }
      await destroyCurrentSession();
      return sessionResponse(user.id, req);
    }

    if (body.action === "recover") {
      rateLimit(`recover:${ip}`, 5, 300_000);
      const id = body.identifier.trim().toLowerCase();
      const [user] = await db
        .select()
        .from(users)
        .where(or(eq(users.usernameLower, id), eq(users.email, id)))
        .limit(1);
      const code = body.recoveryCode.trim().toUpperCase();
      if (!user || user.isGuest || !user.recoveryHash || sha256(code) !== user.recoveryHash) {
        logSecurity("recovery_failed", { ip, identifier: id });
        throw new HttpError(401, "Invalid recovery code");
      }
      await db.update(users).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(users.id, user.id));
      await destroyCurrentSession();
      return sessionResponse(user.id, req);
    }

    // changePassword
    rateLimit(`pwchange:${ip}`, 6, 60_000);
    const me = await getUser();
    if (!me || me.isGuest) throw new HttpError(401, "Sign in to change your password");
    if (!(await verifyPassword(body.currentPassword, me.passwordHash))) {
      throw new HttpError(401, "Current password is incorrect");
    }
    await db.update(users).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(users.id, me.id));
    return json({ ok: true });
  });
}
