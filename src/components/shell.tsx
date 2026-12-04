"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Award,
  Gamepad2,
  Loader2,
  LogOut,
  Menu,
  PenTool,
  Settings,
  ShoppingBag,
  Swords,
  Trophy,
  User,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { api, setCookieOk, setSessionToken } from "@/lib/api";
import { audio } from "@/game/audio";
import { renderPenCanvas } from "@/game/render";
import { PENS } from "@/shared/pens";
import { levelProgress } from "@/shared/progression";
import {
  DEFAULT_SETTINGS,
  RARITY_LABEL,
  type AchievementDef,
  type ChallengeDef,
  type DailyProgressView,
  type Rarity,
  type UserSettings,
  type UserSummary,
} from "@/shared/types";

/** Shape of GET /api/progression. */
export interface ProgressionData {
  daily: DailyProgressView[];
  bonusClaimed: boolean;
  achievements: AchievementDef[];
  unlocked: string[];
  challenges: ChallengeDef[];
  challengesDone: string[];
}

/** Renders a pen with the same procedural painter the game scene uses. */
export function PenPreview({ penId, width = 180, className = "" }: { penId: string; width?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const spec = PENS[penId];
    const canvas = ref.current;
    if (!spec || !canvas) return;
    const scale = Math.max(2, Math.min(4, (width * 2) / (spec.stats.length + 14)));
    const src = renderPenCanvas(spec, scale);
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.drawImage(src, 0, 0);
  }, [penId, width]);
  return <canvas ref={ref} style={{ width, height: "auto" }} className={className} aria-hidden="true" />;
}

/* ---------------------------------------------------------------- state */

interface AppState {
  user: UserSummary | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (user: UserSummary | null) => void;
  settings: UserSettings;
  saveSettings: (patch: Partial<UserSettings>) => Promise<void>;
  toast: (message: string, kind?: "ok" | "error" | "info") => void;
}

const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

interface Toast {
  id: number;
  message: string;
  kind: "ok" | "error" | "info";
}

const LOGGED_OUT_KEY = "dr_logged_out";
const SETTINGS_KEY = "dr_settings";

function readLocalSettings(): UserSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const toast = useCallback((message: string, kind: "ok" | "error" | "info" = "info") => {
    const id = nextId.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3800);
  }, []);

  const load = useCallback(async (allowGuest: boolean) => {
    try {
      const loggedOut = typeof window !== "undefined" && window.localStorage.getItem(LOGGED_OUT_KEY) === "1";
      const res = await api<{ user: UserSummary | null; token?: string | null; cookie?: boolean }>(
        `/api/auth${!allowGuest || loggedOut ? "?guest=0" : ""}`,
      );
      setUser(res.user);
      // Keep the session token for browsers that refuse the session cookie.
      if (res.token) setSessionToken(res.token);
      if (typeof res.cookie === "boolean") setCookieOk(res.cookie);
      if (!res.user) setSessionToken(null);
      if (res.user) {
        setSettings(res.user.settings);
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(res.user.settings));
      } else {
        setSettings(readLocalSettings());
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    audio.setSettings(settings.sound, settings.music, settings.muted);
  }, [settings]);

  // Unlock audio on the first gesture and start the ambient music.
  useEffect(() => {
    const unlock = () => {
      audio.unlock();
      audio.startMusic();
    };
    const click = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest("button, a, [role=button]");
      if (el && !(el as HTMLButtonElement).disabled) audio.ui();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    document.addEventListener("click", click);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("click", click);
    };
  }, []);

  const refresh = useCallback(async () => {
    await load(true);
  }, [load]);

  const saveSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      if (typeof window !== "undefined") window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      if (user) {
        try {
          const res = await api<{ user: UserSummary }>("/api/profile", { body: { settings: next } });
          setUser(res.user);
        } catch (err) {
          toast(err instanceof Error ? err.message : "Could not save settings", "error");
        }
      }
    },
    [settings, user, toast],
  );

  const value: AppState = { user, loading, refresh, setUser, settings, saveSettings, toast };
  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto max-w-md rounded-xl border px-4 py-2.5 text-sm shadow-2xl backdrop-blur ${
              t.kind === "error"
                ? "border-danger/40 bg-[#2a1512]/95 text-[#ffb4ab]"
                : t.kind === "ok"
                  ? "border-ok/40 bg-[#12261c]/95 text-[#b5f0cf]"
                  : "border-line bg-panel/95 text-ink"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function markLoggedOut(loggedOut: boolean): void {
  if (typeof window === "undefined") return;
  if (loggedOut) window.localStorage.setItem(LOGGED_OUT_KEY, "1");
  else window.localStorage.removeItem(LOGGED_OUT_KEY);
}

/* ----------------------------------------------------------- primitives */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "wood" | "ghost" | "danger" | "subtle" | "glow";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
};

