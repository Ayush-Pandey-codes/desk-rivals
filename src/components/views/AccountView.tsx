"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Award, Camera, Check, KeyRound, Lock, LogOut, Trophy, UserPlus, Volume2, VolumeX } from "lucide-react";
import { api, setSessionToken, useAsync } from "@/lib/api";
import { AnimatedRays } from "@/components/ui/animated-rays";
import { FaqAccordion } from "@/components/ui/faq-accordion";
import { audio } from "@/game/audio";
import {
  AVATAR_PRESET_LIST,
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  PenPreview,
  RarityBadge,
  Spinner,
  Tabs,
  markLoggedOut,
  useApp,
} from "@/components/shell";
import { PENS } from "@/shared/pens";
import { ACHIEVEMENTS, levelProgress, tierColor } from "@/shared/progression";
import type { PublicProfile, UserSettings, UserSummary } from "@/shared/types";

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-semibold text-ink">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="w-full accent-[#e8b84a]"
        aria-label={label}
      />
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-line bg-panel2/40 px-3 py-2.5">
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span className="block text-[11px] text-muted">{hint}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#e8b84a]" />
    </label>
  );
}

/* ------------------------------------------------------------- profile */

export function ProfileView() {
  const params = useSearchParams();
  const { user, refresh, toast } = useApp();
  const username = params.get("u");
  const profile = useAsync<{ profile: PublicProfile }>(
    (signal) => api(`/api/profile${username ? `?u=${encodeURIComponent(username)}` : ""}`, { signal }),
    [user?.id, username],
  );
  const [editing, setEditing] = useState(false);
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const p = profile.data?.profile;
  const isSelf = p?.friendship === "self";
  const progress = p ? levelProgress(p.xp) : null;

  useEffect(() => {
    if (p) {
      setBio(p.bio);
      setAvatar(p.avatar);
    }
  }, [p]);

  const save = async () => {
    setBusy("save");
    try {
      await api("/api/profile", { body: { bio, avatar } });
      toast("Profile updated", "ok");
      setEditing(false);
      profile.reload();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update profile", "error");
    } finally {
      setBusy(null);
    }
  };

  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 96;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96);
        setAvatar(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const friendAction = async (body: Record<string, unknown>, message: string) => {
    setBusy("friend");
    try {
      await api("/api/social", { body });
      toast(message, "ok");
      profile.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(null);
    }
  };

  if (profile.loading && !p) return <Spinner label="Loading profile…" />;
  if (profile.error || !p) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-10">
        <Empty title="Player not found" hint={profile.error ?? undefined} />
      </div>
    );
  }

  const favorite = PENS[p.favoritePen];
  const stats = [
    ["Wins", p.wins],
    ["Losses", p.losses],
    ["Win rate", `${p.winRate}%`],
    ["Matches", p.matches],
    ["Knockouts", p.eliminations],
    ["Perfect matches", p.perfectWins],
    ["Best streak", p.bestStreak],
    ["Rating", p.rating],
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 relative overflow-hidden">
      <AnimatedRays className="absolute inset-0 -z-10 opacity-30" />
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar value={editing ? avatar : p.avatar} name={p.username} size={84} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-ink">{p.username}</h1>
              <span className="text-xs font-semibold" style={{ color: tierColor(p.tier) }}>
                {p.tier}
              </span>
              {p.online ? <Badge tone="ok">Online</Badge> : null}
              {p.friendship === "friends" ? <Badge tone="gold">Friend</Badge> : null}
            </div>
            <p className="mt-1 text-sm text-muted">{p.bio || "No bio yet."}</p>
            <div className="mt-3 max-w-sm">
              <div className="mb-1 flex justify-between text-[11px] text-muted">
                <span>Level {progress?.level}</span>
                <span>
                  {progress?.current}/{progress?.needed} XP
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
                <div className="h-full rounded-full bg-gradient-to-r from-woodlight to-gold" style={{ width: `${progress?.pct ?? 0}%` }} />
              </div>
            </div>
          </div>
          {isSelf ? (
            <Button variant="ghost" onClick={() => setEditing((v) => !v)}>
              {editing ? "Close" : "Edit profile"}
            </Button>
          ) : p.friendship === "none" ? (
            <Button loading={busy === "friend"} onClick={() => void friendAction({ action: "request", userId: p.id }, "Friend request sent")}>
              <UserPlus className="h-4 w-4" /> Add friend
            </Button>
          ) : p.friendship === "pending_in" ? (
            <Button loading={busy === "friend"} onClick={() => void friendAction({ action: "respond", requestId: p.id, accept: true }, "Friend added")}>
              Accept request
            </Button>
          ) : p.friendship === "pending_out" ? (
            <Badge>Request sent</Badge>
          ) : null}
        </div>

        {editing ? (
          <div className="mt-5 border-t border-line pt-4">
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted" htmlFor="bio">
              Bio
            </label>
            <textarea
              id="bio"
              value={bio}
              maxLength={160}
              onChange={(e) => setBio(e.target.value)}
              rows={2}
              className="mt-2 w-full rounded-xl border border-line bg-bg p-3 text-sm text-ink outline-none focus:border-gold/60"
            />
            <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-muted">Avatar</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {AVATAR_PRESET_LIST.map((preset) => (
                <button
                  key={preset}
                  onClick={() => setAvatar(`preset:${preset}`)}
                  className={`rounded-full p-0.5 ${avatar === `preset:${preset}` ? "ring-2 ring-gold" : ""}`}
                  aria-label={`${preset} avatar`}
                >
                  <Avatar value={`preset:${preset}`} name={preset} size={38} />
                </button>
              ))}
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel2 px-3 text-xs text-ink hover:border-gold/40">
                <Camera className="h-4 w-4 text-gold" /> Upload
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
            </div>
            <Button className="mt-4" loading={busy === "save"} onClick={() => void save()}>
              <Check className="h-4 w-4" /> Save profile
            </Button>
          </div>
        ) : null}
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <Card key={label} className="p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
            <p className="mt-1 font-display text-xl font-bold text-ink">{value}</p>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-gold" />
            <h2 className="font-display text-base font-bold text-ink">Achievements ({p.achievements.length}/{ACHIEVEMENTS.length})</h2>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {ACHIEVEMENTS.map((a) => {
              const on = p.achievements.includes(a.id);
              return (
                <div key={a.id} className={`flex items-start gap-3 rounded-xl border p-3 ${on ? "border-gold/40 bg-gold/5" : "border-line bg-panel2/30 opacity-60"}`}>
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${on ? "bg-gold text-[#23190a]" : "bg-panel2 text-muted"}`}>
                    {on ? <Trophy className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{a.name}</p>
                    <p className="text-[11px] text-muted">{a.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          {favorite ? (
            <Card className="p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Favourite pen</h2>
              <div className="mt-2 flex flex-col items-center">
                <PenPreview penId={favorite.id} width={220} className="-rotate-12" />
                <div className="mt-2 flex items-center gap-2">
                  <RarityBadge rarity={favorite.rarity} />
                  <span className="text-sm font-semibold text-ink">{favorite.name}</span>
                </div>
              </div>
            </Card>
          ) : null}

          <Card className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Trophies</h2>
            {p.trophies.length === 0 ? (
              <p className="mt-2 text-xs text-muted">No trophies yet – win a Championship to earn the Crimson Cup.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {p.trophies.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl border border-gold/30 bg-gold/5 px-3 py-2">
                    <Trophy className="h-5 w-5 text-gold" />
                    <div>
                      <p className="text-sm font-semibold text-ink">{t.name}</p>
                      <p className="text-[11px] text-muted">Season {t.season}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Pens owned ({p.ownedPens.length})</h2>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {p.ownedPens.map((id) => (
                <div key={id} className="flex flex-col items-center rounded-xl border border-line bg-panel2/40 p-2">
                  <PenPreview penId={id} width={110} className="-rotate-12" />
                  <span className="mt-1 line-clamp-1 text-[10px] text-muted">{PENS[id]?.name}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-4">
        <h2 className="font-display text-base font-bold text-ink">Match history</h2>
        {p.history.length === 0 ? (
          <p className="mt-2 text-xs text-muted">No finished matches yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {p.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge tone={h.result === "win" ? "ok" : h.result === "loss" ? "danger" : "neutral"}>{h.result.toUpperCase()}</Badge>
                <span className="text-sm text-ink">vs {h.opponents.join(", ") || "Unknown"}</span>
                <span className="text-[11px] uppercase text-muted">{h.mode}</span>
                <span className="text-[11px] text-muted">{h.eliminations} knockouts</span>
                {h.ratingDelta !== null ? (
                  <span className={`text-[11px] font-semibold ${h.ratingDelta >= 0 ? "text-ok" : "text-danger"}`}>
                    {h.ratingDelta >= 0 ? "+" : ""}
                    {h.ratingDelta} SR
                  </span>
                ) : null}
                <span className="ml-auto text-[11px] text-muted">
                  +{h.xp} XP · +{h.coins} coins · {new Date(h.createdAt).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ settings */

export function SettingsView() {
  const router = useRouter();
  const { user, settings, saveSettings, refresh, toast } = useApp();
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setDraft(settings), [settings]);

  const update = (patch: Partial<UserSettings>) => {
    const nextDraft = { ...draft, ...patch };
    setDraft(nextDraft);
    audio.setSettings(nextDraft.sound, nextDraft.music, nextDraft.muted);
  };

  const changePassword = async () => {
    setBusy("pw");
    try {
      await api("/api/auth", { body: { action: "changePassword", currentPassword: current, newPassword: next } });
      toast("Password changed", "ok");
      setCurrent("");
      setNext("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not change password", "error");
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    await api("/api/auth", { body: { action: "logout" } }).catch(() => undefined);
    markLoggedOut(true);
    await refresh();
    router.push("/auth");
  };

  return (
    <div className="mx-auto max-w-2xl px-4 pb-24 pt-6">
      <h1 className="font-display text-2xl font-bold tracking-wide text-ink">Settings</h1>
      <Card className="mt-4 space-y-4 p-5">
        <div className="flex items-center gap-2">
          {draft.muted ? <VolumeX className="h-4 w-4 text-danger" /> : <Volume2 className="h-4 w-4 text-gold" />}
          <h2 className="font-display text-base font-bold text-ink">Sound</h2>
        </div>
        <Slider label="Sound effects" value={draft.sound} onChange={(v) => update({ sound: v })} />
        <Slider label="Music" value={draft.music} onChange={(v) => update({ music: v })} />
        <Toggle label="Mute everything" hint="Silences effects and music." checked={draft.muted} onChange={(v) => update({ muted: v })} />
        <Toggle label="Reduced motion" hint="Disables camera shake, zoom pulses, trails and floating text." checked={draft.reducedMotion} onChange={(v) => update({ reducedMotion: v })} />
      </Card>

      <Card className="mt-4 space-y-3 p-5">
        <h2 className="font-display text-base font-bold text-ink">Privacy</h2>
        <Toggle label="Allow friend requests" hint="Let other players send you friend requests." checked={draft.allowRequests} onChange={(v) => update({ allowRequests: v })} />
        <Toggle label="Show online status" hint="Friends can see when you are online or in a match." checked={draft.showStatus} onChange={(v) => update({ showStatus: v })} />
      </Card>

      <Button className="mt-4" size="lg" loading={busy === "save"} onClick={() => void saveSettings(draft).then(() => toast("Settings saved", "ok"))}>
        <Check className="h-4 w-4" /> Save settings
      </Button>

      <Card className="mt-6 p-5">
        <h2 className="font-display text-base font-bold text-ink">Account</h2>
        {user?.isGuest ? (
          <div className="mt-2">
            <p className="text-sm text-muted">You are using a guest account. Create a real account to keep your progress and unlock ranked play.</p>
            <Link href="/auth" className="mt-3 inline-block">
              <Button>Create account</Button>
            </Link>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-2 text-sm text-muted">
              <KeyRound className="h-4 w-4 text-gold" /> Change password
            </div>
            <input
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              placeholder="Current password"
              className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
              autoComplete="current-password"
            />
            <input
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="New password (8+ characters)"
              className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
              autoComplete="new-password"
            />
            <Button variant="ghost" loading={busy === "pw"} disabled={!current || next.length < 8} onClick={() => void changePassword()}>
              Update password
            </Button>
            <div className="border-t border-line pt-3">
              <Button variant="danger" onClick={() => void logout()}>
                <LogOut className="h-4 w-4" /> Log out
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- auth */

type AuthMode = "login" | "register" | "recover";

export function AuthView() {
  const router = useRouter();
  const { user, setUser, refresh, toast } = useApp();
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    try {
      const body =
        mode === "login"
          ? { action: "login", identifier: username, password }
          : mode === "register"
            ? { action: "register", username, email, password }
            : { action: "recover", identifier: username, recoveryCode, newPassword };
      const res = await api<{ user: UserSummary; recoveryCode?: string; token?: string }>("/api/auth", { body });
      markLoggedOut(false);
      if (res.token) setSessionToken(res.token);
      setUser(res.user);
      if (res.recoveryCode) setIssuedCode(res.recoveryCode);
      else {
        await refresh();
        toast(mode === "login" ? "Welcome back!" : "Password reset – you are signed in", "ok");
        router.push("/");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(false);
    }
  };

  if (issuedCode) {
    return (
      <div className="mx-auto max-w-md px-4 pb-24 pt-12">
        <Card className="p-6 text-center">
          <h1 className="font-display text-xl font-bold text-ink">Save your recovery code</h1>
          <p className="mt-2 text-sm text-muted">
            This is the only way to reset your password if you forget it. Write it down or store it somewhere safe.
          </p>
          <p className="mt-4 select-all rounded-xl border border-gold/40 bg-gold/10 px-3 py-3 font-mono text-base font-bold tracking-wider text-goldsoft">
            {issuedCode}
          </p>
          <Button
            className="mt-5"
            size="lg"
            onClick={() => {
              setIssuedCode(null);
              void refresh();
              router.push("/");
            }}
          >
            I have saved it
          </Button>
      </Card>

      <Card className="mt-4 p-4">
        <FaqAccordion
          title="Desk Rivals help"
          items={[
            {
              question: "How do I start a match?",
              answer: "Go to Play, pick a mode and your pens, then tap Start match. The CPU moves right after your flick.",
            },
            {
              question: "What are stakes?",
              answer: "In stakes matches, the winner takes a transferable pen from each loser. Starter pens can never be lost.",
            },
            {
              question: "How does ranked work?",
              answer: "Ranked uses Elo matchmaking on Classic Oak. Placement matches move your rating faster until you complete 5.",
            },
            {
              question: "Can I play without cookies?",
              answer: "Yes. The app falls back to a bearer token stored in localStorage when the browser refuses cookies.",
            },
          ]}
        />
      </Card>
    </div>
  );
}

  return (
    <div className="mx-auto max-w-md px-4 pb-24 pt-10">
      <Card className="p-6">
        <h1 className="font-display text-2xl font-bold text-ink">Desk Rivals account</h1>
        {user?.isGuest ? (
          <p className="mt-1 text-xs text-muted">
            You are currently playing as <span className="font-semibold text-ink">{user.username}</span>. Registering keeps
            all your pens, coins and progress.
          </p>
        ) : null}
        <div className="mt-4">
          <Tabs<AuthMode>
            active={mode}
            onChange={setMode}
            tabs={[
              { id: "login", label: "Log in" },
              { id: "register", label: "Register" },
              { id: "recover", label: "Recover" },
            ]}
          />
        </div>
        <div className="mt-4 space-y-3">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={mode === "register" ? "Username (3-20 letters, numbers, _)" : "Username or email"}
            className="h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
            autoComplete="username"
          />
          {mode === "register" ? (
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (optional)"
              type="email"
              className="h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
              autoComplete="email"
            />
          ) : null}
          {mode === "recover" ? (
            <>
              <input
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                placeholder="Recovery code (RIVALS-XXXX-XXXX-XXXX)"
                className="h-11 w-full rounded-xl border border-line bg-bg px-3 font-mono text-sm uppercase text-ink outline-none focus:border-gold/60"
              />
              <input
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ characters)"
                type="password"
                className="h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
                autoComplete="new-password"
              />
            </>
          ) : (
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
              placeholder={mode === "register" ? "Password (8+ characters)" : "Password"}
              type="password"
              className="h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-gold/60"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
            />
          )}
          <Button className="w-full" size="lg" loading={busy} onClick={() => void submit()}>
            {mode === "login" ? "Log in" : mode === "register" ? "Create account" : "Reset password"}
          </Button>
          {process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? (
            <div className="mt-4">
                <Button
                className="w-full"
                size="lg"
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                onClick={() => void (window.location.href = "/api/auth/google")}
              >
                Continue with Google
              </Button>
            </div>
          ) : null}
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-muted">
          Passwords are hashed with scrypt and sessions use HTTP-only cookies. We never share your data with third
          parties.
        </p>
      </Card>
    </div>
  );
}
