"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Flag, Home, Loader2, Pause, Play, RotateCcw, Trophy, Volume2, VolumeX } from "lucide-react";
import { api, useRealtime } from "@/lib/api";
import { audio } from "@/game/audio";
import { Avatar, Badge, Button, Card, CoinIcon, Modal, Spinner, useApp } from "@/components/shell";
import { DESKS } from "@/shared/pens";
import { ACHIEVEMENT_MAP } from "@/shared/progression";
import type { Flick, MatchState, MatchSummary, MatchView as MatchViewData, RealtimeEvent, TurnResult } from "@/shared/types";
import type { HudState, MatchScene } from "@/game/MatchScene";

const SEAT_HEX = ["#f2c14e", "#5aa9ff", "#ff6b6b", "#5fe0a0"];

function modeLabel(mode: string): string {
  switch (mode) {
    case "single":
      return "Single Player";
    case "local":
      return "Local Match";
    case "practice":
      return "Practice";
    case "challenge":
      return "Training Challenge";
    case "online":
      return "Casual Online";
    case "ranked":
      return "Ranked";
    case "championship":
      return "Championship";
    default:
      return mode;
  }
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function MatchView({ id }: { id: string }) {
  const router = useRouter();
  const { user, settings, saveSettings, toast } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MatchScene | null>(null);
  const gameRef = useRef<{ destroy: (removeCanvas: boolean) => void } | null>(null);
  const aiTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(Date.now());
  const [view, setView] = useState<MatchViewData | null>(null);
  const [state, setState] = useState<MatchState | null>(null);
  const [hud, setHud] = useState<HudState>({ phase: "loading", power: 0, aiming: false, paused: false });
  const [summary, setSummary] = useState<MatchSummary | null>(null);
  const [votes, setVotes] = useState<number[]>([]);
  const [deadline, setDeadline] = useState(0);
  const [offset, setOffset] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await api<{ match: MatchViewData }>(`/api/matches/${id}`);
    setView(res.match);
    setState(res.match.state);
    setSummary(res.match.summary);
    setVotes(res.match.rematchVotes);
    setDeadline(res.match.turnDeadline);
    setOffset(res.match.serverTime - Date.now());
    return res.match;
  }, [id]);

  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load the match"));
  }, [load]);

  const onFlick = useCallback(
    async (flick: Flick, turnNumber: number) => {
      setSyncing(true);
      try {
        const res = await api<{ turn: TurnResult }>(`/api/matches/${id}`, { body: { action: "flick", turnNumber, flick } });
        sceneRef.current?.applyAuthoritativeTurn(res.turn);
      } catch (err) {
        toast(err instanceof Error ? err.message : "That flick was rejected", "error");
        try {
          const v = await load();
          sceneRef.current?.syncState(v.state, v.status);
        } catch {
          // ignore
        }
      } finally {
        setSyncing(false);
      }
    },
    [id, load, toast],
  );

  const onTurnEnd = useCallback(
    (turn: TurnResult) => {
      setState({ pens: turn.pens, turn: turn.turn, turnNumber: turn.turnNumber + 1, winner: turn.winner });
      setDeadline(Date.now() + offset + (view?.config.turnTimeMs ?? 0));
      if (turn.matchOver) {
        void load()
          .then((v) => {
            setSummary(v.summary);
            const mine = v.summary?.seats.find((s) => s.userId === user?.id);
            if (mine?.result === "win") audio.victory();
            else audio.defeat();
          })
          .catch(() => undefined);
        return;
      }
    },
    [load, offset, user?.id, view],
  );

  // Ask the server for the AI's move whenever it is an AI seat's turn – this
  // covers the opening turn, turns after a skip and chains of AI seats.
  const aiPending = useRef(false);
  const requestAiTurn = useCallback(() => {
    if (aiPending.current) return;
    aiPending.current = true;
    void api<{ turn: TurnResult }>(`/api/matches/${id}`, { body: { action: "ai" } })
      .then((res) => sceneRef.current?.applyAuthoritativeTurn(res.turn))
      .catch((err: unknown) => {
        toast(err instanceof Error ? err.message : "The rival could not move", "error");
        void load()
          .then((v) => sceneRef.current?.syncState(v.state, v.status))
          .catch(() => undefined);
      })
      .finally(() => {
        aiPending.current = false;
      });
  }, [id, load, toast]);

  useEffect(() => {
    if (!view || view.status !== "active" || !state || state.winner !== null || hud.phase !== "thinking") return;
    const seat = view.config.seats.find((s) => s.seat === state.turn);
    if (seat?.kind !== "ai") return;
    const t = setTimeout(requestAiTurn, 700 + Math.random() * 400);
    return () => clearTimeout(t);
  }, [view, state, hud.phase, requestAiTurn]);

  const flickRef = useRef(onFlick);
  flickRef.current = onFlick;
  const turnEndRef = useRef(onTurnEnd);
  turnEndRef.current = onTurnEnd;

  // Boot the Phaser renderer once the match data is available.
  useEffect(() => {
    if (!view || gameRef.current || !containerRef.current) return;
    let cancelled = false;
    let game: { destroy: (removeCanvas: boolean) => void } | null = null;
    (async () => {
      const Phaser = await import("phaser");
      const { MatchScene: Scene } = await import("@/game/MatchScene");
      if (cancelled || !containerRef.current) return;
      const scene = new Scene({
        config: view.config,
        state: view.state,
        mySeats: view.mySeats,
        reducedMotion: settings.reducedMotion,
        callbacks: {
          onHud: (h) => setHud(h),
          onFlick: (f, t) => flickRef.current(f, t),
          onTurnEnd: (t) => turnEndRef.current(t),
        },
      });
      const g = new Phaser.Game({
        parent: containerRef.current,
        backgroundColor: "#0e0b08",
        scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
        render: { antialias: true, powerPreference: "high-performance" },
        audio: { noAudio: true },
        banner: false,
        scene: [scene],
      });
      game = g;
      gameRef.current = g;
      sceneRef.current = scene;
    })().catch(() => setError("Could not start the game renderer"));
    return () => {
      cancelled = true;
      if (aiTimer.current) clearTimeout(aiTimer.current);
      game?.destroy(true);
      gameRef.current = null;
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.id]);

  useEffect(() => {
    sceneRef.current?.setReducedMotion(settings.reducedMotion);
  }, [settings.reducedMotion]);

  const onEvent = useCallback(
    (e: RealtimeEvent) => {
      const data = e.data as { turn?: TurnResult; matchId?: string | null; votes?: number[] } | null;
      if (e.type === "turn" && data?.turn) {
        sceneRef.current?.applyAuthoritativeTurn(data.turn);
        return;
      }
      if (e.type === "rematch") {
        setVotes(data?.votes ?? []);
        if (data?.matchId) router.replace(`/match/${data.matchId}`);
        return;
      }
      if (e.type === "sync" || e.type === "reset") {
        void load()
          .then((v) => sceneRef.current?.syncState(v.state, v.status))
          .catch(() => undefined);
        return;
      }
      if (e.type === "presence") void load().catch(() => undefined);
    },
    [load, router],
  );
  useRealtime([`match:${id}`], onEvent);

  const myTurn = !!view && !!state && view.mySeats.includes(state.turn);
  const online = view?.config.mode === "online" || view?.config.mode === "ranked";

  const passTurn = useCallback(async () => {
    try {
      const res = await api<{ match: MatchViewData }>(`/api/matches/${id}`, { body: { action: "pass" } });
      setView(res.match);
      setState(res.match.state);
      setDeadline(res.match.turnDeadline);
      setOffset(res.match.serverTime - Date.now());
      sceneRef.current?.syncState(res.match.state, res.match.status);
    } catch {
      // the server refused (timer not expired yet)
    }
  }, [id]);

  // Turn countdown; auto-passes when a player's own clock runs out.
  useEffect(() => {
    if (!view || view.status !== "active" || !view.config.turnTimeMs || !state || state.winner !== null) {
      setTimeLeft(0);
      return;
    }
    let fired = false;
    const update = () => {
      const left = Math.max(0, Math.ceil((deadline + offset - Date.now()) / 1000));
      if (left !== timeLeft) setTimeLeft(left);
      if (left === 0 && !fired && hud.phase === "aim" && view.mySeats.includes(state.turn)) {
        fired = true;
        void passTurn();
      }
    };
    update();
    const t = setInterval(update, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline, offset, view?.status, state?.turnNumber, hud.phase]);

  useEffect(() => {
    const t = setInterval(() => {
      const e = Math.floor((Date.now() - startedAt.current) / 1000);
      if (e !== elapsed) setElapsed(e);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const togglePause = () => {
    setPauseOpen((v) => {
      sceneRef.current?.setPaused(!v);
      return !v;
    });
  };

  const act = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    try {
      const res = await api<{ matchId?: string | null; votes?: number[] }>(`/api/matches/${id}`, { body });
      if (body.action === "rematch") {
        setVotes(res.votes ?? []);
        if (res.matchId) router.replace(`/match/${res.matchId}`);
        else toast("Rematch requested – waiting for your opponent", "info");
        return;
      }
      setPauseOpen(false);
      sceneRef.current?.setPaused(false);
      const v = await load();
      sceneRef.current?.syncState(v.state, v.status);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const leave = async () => {
    try {
      await api(`/api/matches/${id}`, { body: { action: online ? "forfeit" : "abandon" } });
    } catch {
      // leaving anyway
    }
    router.push(online ? "/online" : view?.config.mode === "championship" ? "/compete?tab=championship" : "/play");
  };

  const current = view?.config.seats.find((s) => s.seat === state?.turn);
  const banner = !state
    ? ""
    : state.winner !== null
      ? "Match over"
      : myTurn
        ? "Your turn"
        : current?.kind === "ai"
          ? `${current.name} is thinking…`
          : `${current?.name ?? "Rival"}'s turn`;
  const color = SEAT_HEX[(state?.turn ?? 0) % 4];

  return (
    <div className="relative h-[100dvh] w-full select-none overflow-hidden bg-[#0e0b08]">
      <div ref={containerRef} className="absolute inset-0 [&_canvas]:block [&_canvas]:touch-none" />

      {error ? (
        <div className="absolute inset-0 grid place-items-center p-6">
          <Card className="max-w-md p-6 text-center">
            <h1 className="font-display text-lg font-bold text-ink">Match unavailable</h1>
            <p className="mt-2 text-sm text-muted">{error}</p>
            <Button className="mt-4" onClick={() => router.push("/")}>
              <Home className="h-4 w-4" /> Back to menu
            </Button>
          </Card>
        </div>
      ) : null}

      {!view && !error ? (
        <div className="absolute inset-0 grid place-items-center">
          <Spinner label="Setting up the desk…" />
        </div>
      ) : null}

      {view && state ? (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 sm:p-3">
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                onClick={togglePause}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-panel/85 text-ink backdrop-blur hover:border-gold/40"
                aria-label="Pause"
              >
                <Pause className="h-4 w-4" />
              </button>
              <div className="hidden rounded-xl border border-line bg-panel/85 px-3 py-1.5 backdrop-blur sm:block">
                <p className="text-[10px] uppercase tracking-wider text-muted">{modeLabel(view.config.mode)}</p>
                <p className="text-xs font-semibold text-ink">{DESKS[view.config.deskId]?.name}</p>
              </div>
            </div>

            <div className="flex flex-col items-center gap-1">
              <div
                className="flex items-center gap-2 rounded-full border px-4 py-1.5 backdrop-blur"
                style={{ borderColor: `${color}88`, backgroundColor: "rgba(20,17,14,0.86)" }}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                <span className="text-xs font-semibold text-ink sm:text-sm">{banner}</span>
                {view.config.turnTimeMs > 0 && state.winner === null ? (
                  <span className={`ml-1 font-mono text-xs ${timeLeft <= 5 ? "text-danger" : "text-muted"}`}>{timeLeft}s</span>
                ) : null}
              </div>
              <span className="font-mono text-[10px] text-muted">{formatTime(elapsed)}</span>
            </div>

            <div className="pointer-events-auto flex items-center gap-2">
              <button
                onClick={() => void saveSettings({ muted: !settings.muted })}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-panel/85 text-ink backdrop-blur hover:border-gold/40"
                aria-label={settings.muted ? "Unmute" : "Mute"}
              >
                {settings.muted ? <VolumeX className="h-4 w-4 text-danger" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-14 flex flex-wrap justify-center gap-2 px-2 sm:top-16">
            {view.config.seats.map((s) => {
              const left = state.pens.filter((p) => p.seat === s.seat && p.alive).length;
              const active = state.turn === s.seat && state.winner === null;
              return (
                <div
                  key={s.seat}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 backdrop-blur transition ${
                    active ? "border-gold/60 bg-panel/95" : "border-line bg-panel/75"
                  } ${left === 0 ? "opacity-50" : ""}`}
                >
                  <Avatar value={s.avatar} name={s.name} size={28} />
                  <div className="min-w-0">
                    <p className="max-w-[120px] truncate text-xs font-semibold text-ink">
                      {s.name}
                      {view.mySeats.includes(s.seat) ? " (you)" : ""}
                    </p>
                    <div className="mt-0.5 flex gap-1">
                      {Array.from({ length: s.penIds.length }).map((_, i) => (
                        <span key={i} className={`h-1.5 w-3 rounded-full ${i < left ? "bg-gold" : "bg-zinc-700"}`} />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-3">
            {hud.aiming ? (
              <div className="w-64 rounded-xl border border-line bg-panel/90 p-2 backdrop-blur">
                <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-muted">
                  <span>Flick strength</span>
                  <span className="text-ink">{Math.round(hud.power * 100)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-panel2">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${hud.power * 100}%`,
                      background: hud.power < 0.5 ? "#6fe38a" : hud.power < 0.85 ? "#f2c14e" : "#ff5a4d",
                    }}
                  />
                </div>
              </div>
            ) : null}
            {!hud.aiming && hud.phase === "aim" && myTurn ? (
              <p className="rounded-full border border-line bg-panel/85 px-3 py-1 text-center text-xs text-muted backdrop-blur">
                Drag back from one of your pens and release to flick
              </p>
            ) : null}
            {!myTurn && online && timeLeft === 0 && state.winner === null ? (
              <div className="pointer-events-auto flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => void passTurn()}>
                  Skip opponent&apos;s turn
                </Button>
                <Button size="sm" variant="danger" onClick={() => void act("claim", { action: "claim" })}>
                  Claim win
                </Button>
              </div>
            ) : null}
            {syncing ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-panel/85 px-2 py-1 text-[10px] text-muted">
                <Loader2 className="h-3 w-3 animate-spin" /> syncing
              </span>
            ) : null}
          </div>

          <Modal open={pauseOpen} onClose={togglePause} title="Paused">
            <div className="space-y-3">
              <Button className="w-full" size="lg" onClick={togglePause}>
                <Play className="h-4 w-4" /> Resume
              </Button>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-panel2/40 px-3 py-2.5 text-sm text-ink">
                Mute sound
                <input
                  type="checkbox"
                  checked={settings.muted}
                  onChange={(e) => void saveSettings({ muted: e.target.checked })}
                  className="h-4 w-4 accent-[#e8b84a]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-panel2/40 px-3 py-2.5 text-sm text-ink">
                Reduced motion
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(e) => void saveSettings({ reducedMotion: e.target.checked })}
                  className="h-4 w-4 accent-[#e8b84a]"
                />
              </label>
              {state.winner === null ? (
                <Button className="w-full" variant="danger" loading={busy === "forfeit"} onClick={() => void act("forfeit", { action: "forfeit" })}>
                  <Flag className="h-4 w-4" /> {online ? "Forfeit match" : "Give up"}
                </Button>
              ) : null}
              <Button className="w-full" variant="ghost" onClick={() => void leave()}>
                <Home className="h-4 w-4" /> Leave match
              </Button>
            </div>
          </Modal>

          {hud.phase === "over" ? (
            summary ? (
              <Results
                summary={summary}
                mode={view.config.mode}
                userId={user?.id ?? ""}
                votes={votes}
                busy={busy}
                onRematch={() => void act("rematch", { action: "rematch" })}
                onMenu={() => void leave()}
                onNext={() => router.push("/compete?tab=championship")}
              />
            ) : (
              <div className="absolute inset-0 z-30 grid place-items-center bg-black/50">
                <Spinner label="Tallying results…" />
              </div>
            )
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Results({
  summary,
  mode,
  userId,
  votes,
  busy,
  onRematch,
  onMenu,
  onNext,
}: {
  summary: MatchSummary;
  mode: string;
  userId: string;
  votes: number[];
  busy: string | null;
  onRematch: () => void;
  onMenu: () => void;
  onNext: () => void;
}) {
  const mySeat = summary.seats.find((s) => s.userId === userId) ?? summary.seats[0];
  const reward = summary.rewards.find((r) => r.userId === userId);
  const outcome = mySeat.result;
  const online = mode === "online" || mode === "ranked";
  const winner = summary.seats.find((s) => s.seat === summary.winnerSeat);
  const champ = summary.championship;
  const challenge = summary.challenge;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm">
      <Card className="max-h-[92vh] w-full max-w-xl overflow-y-auto p-5">
        <div className="text-center">
          <Badge tone="gold">{modeLabel(mode)}</Badge>
          <h1
            className={`mt-2 font-display text-3xl font-black tracking-[0.14em] sm:text-4xl ${
              outcome === "win"
                ? "bg-gradient-to-b from-[#fff1c4] via-[#e8b84a] to-[#9a6a16] bg-clip-text text-transparent"
                : "text-muted"
            }`}
          >
            {outcome === "win" ? "VICTORY" : outcome === "loss" ? "DEFEAT" : "DRAW"}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {winner ? `${winner.name} wins in ${summary.turns} flicks` : "Nobody left on the desk"} · {formatTime(Math.round(summary.durationMs / 1000))}
          </p>
        </div>

        <div className="mt-4 space-y-2">
          {summary.seats.map((s) => (
            <div key={s.seat} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
              <Avatar value={s.avatar} name={s.name} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{s.name}</p>
                <p className="text-[11px] text-muted">
                  {s.eliminations} knockouts · {s.pensLeft}/{s.penIds.length} pens left
                </p>
              </div>
              {s.ratingDelta !== null ? (
                <span className={`text-xs font-semibold ${s.ratingDelta >= 0 ? "text-ok" : "text-danger"}`}>
                  {s.ratingDelta >= 0 ? "+" : ""}
                  {s.ratingDelta} SR
                </span>
              ) : null}
              <Badge tone={s.result === "win" ? "ok" : s.result === "loss" ? "danger" : "neutral"}>{s.result}</Badge>
            </div>
          ))}
        </div>

        {reward ? (
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-line bg-panel2/50 p-3 text-center">
              <p className="text-[11px] uppercase tracking-wider text-muted">XP gained</p>
              <p className="font-display text-xl font-bold text-ink">+{reward.xp}</p>
              {reward.levelAfter > reward.levelBefore ? (
                <p className="text-[11px] text-gold">Level {reward.levelBefore} → {reward.levelAfter}</p>
              ) : null}
            </div>
            <div className="rounded-xl border border-line bg-panel2/50 p-3 text-center">
              <p className="text-[11px] uppercase tracking-wider text-muted">Coins earned</p>
              <p className="inline-flex items-center gap-1 font-display text-xl font-bold text-ink">
                <CoinIcon className="h-4 w-4" /> +{reward.coins}
              </p>
              {reward.capped ? <p className="text-[10px] text-muted">Daily offline cap reached</p> : null}
            </div>
          </div>
        ) : null}

        {reward?.achievements.length ? (
          <div className="mt-3 rounded-xl border border-gold/40 bg-gold/5 p-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-goldsoft">Achievements unlocked</p>
            <ul className="mt-1 space-y-1">
              {reward.achievements.map((aid) => (
                <li key={aid} className="flex items-center gap-2 text-sm text-ink">
                  <Trophy className="h-4 w-4 text-gold" /> {ACHIEVEMENT_MAP[aid]?.name ?? aid}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {reward?.dailyCompleted.length ? (
          <p className="mt-3 text-xs text-muted">Daily challenge complete – claim the reward from the main menu.</p>
        ) : null}
        {challenge ? (
          <p className="mt-3 text-xs text-muted">
            Challenge “{challenge.name}”:{" "}
            {challenge.completed ? (challenge.firstTime ? `completed for the first time! +${challenge.coins} coins` : "completed again") : "not completed this time"}
          </p>
        ) : null}
        {champ ? (
          <p className="mt-3 text-xs text-goldsoft">
            {champ.champion ? "Champion! The Crimson Cup and the Legendary Championship Pen are yours." : champ.won ? "Round won – the bracket awaits." : "Knocked out of the championship."}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {mode !== "championship" ? (
            <Button onClick={onRematch} loading={busy === "rematch"} disabled={online && votes.includes(mySeat.seat)}>
              <RotateCcw className="h-4 w-4" />{" "}
              {online ? (votes.includes(mySeat.seat) ? "Waiting for opponent…" : "Rematch") : "Rematch"}
            </Button>
          ) : null}
          {champ?.won && !champ.champion ? <Button onClick={onNext}>Next round</Button> : null}
          <Button variant="ghost" onClick={onMenu}>
            <Home className="h-4 w-4" /> Return to menu
          </Button>
        </div>
      </Card>
    </div>
  );
}