export function Button({ variant = "primary", size = "md", loading, className = "", children, disabled, ...rest }: ButtonProps) {
  const variants: Record<string, string> = {
    primary:
      "bg-gradient-to-b from-[#f3d27a] to-[#d9a531] text-[#23190a] font-semibold shadow-[0_1px_0_rgba(255,255,255,0.5)_inset,0_6px_20px_rgba(232,184,74,0.25)] hover:brightness-105",
    wood: "bg-gradient-to-b from-[#a06a3c] to-[#7a4c28] text-[#fff3e0] font-semibold shadow-[0_1px_0_rgba(255,255,255,0.2)_inset] hover:brightness-110",
    ghost: "border border-line bg-panel2/70 text-ink hover:border-gold/50 hover:bg-panel2",
    subtle: "text-muted hover:text-ink hover:bg-panel2/60",
    danger: "border border-danger/40 bg-danger/15 text-[#ffb4ab] hover:bg-danger/25",
    glow:
      "bg-gradient-to-b from-[#f3d27a] to-[#d9a531] text-[#23190a] font-semibold shadow-[0_0_0_rgba(232,184,74,0)] hover:shadow-[0_0_20px_rgba(232,184,74,0.45)] hover:bg-gradient-to-br hover:from-[#ffd978] hover:to-[#d9a531]",
  };
  const sizes: Record<string, string> = {
    sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
    md: "h-10 px-4 text-sm rounded-xl gap-2",
    lg: "h-12 px-6 text-base rounded-xl gap-2",
  };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`rounded-2xl border border-line bg-panel/90 shadow-[0_20px_50px_rgba(0,0,0,0.35)] ${className}`}>{children}</div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "gold" | "ok" | "danger" | "blue" }) {
  const tones = {
    neutral: "border-line bg-panel2 text-muted",
    gold: "border-gold/40 bg-gold/10 text-goldsoft",
    ok: "border-ok/40 bg-ok/10 text-[#9be7bd]",
    danger: "border-danger/40 bg-danger/10 text-[#ffb4ab]",
    blue: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tones[tone]}`}>{children}</span>;
}

export const RARITY_STYLE: Record<Rarity, { badge: string; ring: string; glow: string }> = {
  common: { badge: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300", ring: "border-zinc-600/50", glow: "" },
  uncommon: { badge: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300", ring: "border-emerald-500/40", glow: "" },
  rare: { badge: "border-sky-500/40 bg-sky-500/10 text-sky-300", ring: "border-sky-500/50", glow: "shadow-[0_0_24px_rgba(56,189,248,0.12)]" },
  epic: { badge: "border-violet-500/40 bg-violet-500/10 text-violet-300", ring: "border-violet-500/50", glow: "shadow-[0_0_28px_rgba(167,139,250,0.16)]" },
  legendary: { badge: "border-gold/50 bg-gold/10 text-goldsoft", ring: "border-gold/60", glow: "shadow-[0_0_34px_rgba(232,184,74,0.25)]" },
};

export function RarityBadge({ rarity }: { rarity: Rarity }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${RARITY_STYLE[rarity].badge}`}>
      {RARITY_LABEL[rarity]}
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
      <Loader2 className="h-4 w-4 animate-spin text-gold" />
      {label}
    </div>
  );
}

