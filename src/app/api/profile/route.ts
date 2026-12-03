import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AVATAR_PRESETS } from "@/shared/types";
import { assertSameOrigin, handleApi, json, ownedPenIds, rateLimit, requireUser, toSummary } from "@/server/auth";
import { getProfile } from "@/server/social";

export const dynamic = "force-dynamic";

const AVATAR_RE = new RegExp(`^preset:(${AVATAR_PRESETS.join("|")})$`);
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const bodySchema = z.object({
  bio: z.string().max(160).optional(),
  avatar: z.string().max(120_000).optional(),
  settings: z
    .object({
      sound: z.number().min(0).max(1),
      music: z.number().min(0).max(1),
      muted: z.boolean(),
      reducedMotion: z.boolean(),
      allowRequests: z.boolean(),
      showStatus: z.boolean(),
    })
    .optional(),
});

export async function GET(req: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const u = new URL(req.url).searchParams.get("u");
    return json({ profile: await getProfile(user, u ?? user.username) });
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    rateLimit(`profile:${user.id}`, 30, 60_000);
    const body = bodySchema.parse(await req.json());
    const patch: Partial<typeof users.$inferInsert> = {};
    if (body.bio !== undefined) patch.bio = body.bio.replace(/[<>]/g, "").trim();
    if (body.avatar !== undefined) {
      if (!AVATAR_RE.test(body.avatar) && !IMAGE_RE.test(body.avatar)) {
        return json({ error: "Unsupported avatar image" }, 400);
      }
      patch.avatar = body.avatar;
    }
    if (body.settings) patch.settings = body.settings;
    if (Object.keys(patch).length) {
      await db.update(users).set(patch).where(eq(users.id, user.id));
    }
    const [updated] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    return json({ user: toSummary(updated, await ownedPenIds(user.id)) });
  });
}
