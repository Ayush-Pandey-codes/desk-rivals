"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Bot, Check, Play, Plus, Swords, Target, Users, X } from "lucide-react";
import { api, useAsync } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { Badge, Button, Card, PenPreview, RarityBadge, Spinner, Tabs, useApp } from "@/components/shell";
import { DESK_LIST, PENS } from "@/shared/pens";
import { CHALLENGES } from "@/shared/progression";
import type { AiDifficulty, PenOwnershipView } from "@/shared/types";

type Tab = "single" | "local" | "practice" | "challenges";

const DIFFICULTIES: { id: AiDifficulty; name: string; text: string }[] = [
  { id: "easy", name: "Easy", text: "Loose aim and plenty of mistakes." },
  { id: "medium", name: "Medium", text: "Aims well and thinks about collisions." },
  { id: "hard", name: "Hard", text: "Predicts outcomes and hunts for knockouts." },
];

function Option({ active, onClick, title, text }: { active: boolean; onClick: () => void; title: string; text?: string }) {
  return (
    <button
      onClick={onClick}
      className={`relative overflow-hidden rounded-xl border px-3 py-2.5 text-left transition group ${
        active ? "border-gold/60 bg-gold/10 text-ink" : "border-line bg-panel2/60 text-muted hover:border-gold/30 hover:text-ink"
      }`}
    >
      <span className="absolute left-0 top-0 h-full w-[3px] bg-gold scale-x-0 group-hover:scale-x-100 active:scale-x-100 transition-transform origin-left" />
      <p className="text-sm font-semibold text-ink">{title}</p>
      {text ? <p className="mt-0.5 text-[11px] leading-snug text-muted">{text}</p> : null}
    </button>
  );
}

