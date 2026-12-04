import { z } from "zod";
import { HttpError, assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import { createMatch, getMatchView, listHistory } from "@/server/matches";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  mode: z.enum(["single", "local", "practice", "challenge", "online"]),
  teamSize: z.number().int().min(1).max(5).optional(),
  deskId: z.string().max(20).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  penIds: z.array(z.string().max(40)).max(5).optional(),
  localPlayers: z
    .array(z.object({ name: z.string().max(18).optional(), penIds: z.array(z.string().max(40)).max(5).optional() }))
    .max(3)
    .optional(),
  aiOpponents: z.array(z.enum(["easy", "medium", "hard"])).max(2).optional(),
  challengeId: z.string().max(40).optional(),
  stakes: z.boolean().optional(),
  mirror: z.boolean().optional(),
});

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    return json({ history: await listHistory(user.id, 20) });
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    rateLimit(`match-create:${user.id}`, 20, 60_000);
    const body = createSchema.parse(await req.json());
    if (body.mode === "challenge" && !body.challengeId) throw new HttpError(400, "challengeId is required");
    const m = await createMatch(user, body);
    return json({ match: await getMatchView(m.id, user.id) });
  });
}
