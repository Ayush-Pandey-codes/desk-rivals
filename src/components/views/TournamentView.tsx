"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Crown, Play, Plus, Swords, Trophy, Users, X } from "lucide-react";
import { api } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, Empty, Spinner, useApp } from "@/components/shell";

interface TournamentData {
  id: string;
  name: string;
  hostId: string;
  size: number;
  status: "registration" | "active" | "completed";
  currentRound: number;
  bracket: any;
  createdAt: string;
}

interface Participant {
  userId: string;
  username: string;
  avatar: string | null;
  seed: number;
  eliminated: boolean;
  placement: number | null;
}

interface TournamentViewData {
  tournament: TournamentData;
  participants: Participant[];
  isHost: boolean;
  isRegistered: boolean;
}

export function TournamentView() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, toast } = useApp();
  const [data, setData] = useState<TournamentViewData | null>(null);
  const [busy, setBusy] = useState(false);

  const tournamentId = params.get("id");

  useEffect(() => {
    if (!tournamentId) return;
    void api<TournamentViewData>(`/api/tournament?id=${tournamentId}`).then(setData).catch(() => undefined);
  }, [tournamentId]);

  if (!data) return <Spinner label="Loading tournament…" />;

  const { tournament, participants, isHost, isRegistered } = data;
  const currentRound = tournament.bracket?.rounds?.[tournament.currentRound - 1] ?? null;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <div className="flex items-center justify-between gap-3 relative z-10">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-wide text-ink">{tournament.name}</h1>
          <p className="mt-1 text-sm text-muted">{tournament.size}-player bracket · {tournament.status}</p>
        </div>
        <Badge tone={tournament.status === "registration" ? "gold" : tournament.status === "active" ? "ok" : "neutral"}>
          {tournament.status === "registration" ? "Registering" : tournament.status === "active" ? "Live" : "Finished"}
        </Badge>
      </div>

      {tournament.status === "registration" && !isRegistered && !busy ? (
        <div className="mt-4 flex items-center gap-2">
          <Button onClick={() => void joinTournamentAction()}>
            <Plus className="h-4 w-4" /> Join Tournament
          </Button>
        </div>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {/* Participants */}
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Participants</h2>
            <span className="text-xs text-muted">{participants.length}/{tournament.size}</span>
          </div>
          <div className="space-y-2">
            {participants.map((p) => (
              <div key={p.userId} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/50 px-3 py-2">
                <Avatar value={p.avatar} name={p.username} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{p.username}</p>
                  <p className="text-[11px] text-muted">Seed #{p.seed} {p.eliminated ? "· eliminated" : ""}</p>
                </div>
                {p.placement ? (
                  <Badge tone="gold">#{p.placement}</Badge>
                ) : null}
              </div>
            ))}
            {participants.length < tournament.size && tournament.status === "registration" ? (
              <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                Waiting for more players…
              </div>
            ) : null}
          </div>
        </Card>

        {/* Bracket */}
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Bracket</h2>
            {isHost && tournament.status === "registration" && participants.length >= 2 ? (
              <Button size="sm" onClick={() => void startTournamentAction()}>
                <Swords className="h-3.5 w-3.5" /> Start
              </Button>
            ) : null}
          </div>
          {tournament.status === "registration" ? (
            <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
              Bracket will be generated when the tournament starts.
            </div>
          ) : currentRound ? (
            <div className="overflow-x-auto">
              <div className="flex gap-4">
                {currentRound.matches.map((m: any, i: number) => (
                  <div key={i} className="flex flex-col items-center gap-2 min-w-[180px]">
                    <div className="flex flex-col gap-1">
                      <div className={`text-center font-medium text-sm ${m.seatA ? "text-ink" : "text-muted"}`}>
                        {m.seatA ? participants.find((p) => p.userId === m.seatA)?.username ?? "TBD" : "TBD"}
                      </div>
                      <div className={`h-1 w-full rounded-full ${m.status === "active" ? "bg-gold" : "bg-panel2"}`}></div>
                      <div className={`text-center font-medium text-sm ${m.seatB ? "text-ink" : "text-muted"}`}>
                        {m.seatB ? participants.find((p) => p.userId === m.seatB)?.username ?? "TBD" : "TBD"}
                      </div>
                    </div>
                    {m.status === "active" && m.matchId && (() => {
                      const me = participants.find((p) => p.userId === user?.id);
                      const inMatch = m.seatA === user?.id || m.seatB === user?.id;
                      return (
                        <Button size="sm" onClick={() => router.push(`/match/${m.matchId}`)} disabled={!inMatch}>
                          {inMatch ? "Play Match" : "Watch"}
                        </Button>
                      );
                    })() || null}
                    {m.winner && (
                      <Badge tone="ok">{participants.find((p) => p.userId === m.winner)?.username} wins</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </Card>
      </div>

      {isHost && tournament.status === "completed" ? (
        <div className="mt-4 flex justify-center">
          <Button variant="ghost">View Final Results</Button>
        </div>
      ) : null}
    </div>
  );

  function joinTournamentAction() {
    setBusy(true);
    api(`/api/tournament?action=join`, { method: "POST", body: { tournamentId } })
      .then(() => {
        toast("Joined tournament", "ok");
        setBusy(false);
        // Refresh
        void api<TournamentViewData>(`/api/tournament?id=${tournamentId}`).then(setData);
      })
      .catch((err) => {
        toast(err instanceof Error ? err.message : "Could not join tournament", "error");
        setBusy(false);
      });
  }

  function startTournamentAction() {
    setBusy(true);
    api(`/api/tournament?action=start`, { method: "POST", body: { tournamentId } })
      .then(() => {
        toast("Tournament started", "ok");
        setBusy(false);
        void api<TournamentViewData>(`/api/tournament?id=${tournamentId}`).then(setData);
      })
      .catch((err) => {
        toast(err instanceof Error ? err.message : "Could not start tournament", "error");
        setBusy(false);
      });
  }
}
