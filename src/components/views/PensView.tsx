"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, Lock, ShoppingBag, Sparkles, X } from "lucide-react";
import { api, useAsync } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { audio } from "@/game/audio";
import { Badge, Button, Card, CoinIcon, Modal, PenPreview, RarityBadge, RARITY_STYLE, Spinner, StatBar, Tabs, useApp } from "@/components/shell";
import { RARITY_LABEL, RARITY_ORDER, type PenOwnershipView, type Rarity } from "@/shared/types";

type Tab = "collection" | "shop";
type Sort = "rarity" | "name" | "weight" | "speed" | "grip" | "length";

const RARITY_RANK: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
const norm = (v: number, lo: number, hi: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

export function penStats(p: PenOwnershipView) {
  const s = p.stats;
  return [
    { label: "Weight", value: norm(s.mass, 0.9, 1.5), hint: `${(s.mass * 6).toFixed(1)} g` },
    { label: "Launch speed", value: norm(s.power, 2050, 2650), hint: `${(s.power / 1000).toFixed(2)} m/s` },
    { label: "Grip", value: norm(s.friction, 0.22, 0.34), hint: s.friction.toFixed(2) },
    { label: "Bounce", value: norm(s.restitution, 0.45, 0.75), hint: s.restitution.toFixed(2) },
    { label: "Length", value: norm(s.length, 140, 180), hint: `${s.length} mm` },
  ];
}

export function PensView() {
  const params = useSearchParams();
  const { user, refresh, toast } = useApp();
  const initial = params.get("tab") === "shop" ? "shop" : "collection";
  const [tab, setTab] = useState<Tab>(initial);
  const [rarity, setRarity] = useState<Rarity | "all">("all");
  const [ownership, setOwnership] = useState<"all" | "owned" | "locked">("all");
  const [sort, setSort] = useState<Sort>("rarity");
  const [selected, setSelected] = useState<PenOwnershipView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pens, setPens] = useState<PenOwnershipView[] | null>(null);

  const loaded = useAsync<{ pens: PenOwnershipView[] }>((signal) => api("/api/pens", { signal }), [user?.id]);
  const list = pens ?? loaded.data?.pens ?? [];
  const loadout = user?.loadout ?? [];

  const visible = useMemo(() => {
    let out = list.filter((p) => (rarity === "all" ? true : p.rarity === rarity));
    if (tab === "shop") out = out.filter((p) => !p.owned);
    else if (ownership === "owned") out = out.filter((p) => p.owned);
    else if (ownership === "locked") out = out.filter((p) => !p.owned);
    const sorted = [...out];
    sorted.sort((a, b) => {
      switch (sort) {
        case "name":
          return a.name.localeCompare(b.name);
        case "weight":
          return b.stats.mass - a.stats.mass;
        case "speed":
          return b.stats.power - a.stats.power;
        case "grip":
          return b.stats.friction - a.stats.friction;
        case "length":
          return b.stats.length - a.stats.length;
        default:
          return RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || a.name.localeCompare(b.name);
      }
    });
    return sorted;
  }, [list, rarity, tab, ownership, sort]);

  const act = async (body: Record<string, unknown>, okMessage?: string) => {
    setBusy(String(body.action));
    try {
      const res = await api<{ pens: PenOwnershipView[] }>("/api/pens", { body });
      setPens(res.pens);
      if (selected) setSelected(res.pens.find((p) => p.id === selected.id) ?? null);
      if (okMessage) toast(okMessage, "ok");
      if (body.action === "buy") audio.reward();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const toggleLoadout = (pen: PenOwnershipView) => {
    const next = pen.inLoadout ? loadout.filter((id) => id !== pen.id) : [...loadout, pen.id];
    if (next.length === 0) {
      toast("Your loadout needs at least one pen", "error");
      return;
    }
    if (next.length > 5) {
      toast("A loadout holds up to 5 pens", "error");
      return;
    }
    void act({ action: "loadout", penIds: next }, pen.inLoadout ? "Removed from loadout" : "Added to loadout");
  };

  if (loaded.loading && !list.length) return <Spinner label="Opening the pencil case…" />;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <div className="flex flex-wrap items-end justify-between gap-3 relative z-10">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-wide text-ink">{tab === "shop" ? "Pen Shop" : "Pen Collection"}</h1>
          <p className="mt-1 text-sm text-muted">
            Pens are earned with coins from play – never real money. Every pen is a side-grade, so skill decides the match.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-line bg-panel2 px-3 py-1.5 text-sm">
          <CoinIcon />
          <span className="font-semibold text-ink">{(user?.coins ?? 0).toLocaleString()}</span>
        </div>
      </div>

      <div className="mt-4">
        <Tabs<Tab>
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "collection", label: "Collection", icon: <Sparkles className="h-4 w-4" /> },
            { id: "shop", label: "Shop", icon: <ShoppingBag className="h-4 w-4" /> },
          ]}
        />
      </div>

      <Card className="mt-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Loadout</h2>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 5 }).map((_, i) => {
              const id = loadout[i];
              const pen = id ? list.find((p) => p.id === id) : null;
              return pen ? (
                <div key={id} className="flex items-center gap-1 rounded-xl border border-gold/40 bg-gold/5 px-2 py-1">
                  <PenPreview penId={id} width={90} className="-rotate-12" />
                  <button onClick={() => toggleLoadout(pen)} className="rounded p-0.5 text-muted hover:text-ink" aria-label={`Remove ${pen.name} from loadout`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div key={`empty-${i}`} className="flex h-9 w-28 items-center justify-center rounded-xl border border-dashed border-line text-[11px] text-muted">
                  Empty
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-muted">Your loadout fills the pens-per-player you choose in a match (1, 3 or 5).</p>
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setRarity("all")}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${rarity === "all" ? "border-gold bg-gold/15 text-goldsoft" : "border-line text-muted hover:text-ink"}`}
        >
          All rarities
        </button>
        {RARITY_ORDER.map((r) => (
          <button
            key={r}
            onClick={() => setRarity(r)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${rarity === r ? "border-gold bg-gold/15 text-goldsoft" : "border-line text-muted hover:text-ink"}`}
          >
            {RARITY_LABEL[r]}
          </button>
        ))}
        <div className="flex-1" />
        {tab === "collection" ? (
          <select
            value={ownership}
            onChange={(e) => setOwnership(e.target.value as typeof ownership)}
            className="h-9 rounded-xl border border-line bg-panel2 px-3 text-xs text-ink outline-none"
            aria-label="Ownership filter"
          >
            <option value="all">All pens</option>
            <option value="owned">Owned</option>
            <option value="locked">Not owned</option>
          </select>
        ) : null}
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          className="h-9 rounded-xl border border-line bg-panel2 px-3 text-xs text-ink outline-none"
          aria-label="Sort pens"
        >
          <option value="rarity">Sort: Rarity</option>
          <option value="name">Sort: Name</option>
          <option value="weight">Sort: Weight</option>
          <option value="speed">Sort: Launch speed</option>
          <option value="grip">Sort: Grip</option>
          <option value="length">Sort: Length</option>
        </select>
      </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((pen) => (
          <button key={pen.id} onClick={() => setSelected(pen)} className="text-left group">
            <Card className={`h-full border p-4 transition group-hover:-translate-y-1 group-hover:border-gold/50 ${RARITY_STYLE[pen.rarity].ring} ${RARITY_STYLE[pen.rarity].glow}`}>
              <div className="flex items-center justify-between">
                <RarityBadge rarity={pen.rarity} />
                {pen.owned ? (
                  pen.inLoadout ? (
                    <Badge tone="gold">In loadout</Badge>
                  ) : (
                    <Badge tone="ok">Owned</Badge>
                  )
                ) : pen.locked ? (
                  <Badge>
                    <Lock className="h-3 w-3" /> Locked
                  </Badge>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                    <CoinIcon className="h-3.5 w-3.5" /> {pen.price.toLocaleString()}
                  </span>
                )}
              </div>
              <div className="my-3 flex justify-center">
                <PenPreview penId={pen.id} width={210} className="-rotate-12 transition group-hover:rotate-0" />
              </div>
              <h3 className="font-display text-sm font-bold text-ink">{pen.name}</h3>
              <div className="mt-2 space-y-1.5">
                {penStats(pen)
                  .slice(0, 3)
                  .map((s) => (
                    <StatBar key={s.label} label={s.label} value={s.value} hint={s.hint} />
                  ))}
              </div>
            </Card>
          </button>
        ))}
      </div>
      {visible.length === 0 ? <p className="mt-6 text-center text-sm text-muted">No pens match these filters.</p> : null}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.name ?? ""}>
        {selected ? (
          <div>
            <div className="flex items-center justify-between">
              <RarityBadge rarity={selected.rarity} />
              {selected.owned ? <Badge tone="ok">Owned</Badge> : null}
            </div>
            <div className="my-4 flex justify-center rounded-xl border border-line bg-[radial-gradient(circle_at_center,#2a2118_0%,#15120f_70%)] py-6">
              <PenPreview penId={selected.id} width={320} className="-rotate-12" />
            </div>
            <p className="text-sm leading-relaxed text-muted">{selected.description}</p>
            <div className="mt-4 space-y-2">
              {penStats(selected).map((s) => (
                <StatBar key={s.label} label={s.label} value={s.value} hint={s.hint} />
              ))}
            </div>
            <p className="mt-3 text-[11px] text-muted">{selected.requirement.label}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {!selected.owned ? (
                selected.canBuy ? (
                  <Button loading={busy === "buy"} disabled={(user?.coins ?? 0) < selected.price} onClick={() => void act({ action: "buy", penId: selected.id }, `${selected.name} unlocked!`)}>
                    <CoinIcon className="h-4 w-4" /> Buy for {selected.price.toLocaleString()}
                  </Button>
                ) : (
                  <Badge tone="danger">
                    <Lock className="h-3 w-3" /> {selected.price > 0 ? selected.requirement.label : "Earned, not sold"}
                  </Badge>
                )
              ) : (
                <>
                  <Button variant={selected.inLoadout ? "ghost" : "primary"} loading={busy === "loadout"} onClick={() => toggleLoadout(selected)}>
                    {selected.inLoadout ? "Remove from loadout" : "Add to loadout"}
                  </Button>
                  <Button
                    variant={selected.equipped ? "subtle" : "wood"}
                    loading={busy === "equip"}
                    disabled={selected.equipped}
                    onClick={() => void act({ action: "equip", penId: selected.id }, `${selected.name} equipped`)}
                  >
                    <Check className="h-4 w-4" /> {selected.equipped ? "Equipped" : "Equip as showcase"}
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
