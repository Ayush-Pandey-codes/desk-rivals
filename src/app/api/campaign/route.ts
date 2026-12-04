import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import { claimCampaignWin, getCampaignState, startCampaignMatch } from "@/server/campaign";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    return json(await getCampaignState(user));
  });
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("claim"), rivalId: z.string().min(1) }),
]);

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    switch (body.action) {
      case "start":
        rateLimit(`campaign-start:${user.id}`, 10, 60_000);
        return json(await startCampaignMatch(user));
      case "claim":
        return json(await claimCampaignWin(user, body.rivalId));
    }
  });
}
