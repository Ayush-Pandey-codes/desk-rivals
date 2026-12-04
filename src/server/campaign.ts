import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { campaigns, userPens, users } from "@/db/schema";
import type { UserRow } from "@/db/schema";
import { CAMPAIGN_MAP, CAMPAIGN_RIVALS } from "@/shared/progression";
import { DESKS } from "@/shared/pens";
import { createMatch } from "./matches";
import { HttpError } from "./auth";

export async function getCampaignState(user: UserRow) {
  let [row] = await db.select().from(campaigns).where(eq(campaigns.userId, user.id)).limit(1);
  if (!row) {
    [row] = await db
      .insert(campaigns)
      .values({ userId: user.id, currentRivalIndex: 0, beatenRivals: [], status: "active" })
      .returning();
  }
  const currentIndex = row.currentRivalIndex;
  const beaten = new Set(row.beatenRivals);
  const completed = currentIndex >= CAMPAIGN_RIVALS.length;
  const currentRival = completed ? null : CAMPAIGN_MAP[CAMPAIGN_RIVALS[currentIndex].id];
  return {
    currentRivalIndex: currentIndex,
    beatenRivals: row.beatenRivals,
    completed,
    currentRival,
    totalRivals: CAMPAIGN_RIVALS.length,
  };
}

export async function startCampaignMatch(user: UserRow) {
  const state = await getCampaignState(user);
  if (state.completed) throw new HttpError(409, "Campaign already completed");
  if (!state.currentRival) throw new HttpError(404, "No current rival");

  const rival = state.currentRival;

  const m = await createMatch(user, {
    mode: "single",
    teamSize: 1,
    deskId: rival.deskId,
    difficulty: rival.difficulty,
    penIds: [user.equippedPen],
    stakes: true,
    mirror: true,
  });

  return { matchId: m.id, rival };
}

export async function claimCampaignWin(user: UserRow, rivalId: string) {
  const state = await getCampaignState(user);
  const currentRival = state.currentRival;
  if (!currentRival || currentRival.id !== rivalId) throw new HttpError(400, "Not your current rival");

  const nextIndex = state.currentRivalIndex + 1;
  const beaten = [...state.beatenRivals, rivalId];

  await db
    .update(campaigns)
    .set({ currentRivalIndex: nextIndex, beatenRivals: beaten, updatedAt: new Date() })
    .where(eq(campaigns.userId, user.id));

  // Award the rival's pen to the winner
  const rival = CAMPAIGN_MAP[rivalId];
  const alreadyOwned = await db
    .select({ id: userPens.id })
    .from(userPens)
    .where(and(eq(userPens.userId, user.id), eq(userPens.penId, rival.penId)))
    .limit(1);
  if (!alreadyOwned.length) {
    await db.insert(userPens).values({ userId: user.id, penId: rival.penId, source: "campaign" });
  }

  return { nextRivalIndex: nextIndex, completed: nextIndex >= CAMPAIGN_RIVALS.length, penWon: rival.penId };
}
