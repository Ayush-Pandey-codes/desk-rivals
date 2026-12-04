import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { MatchConfig, MatchState, MatchSummary, UserSettings } from "../shared/types";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: text("username").notNull().unique(),
  usernameLower: text("username_lower").notNull().unique(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  googleId: text("google_id").unique(),
  recoveryHash: text("recovery_hash"),
  isGuest: boolean("is_guest").notNull().default(true),
  avatar: text("avatar").notNull().default("preset:ember"),
  bio: text("bio").notNull().default(""),
  xp: integer("xp").notNull().default(0),
  coins: integer("coins").notNull().default(150),
  coinsEarned: integer("coins_earned").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  matches: integer("matches").notNull().default(0),
  eliminations: integer("eliminations").notNull().default(0),
  perfectWins: integer("perfect_wins").notNull().default(0),
  hardAiWins: integer("hard_ai_wins").notNull().default(0),
  rankedWins: integer("ranked_wins").notNull().default(0),
  streak: integer("streak").notNull().default(0),
  bestStreak: integer("best_streak").notNull().default(0),
  championships: integer("championships").notNull().default(0),
  challengesDone: integer("challenges_done").notNull().default(0),
  dailyClaims: integer("daily_claims").notNull().default(0),
  rating: integer("rating").notNull().default(1200),
  placementLeft: integer("placement_left").notNull().default(5),
  equippedPen: text("equipped_pen").notNull().default("classic_blue"),
  loadout: jsonb("loadout").$type<string[]>().notNull().default(["classic_blue", "classic_red", "black_pro"]),
  settings: jsonb("settings")
    .$type<UserSettings>()
    .notNull()
    .default({ sound: 0.8, music: 0.45, muted: false, reducedMotion: false, allowRequests: true, showStatus: true }),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("sessions_token_idx").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

export const userPens = pgTable(
  "user_pens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    penId: text("pen_id").notNull(),
    source: text("source").notNull().default("starter"),
    acquiredAt: timestamp("acquired_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("user_pens_unique_idx").on(t.userId, t.penId)],
);

export const matches = pgTable(
  "matches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mode: text("mode").notNull(),
    status: text("status").notNull().default("active"),
    config: jsonb("config").$type<MatchConfig>().notNull(),
    state: jsonb("state").$type<MatchState>().notNull(),
    summary: jsonb("summary").$type<MatchSummary | null>(),
    winnerSeat: integer("winner_seat"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("matches_status_idx").on(t.status, t.updatedAt), index("matches_mode_idx").on(t.mode, t.createdAt)],
);

export const matchParticipants = pgTable(
  "match_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    seat: integer("seat").notNull(),
    isAi: boolean("is_ai").notNull().default(false),
    name: text("name").notNull(),
    avatar: text("avatar"),
    penIds: jsonb("pen_ids").$type<string[]>().notNull().default([]),
    result: text("result"),
    eliminations: integer("eliminations").notNull().default(0),
    pensLost: integer("pens_lost").notNull().default(0),
    ratingBefore: integer("rating_before"),
    ratingAfter: integer("rating_after"),
    ratingDelta: integer("rating_delta"),
    xp: integer("xp").notNull().default(0),
    coins: integer("coins").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("match_participants_seat_idx").on(t.matchId, t.seat),
    index("match_participants_user_idx").on(t.userId, t.createdAt),
  ],
);

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("open"),
    matchId: uuid("match_id"),
      settings: jsonb("settings")
      .$type<{
        teamSize: number;
        maxPlayers: number;
        deskId: string;
        rounds: number;
        stakes: boolean;
      }>()
      .notNull()
      .default({ teamSize: 1, maxPlayers: 2, deskId: "oak", rounds: 1, stakes: false }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("rooms_host_idx").on(t.hostId)],
);

export const roomMembers = pgTable(
  "room_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ready: boolean("ready").notNull().default(false),
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("room_members_unique_idx").on(t.roomId, t.userId)],
);

