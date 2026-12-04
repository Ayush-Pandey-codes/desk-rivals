import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import { createTournament, getTournament, joinTournament, listTournaments, startTournament, submitTournamentMatchResult } from "@/server/tournament";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().min(1).max(60),
  size: z.enum(["4", "8", "16"]),
});

export async function GET(req: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (id) {
      return json(await getTournament(id, user.id));
    }
    return json(await listTournaments());
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const url = new URL(req.url);
    const action = url.searchParams.get("action");

    if (action === "create") {
      rateLimit(`tournament-create:${user.id}`, 5, 60_000);
      const body = createSchema.parse(await req.json());
      return json(await createTournament(user, body.name, Number(body.size) as 4 | 8 | 16));
    }

    if (action === "join") {
      const body = z.object({ tournamentId: z.string().min(1) }).parse(await req.json());
      return json(await joinTournament(user, body.tournamentId));
    }

    if (action === "start") {
      const body = z.object({ tournamentId: z.string().min(1) }).parse(await req.json());
      return json(await startTournament(body.tournamentId, user.id));
    }

    if (action === "result") {
      const body = z.object({
        tournamentId: z.string().min(1),
        matchId: z.string().min(1),
        winnerId: z.string().min(1),
      }).parse(await req.json());
      return json(await submitTournamentMatchResult(body.tournamentId, body.matchId, body.winnerId, user.id));
    }

    throw new Error("Unknown action");
  });
}
