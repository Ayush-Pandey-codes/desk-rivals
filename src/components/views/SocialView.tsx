"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Check, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import { api, useAsync, useRealtime } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, Empty, Spinner, useApp } from "@/components/shell";
import type { FriendRequestView, FriendView, InviteView, RealtimeEvent } from "@/shared/types";

interface SearchResult {
  id: string;
  username: string;
  avatar: string;
  level: number;
  rating: number;
  tier: string;
  friendship: "none" | "pending_out" | "pending_in" | "friends" | "self";
}

export function SocialView() {
  const { user, toast } = useApp();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const friends = useAsync<{ friends: FriendView[] }>((signal) => api("/api/social?view=friends", { signal }), [user?.id]);
  const requests = useAsync<{ incoming: FriendRequestView[]; outgoing: FriendRequestView[] }>(
    (signal) => api("/api/social?view=requests", { signal }),
    [user?.id],
  );
  const recent = useAsync<{ recent: { id: string; username: string; avatar: string; level: number }[] }>(
    (signal) => api("/api/social?view=recent", { signal }),
    [user?.id],
  );
  const invites = useAsync<{ invites: InviteView[] }>((signal) => api("/api/social?view=invites", { signal }), [user?.id]);

  const reloadAll = useCallback(() => {
    friends.reload();
    requests.reload();
    recent.reload();
    invites.reload();
  }, [friends, requests, recent, invites]);

  useRealtime([`user:${user?.id ?? ""}`].filter(Boolean), () => reloadAll());

  const act = async (key: string, body: Record<string, unknown>, okMessage: string) => {
    setBusy(key);
    try {
      await api("/api/social", { body });
      toast(okMessage, "ok");
      reloadAll();
      if (results) setResults(results.map((r) => (r.id === body.userId ? { ...r, friendship: "pending_out" } : r)));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const search = async () => {
    if (query.trim().length < 2) {
      toast("Enter at least 2 characters", "error");
      return;
    }
    setBusy("search");
    try {
      const res = await api<{ results: SearchResult[] }>(`/api/social?view=search&q=${encodeURIComponent(query.trim())}`);
      setResults(res.results);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Search failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const friendList = friends.data?.friends ?? [];
  const incoming = requests.data?.incoming ?? [];
  const outgoing = requests.data?.outgoing ?? [];
  const pendingInvites = invites.data?.invites ?? [];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <h1 className="font-display text-2xl font-bold tracking-wide text-ink relative z-10">Friends</h1>
      <p className="mt-1 text-sm text-muted">Add rivals, see who is online and invite them to private matches.</p>

      {pendingInvites.length ? (
        <Card className="mt-4 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Match invitations</h2>
          <ul className="mt-2 space-y-2">
            {pendingInvites.map((inv) => (
              <li key={inv.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                <Avatar value={inv.fromAvatar} name={inv.fromUsername} size={34} />
                <p className="min-w-0 flex-1 truncate text-sm text-ink">
                  <span className="font-semibold">{inv.fromUsername}</span> invited you to room {inv.roomCode}
                </p>
                <Button size="sm" onClick={() => void act(inv.id, { action: "inviteRespond", inviteId: inv.id, accept: true }, "Joined the room")}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void act(inv.id, { action: "inviteRespond", inviteId: inv.id, accept: false }, "Invite declined")}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-gold" />
            <h2 className="font-display text-base font-bold text-ink">Your friends ({friendList.length})</h2>
          </div>
          {friends.loading && !friends.data ? (
            <Spinner />
          ) : friendList.length === 0 ? (
            <div className="mt-3">
              <Empty title="No friends yet" hint="Search for a username on the right, or add someone you recently played." />
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {friendList.map((f) => (
                <li key={f.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                  <div className="relative">
                    <Avatar value={f.avatar} name={f.username} size={38} />
                    <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-panel ${f.online ? "bg-ok" : "bg-zinc-600"}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link href={`/profile?u=${encodeURIComponent(f.username)}`} className="block truncate text-sm font-semibold text-ink hover:text-goldsoft">
                      {f.username}
                    </Link>
                    <p className="text-[11px] text-muted">
                      Lv {f.level} · {f.tier} · {f.status === "in_match" ? "In a match" : f.online ? "Online" : "Offline"}
                    </p>
                  </div>
                  <Button size="sm" variant="danger" onClick={() => void act(f.friendshipId, { action: "remove", friendshipId: f.friendshipId }, `Removed ${f.username}`)}>
                    <UserMinus className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {incoming.length || outgoing.length ? (
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Requests</h3>
              <ul className="mt-2 space-y-2">
                {incoming.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl border border-gold/30 bg-gold/5 px-3 py-2">
                    <Avatar value={r.avatar} name={r.username} size={34} />
                    <p className="min-w-0 flex-1 truncate text-sm text-ink">
                      <span className="font-semibold">{r.username}</span> wants to be friends
                    </p>
                    <Button size="sm" onClick={() => void act(r.id, { action: "respond", requestId: r.id, accept: true }, `You and ${r.username} are now friends`)}>
                      <Check className="h-3.5 w-3.5" /> Accept
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void act(r.id, { action: "respond", requestId: r.id, accept: false }, "Request declined")}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
                {outgoing.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                    <Avatar value={r.avatar} name={r.username} size={34} />
                    <p className="min-w-0 flex-1 truncate text-sm text-muted">
                      Request sent to <span className="font-semibold text-ink">{r.username}</span>
                    </p>
                    <Button size="sm" variant="ghost" onClick={() => void act(r.id, { action: "remove", friendshipId: r.id }, "Request cancelled")}>
                      Cancel
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="font-display text-base font-bold text-ink">Find players</h2>
            <div className="mt-3 flex gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void search();
                }}
                placeholder="Username"
                maxLength={30}
                className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
                aria-label="Search players"
              />
              <Button loading={busy === "search"} onClick={() => void search()}>
                <Search className="h-4 w-4" />
              </Button>
            </div>
            {results ? (
              <ul className="mt-3 space-y-2">
                {results.length === 0 ? <li className="text-xs text-muted">No players found.</li> : null}
                {results.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                    <Avatar value={r.avatar} name={r.username} size={34} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/profile?u=${encodeURIComponent(r.username)}`} className="block truncate text-sm font-semibold text-ink hover:text-goldsoft">
                        {r.username}
                      </Link>
                      <p className="text-[11px] text-muted">
                        Lv {r.level} · {r.tier}
                      </p>
                    </div>
                    {r.friendship === "none" ? (
                      <Button size="sm" onClick={() => void act(r.id, { action: "request", userId: r.id }, `Friend request sent to ${r.username}`)}>
                        <UserPlus className="h-3.5 w-3.5" /> Add
                      </Button>
                    ) : r.friendship === "pending_in" ? (
                      <Badge tone="gold">Wants to add you</Badge>
                    ) : r.friendship === "pending_out" ? (
                      <Badge>Requested</Badge>
                    ) : (
                      <Badge tone="ok">Friends</Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="p-4">
            <h2 className="font-display text-base font-bold text-ink">Recently played</h2>
            {(recent.data?.recent ?? []).length === 0 ? (
              <p className="mt-2 text-xs text-muted">Players from your recent online matches show up here.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {(recent.data?.recent ?? []).map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                    <Avatar value={r.avatar} name={r.username} size={34} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/profile?u=${encodeURIComponent(r.username)}`} className="block truncate text-sm font-semibold text-ink hover:text-goldsoft">
                        {r.username}
                      </Link>
                      <p className="text-[11px] text-muted">Lv {r.level}</p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => void act(r.id, { action: "request", userId: r.id }, `Friend request sent to ${r.username}`)}>
                      <UserPlus className="h-3.5 w-3.5" /> Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