export const queueEntries = pgTable("queue_entries", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  rating: integer("rating").notNull().default(1200),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  settings: jsonb("settings").$type<{
    teamSize?: number;
    deskId?: string;
    rounds?: number;
    stakes?: boolean;
  }>().default({ teamSize: 1, deskId: "oak", rounds: 1, stakes: false }),
});

export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("friendships_pair_idx").on(t.requesterId, t.addresseeId),
    index("friendships_addressee_idx").on(t.addresseeId, t.status),
  ],
);

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fromUserId: uuid("from_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    toUserId: uuid("to_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roomCode: text("room_code").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("invites_to_idx").on(t.toUserId, t.status)],
);

export const userAchievements = pgTable(
  "user_achievements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    achievementId: text("achievement_id").notNull(),
    unlockedAt: timestamp("unlocked_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("user_achievements_unique_idx").on(t.userId, t.achievementId)],
);

export const userChallenges = pgTable(
  "user_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    challengeId: text("challenge_id").notNull(),
    completedAt: timestamp("completed_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("user_challenges_unique_idx").on(t.userId, t.challengeId)],
);

export const dailyClaims = pgTable(
  "daily_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    challengeId: text("challenge_id").notNull(),
    claimedAt: timestamp("claimed_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("daily_claims_unique_idx").on(t.userId, t.date, t.challengeId)],
);

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  currentRivalIndex: integer("current_rival_index").notNull().default(0),
  beatenRivals: jsonb("beaten_rivals").$type<string[]>().notNull().default([]),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("campaigns_user_idx").on(t.userId)]);

export const tournaments = pgTable("tournaments", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  hostId: uuid("host_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  size: integer("size").notNull(), // 4, 8, or 16
  status: text("status").notNull().default("registration"), // registration, active, completed
  currentRound: integer("current_round").notNull().default(0),
  bracket: jsonb("bracket").$type<{
    rounds: Array<{
      round: number;
      matches: Array<{
        matchId: string | null;
        seatA: string | null;
        seatB: string | null;
        winner: string | null;
        status: "pending" | "active" | "finished";
      }>;
    }>;
  }>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [index("tournaments_host_idx").on(t.hostId), index("tournaments_status_idx").on(t.status)]);

export const tournamentParticipants = pgTable("tournament_participants", {
  id: uuid("id").defaultRandom().primaryKey(),
  tournamentId: uuid("tournament_id")
    .notNull()
    .references(() => tournaments.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  seed: integer("seed").notNull(),
  eliminated: boolean("eliminated").notNull().default(false),
  placement: integer("placement"),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("tournament_participants_unique_idx").on(t.tournamentId, t.userId)]);

export const championships = pgTable(
  "championships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"),
    round: integer("round").notNull().default(0),
    bracket: jsonb("bracket")
      .$type<{
        rounds: Array<{
          name: string;
          difficulty: string;
          rivalName: string;
          rivalAvatar: string;
          coins: number;
          xp: number;
          matchId: string | null;
          status: string;
        }>;
        current: number;
      }>()
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("championships_user_idx").on(t.userId, t.status)],
);

export const trophies = pgTable(
  "trophies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    season: integer("season").notNull().default(1),
    awardedAt: timestamp("awarded_at").defaultNow().notNull(),
  },
  (t) => [index("trophies_user_idx").on(t.userId)],
);

export const seasons = pgTable("seasons", {
  id: serial("id").primaryKey(),
  number: integer("number").notNull().unique(),
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at").notNull(),
});

export const ratingHistory = pgTable(
  "rating_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    matchId: uuid("match_id").references(() => matches.id, { onDelete: "set null" }),
    rating: integer("rating").notNull(),
    delta: integer("delta").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("rating_history_user_idx").on(t.userId, t.createdAt)],
);

export type UserRow = typeof users.$inferSelect;
export type MatchRow = typeof matches.$inferSelect;
