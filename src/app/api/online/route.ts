import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import {
  createRoom,
  dequeue,
  enqueue,
  getRoomView,
  joinRoom,
  leaveRoom,
  queueStatus,
  setReady,
  startRoomMatch,
  updateRoomSettings,
} from "@/server/online";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), teamSize: z.enum(["1", "2", "3", "4", "5"]).optional(), maxPlayers: z.enum(["2", "3", "4"]).optional(), deskId: z.string().optional(), rounds: z.enum(["1", "2", "3", "4", "5"]).optional() }),
  z.object({ action: z.literal("join"), code: z.string().min(4).max(10) }),
  z.object({ action: z.literal("leave") }),
  z.object({ action: z.literal("ready"), ready: z.boolean() }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("settings"), teamSize: z.enum(["1", "2", "3", "4", "5"]).optional(), maxPlayers: z.enum(["2", "3", "4"]).optional(), deskId: z.string().optional(), rounds: z.enum(["1", "2", "3", "4", "5"]).optional(), stakes: z.enum(["true", "false"]).optional() }),
  z.object({ action: z.literal("queue"), kind: z.enum(["casual", "ranked"]), teamSize: z.enum(["1", "2", "3", "4", "5"]).optional(), deskId: z.string().optional(), rounds: z.enum(["1", "2", "3", "4", "5"]).optional(), stakes: z.enum(["true", "false"]).optional() }),
  z.object({ action: z.literal("cancel") }),
]);

export async function GET(req: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const code = new URL(req.url).searchParams.get("room");
    return json({ room: await getRoomView(user, code ?? undefined), queue: queueStatus(user) });
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    switch (body.action) {
      case "create":
        rateLimit(`room-create:${user.id}`, 10, 60_000);
        return json({ room: await createRoom(user, {
          teamSize: body.teamSize ? Number(body.teamSize) : undefined,
          maxPlayers: body.maxPlayers ? Number(body.maxPlayers) : undefined,
          deskId: body.deskId,
          rounds: body.rounds ? Number(body.rounds) : undefined,
        }) });
      case "join":
        rateLimit(`room-join:${user.id}`, 20, 60_000);
        return json({ room: await joinRoom(user, body.code) });
      case "leave":
        await leaveRoom(user);
        return json({ ok: true });
      case "ready":
        return json({ room: await setReady(user, body.ready) });
      case "start":
        rateLimit(`room-start:${user.id}`, 10, 60_000);
        return json(await startRoomMatch(user));
      case "settings":
        return json({ room: await updateRoomSettings(user, {
          teamSize: body.teamSize ? Number(body.teamSize) : undefined,
          maxPlayers: body.maxPlayers ? Number(body.maxPlayers) : undefined,
          deskId: body.deskId,
          rounds: body.rounds ? Number(body.rounds) : undefined,
          stakes: body.stakes === "true",
        }) });
      case "queue":
        rateLimit(`queue:${user.id}`, 40, 60_000);
        return json(await enqueue(user, body.kind, {
          teamSize: body.teamSize ? Number(body.teamSize) : undefined,
          deskId: body.deskId,
          rounds: body.rounds ? Number(body.rounds) : undefined,
          stakes: body.stakes === "true",
        }));
      case "cancel":
        await dequeue(user);
        return json({ ok: true });
    }
  });
}
