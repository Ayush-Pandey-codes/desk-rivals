"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Crown, Medal, Play, Trophy, X } from "lucide-react";
import { api, useAsync } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, Empty, Spinner, Tabs, useApp } from "@/components/shell";
import { tierColor } from "@/shared/progression";
import type { ChampionshipView, LeaderboardView } from "@/shared/types";

type Tab = "championship" | "leaderboard";
type Scope = "global" | "weekly" | "monthly" | "friends";

const STATUS_TONE: Record<string, "neutral" | "gold" | "ok" | "danger"> = {
  pending: "neutral",
  active: "gold",
  won: "ok",
  lost: "danger",
};

export function CompeteView() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, toast } = useApp();
  const [tab, setTab] = useState<Tab>(params.get("tab") === "leaderboard" ? "leaderboard" : "championship");
  const [scope, setScope] = useState<Scope>("global");
  const [busy, setBusy] = useState<string | null>(null);

  const champ = useAsync<{ championship: ChampionshipView | null }>(
    (signal) => api("/api/compete?view=championship", { signal }),
    [user?.id, tab],
  );
  const board = useAsync<{ leaderboard: LeaderboardView }>(
    (signal) => api(`/api/compete?scope=${scope}`, { signal }),
    [user?.id, scope, tab],
  );

  const act = async (action: "start" | "next" | "abandon") => {
    setBusy(action);
    try {
      const res = await api<{ championship: ChampionshipView | null }>("/api/compete", { body: { action } });
      champ.reload();
      if (action !== "abandon" && res.championship?.nextMatchId) {
        router.push(`/match/${res.championship.nextMatchId}`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const c = champ.data?.championship ?? null;
  const current = c?.rounds[c.current];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <h1 className="font-display text-2xl font-bold tracking-wide text-ink relative z-10">Compete</h1>
      <p className="mt-1 text-sm text-muted">Win the Crimson Cup or climb the ranked ladder.</p>
      <div className="mt-4">
        <Tabs<Tab>
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "championship", label: "Championship", icon: <Trophy className="h-4 w-4" /> },
            { id: "leaderboard", label: "Leaderboard", icon: <Medal className="h-4 w-4" /> },
          ]}
        />
      </div>

      {tab === "championship" ? (
        champ.loading && !champ.data ? (
          <Spinner label="Loading the bracket…" />
        ) : (
          <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card className="p-5">
              {!c || c.status !== "active" ? (
                <div className="text-center">
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/40 bg-gold/10 text-gold">
                    <Trophy className="h-7 w-7" />
                  </span>
                  <h2 className="mt-3 font-display text-xl font-bold text-ink">
                    {c?.status === "won" ? "You lifted the Crimson Cup!" : c?.status === "lost" ? "Knocked out" : "The Classroom Cup"}
                  </h2>
                  <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                    {c?.status === "won"
                      ? "The legendary Championship Pen is yours. Start another run whenever you are ready."
                      : c?.status === "lost"
                        ? "Every champion was once a contender. Start a new run and take your revenge."
                        : "Three knockout rounds against rising rivals. Win them all to lift the Crimson Cup, earn the Legendary Championship Pen and a place in the trophy cabinet."}
                  </p>
                  <Button className="mt-5" size="lg" loading={busy === "start"} onClick={() => void act("start")}>
                    <Play className="h-4 w-4" /> {c ? "Start a new championship" : "Start championship"}
                  </Button>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold text-ink">Your bracket</h2>
                    <Badge tone="gold">Round {c.current + 1} of {c.rounds.length}</Badge>
                  </div>
                  <ol className="mt-4 space-y-3">
                    {c.rounds.map((r, i) => (
                      <li
                        key={r.name}
                        className={`flex items-center gap-3 rounded-xl border p-3 ${
                          r.status === "active" ? "border-gold/50 bg-gold/5" : "border-line bg-panel2/40"
                        }`}
                      >
                        <Avatar value={r.rivalAvatar} name={r.rivalName} size={44} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted">{r.name}</p>
                          <p className="truncate text-sm font-semibold text-ink">{r.rivalName}</p>
                          <p className="text-[11px] text-muted">
                            {r.difficulty} rival · +{r.coins} coins
                          </p>
                        </div>
                        <Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.status}</Badge>
                        {i > 0 ? <span className="sr-only">after round {i}</span> : null}
                      </li>
                    ))}
                  </ol>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {c.nextMatchId ? (
                      <Link href={`/match/${c.nextMatchId}`}>
                        <Button size="lg">
                          <Play className="h-4 w-4" /> Play {current?.name}
                        </Button>
                      </Link>
                    ) : (
                      <Button size="lg" loading={busy === "next"} onClick={() => void act("next")}>
                        <Play className="h-4 w-4" /> Start {current?.name}
                      </Button>
                    )}
                    <Button variant="danger" loading={busy === "abandon"} onClick={() => void act("abandon")}>
                      <X className="h-4 w-4" /> Abandon run
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="font-display text-base font-bold text-ink">Rewards</h2>
              <ul className="mt-3 space-y-2 text-sm text-muted">
                <li className="flex items-center justify-between">
                  <span>Quarterfinal win</span>
                  <span className="font-semibold text-ink">60 coins</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Semifinal win</span>
                  <span className="font-semibold text-ink">100 coins</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Grand Final win</span>
                  <span className="font-semibold text-ink">500 coins</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Champion</span>
                  <span className="font-semibold text-goldsoft">Crimson Cup + Legendary Pen</span>
                </li>
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-muted">
                A lost match ends the run, but there is no entry fee and no cooldown. Rival pens get tougher every
                round.
              </p>
            </Card>
          </div>
        )
      ) : (
        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            {(["global", "weekly", "monthly", "friends"] as Scope[]).map((s) => (
              <button
                key={s}
                onClick={() => setScope(s)}
                className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${
                  scope === s ? "border-gold bg-gold/15 text-goldsoft" : "border-line text-muted hover:text-ink"
                }`}
              >
                {s}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-muted">
              {scope === "global" ? "All-time skill rating" : scope === "friends" ? "You and your friends" : "Rating gained in ranked matches"}
            </span>
          </div>

          {board.loading && !board.data ? (
            <Spinner label="Loading standings…" />
          ) : board.data?.leaderboard.entries.length ? (
            <Card className="mt-4 overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-panel2/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">Player</th>
                    <th className="hidden px-3 py-2.5 sm:table-cell">Tier</th>
                    <th className="px-3 py-2.5 text-right">{scope === "global" || scope === "friends" ? "Rating" : "Gained"}</th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">Wins</th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">Losses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {board.data.leaderboard.entries.map((e) => {
                    const me = e.userId === user?.id;
                    return (
                      <tr key={e.userId} className={me ? "bg-gold/5" : "hover:bg-panel2/40"}>
                        <td className="px-3 py-2 font-semibold text-muted">{e.rank}</td>
                        <td className="px-3 py-2">
                          <Link href={`/profile?u=${encodeURIComponent(e.username)}`} className="flex items-center gap-2.5">
                            <Avatar value={e.avatar} name={e.username} size={30} />
                            <span>
                              <span className="block font-semibold text-ink">{e.username}</span>
                              <span className="block text-[11px] text-muted">Lv {e.level}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="hidden px-3 py-2 sm:table-cell">
                          <span className="text-xs font-semibold" style={{ color: tierColor(e.tier) }}>
                            {e.tier}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-ink">
                          {scope === "global" || scope === "friends" ? e.rating : `${e.gained > 0 ? "+" : ""}${e.gained}`}
                        </td>
                        <td className="hidden px-3 py-2 text-right text-muted md:table-cell">{e.wins}</td>
                        <td className="hidden px-3 py-2 text-right text-muted md:table-cell">{e.losses}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          ) : (
            <div className="mt-4">
              <Empty title="No ranked results yet" hint="Play a ranked match to appear on the weekly and monthly boards." />
            </div>
          )}

          {board.data?.leaderboard.me ? (
            <Card className="mt-3 flex items-center gap-3 p-3">
              <Crown className="h-5 w-5 text-gold" />
              <span className="text-sm text-muted">Your rank</span>
              <span className="font-display text-lg font-bold text-ink">#{board.data.leaderboard.me.rank}</span>
              <span className="text-sm text-muted">
                {board.data.leaderboard.me.rating} SR · {board.data.leaderboard.me.tier}
                {board.data.leaderboard.me.placementLeft > 0 ? ` · ${board.data.leaderboard.me.placementLeft} placement matches left` : ""}
              </span>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