/** Vengeance UI-style kinetic loader: a ripple of dots that surges back and forth. */
export function KineticLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
      <div className="flex items-center gap-1">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <motion.div
            key={i}
            className="h-1 w-1.5 rounded-full bg-gold shadow-[0_0_8px_rgba(232,184,74,0.6)]"
            animate={{
              scaleY: [1, 0.4, 1],
              opacity: [1, 0.4, 1],
            }}
            transition={{
              duration: 0.8,
              repeat: Infinity,
              ease: "easeInOut",
              delay: i * 0.1,
            }}
          />
        ))}
      </div>
      {label}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold tracking-wide text-ink">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-panel2 hover:text-ink" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const AVATAR_STYLES: Record<string, string> = {
  ember: "from-amber-500 to-red-700",
  gold: "from-yellow-300 to-amber-600",
  jade: "from-emerald-400 to-teal-700",
  violet: "from-violet-400 to-indigo-800",
  rose: "from-pink-400 to-rose-800",
  slate: "from-slate-400 to-slate-700",
  ink: "from-blue-500 to-indigo-900",
  nib: "from-rose-500 to-purple-900",
  principal: "from-stone-300 to-stone-700",
  dummy: "from-zinc-500 to-zinc-800",
  cpu: "from-cyan-500 to-slate-800",
  local: "from-orange-400 to-amber-800",
};

export const AVATAR_PRESET_LIST = Object.keys(AVATAR_STYLES);

export function Avatar({ value, name, size = 40 }: { value: string | null | undefined; name: string; size?: number }) {
  const dim = { width: size, height: size };
  if (value && value.startsWith("data:image")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={value} alt={name} style={dim} className="rounded-full border border-line object-cover" />;
  }
  const key = value?.replace("preset:", "") ?? "ember";
  const initials = name
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div
      style={{ ...dim, fontSize: Math.max(10, size * 0.38) }}
      className={`flex shrink-0 items-center justify-center rounded-full border border-white/10 bg-gradient-to-br font-bold text-white shadow-inner ${AVATAR_STYLES[key] ?? AVATAR_STYLES.ember}`}
    >
      {initials || "?"}
    </div>
  );
}

export function CoinIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span className={`inline-block rounded-full bg-gradient-to-b from-[#ffe9a6] to-[#d49a22] shadow-[0_0_0_1.5px_#8a5a12_inset] ${className}`} />
  );
}

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const cls = size === "lg" ? "text-4xl sm:text-6xl" : size === "sm" ? "text-lg" : "text-xl";
  return (
    <span className={`font-display font-black tracking-[0.12em] ${cls}`}>
      <span className="bg-gradient-to-b from-[#fff1c4] via-[#e8b84a] to-[#9a6a16] bg-clip-text text-transparent drop-shadow-[0_2px_10px_rgba(232,184,74,0.35)]">
        DESK RIVALS
      </span>
    </span>
  );
}

