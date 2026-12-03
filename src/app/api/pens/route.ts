import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import { buyPen, equipPen, penCatalog, setLoadout } from "@/server/compete";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("buy"), penId: z.string().min(2).max(40) }),
  z.object({ action: z.literal("equip"), penId: z.string().min(2).max(40) }),
  z.object({ action: z.literal("loadout"), penIds: z.array(z.string().min(2).max(40)).min(1).max(5) }),
]);

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    return json({ pens: await penCatalog(user.id) });
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    rateLimit(`pens:${user.id}`, 40, 60_000);
    switch (body.action) {
      case "buy": {
        const result = await buyPen(user, body.penId);
        return json({ ...result, pens: await penCatalog(user.id) });
      }
      case "equip":
        await equipPen(user, body.penId);
        return json({ pens: await penCatalog(user.id) });
      case "loadout": {
        const loadout = await setLoadout(user, body.penIds);
        return json({ loadout, pens: await penCatalog(user.id) });
      }
    }
  });
}
