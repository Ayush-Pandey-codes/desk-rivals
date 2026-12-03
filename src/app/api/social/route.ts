import { z } from "zod";
import { assertSameOrigin, handleApi, json, rateLimit, requireUser } from "@/server/auth";
import {
  getProfile,
  inviteToRoom,
  listFriends,
  listInvites,
  listRecentPlayers,
  listRequests,
  removeFriend,
  respondToInvite,
  respondToRequest,
  searchUsers,
  sendFriendRequest,
} from "@/server/social";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request"), userId: z.string().min(8).max(64) }),
  z.object({ action: z.literal("respond"), requestId: z.string().min(8).max(64), accept: z.boolean() }),
  z.object({ action: z.literal("remove"), friendshipId: z.string().min(8).max(64) }),
  z.object({ action: z.literal("invite"), userId: z.string().min(8).max(64) }),
  z.object({ action: z.literal("inviteRespond"), inviteId: z.string().min(8).max(64), accept: z.boolean() }),
]);

export async function GET(req: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const url = new URL(req.url);
    const view = url.searchParams.get("view") ?? "friends";
    switch (view) {
      case "friends":
        return json({ friends: await listFriends(user) });
      case "requests":
        return json(await listRequests(user));
      case "search":
        return json({ results: await searchUsers(user, url.searchParams.get("q") ?? "") });
      case "recent":
        return json({ recent: await listRecentPlayers(user) });
      case "invites":
        return json({ invites: await listInvites(user) });
      case "profile":
        return json({ profile: await getProfile(user, url.searchParams.get("u") ?? user.username) });
      default:
        return json({ error: "Unknown view" }, 400);
    }
  });
}

export async function POST(req: Request) {
  return handleApi(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = bodySchema.parse(await req.json());
    rateLimit(`social:${user.id}`, 60, 60_000);
    switch (body.action) {
      case "request":
        rateLimit(`friend-req:${user.id}`, 30, 3600_000);
        return json(await sendFriendRequest(user, body.userId));
      case "respond":
        await respondToRequest(user, body.requestId, body.accept);
        return json({ ok: true });
      case "remove":
        await removeFriend(user, body.friendshipId);
        return json({ ok: true });
      case "invite":
        rateLimit(`invite:${user.id}`, 30, 3600_000);
        await inviteToRoom(user, body.userId);
        return json({ ok: true });
      case "inviteRespond":
        return json(await respondToInvite(user, body.inviteId, body.accept));
    }
  });
}
