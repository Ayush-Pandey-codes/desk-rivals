// Shared domain types for Desk Rivals. Used by the browser client, the
// server-authoritative match engine and the REST/realtime API layer.

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export const RARITY_ORDER: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
export const RARITY_LABEL: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};

export type AiDifficulty = "easy" | "medium" | "hard";
export type MatchMode =
  | "single"
  | "local"
  | "practice"
  | "challenge"
  | "online"
  | "ranked"
  | "championship";
export type SeatKind = "human" | "ai";
export type MatchStatus = "active" | "finished" | "abandoned";

export interface Vec2 {
  x: number;
  y: number;
}

/* ------------------------------------------------------------------ pens */

export type PenMaterial = "plastic" | "matte" | "metal" | "gold" | "carbon" | "clear" | "resin";
export type ClipKind = "chrome" | "gold" | "black" | "none";
export type TipKind = "ballpoint" | "fountain" | "gel";
export type PenPattern = "none" | "carbon" | "engraved" | "laurel" | "hex" | "rings";

export interface PenVisual {
  barrel: string;
  barrelLight: string;
  barrelShade: string;
  material: PenMaterial;
  cap: string;
  capLight: string;
  capShade: string;
  clip: ClipKind;
  tip: TipKind;
  tipColor: "chrome" | "gold" | "black";
  grip: string;
  accent: string;
  imprint: string;
  imprintColor: string;
  pattern: PenPattern;
  gem?: string;
  glow?: string;
  ink?: string;
}

/** Physics attributes. Lengths are desk units (~1mm), speeds are units/second. */
export interface PenStats {
  /** Relative mass (1.0 = a classic ballpoint). */
  mass: number;
  length: number;
  width: number;
  /** Kinetic friction coefficient against the desk surface. */
  friction: number;
  /** Pen-to-pen restitution. */
  restitution: number;
  /** Launch speed at 100% flick power. */
  power: number;
  /** Linear air drag (1/s). */
  airDrag: number;
}

export type UnlockType = "starter" | "level" | "wins" | "championship" | "achievement";
export interface PenRequirement {
  type: UnlockType;
  value: number | string;
  label: string;
}

export interface PenSpec {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  /** Price in coins. 0 means the pen cannot be bought. */
  price: number;
  requirement: PenRequirement;
  stats: PenStats;
  visual: PenVisual;
}

export interface DeskSpec {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  wood: "oak" | "walnut" | "maple";
  tint: string;
  rails: { top: boolean; bottom: boolean; left: boolean; right: boolean };
}

/* --------------------------------------------------------------- physics */

export interface PenBodyState {
  id: string;
  seat: number;
  penId: string;
  x: number;
  y: number;
  angle: number;
  alive: boolean;
}

export interface MatchState {
  pens: PenBodyState[];
  /** Seat whose turn it is. */
  turn: number;
  /** Monotonic counter used for turn ownership and duplicate-move rejection. */
  turnNumber: number;
  winner: number | null;
}

/** A flick: where the pen was grabbed, launch direction and strength. */
export interface Flick {
  penId: string;
  /** Grab position along the pen axis, -1 (rear) .. 1 (tip). */
  grabT: number;
  /** Launch direction in radians (world space). */
  angle: number;
  /** 0..1 */
  power: number;
}

export interface SimEvent {
  type: "hit" | "rail" | "out";
  tick: number;
  a: string;
  b?: string;
  x: number;
  y: number;
  strength: number;
  vx?: number;
  vy?: number;
}

export interface SimResult {
  ticks: number;
  /** Per pen: [x, y, angle] for every tick (tick 0 is the starting pose). */
  tracks: Float32Array[];
  events: SimEvent[];
  final: PenBodyState[];
}

/** Wire format of a resolved turn, produced by the authoritative server. */
export interface TurnResult {
  turnNumber: number;
  seat: number;
  flick: Flick;
  ticks: number;
  /** Ticks between frame samples (data is sample-major, 3 numbers per pen). */
  stride: number;
  frames: number[];
  events: SimEvent[];
  pens: PenBodyState[];
  turn: number;
  winner: number | null;
  matchOver: boolean;
}

/* --------------------------------------------------------------- matches */

export interface SeatConfig {
  seat: number;
  kind: SeatKind;
  userId: string | null;
  name: string;
  avatar: string | null;
  aiDifficulty: AiDifficulty | null;
  penIds: string[];
}

export interface MatchConfig {
  mode: MatchMode;
  teamSize: number;
  deskId: string;
  seats: SeatConfig[];
  seed: number;
  firstSeat: number;
  turnTimeMs: number;
  challengeId?: string;
  championshipId?: string;
  round?: number;
  stakes?: boolean;
  mirror?: boolean;
}

export interface SeatResult {
  seat: number;
  name: string;
  userId: string | null;
  kind: SeatKind;
  avatar: string | null;
  penIds: string[];
  result: "win" | "loss" | "draw";
  eliminations: number;
  pensLost: number;
  pensLeft: number;
  ratingBefore: number | null;
  ratingAfter: number | null;
  ratingDelta: number | null;
}

export interface PlayerReward {
  userId: string;
  xp: number;
  coins: number;
  levelBefore: number;
  levelAfter: number;
  achievements: string[];
  dailyCompleted: string[];
  capped: boolean;
}

export interface MatchSummary {
  matchId: string;
  mode: MatchMode;
  winnerSeat: number | null;
  seats: SeatResult[];
  rewards: PlayerReward[];
  durationMs: number;
  turns: number;
  finishedAt: string;
  challenge?: { id: string; name: string; completed: boolean; firstTime: boolean; coins: number; xp: number };
  championship?: { id: string; round: number; won: boolean; champion: boolean; coins: number; xp: number };
}

