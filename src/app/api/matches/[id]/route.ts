import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import {
  abandonMatch,
  aiTurn,
  applyFlick,
  claimTimeout,
  forfeit,
  getMatchView,
  passTurn,
  requestRematch,
} from "@/server/matches";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("flick"),
    turnNumber: z.number().int().min(1),
    flick: z.object({
      penId: z.string().max(24),
      grabT: z.number(),
      angle: z.number(),
      power: z.number(),
    }),
  }),
  z.object({ action: z.literal("ai") }),
  z.object({ action: z.literal("pass") }),
  z.object({ action: z.literal("forfeit") }),
  z.object({ action: z.literal("claim") }),
  z.object({ action: z.literal("rematch") }),
  z.object({ action: z.literal("abandon") }),
]);

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await params;
    return json({ match: await getMatchView(id, user.id) });
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;
    const body = bodySchema.parse(await req.json());
    rateLimit(`match-action:${user.id}`, 120, 60_000);

    switch (body.action) {
      case "flick":
        return json({ turn: await applyFlick(id, user, body.turnNumber, body.flick) });
      case "ai":
        return json({ turn: await aiTurn(id, user) });
      case "pass":
        await passTurn(id, user);
        return json({ match: await getMatchView(id, user.id) });
      case "forfeit":
        await forfeit(id, user);
        return json({ ok: true });
      case "claim":
        await claimTimeout(id, user);
        return json({ ok: true });
      case "rematch":
        return json(await requestRematch(id, user));
      case "abandon":
        await abandonMatch(id, user);
        return json({ ok: true });
    }
  });
}
