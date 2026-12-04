"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, Copy, Crown, Gamepad2, LogOut, PenTool, Settings, Swords, Search, Trophy, User, UserPlus, Users, Wifi, X } from "lucide-react";
import { api, useAsync, useRealtime } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, Empty, KineticLoader, Spinner, useApp } from "@/components/shell";
import { tierColor } from "@/shared/progression";
import type { FriendView, InviteView, RealtimeEvent, RoomView } from "@/shared/types";

type QueueKind = "casual" | "ranked";

interface OnlineState {
  room: RoomView | null;
  queue: { status: "idle" | "searching" | "matched"; matchId: string | null; since: number | null; kind: QueueKind | null };
}

export function OnlineLobby() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, toast } = useApp();
  const [room, setRoom] = useState<RoomView | null>(null);
  const [friends, setFriends] = useState<FriendView[]>([]);
  const [invites, setInvites] = useState<InviteView[]>([]);
  const [searching, setSearching] = useState<QueueKind | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const joinedRef = useRef<string | null>(null);
  const searchStart = useRef<number>(0);
  const [queueSettings, setQueueSettings] = useState<Record<string, { teamSize: number; deskId: string; rounds: number; stakes: boolean }>>({
    casual: { teamSize: 1, deskId: "oak", rounds: 1, stakes: false },
    ranked: { teamSize: 1, deskId: "oak", rounds: 1, stakes: false },
  });

  const [commandOpen, setCommandOpen] = useState(false);
  const [commandFilter, setCommandFilter] = useState("");

  const adjustQueueSetting = (kind: QueueKind, field: "teamSize" | "rounds", delta: number) => {
    setQueueSettings((s) => {
      const cur = s[kind];
      let next = cur[field] + delta;
      if (field === "teamSize") next = Math.max(1, Math.min(5, next));
      if (field === "rounds") next = Math.max(1, Math.min(5, next));
      return { ...s, [kind]: { ...cur, [field]: next } };
    });
  };

  const toggleQueueStakes = (kind: QueueKind) => {
    setQueueSettings((s) => ({ ...s, [kind]: { ...s[kind], stakes: !s[kind].stakes } }));
  };

  const setQueueDesk = (kind: QueueKind, deskId: string) => {
    setQueueSettings((s) => ({ ...s, [kind]: { ...s[kind], deskId } }));
  };

  const load = useCallback(async () => {
    try {
      const [o, f, i] = await Promise.all([
        api<OnlineState>("/api/online"),
        api<{ friends: FriendView[] }>("/api/social?view=friends"),
        api<{ invites: InviteView[] }>("/api/social?view=invites"),
      ]);
      setRoom(o.room);
      setFriends(f.friends);
      setInvites(i.invites);
      if (o.queue.status === "matched" && o.queue.matchId) {
        router.push(`/match/${o.queue.matchId}`);
      } else if (o.queue.status === "searching" && o.queue.kind) {
        setSearching(o.queue.kind);
        searchStart.current = o.queue.since ?? Date.now();
      } else {
        setSearching(null);
      }
    } catch {
      // keep the last known state
    }
  }, [router]);

  const initial = useAsync<OnlineState>((signal) => api<OnlineState>("/api/online", { signal }), [user?.id]);
  useEffect(() => {
    if (initial.data) {
      setRoom(initial.data.room);
      if (initial.data.queue.status === "searching" && initial.data.queue.kind) {
        setSearching(initial.data.queue.kind);
        searchStart.current = initial.data.queue.since ?? Date.now();
      }
    }
  }, [initial.data]);
  useEffect(() => {
    void load();
  }, [load]);

  const onEvent = useCallback(
    (e: RealtimeEvent) => {
      const data = e.data as { matchId?: string } | null;
      if (e.type === "queue:matched" && data?.matchId) {
        router.push(`/match/${data.matchId}`);
        return;
      }
      if (e.type === "room:update" && data?.matchId) {
        router.push(`/match/${data.matchId}`);
        return;
      }
      void load();
    },
    [load, router],
  );
  useRealtime([`user:${user?.id ?? ""}`, room ? `room:${room.code}` : ""].filter(Boolean), onEvent);

  // Keep the queue alive while searching.
  useEffect(() => {
    if (!searching) return;
    const tick = setInterval(() => {
      setElapsed(Math.floor((Date.now() - searchStart.current) / 1000));
      void api<{ status: string; matchId: string | null }>("/api/online", { body: { action: "queue", kind: searching } })
        .then((res) => {
          if (res.status === "matched" && res.matchId) router.push(`/match/${res.matchId}`);
        })
        .catch(() => undefined);
    }, 5000);
    return () => clearInterval(tick);
  }, [searching, router]);

  // Skiper UI-style command palette: open with ⌘K / Ctrl+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
      if (e.key === "Escape" && commandOpen) setCommandOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commandOpen]);

  // Join a room from an invitation link.
  useEffect(() => {
    const code = params.get("room");
    if (!code || !user || joinedRef.current === code) return;
    joinedRef.current = code;
    void api<{ room: RoomView }>("/api/online", { body: { action: "join", code } })
      .then((res) => {
        setRoom(res.room);
        toast(`Joined room ${res.room.code}`, "ok");
      })
      .catch((err: unknown) => toast(err instanceof Error ? err.message : "Could not join the room", "error"));
  }, [params, user, toast]);

  const act = async (key: string, body: Record<string, unknown>, okMessage?: string) => {
    setBusy(key);
    try {
      const res = await api<Record<string, unknown>>("/api/online", { body });
      if (res.room) setRoom(res.room as RoomView);
      else if (body.action === "leave") setRoom(null);
      if (okMessage) toast(okMessage, "ok");
      if (typeof res.matchId === "string") router.push(`/match/${res.matchId}`);
      return res;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const adjustSetting = (field: "teamSize" | "maxPlayers" | "rounds", delta: number) => {
    const current = room?.settings?.[field] ?? (field === "maxPlayers" ? 2 : 1);
    let next = current + delta;
    if (field === "teamSize") next = Math.max(1, Math.min(5, next));
    if (field === "maxPlayers") next = Math.max(2, Math.min(4, next));
    if (field === "rounds") next = Math.max(1, Math.min(5, next));
    void act("settings", { action: "settings", [field]: String(next) });
  };

  const social = async (body: Record<string, unknown>, okMessage: string) => {
    setBusy(JSON.stringify(body));
    try {
      const res = await api<{ roomCode?: string | null }>("/api/social", { body });
      toast(okMessage, "ok");
      if (res.roomCode) {
        const joined = await api<{ room: RoomView }>("/api/online", { body: { action: "join", code: res.roomCode } });
        setRoom(joined.room);
      }
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const copyLink = () => {
    if (!room) return;
    const link = `${window.location.origin}/online?room=${room.code}`;
    void navigator.clipboard?.writeText(link).then(
      () => toast("Invite link copied", "ok"),
      () => toast(link, "info"),
    );
  };

  if (initial.loading && !initial.data && !room) return <Spinner label="Connecting…" />;

  const me = room?.members.find((m) => m.userId === user?.id);
  const isHost = !!me?.host;
  const canStart = !!room && room.members.length >= 2 && room.members.length <= (room.settings?.maxPlayers ?? 4) && room.members.every((m) => m.ready);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <div className="flex flex-wrap items-end justify-between gap-3 relative z-10">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-wide text-ink">Online Multiplayer</h1>
          <p className="mt-1 text-sm text-muted">Every match is simulated on the server – same physics, no cheating.</p>
        </div>
        {user ? (
          <Badge tone="gold">
            <span style={{ color: tierColor(user.tier) }}>{user.tier}</span> · {user.rating} SR
            {user.placementLeft > 0 ? ` · ${user.placementLeft} placement left` : ""}
          </Badge>
        ) : null}
      </div>

      {user?.isGuest ? (
        <Card className="mt-4 border-gold/30 p-3 text-xs text-muted">
          You are playing as a guest. Casual matches are open to everyone – create an account to unlock ranked play and
          keep your progress.
        </Card>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-gold" />
            <h2 className="font-display text-base font-bold text-ink">Matchmaking</h2>
          </div>
          <p className="mt-1 text-xs text-muted">Casual is a relaxed match on a desk of your choice. Ranked is a competitive match on Classic Oak that moves your skill rating. Pick your settings below before searching.</p>
          {searching ? (
            <div className="mt-4 rounded-xl border border-gold/40 bg-gold/5 p-4 text-center">
              <KineticLoader label="Searching…" />
              <p className="mt-2 text-sm font-semibold text-ink">Searching for a {searching} opponent…</p>
              <p className="text-xs text-muted">{elapsed}s elapsed</p>
              <Button className="mt-3" variant="ghost" size="sm" onClick={() => void act("cancel", { action: "cancel" }).then(() => setSearching(null))}>
                Cancel
              </Button>
            </div>
          ) : (
            <>
              <Button size="lg" variant="glow" loading={busy === "casual"} onClick={() => void act("casual", { action: "queue", kind: "casual", ...queueSettings.casual })}>
                <Swords className="h-4 w-4" /> Casual
              </Button>
              <Button size="lg" variant="glow" loading={busy === "ranked"} onClick={() => void act("ranked", { action: "queue", kind: "ranked", ...queueSettings.ranked })}>
                <Crown className="h-4 w-4" /> Ranked
              </Button>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-panel2/50 p-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Casual settings</h3>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-[10px] text-muted uppercase w-full">Pens per player</label>
                    <div className="flex items-center gap-1 w-full">
                      <button
                        onClick={() => void adjustQueueSetting("casual", "teamSize", -1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] hover:scale-110 transition-transform"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-xs font-semibold text-ink">{queueSettings.casual.teamSize}</span>
                      <button
                        onClick={() => void adjustQueueSetting("casual", "teamSize", 1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] hover:scale-110 transition-transform"
                      >
                        +
                      </button>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">1–5 pens per player</p>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-[10px] text-muted uppercase w-full">Desk</label>
                    <div className="flex gap-1 w-full">
                      {["oak", "walnut", "maple"].map((d) => (
                        <button
                          key={d}
                          onClick={() => void setQueueDesk("casual", d)}
                          className={`flex-1 rounded-lg px-2 py-1 text-xs font-medium text-center transition ${
                            queueSettings.casual.deskId === d ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted hover:bg-panel2/80"
                          }`}
                        >
                          {d.charAt(0).toUpperCase() + d.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-[10px] text-muted uppercase w-full">Rounds</label>
                    <div className="flex items-center gap-1 w-full">
                      <button
                        onClick={() => void adjustQueueSetting("casual", "rounds", -1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-xs font-semibold text-ink">
                        {queueSettings.casual.rounds === 1 ? "Single" : `Best of ${queueSettings.casual.rounds}`}
                      </span>
                      <button
                        onClick={() => void adjustQueueSetting("casual", "rounds", 1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                      >
                        +
                      </button>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">Single, Best of 3/5</p>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0 col-span-2">
                    <label className="text-[10px] text-muted uppercase w-full">Stakes</label>
                    <div className="flex gap-1 w-full">
                      <button
                        onClick={() => void toggleQueueStakes("casual")}
                        className={`flex-1 rounded-lg py-1.5 text-xs font-medium text-center transition ${
                          queueSettings.casual.stakes ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted hover:bg-panel2/80"
                        }`}
                      >
                        {queueSettings.casual.stakes ? "On" : "Off"}
                      </button>
                    </div>
                    {queueSettings.casual.stakes ? (
                      <p className="mt-0.5 text-[10px] text-goldsoft w-full">Winner takes a pen from each loser.</p>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-panel2/50 p-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Ranked settings</h3>
                <p className="mt-1 mb-2 text-[10px] text-muted">Competitive: Classic Oak desk, no stakes.</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-[10px] text-muted uppercase w-full">Pens per player</label>
                    <div className="flex items-center gap-1 w-full">
                      <button
                        onClick={() => void adjustQueueSetting("ranked", "teamSize", -1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] hover:scale-110 transition-transform"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-xs font-semibold text-ink">{queueSettings.ranked.teamSize}</span>
                      <button
                        onClick={() => void adjustQueueSetting("ranked", "teamSize", 1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] hover:scale-110 transition-transform"
                      >
                        +
                      </button>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">1–5 pens per player</p>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0 col-span-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-muted uppercase w-full">Desk</span>
                      <span className="flex-1 rounded-lg px-2 py-1 text-xs font-medium text-center border border-line bg-panel2 text-muted">Oak (fixed)</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-[10px] text-muted uppercase w-full">Rounds</label>
                    <div className="flex items-center gap-1 w-full">
                      <button
                        onClick={() => void adjustQueueSetting("ranked", "rounds", -1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-xs font-semibold text-ink">
                        {queueSettings.ranked.rounds === 1 ? "Single" : `Best of ${queueSettings.ranked.rounds}`}
                      </span>
                      <button
                        onClick={() => void adjustQueueSetting("ranked", "rounds", 1)}
                        className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                      >
                        +
                      </button>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">Single, Best of 3/5</p>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0 col-span-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-muted uppercase w-full">Stakes</span>
                      <span className="flex-1 rounded-lg px-2 py-1 text-xs font-medium text-center border border-line bg-panel2 text-muted">Off (fixed)</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted text-goldsoft">Stakes are disabled in ranked to keep ratings fair.</p>
                  </div>
                </div>
              </div>
              </div>
            </>
          )}
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-gold" />
            <h2 className="font-display text-base font-bold text-ink">Private room</h2>
          </div>
          {!room ? (
            <>
              <p className="mt-1 text-xs text-muted">Create a room and share the code or link, or join a friend&apos;s room.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button loading={busy === "create"} onClick={() => void act("create", { action: "create" })}>
                  Create room
                </Button>
                <div className="flex flex-1 gap-2">
                  <input
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="ROOM CODE"
                    maxLength={6}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 font-mono text-sm uppercase tracking-widest text-ink outline-none focus:border-gold/60"
                    aria-label="Room code"
                  />
                  <Button variant="ghost" loading={busy === "join"} disabled={codeInput.length < 6} onClick={() => void act("join", { action: "join", code: codeInput })}>
                    Join
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="mt-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-1 font-mono text-lg font-bold tracking-[0.3em] text-goldsoft">{room.code}</span>
                <Button size="sm" variant="ghost" onClick={copyLink}>
                  <Copy className="h-3.5 w-3.5" /> Copy invite link
                </Button>
                <div className="flex-1" />
                <Button size="sm" variant="danger" onClick={() => void act("leave", { action: "leave" })}>
                  <LogOut className="h-3.5 w-3.5" /> Leave
                </Button>
              </div>
              {isHost ? (
                <div className="mt-4 rounded-xl border border-line bg-panel2/50 p-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Room settings</h3>
                  <div className="mt-2 grid gap-4 sm:grid-cols-3">
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="text-[10px] text-muted uppercase w-full">Pens per player</label>
                      <div className="flex items-center gap-1 w-full">
                        <button
                          onClick={() => void adjustSetting("teamSize", -1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          −
                        </button>
                        <span className="w-8 text-center text-xs font-semibold text-ink">
                          {room.settings?.teamSize ?? 1}
                        </span>
                        <button
                          onClick={() => void adjustSetting("teamSize", 1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          +
                        </button>
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">1–5 pens per player</p>
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="text-[10px] text-muted uppercase w-full">Max players</label>
                      <div className="flex items-center gap-1 w-full">
                        <button
                          onClick={() => void adjustSetting("maxPlayers", -1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          −
                        </button>
                        <span className="w-8 text-center text-xs font-semibold text-ink">
                          {room.settings?.maxPlayers ?? 2}
                        </span>
                        <button
                          onClick={() => void adjustSetting("maxPlayers", 1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          +
                        </button>
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">2–4 players</p>
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="text-[10px] text-muted uppercase w-full">Desk</label>
                      <div className="flex gap-1 w-full">
                        {["oak", "walnut", "maple"].map((d) => (
                          <button
                            key={d}
                            onClick={() => void act("settings", { action: "settings", deskId: d })}
                            className={`flex-1 rounded-lg px-2 py-1 text-xs font-medium text-center transition ${
                              room.settings?.deskId === d ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted hover:bg-panel2/80"
                            }`}
                          >
                            {d.charAt(0).toUpperCase() + d.slice(1)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="text-[10px] text-muted uppercase w-full">Rounds</label>
                      <div className="flex items-center gap-1 w-full">
                        <button
                          onClick={() => void adjustSetting("rounds", -1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          −
                        </button>
                        <span className="w-8 text-center text-xs font-semibold text-ink">
                          {room.settings?.rounds === 1 ? "Single" : `Best of ${room.settings?.rounds ?? 1}`}
                        </span>
                        <button
                          onClick={() => void adjustSetting("rounds", 1)}
                          className="w-8 h-8 rounded-lg border border-line bg-panel2 flex items-center justify-center text-xs font-bold text-ink hover:bg-gold hover:text-[#23190a] transition"
                        >
                          +
                        </button>
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">Single, Best of 3/5</p>
                    </div>
                    <div className="flex flex-col gap-1 min-w-0 col-span-3">
                      <label className="text-[10px] text-muted uppercase w-full">Stakes</label>
                      <div className="flex gap-1 w-full">
                        <button
                          onClick={() => void act("settings", { action: "settings", stakes: "true" })}
                          className={`flex-1 rounded-lg py-1.5 text-xs font-medium text-center transition ${
                            room.settings?.stakes ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted hover:bg-panel2/80"
                          }`}
                        >
                          On
                        </button>
                        <button
                          onClick={() => void act("settings", { action: "settings", stakes: "false" })}
                          className={`flex-1 rounded-lg py-1.5 text-xs font-medium text-center transition ${
                            !room.settings?.stakes ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted hover:bg-panel2/80"
                          }`}
                        >
                          Off
                        </button>
                      </div>
                      {room.settings?.stakes ? (
                        <p className="mt-0.5 text-[10px] text-goldsoft w-full">Winner takes a pen from each loser.</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
              <ul className="mt-3 space-y-2">
                {room.members.map((m) => (
                  <li key={m.userId} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                    <Avatar value={m.avatar} name={m.username} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {m.username} {m.host ? <Crown className="inline h-3.5 w-3.5 text-gold" /> : null}
                      </p>
                      <p className="text-[11px] text-muted">
                        Lv {m.level} · {m.rating} SR {m.online ? "· online" : "· offline"}
                      </p>
                    </div>
                    <Badge tone={m.ready ? "ok" : "neutral"}>{m.ready ? "Ready" : "Not ready"}</Badge>
                  </li>
                ))}
                {room.members.length < 2 ? (
                  <li className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                    Waiting for a second player – share the code or invite a friend below.
                  </li>
                ) : null}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {!isHost ? (
                  <Button variant={me?.ready ? "ghost" : "primary"} loading={busy === "ready"} onClick={() => void act("ready", { action: "ready", ready: !me?.ready })}>
                    <Check className="h-4 w-4" /> {me?.ready ? "Not ready" : "Ready"}
                  </Button>
                ) : null}
                {isHost ? (
                  <Button disabled={!canStart} loading={busy === "start"} onClick={() => void act("start", { action: "start" })}>
                    <Swords className="h-4 w-4" /> Start match
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </Card>
      </div>

      {invites.length ? (
        <Card className="mt-4 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Match invitations</h2>
          <ul className="mt-2 space-y-2">
            {invites.map((inv) => (
              <li key={inv.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                <Avatar value={inv.fromAvatar} name={inv.fromUsername} size={34} />
                <p className="min-w-0 flex-1 truncate text-sm text-ink">
                  <span className="font-semibold">{inv.fromUsername}</span> invited you to room {inv.roomCode}
                </p>
                <Button size="sm" onClick={() => void social({ action: "inviteRespond", inviteId: inv.id, accept: true }, "Joined the room")}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void social({ action: "inviteRespond", inviteId: inv.id, accept: false }, "Invite declined")}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="mt-4 p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Friends</h2>
        {friends.length === 0 ? (
          <div className="mt-2">
            <Empty title="No friends yet" hint="Search for players in the Friends tab to add them." />
          </div>
        ) : (
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {friends.map((f) => (
              <li key={f.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                <div className="relative">
                  <Avatar value={f.avatar} name={f.username} size={34} />
                  <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-panel ${f.online ? "bg-ok" : "bg-zinc-600"}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{f.username}</p>
                  <p className="text-[11px] text-muted">{f.status === "in_match" ? "In a match" : f.online ? "Online" : "Offline"}</p>
                </div>
                <Button size="sm" variant="ghost" disabled={!room} onClick={() => void social({ action: "invite", userId: f.id }, `Invited ${f.username}`)}>
                  <UserPlus className="h-3.5 w-3.5" /> Invite
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );

  const commands = [
    { label: "Play", href: "/play", icon: Gamepad2 },
    { label: "Online", href: "/online", icon: Wifi },
    { label: "Compete", href: "/compete", icon: Trophy },
    { label: "Social", href: "/social", icon: Users },
    { label: "Pens", href: "/pens", icon: PenTool },
    { label: "Settings", href: "/settings", icon: Settings },
    { label: "Profile", href: "/profile", icon: User },
  ];

  const filtered = commands.filter((c) =>
    c.label.toLowerCase().includes(commandFilter.toLowerCase()),
  );

  return (
    <>
      {commandOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-start justify-center pt-16 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCommandOpen(false);
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="w-full max-w-md rounded-2xl border border-line bg-panel p-1 shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-center gap-2 rounded-xl border border-line bg-panel2 px-3 py-2">
              <Search className="h-4 w-4 text-muted" />
              <input
                autoFocus
                value={commandFilter}
                onChange={(e) => setCommandFilter(e.target.value)}
                placeholder="Jump to…"
                className="flex-1 bg-transparent text-ink outline-none text-sm"
                onKeyDown={(e) => {
                  if (e.key === "Escape") setCommandOpen(false);
                }}
              />
              <button
                onClick={() => setCommandOpen(false)}
                className="rounded p-1 text-muted hover:bg-panel2 hover:text-ink"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto py-1">
              {filtered.map((c) => {
                const Icon = c.icon;
                return (
                  <button
                    key={c.href}
                    onClick={() => {
                      setCommandOpen(false);
                      router.push(c.href);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-gold/10 hover:text-goldsoft"
                  >
                    <Icon className="h-4 w-4 text-muted" />
                    <span className="text-ink">{c.label}</span>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="px-3 py-2 text-xs text-muted">No matches</div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </>
  );
}