export function StatBar({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-muted">{label}</span>
        {hint ? <span className="font-medium text-ink">{hint}</span> : null}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
        <div className="h-full rounded-full bg-gradient-to-r from-woodlight to-gold" style={{ width: `${Math.max(4, Math.min(100, value * 100))}%` }} />
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string; icon?: React.ReactNode }[]; active: T; onChange: (id: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-panel2/60 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
            active === t.id ? "bg-gradient-to-b from-[#f3d27a] to-[#d9a531] text-[#23190a]" : "text-muted hover:text-ink"
          }`}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ nav */

const NAV = [
  { href: "/play", label: "Play", icon: Gamepad2 },
  { href: "/online", label: "Online", icon: Wifi },
  { href: "/pens", label: "Pens", icon: PenTool },
  { href: "/compete", label: "Compete", icon: Trophy },
  { href: "/social", label: "Friends", icon: Users },
];

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, refresh } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);

  if (pathname.startsWith("/match/")) return null;

  const logout = async () => {
    await api("/api/auth", { body: { action: "logout" } }).catch(() => undefined);
    markLoggedOut(true);
    setSessionToken(null);
    setMenuOpen(false);
    await refresh();
    router.push("/auth");
  };

  const progress = user ? levelProgress(user.xp) : null;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line/80 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2" aria-label="Desk Rivals home">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#f3d27a] to-[#a06a16] text-[#23190a] shadow">
                <Swords className="h-4 w-4" />
              </span>
              <Logo size="sm" />
            </Link>
            <nav className="hidden items-center gap-1 md:flex">
              {NAV.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                      active ? "bg-gold/12 text-goldsoft" : "text-muted hover:bg-panel2 hover:text-ink"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link href="/pens?tab=shop" className="flex items-center gap-1.5 rounded-full border border-line bg-panel2 px-3 py-1 text-xs font-semibold text-ink hover:border-gold/40">
                  <CoinIcon />
                  {user.coins.toLocaleString()}
                </Link>
                <Link href="/profile" className="hidden items-center gap-2 rounded-full border border-line bg-panel2 py-1 pl-1 pr-3 sm:flex">
                  <Avatar value={user.avatar} name={user.username} size={26} />
                  <span className="text-xs font-semibold text-ink">Lv {progress?.level}</span>
                  <span className="max-w-[110px] truncate text-xs text-muted">{user.username}</span>
                </Link>
                <div className="relative">
                  <button
                    onClick={() => setMenuOpen((v) => !v)}
                    className="rounded-lg p-2 text-muted hover:bg-panel2 hover:text-ink"
                    aria-label="Account menu"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                  {menuOpen ? (
                    <div className="absolute right-0 mt-2 w-56 rounded-xl border border-line bg-panel p-1.5 shadow-2xl">
                      <div className="border-b border-line px-3 py-2">
                        <p className="truncate text-sm font-semibold text-ink">{user.username}</p>
                        <p className="text-xs text-muted">{user.isGuest ? "Guest account" : `${user.tier} · ${user.rating} SR`}</p>
                      </div>
                      <Link href="/profile" onClick={() => setMenuOpen(false)} className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-panel2">
                        <User className="h-4 w-4 text-muted" /> Profile
                      </Link>
                      <Link href="/pens?tab=shop" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-panel2">
                        <ShoppingBag className="h-4 w-4 text-muted" /> Shop
                      </Link>
                      <Link href="/compete" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-panel2">
                        <Award className="h-4 w-4 text-muted" /> Championship
                      </Link>
                      <Link href="/settings" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-panel2">
                        <Settings className="h-4 w-4 text-muted" /> Settings
                      </Link>
                      {user.isGuest ? (
                        <Link href="/auth" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-goldsoft hover:bg-panel2">
                          <User className="h-4 w-4" /> Create account
                        </Link>
                      ) : (
                        <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[#ffb4ab] hover:bg-panel2">
                          <LogOut className="h-4 w-4" /> Log out
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <Link href="/auth">
                <Button size="sm">Sign in</Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      {user ? (
        <nav className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-around border-t border-line bg-bg/95 backdrop-blur md:hidden">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className={`flex flex-col items-center gap-0.5 text-[10px] font-medium ${active ? "text-gold" : "text-muted"}`}>
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
          <button onClick={() => setDrawer((v) => !v)} className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-muted">
            <User className="h-5 w-5" />
            Account
          </button>
        </nav>
      ) : null}
      {drawer ? (
        <div className="fixed inset-x-0 bottom-14 z-40 border-t border-line bg-panel p-3 md:hidden">
          <div className="flex flex-wrap gap-2">
            <Link href="/profile" onClick={() => setDrawer(false)}>
              <Button variant="ghost" size="sm">
                Profile
              </Button>
            </Link>
            <Link href="/settings" onClick={() => setDrawer(false)}>
              <Button variant="ghost" size="sm">
                Settings
              </Button>
            </Link>
            <Link href="/pens?tab=shop" onClick={() => setDrawer(false)}>
              <Button variant="ghost" size="sm">
                Shop
              </Button>
            </Link>
            {user?.isGuest ? (
              <Link href="/auth" onClick={() => setDrawer(false)}>
                <Button size="sm">Create account</Button>
              </Link>
            ) : (
              <Button variant="danger" size="sm" onClick={logout}>
                Log out
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function Coins({ amount }: { amount: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-ink">
      <CoinIcon />
      {amount.toLocaleString()}
    </span>
  );
}