function PenPicker({
  pens,
  selected,
  max,
  onChange,
}: {
  pens: PenOwnershipView[];
  selected: string[];
  max: number;
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter((p) => p !== id));
    else if (max === 1) onChange([id]);
    else if (selected.length < max) onChange([...selected, id]);
  };
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {pens.map((p) => {
        const on = selected.includes(p.id);
        return (
          <button
            key={p.id}
            onClick={() => toggle(p.id)}
            className={`relative flex flex-col items-center rounded-xl border p-2 transition ${
              on ? "border-gold/70 bg-gold/10" : "border-line bg-panel2/50 hover:border-gold/30"
            }`}
          >
            <PenPreview penId={p.id} width={130} className="-rotate-12" />
            <span className="mt-1 line-clamp-1 text-[11px] font-medium text-ink">{p.name}</span>
            {on ? (
              <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-gold text-[#23190a]">
                <Check className="h-3 w-3" />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function PlaySetup() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, toast } = useApp();
  const initial = (params.get("tab") as Tab) || "single";
  const [tab, setTab] = useState<Tab>(["single", "local", "practice", "challenges"].includes(initial) ? initial : "single");
  const [teamSize, setTeamSize] = useState(3);
  const [deskId, setDeskId] = useState("oak");
  const [difficulty, setDifficulty] = useState<AiDifficulty>("medium");
  const [myPens, setMyPens] = useState<string[]>([]);
  const [players, setPlayers] = useState<{ name: string; penIds: string[] }[]>([{ name: "Player 2", penIds: [] }]);
  const [cpus, setCpus] = useState<AiDifficulty[]>([]);
  const [busy, setBusy] = useState(false);

  const pens = useAsync<{ pens: PenOwnershipView[] }>((signal) => api("/api/pens", { signal }), [user?.id]);
  const owned = useMemo(() => (pens.data?.pens ?? []).filter((p) => p.owned), [pens.data]);
  const progress = useAsync<{ challengesDone: string[] }>((signal) => api("/api/progression", { signal }), [user?.id]);

  useEffect(() => {
    if (user && myPens.length === 0) setMyPens(user.loadout.slice(0, teamSize));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    setMyPens((prev) => prev.slice(0, teamSize));
  }, [teamSize]);

  const fillPens = (ids: string[], n: number) => {
    const out = ids.slice(0, n);
    for (const p of owned) {
      if (out.length >= n) break;
      if (!out.includes(p.id)) out.push(p.id);
    }
    return out;
  };

  const start = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await api<{ match: { id: string } }>("/api/matches", { body });
      router.push(`/match/${res.match.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start the match", "error");
    } finally {
      setBusy(false);
    }
  };

  const startOffline = (mode: "single" | "practice" | "local") => {
    if (myPens.length < teamSize) {
      toast(`Pick ${teamSize} pen${teamSize > 1 ? "s" : ""} for your loadout`, "error");
      return;
    }
    if (mode === "local") {
      const localPlayers = players.map((p) => ({ name: p.name, penIds: fillPens(p.penIds, teamSize) }));
      void start({ mode, teamSize, deskId, penIds: myPens, localPlayers, aiOpponents: cpus });
    } else {
      void start({ mode, teamSize, deskId, difficulty, penIds: myPens });
    }
  };

  const startChallenge = (id: string) => {
    const def = CHALLENGES.find((c) => c.id === id);
    if (!def) return;
    let ids = fillPens(myPens, def.teamSize);
    if (def.allowedRarities) {
      const allowed = owned.filter((p) => def.allowedRarities!.includes(PENS[p.id].rarity)).map((p) => p.id);
      if (allowed.length < def.teamSize) {
        toast("You do not own enough pens of the required rarity", "error");
        return;
      }
      ids = allowed.slice(0, def.teamSize);
    }
    void start({ mode: "challenge", challengeId: id, penIds: ids });
  };

  if (pens.loading && !pens.data) return <Spinner label="Preparing the desk…" />;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-40" />
      <h1 className="font-display text-2xl font-bold tracking-wide text-ink relative z-10">Play</h1>
      <p className="mt-1 text-sm text-muted">Choose a mode, pick your pens and take the first shot.</p>
      <div className="mt-4">
        <Tabs<Tab>
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "single", label: "Single Player", icon: <Bot className="h-4 w-4" /> },
            { id: "local", label: "Local", icon: <Users className="h-4 w-4" /> },
            { id: "practice", label: "Practice", icon: <Target className="h-4 w-4" /> },
            { id: "challenges", label: "Challenges", icon: <Swords className="h-4 w-4" /> },
          ]}
        />
      </div>

      {tab === "challenges" ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {CHALLENGES.map((c) => {
            const done = progress.data?.challengesDone.includes(c.id) ?? false;
            return (
              <Card key={c.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-ink">{c.name}</h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{c.description}</p>
                  </div>
                  {done ? <Badge tone="ok">Completed</Badge> : <Badge tone="gold">+{c.reward.coins} coins</Badge>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-muted">
                  <Badge>{c.difficulty} rival</Badge>
                  <Badge>{c.teamSize}v{c.teamSize}</Badge>
                  {c.turnLimit ? <Badge>{c.turnLimit} flick{c.turnLimit > 1 ? "s" : ""}</Badge> : null}
                  {c.perfect ? <Badge tone="blue">Perfect match</Badge> : null}
                  {c.allowedRarities ? <Badge tone="blue">Common pens only</Badge> : null}
                </div>
                <div className="mt-4 flex-1" />
                <Button loading={busy} onClick={() => startChallenge(c.id)} variant={done ? "ghost" : "primary"}>
                  <Play className="h-4 w-4" /> {done ? "Replay" : "Start challenge"}
                </Button>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {tab !== "local" ? (
            <Card className="p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Rival difficulty</h2>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {DIFFICULTIES.map((d) => (
                  <Option key={d.id} active={difficulty === d.id} onClick={() => setDifficulty(d.id)} title={d.name} text={d.text} />
                ))}
              </div>
              {tab === "practice" ? <p className="mt-3 text-xs text-muted">Practice matches award no XP or coins and do not affect your record.</p> : null}
            </Card>
          ) : (
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Players on this device</h2>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={players.length >= 3}
                    onClick={() => setPlayers([...players, { name: `Player ${players.length + 2}`, penIds: [] }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add player
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={cpus.length >= 4 - players.length - 1}
                    onClick={() => setCpus([...cpus, "medium"])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add CPU
                  </Button>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted">Everyone picks from the pens owned by {user?.username ?? "this account"}.</p>
              <div className="mt-3 space-y-3">
                <div className="rounded-xl border border-line bg-panel2/40 p-3">
                  <p className="text-sm font-semibold text-ink">{user?.username ?? "You"} (host)</p>
                  <p className="text-[11px] text-muted">Uses your loadout below.</p>
                </div>
                {players.map((p, i) => (
                  <div key={i} className="rounded-xl border border-line bg-panel2/40 p-3">
                    <div className="flex items-center gap-2">
                      <input
                        value={p.name}
                        maxLength={18}
                        onChange={(e) => setPlayers(players.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))}
                        className="h-9 flex-1 rounded-lg border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
                        aria-label={`Player ${i + 2} name`}
                      />
                      <Button variant="danger" size="sm" onClick={() => setPlayers(players.filter((_, k) => k !== i))}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="mt-2">
                      <PenPicker
                        pens={owned}
                        selected={p.penIds}
                        max={teamSize}
                        onChange={(ids) => setPlayers(players.map((x, k) => (k === i ? { ...x, penIds: ids } : x)))}
                      />
                    </div>
                  </div>
                ))}
                {cpus.map((c, i) => (
                  <div key={`cpu-${i}`} className="flex items-center gap-2 rounded-xl border border-line bg-panel2/40 p-3">
                    <span className="text-sm font-semibold text-ink">CPU {i + 1}</span>
                    <div className="flex gap-1">
                      {DIFFICULTIES.map((d) => (
                        <button
                          key={d.id}
                          onClick={() => setCpus(cpus.map((x, k) => (k === i ? d.id : x)))}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium ${c === d.id ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted"}`}
                        >
                          {d.name}
                        </button>
                      ))}
                    </div>
                    <div className="flex-1" />
                    <Button variant="danger" size="sm" onClick={() => setCpus(cpus.filter((_, k) => k !== i))}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Pens per player</h2>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <Option key={n} active={teamSize === n} onClick={() => setTeamSize(n)} title={`${n}v${n}`} text={n === 1 ? "Duel" : n === 3 ? "Standard" : "Chaos"} />
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Desk</h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {DESK_LIST.map((d) => (
                <Option key={d.id} active={deskId === d.id} onClick={() => setDeskId(d.id)} title={d.name} text={d.description} />
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Your loadout</h2>
              <span className="text-xs text-muted">
                {myPens.length}/{teamSize} selected
              </span>
            </div>
            <div className="mt-3">
              <PenPicker pens={owned} selected={myPens} max={teamSize} onChange={setMyPens} />
            </div>
            <p className="mt-3 text-xs text-muted">
              Tip: grabbing a pen near its tip or cap adds spin. Heavier pens hit harder but launch slower.
            </p>
          </Card>

          <div className="flex justify-end">
            <Button size="lg" loading={busy} onClick={() => startOffline(tab)}>
              <Play className="h-5 w-5" /> Start match
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PenTag({ penId }: { penId: string }) {
  const spec = PENS[penId];
  if (!spec) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <RarityBadge rarity={spec.rarity} />
      <span className="text-xs text-ink">{spec.name}</span>
    </span>
  );
}