export interface MatchView {
  id: string;
  config: MatchConfig;
  state: MatchState;
  status: MatchStatus;
  serverTime: number;
  turnDeadline: number;
  mySeats: number[];
  rematchVotes: number[];
  summary: MatchSummary | null;
  lastTurn: TurnResult | null;
  players: { seat: number; userId: string | null; online: boolean }[];
}

export interface MatchHistoryItem {
  id: string;
  mode: MatchMode;
  createdAt: string;
  result: "win" | "loss" | "draw";
  opponents: string[];
  myPenIds: string[];
  eliminations: number;
  ratingDelta: number | null;
  xp: number;
  coins: number;
}

/* ---------------------------------------------------------------- account */

export interface UserSettings {
  sound: number;
  music: number;
  muted: boolean;
  reducedMotion: boolean;
  allowRequests: boolean;
  showStatus: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  sound: 0.8,
  music: 0.45,
  muted: false,
  reducedMotion: false,
  allowRequests: true,
  showStatus: true,
};

export interface UserSummary {
  id: string;
  username: string;
  isGuest: boolean;
  avatar: string;
  bio: string;
  level: number;
  xp: number;
  coins: number;
  wins: number;
  losses: number;
  matches: number;
  eliminations: number;
  bestStreak: number;
  rating: number;
  tier: string;
  placementLeft: number;
  equippedPen: string;
  loadout: string[];
  ownedPens: string[];
  settings: UserSettings;
  createdAt: string;
}

export interface PublicProfile {
  id: string;
  username: string;
  avatar: string;
  bio: string;
  level: number;
  xp: number;
  wins: number;
  losses: number;
  matches: number;
  winRate: number;
  eliminations: number;
  perfectWins: number;
  bestStreak: number;
  rating: number;
  tier: string;
  placementLeft: number;
  favoritePen: string;
  ownedPens: string[];
  achievements: string[];
  trophies: { id: string; name: string; kind: string; season: number; awardedAt: string }[];
  history: MatchHistoryItem[];
  createdAt: string;
  friendship: "none" | "pending_out" | "pending_in" | "friends" | "self";
  online: boolean;
}

export interface FriendView {
  id: string;
  username: string;
  avatar: string;
  level: number;
  rating: number;
  tier: string;
  wins: number;
  losses: number;
  online: boolean;
  status: string | null;
  matchId: string | null;
  friendshipId: string;
}

export interface FriendRequestView {
  id: string;
  userId: string;
  username: string;
  avatar: string;
  level: number;
  createdAt: string;
}

export interface InviteView {
  id: string;
  fromUserId: string;
  fromUsername: string;
  fromAvatar: string;
  roomCode: string;
  createdAt: string;
}

export interface RoomMemberView {
  userId: string;
  username: string;
  avatar: string;
  level: number;
  rating: number;
  ready: boolean;
  host: boolean;
  online: boolean;
}

export interface RoomView {
  code: string;
  status: "open" | "in_match" | "closed";
  hostId: string;
  members: RoomMemberView[];
  matchId: string | null;
  myRoom: string | null;
  settings: {
    teamSize: number;
    maxPlayers: number;
    deskId: string;
    rounds: number;
    stakes: boolean;
  };
}

export interface PenOwnershipView extends PenSpec {
  owned: boolean;
  equipped: boolean;
  inLoadout: boolean;
  locked: boolean;
  lockReason: string | null;
  canBuy: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  avatar: string;
  level: number;
  rating: number;
  tier: string;
  wins: number;
  losses: number;
  gained: number;
  games: number;
  placementLeft: number;
}

export interface LeaderboardView {
  scope: "global" | "weekly" | "monthly" | "friends";
  entries: LeaderboardEntry[];
  me: LeaderboardEntry | null;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  coins: number;
  xp: number;
}

export interface DailyChallengeDef {
  id: string;
  description: string;
  metric: "matches" | "wins" | "eliminations" | "perfect" | "hard_ai" | "online" | "common_wins" | "quick_wins";
  target: number;
  coins: number;
  xp: number;
}

export interface DailyProgressView extends DailyChallengeDef {
  progress: number;
  claimed: boolean;
  complete: boolean;
}

export interface ChallengePlacement {
  x: number;
  y: number;
  angle: number;
  penId?: string;
}

export interface ChallengeDef {
  id: string;
  name: string;
  description: string;
  difficulty: AiDifficulty;
  teamSize: number;
  deskId: string;
  /** 0 = no limit. */
  turnLimit: number;
  perfect: boolean;
  allowedRarities: Rarity[] | null;
  reward: { coins: number; xp: number };
  setup: { mine: ChallengePlacement[]; theirs: ChallengePlacement[] } | null;
}

export interface ChampionshipRoundDef {
  name: string;
  difficulty: AiDifficulty;
  rivalName: string;
  rivalAvatar: string;
  coins: number;
  xp: number;
}

export interface ChampionshipRoundState extends ChampionshipRoundDef {
  matchId: string | null;
  status: "pending" | "active" | "won" | "lost";
}

export interface ChampionshipView {
  id: string;
  status: "active" | "won" | "lost" | "abandoned";
  current: number;
  rounds: ChampionshipRoundState[];
  nextMatchId: string | null;
  createdAt: string;
}

export interface RealtimeEvent {
  seq: number;
  channel: string;
  type: string;
  data: unknown;
  ts: number;
}

/** Built-in avatar looks. Players may also upload a small custom picture. */
export const AVATAR_PRESETS = [
  "ember",
  "gold",
  "jade",
  "violet",
  "rose",
  "slate",
  "ink",
  "nib",
  "principal",
  "dummy",
  "cpu",
  "local",
] as const;

export type AvatarPreset = (typeof AVATAR_PRESETS)[number];
