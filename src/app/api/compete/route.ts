import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import {
  abandonChampionship,
  championshipView,
  leaderboard,
  nextChampionshipMatch,
  startChampionship,
} from "@/server/compete";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("next") }),
  z.object({ action: z.literal("abandon") }),
]);

export async function GET(req: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const url = new URL(req.url);
    if (url.searchParams.get("view") === "championship") {
      return json({ championship: await championshipView(user.id) });
    }
    const raw = url.searchParams.get("scope");
    const scope = raw === "weekly" || raw === "monthly" || raw === "friends" ? raw : "global";
    return json({ leaderboard: await leaderboard(scope, user) });
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    rateLimit(`compete:${user.id}`, 20, 60_000);
    switch (body.action) {
      case "start":
        return json({ championship: await startChampionship(user) });
      case "next":
        return json({ championship: await nextChampionshipMatch(user) });
      case "abandon":
        await abandonChampionship(user);
        return json({ championship: null });
    }
  });
}
