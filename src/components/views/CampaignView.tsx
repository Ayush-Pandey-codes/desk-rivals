"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, Play, Sword, Trophy, X } from "lucide-react";
import { api } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, Empty, Spinner, useApp } from "@/components/shell";
import { CAMPAIGN_RIVALS, type CampaignRival } from "@/shared/progression";

export function CampaignView() {
  const router = useRouter();
  const { user, toast } = useApp();
  const [state, setState] = useState<{
    currentRivalIndex: number;
    beatenRivals: string[];
    completed: boolean;
    currentRival: CampaignRival | null;
    totalRivals: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api<typeof state>("/api/campaign").then(setState).catch(() => undefined);
  }, []);

  if (!state) return <Spinner label="Loading campaign…" />;

  const current = state.currentRival;
  const beatenCount = state.beatenRivals.length;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <h1 className="font-display text-2xl font-bold tracking-wide text-ink relative z-10">Solo Campaign</h1>
      <p className="mt-1 text-sm text-muted">Climb the bench. Beat each rival, take their pen, unlock the next.</p>

      <div className="mt-5 space-y-4">
        <div className="rounded-xl border border-line bg-panel p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">Campaign Progress</h2>
              <p className="mt-1 text-sm text-muted">{beatenCount} of {state.totalRivals} rivals defeated</p>
            </div>
            <Badge tone={state.completed ? "ok" : "gold"}>
              {state.completed ? "Champion" : `Rival ${state.currentRivalIndex + 1}`}
            </Badge>
          </div>
          <div className="mt-4 h-2 bg-panel2 rounded-full overflow-hidden">
            <div
              className={`h-full bg-gradient-to-r from-gold to-goldsoft transition duration-500`}
              style={{ width: `${Math.min(100, (beatenCount / state.totalRivals)) * 100}%` }}
            />
          </div>
        </div>

        {state.completed ? (
          <Card className="p-5 text-center">
            <Trophy className="mx-auto h-12 w-12 text-goldsoft mb-3" />
            <h2 className="font-display text-xl font-bold text-ink">Campaign Complete!</h2>
            <p className="mt-2 text-sm text-muted">You defeated every rival on the bench and claimed every pen.</p>
            <Button variant="ghost" onClick={() => void toast("Campaign already conquered", "info")}>
              Replay
            </Button>
          </Card>
        ) : current ? (
          <Card className="p-5">
            <div className="flex items-center gap-4 mb-4">
              <div className="flex h-20 w-20 items-center justify-center rounded-full border border-gold/40 bg-gold/10">
                <Avatar value={current.avatar} name={current.name} size={64} />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-ink">{current.name}</h2>
                <Badge>{current.difficulty} rival</Badge>
                <p className="mt-1 text-sm text-muted">Pen: {current.penName} · Desk: {current.deskId.charAt(0).toUpperCase() + current.deskId.slice(1)}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                size="lg"
                loading={busy}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await api<{ matchId: string; rival: CampaignRival }>("/api/campaign", { body: { action: "start" } });
                    toast(`Face ${current.name} for their ${current.penName}`, "ok");
                    router.push(`/match/${res.matchId}`);
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Could not start campaign match", "error");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Play className="h-4 w-4" /> Challenge {current.name}
              </Button>
              <p className="text-[10px] text-muted">
                Stakes on: win and take {current.penName}. Lose and your pen stays yours (starter pens are safe).
              </p>
            </div>
          </Card>
        ) : null}

        <Card className="p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Rivals</h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {CAMPAIGN_RIVALS.map((r) => {
              const beaten = state.beatenRivals.includes(r.id);
              const current = state.currentRival?.id === r.id;
              const upcoming = !beaten && !current;
              return (
                <div key={r.id} className={`rounded-xl border p-3 transition group ${
                  beaten
                    ? "border-ok bg-ok/10"
                    : current
                      ? "border-gold bg-gold/10"
                      : upcoming
                        ? "border-line bg-panel2/50 hover:border-gold/30 group-hover:shadow-[0_0_20px_rgba(232,184,74,0.2)]"
                        : "border-zinc-600/30 bg-zinc-600/10"
                }`}>
                  <div className="flex items-center gap-2 mb-1">
                    <Avatar value={r.avatar} name={r.name} size={24} />
                    <span className="text-xs font-semibold text-ink">{r.name}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Badge tone={beaten ? "ok" : current ? "gold" : "neutral"}>
                      {beaten ? "Defeated" : current ? "Current" : upcoming ? "Locked" : "Gone"}
                    </Badge>
                  </div>
                  {beaten ? (
                    <Badge tone="gold">{r.penName} won</Badge>
                  ) : null}
                </div>
              );
            })}
          </div>
              </Card>
      </div>
    </div>
  );
}

