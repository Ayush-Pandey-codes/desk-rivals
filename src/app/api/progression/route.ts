import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import { claimDaily, progressionView } from "@/server/compete";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ challengeId: z.string().min(2).max(40) });

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    return json(await progressionView(user.id));
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    rateLimit(`claim:${user.id}`, 20, 60_000);
    const result = await claimDaily(user, body.challengeId);
    return json({ ...result, view: await progressionView(user.id) });
  });
}
