import type { AchievementDef, AiDifficulty, ChallengeDef, ChampionshipRoundDef, DailyChallengeDef, MatchMode } from "./types";

/* ------------------------------------------------------------------- xp */

export const MAX_LEVEL = 60;

/** Level curve: level L needs 120 * (L-1)^2 total XP. */
export function levelForXp(xp: number): number {
  return Math.min(MAX_LEVEL, Math.floor(Math.sqrt(Math.max(0, xp) / 120)) + 1);
}

export function xpForLevel(level: number): number {
  return 120 * (level - 1) * (level - 1);
}

export function levelProgress(xp: number): { level: number; current: number; needed: number; pct: number } {
  const level = levelForXp(xp);
  if (level >= MAX_LEVEL) return { level, current: 0, needed: 0, pct: 100 };
  const start = xpForLevel(level);
  const end = xpForLevel(level + 1);
  const current = xp - start;
  const needed = end - start;
  return { level, current, needed, pct: Math.max(0, Math.min(100, (current / needed) * 100)) };
}

export function levelUpCoins(level: number): number {
  return 40 + level * 10;
}

/* --------------------------------------------------------------- rewards */

export interface RewardContext {
  mode: MatchMode;
  won: boolean;
  eliminations: number;
  difficulty?: AiDifficulty | null;
}

export function computeMatchReward(ctx: RewardContext): { xp: number; coins: number } {
  if (ctx.mode === "practice") return { xp: 0, coins: 0 };
  const elim = Math.min(Math.max(0, ctx.eliminations), 8);
  const d = ctx.difficulty ?? "medium";
  switch (ctx.mode) {
    case "single": {
      const base = d === "easy" ? [30, 22] : d === "medium" ? [45, 34] : [65, 50];
      return ctx.won ? { xp: base[0] + elim * 2, coins: base[1] + elim } : { xp: 10, coins: 4 };
    }
    case "local":
      return ctx.won ? { xp: 14, coins: 8 } : { xp: 6, coins: 2 };
    case "challenge":
      return { xp: 10, coins: 5 };
    case "online":
      return ctx.won ? { xp: 60 + elim * 2, coins: 40 + elim } : { xp: 20, coins: 10 };
    case "ranked":
      return ctx.won ? { xp: 90 + elim * 2, coins: 60 + elim } : { xp: 30, coins: 15 };
    case "championship":
      return ctx.won ? { xp: 40, coins: 25 } : { xp: 12, coins: 5 };
    default:
      return { xp: 0, coins: 0 };
  }
}

/** Daily cap on coins earned in offline modes (anti-grind). */
export const OFFLINE_DAILY_COIN_CAP = 1500;

/* ---------------------------------------------------------- achievements */

