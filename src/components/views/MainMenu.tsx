"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Bot,
  Check,
  Gift,
  Medal,
  PenTool,
  Settings,
  ShoppingBag,
  Sparkles,
  Swords,
  Target,
  Trophy,
  User,
  Users,
  Wifi,
} from "lucide-react";
import { api, useAsync } from "@/lib/api";
import { audio } from "@/game/audio";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Avatar, Badge, Button, Card, CoinIcon, Logo, useApp, type ProgressionData } from "@/components/shell";
import { levelProgress } from "@/shared/progression";

const MODES = [
  { href: "/play?tab=single", title: "Single Player", text: "Take on CPU rivals at three difficulty levels.", icon: Bot },
  { href: "/play?tab=local", title: "Local Multiplayer", text: "Two to four players share one device and take turns.", icon: Users },
  { href: "/online", title: "Online Multiplayer", text: "Casual and ranked matchmaking or private rooms with friends.", icon: Wifi },
  { href: "/play?tab=practice", title: "Practice", text: "A no-stakes warm-up desk. No rewards, no pressure.", icon: Target },
  { href: "/compete?tab=championship", title: "Championship", text: "Three knockout rounds, rising difficulty and the Crimson Cup.", icon: Trophy },
  { href: "/play?tab=challenges", title: "Training Challenges", text: "Precision puzzles with coin rewards.", icon: Swords },
];

const SECONDARY = [
  { href: "/pens?tab=collection", label: "Pen Collection", icon: PenTool },
  { href: "/pens?tab=shop", label: "Shop", icon: ShoppingBag },
  { href: "/compete?tab=leaderboard", label: "Leaderboard", icon: Medal },
  { href: "/social", label: "Friends", icon: Users },
  { href: "/profile", label: "Profile", icon: User },
  { href: "/settings", label: "Settings", icon: Settings },
];

function ModeLink({ href, title, text, icon: Icon }: { href: string; title: string; text: string; icon: any }) {
  return (
    <Link href={href} className="group block">
      <Card className="h-full p-5 transition group-hover:border-gold/50 group-hover:-translate-y-1">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-woodlight/30 bg-gradient-to-br from-[#3a2717] to-[#1d140c] text-gold group-hover:from-gold group-hover:to-[#d9a531]">
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold tracking-wide text-ink group-hover:text-goldsoft">{title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{text}</p>
          </div>
        </div>
        <div className="mt-4 w-full h-[2px] bg-gradient-to-r from-transparent via-gold/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      </Card>
    </Link>
  );
}

export function MainMenu() {
  const { user, refresh, toast } = useApp();
  const [claiming, setClaiming] = useState<string | null>(null);
  const progression = useAsync<ProgressionData>((signal) => api<ProgressionData>("/api/progression", { signal }), [user?.id]);
  const progress = user ? levelProgress(user.xp) : null;

  const claim = async (id: string) => {
    setClaiming(id);
    try {
      const res = await api<{ coins: number; xp: number; bonus: boolean }>("/api/progression", { body: { challengeId: id } });
      audio.reward();
      toast(`Claimed ${res.coins} coins${res.bonus ? " (daily bonus!)" : ""}`, "ok");
      await refresh();
      progression.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not claim", "error");
    } finally {
      setClaiming(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-4 sm:pt-6">
      <section className="relative overflow-hidden rounded-3xl border border-line">
        <AnimatedRays className="inset-0 -z-10" />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0d0b09]/98 via-[#0d0b09]/85 to-[#0d0b09]/40" aria-hidden="true" />
        <div className="relative grid gap-6 px-6 py-10 sm:px-10 sm:py-14 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <Badge tone="gold">
              <Sparkles className="h-3 w-3" /> Season 1 · The Classroom Cup
            </Badge>
            <div className="mt-4">
              <Logo size="lg" />
            </div>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#d9cfc1] sm:text-base">
              Flick your pens across the school desk, knock your rivals off the edge and be the last pen standing. Real
              rigid-body physics, a collectible arsenal and ranked online play.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/play">
                <Button size="lg">
                  <Swords className="h-5 w-5" /> Play
                </Button>
              </Link>
              <Link href="/online">
                <Button size="lg" variant="wood">
                  <Wifi className="h-5 w-5" /> Online Multiplayer
                </Button>
              </Link>
            </div>
            {user?.isGuest ? (
              <p className="mt-4 text-xs text-muted">
                You are playing as a guest – progress is saved on this device.{" "}
                <Link href="/auth" className="text-goldsoft underline">
                  Create an account
                </Link>{" "}
                to keep it forever and unlock ranked play.
              </p>
            ) : null}
          </div>

          {user ? (
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <Avatar value={user.avatar} name={user.username} size={52} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-ink">{user.username}</p>
                  <p className="text-xs text-muted">
                    Level {progress?.level} · {user.wins} wins · {user.tier}
                  </p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel2">
                    <div className="h-full rounded-full bg-gradient-to-r from-woodlight to-gold" style={{ width: `${progress?.pct ?? 0}%` }} />
                  </div>
                </div>
                <div className="flex items-center gap-1 rounded-full border border-line bg-panel2 px-3 py-1 text-xs font-semibold">
                  <CoinIcon />
                  {user.coins.toLocaleString()}
                </div>
              </div>
              <div className="mt-4 border-t border-line pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Gift className="h-3.5 w-3.5 text-gold" /> Daily challenges
                  </span>
                  <span className="text-[11px] text-muted">Resets 00:00 UTC</span>
                </div>
                {progression.loading && !progression.data ? (
                  <p className="text-xs text-muted">Loading…</p>
                ) : (
                  <ul className="space-y-2">
                    {(progression.data?.daily ?? []).map((d) => (
                      <li key={d.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel2/60 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-ink">{d.description}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-bg">
                              <div className="h-full rounded-full bg-gold" style={{ width: `${(d.progress / d.target) * 100}%` }} />
                            </div>
                            <span className="text-[10px] text-muted">
                              {d.progress}/{d.target}
                            </span>
                          </div>
                        </div>
                        {d.claimed ? (
                          <Badge tone="ok">
                            <Check className="h-3 w-3" /> Claimed
                          </Badge>
                        ) : d.complete ? (
                          <Button size="sm" loading={claiming === d.id} onClick={() => claim(d.id)}>
                            Claim +{d.coins}
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                            <CoinIcon className="h-3 w-3" /> {d.coins}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          ) : null}
        </div>
      </section>

      <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MODES.map((m) => (
          <ModeLink key={m.href} href={m.href} title={m.title} text={m.text} icon={m.icon} />
        ))}
      </section>

      <section className="mt-4 flex flex-wrap gap-2">
        {SECONDARY.map((s) => {
          const Icon = s.icon;
          return (
            <Link key={s.href} href={s.href}>
              <Button variant="ghost" size="sm">
                <Icon className="h-4 w-4 text-gold" /> {s.label}
              </Button>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
