import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createSession, withSessionCookie, ownedPenIds, toSummary, logSecurity } from "@/server/auth";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const STATE_COOKIE = "dr_google_oauth_state";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error) {
    return NextResponse.redirect(new URL(`/account?oauth_error=${encodeURIComponent(error)}`, url.origin));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/account?oauth_error=not_configured", url.origin));
  }

  // No code: initiate authorization -> redirect to Google
  if (!code) {
    const stateVal = randomBytes(16).toString("base64url");
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${url.origin}/api/auth/google`,
      response_type: "code",
      scope: "openid email profile",
      state: stateVal,
      access_type: "offline",
      prompt: "consent",
    });
    const res = NextResponse.redirect(`${GOOGLE_AUTH_URL}?${params}`);
    res.cookies.set(STATE_COOKIE, stateVal, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      path: "/",
      maxAge: 600,
    });
    return res;
  }

  // Has code: OAuth callback from Google
  const cookieStore = await cookies();
  const storedState = cookieStore.get(STATE_COOKIE)?.value;
  if (!storedState || storedState !== state) {
    logSecurity("google_oauth_invalid_state", {});
    return NextResponse.redirect(new URL("/account?oauth_error=invalid_state", url.origin));
  }

  // Exchange authorization code for tokens
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `${url.origin}/api/auth/google`,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    logSecurity("google_oauth_token_exchange_failed", {});
    return NextResponse.redirect(new URL("/account?oauth_error=token_exchange_failed", url.origin));
  }

  const tokens = (await tokenRes.json()) as { access_token?: string };
  const accessToken = tokens.access_token;
  if (!accessToken) {
    return NextResponse.redirect(new URL("/account?oauth_error=no_access_token", url.origin));
  }

  // Fetch user profile from Google
  const userInfoRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!userInfoRes.ok) {
    logSecurity("google_oauth_userinfo_failed", {});
    return NextResponse.redirect(new URL("/account?oauth_error=userinfo_failed", url.origin));
  }

  const googleUser = (await userInfoRes.json()) as {
    id: string;
    email: string;
    name: string;
    picture?: string;
  };

  const googleId = googleUser.id;
  const email = googleUser.email;
  const name = googleUser.name;
  const picture = googleUser.picture;

  // Find existing user by Google ID, then by email (link accounts)
  let user = (
    await db.select().from(users).where(eq(users.googleId, googleId)).limit(1)
  )[0];

  if (!user && email) {
    [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (user) {
      await db.update(users).set({ googleId }).where(eq(users.id, user.id));
    }
  }

  if (!user) {
    const suggested = (email ? email.split("@")[0] : `user_${googleId.slice(-8)}`).replace(
      /[^A-Za-z0-9_]/g,
      "_",
    );
    const username = suggested.slice(0, 20) || `user_${googleId.slice(-8)}`;
    const [created] = await db
      .insert(users)
      .values({
        username,
        usernameLower: username.toLowerCase(),
        email: email || null,
        googleId,
        avatar: picture ?? "preset:ember",
        isGuest: false,
      })
      .returning();
    user = created;
  }

  const session = await createSession(user.id);
  const owned = await ownedPenIds(user.id);

  const res = NextResponse.redirect(new URL("/account?google_signed_in=1", url.origin));
  return withSessionCookie(res, session.token, session.expiresAt, req);
}