export interface AchievementStats {
  wins: number;
  losses: number;
  matches: number;
  eliminations: number;
  perfectWins: number;
  hardAiWins: number;
  rankedWins: number;
  bestStreak: number;
  championships: number;
  challengesDone: number;
  dailyClaims: number;
  level: number;
  coinsEarned: number;
  friends: number;
  legendaryPens: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first_win", name: "First Victory", description: "Win your first match.", icon: "trophy", coins: 60, xp: 40 },
  { id: "wins_10", name: "Ten Down", description: "Win 10 matches.", icon: "medal", coins: 150, xp: 100 },
  { id: "wins_100", name: "Centurion", description: "Win 100 matches.", icon: "crown", coins: 800, xp: 500 },
  { id: "champion", name: "Championship Winner", description: "Lift the Crimson Cup.", icon: "cup", coins: 600, xp: 400 },
  { id: "perfect", name: "Perfect Match", description: "Win without losing a single pen.", icon: "shield", coins: 150, xp: 100 },
  { id: "elim_50", name: "Knockout Artist", description: "Knock 50 pens off the desk.", icon: "zap", coins: 250, xp: 150 },
  { id: "legend_collector", name: "Legendary Pen Collector", description: "Own every Legendary pen.", icon: "gem", coins: 1000, xp: 600 },
  { id: "hard_ai", name: "Top of the Class", description: "Beat the Hard AI.", icon: "brain", coins: 200, xp: 150 },
  { id: "streak_5", name: "On a Roll", description: "Reach a 5-win streak.", icon: "flame", coins: 200, xp: 120 },
  { id: "ranked_first", name: "Ranked Debut", description: "Win a ranked match.", icon: "swords", coins: 150, xp: 100 },
  { id: "ranked_10", name: "Ladder Climber", description: "Win 10 ranked matches.", icon: "trending", coins: 500, xp: 300 },
  { id: "level_10", name: "Senior", description: "Reach level 10.", icon: "star", coins: 300, xp: 0 },
  { id: "level_25", name: "Hall of Fame", description: "Reach level 25.", icon: "star", coins: 900, xp: 0 },
  { id: "challenges_5", name: "Honor Student", description: "Complete 5 training challenges.", icon: "target", coins: 300, xp: 200 },
  { id: "social", name: "Study Buddy", description: "Add a friend.", icon: "users", coins: 60, xp: 40 },
  { id: "daily_7", name: "Diligent", description: "Claim 7 daily challenges.", icon: "calendar", coins: 250, xp: 150 },
  { id: "rich", name: "Piggy Bank", description: "Earn 10,000 coins in total.", icon: "coins", coins: 500, xp: 200 },
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDef> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

export function achievementEarned(id: string, s: AchievementStats): boolean {
  switch (id) {
    case "first_win":
      return s.wins >= 1;
    case "wins_10":
      return s.wins >= 10;
    case "wins_100":
      return s.wins >= 100;
    case "champion":
      return s.championships >= 1;
    case "perfect":
      return s.perfectWins >= 1;
    case "elim_50":
      return s.eliminations >= 50;
    case "legend_collector":
      return s.legendaryPens >= 1;
    case "hard_ai":
      return s.hardAiWins >= 1;
    case "streak_5":
      return s.bestStreak >= 5;
    case "ranked_first":
      return s.rankedWins >= 1;
    case "ranked_10":
      return s.rankedWins >= 10;
    case "level_10":
      return s.level >= 10;
    case "level_25":
      return s.level >= 25;
    case "challenges_5":
      return s.challengesDone >= 5;
    case "social":
      return s.friends >= 1;
    case "daily_7":
      return s.dailyClaims >= 7;
    case "rich":
      return s.coinsEarned >= 10000;
    default:
      return false;
  }
}

/* -------------------------------------------------------- daily challenges */

export const DAILY_TEMPLATES: DailyChallengeDef[] = [
  { id: "play_3", description: "Play 3 matches today", metric: "matches", target: 3, coins: 60, xp: 40 },
  { id: "win_2", description: "Win 2 matches today", metric: "wins", target: 2, coins: 80, xp: 60 },
  { id: "elim_5", description: "Knock 5 pens off the desk today", metric: "eliminations", target: 5, coins: 70, xp: 50 },
  { id: "perfect_1", description: "Win a Perfect Match today", metric: "perfect", target: 1, coins: 120, xp: 80 },
  { id: "hard_1", description: "Beat the Hard AI today", metric: "hard_ai", target: 1, coins: 120, xp: 80 },
  { id: "online_1", description: "Play an online match today", metric: "online", target: 1, coins: 100, xp: 70 },
  { id: "common_1", description: "Win a match using only Common pens", metric: "common_wins", target: 1, coins: 90, xp: 60 },
  { id: "quick_2", description: "Win 2 matches in under 2 minutes each", metric: "quick_wins", target: 2, coins: 110, xp: 70 },
];

export const DAILY_BONUS = { coins: 200, xp: 100 };

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Three daily challenges, deterministic for a given UTC date (YYYY-MM-DD). */
export function dailyChallengesFor(date: string): DailyChallengeDef[] {
  let seed = hashString(`desk-rivals:${date}`);
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pool = [...DAILY_TEMPLATES];
  const out: DailyChallengeDef[] = [];
  while (out.length < 3 && pool.length) {
    const i = Math.floor(rnd() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/* ---------------------------------------------------- training challenges */

export const CHALLENGES: ChallengeDef[] = [
  {
    id: "first_strike",
    name: "First Strike",
    description: "Knock the rival pen off the desk with a single flick.",
    difficulty: "easy",
    teamSize: 1,
    deskId: "oak",
    turnLimit: 1,
    perfect: false,
    allowedRarities: null,
    reward: { coins: 80, xp: 60 },
    setup: { mine: [{ x: -200, y: 0, angle: 0 }], theirs: [{ x: 170, y: 0, angle: Math.PI / 2 }] },
  },
  {
    id: "double_trouble",
    name: "Double Trouble",
    description: "Two rival pens, one flick. Knock both off the desk.",
    difficulty: "easy",
    teamSize: 1,
    deskId: "oak",
    turnLimit: 1,
    perfect: false,
    allowedRarities: null,
    reward: { coins: 150, xp: 100 },
    setup: {
      mine: [{ x: -160, y: 0, angle: Math.PI / 2 }],
      theirs: [
        { x: 230, y: -13, angle: Math.PI / 2 },
        { x: 262, y: 14, angle: Math.PI / 2 },
      ],
    },
  },
  {
    id: "edge_control",
    name: "Edge Control",
    description: "Two rival pens are camping near the edges. Knock both off within three flicks.",
    difficulty: "easy",
    teamSize: 1,
    deskId: "oak",
    turnLimit: 3,
    perfect: false,
    allowedRarities: null,
    reward: { coins: 120, xp: 80 },
    setup: {
      mine: [{ x: -260, y: 0, angle: 0 }],
      theirs: [
        { x: 400, y: -215, angle: 0.35 },
        { x: 420, y: 225, angle: -0.4 },
      ],
    },
  },
  {
    id: "rail_shot",
    name: "Rail Shot",
    description: "The walnut desk has steel rails on the short sides. Use them and knock the rival off in two flicks.",
    difficulty: "medium",
    teamSize: 1,
    deskId: "walnut",
    turnLimit: 2,
    perfect: false,
    allowedRarities: null,
    reward: { coins: 150, xp: 100 },
    setup: { mine: [{ x: -300, y: 190, angle: 0.5 }], theirs: [{ x: 60, y: -250, angle: 0 }] },
  },
  {
    id: "clean_sweep",
    name: "Clean Sweep",
    description: "Win a 3v3 against a Medium rival without losing a single pen.",
    difficulty: "medium",
    teamSize: 3,
    deskId: "oak",
    turnLimit: 0,
    perfect: true,
    allowedRarities: null,
    reward: { coins: 200, xp: 140 },
    setup: null,
  },
  {
    id: "underdog",
    name: "Underdog",
    description: "Beat a Hard rival in a 3v3 using only Common pens.",
    difficulty: "hard",
    teamSize: 3,
    deskId: "oak",
    turnLimit: 0,
    perfect: false,
    allowedRarities: ["common"],
    reward: { coins: 250, xp: 180 },
    setup: null,
  },
  {
    id: "long_night",
    name: "Long Night",
    description: "Win a chaotic 5v5 against a Medium rival.",
    difficulty: "medium",
    teamSize: 5,
    deskId: "maple",
    turnLimit: 0,
    perfect: false,
    allowedRarities: null,
    reward: { coins: 220, xp: 150 },
    setup: null,
  },
];

export const CHALLENGE_MAP: Record<string, ChallengeDef> = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));

/* ------------------------------------------------------------- championship */

export const CHAMPIONSHIP_ROUNDS: ChampionshipRoundDef[] = [
  {
    name: "Quarterfinal",
    difficulty: "easy",
    rivalName: "Ink Baron",
    rivalAvatar: "preset:ink",
    coins: 60,
    xp: 60,
  },
  {
    name: "Semifinal",
    difficulty: "medium",
    rivalName: "Madame Nib",
    rivalAvatar: "preset:nib",
    coins: 100,
    xp: 100,
  },
  {
    name: "Grand Final",
    difficulty: "hard",
    rivalName: "The Principal",
    rivalAvatar: "preset:principal",
    coins: 500,
    xp: 400,
  },
];

export const CHAMPIONSHIP_TROPHY = { name: "Crimson Cup", kind: "championship" };

/* ----------------------------------------------------------------- ranked */

export const TIERS = [
  { name: "Bronze", min: 0, color: "#c98a5b" },
  { name: "Silver", min: 1000, color: "#c9d1dc" },
  { name: "Gold", min: 1150, color: "#f0c14b" },
  { name: "Platinum", min: 1300, color: "#7fe3d4" },
  { name: "Diamond", min: 1500, color: "#7fb4ff" },
  { name: "Master", min: 1750, color: "#c084fc" },
  { name: "Legend", min: 2000, color: "#ff6b6b" },
];

export const START_RATING = 1200;
export const PLACEMENT_MATCHES = 5;

export function tierForRating(rating: number, placementLeft: number): string {
  if (placementLeft > 0) return "Unranked";
  let name = TIERS[0].name;
  for (const t of TIERS) if (rating >= t.min) name = t.name;
  return name;
}

export function tierColor(tier: string): string {
  return TIERS.find((t) => t.name === tier)?.color ?? "#8b8f99";
}

export function expectedScore(a: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

/** Elo delta for player A. Placement matches move ratings faster. */
export function ratingDelta(a: number, b: number, aWon: boolean, placement: boolean): number {
  const k = placement ? 60 : 32;
  return Math.round(k * ((aWon ? 1 : 0) - expectedScore(a, b)));
}

/** Seasonal soft reset: keep half of the distance from the start rating. */
export function softResetRating(rating: number): number {
  return Math.round(START_RATING + (rating - START_RATING) * 0.5);
}

export const SEASON_DAYS = 60;

/* ------------------------------------------------------------- solo campaign */

/** Named rivals for the solo campaign. Beat one to take their pen and unlock the next. */
export interface CampaignRival {
  id: string;
  name: string;
  avatar: string;
  difficulty: AiDifficulty;
  deskId: string;
  penId: string;
  penName: string;
  reward: { coins: number; xp: number };
}

export const CAMPAIGN_RIVALS: CampaignRival[] = [
  { id: "bunty", name: "Bunty", avatar: "preset:dummy", difficulty: "easy", deskId: "oak", penId: "classic_red", penName: "Classic Red", reward: { coins: 50, xp: 40 } },
  { id: "chintu", name: "Chintu", avatar: "preset:cpu", difficulty: "easy", deskId: "oak", penId: "classic_blue", penName: "Classic Blue", reward: { coins: 60, xp: 45 } },
  { id: "pinky", name: "Pinky", avatar: "preset:rose", difficulty: "easy", deskId: "oak", penId: "black_pro", penName: "Black Pro", reward: { coins: 70, xp: 50 } },
  { id: "monu", name: "Monu", avatar: "preset:gold", difficulty: "medium", deskId: "walnut", penId: "transparent_gel", penName: "Transparent Gel", reward: { coins: 90, xp: 70 } },
  { id: "sonu", name: "Sonu", avatar: "preset:jade", difficulty: "medium", deskId: "walnut", penId: "premium_silver", penName: "Premium Silver", reward: { coins: 100, xp: 80 } },
  { id: "golu", name: "Golu", avatar: "preset:violet", difficulty: "medium", deskId: "maple", penId: "heavy_metal", penName: "Heavy Metal", reward: { coins: 110, xp: 90 } },
  { id: "tiny", name: "Tiny", avatar: "preset:slate", difficulty: "hard", deskId: "maple", penId: "carbon_fiber", penName: "Carbon Fiber", reward: { coins: 130, xp: 100 } },
  { id: "babloo", name: "Babloo", avatar: "preset:ink", difficulty: "hard", deskId: "oak", penId: "vintage_fountain", penName: "Vintage Fountain", reward: { coins: 150, xp: 120 } },
  { id: "mintu", name: "Mintu", avatar: "preset:nib", difficulty: "hard", deskId: "walnut", penId: "midnight_sapphire", penName: "Midnight Sapphire", reward: { coins: 170, xp: 130 } },
  { id: "raju", name: "Raju", avatar: "preset:principal", difficulty: "hard", deskId: "maple", penId: "titanium_bolt", penName: "Titanium Bolt", reward: { coins: 200, xp: 150 } },
  { id: "trimax_king", name: "Trimax King", avatar: "preset:dummy", difficulty: "hard", deskId: "oak", penId: "gold_limited", penName: "Gold Limited", reward: { coins: 500, xp: 400 } },
];

export const CAMPAIGN_MAP: Record<string, CampaignRival> = Object.fromEntries(CAMPAIGN_RIVALS.map((r) => [r.id, r]));
