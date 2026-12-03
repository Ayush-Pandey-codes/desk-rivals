import { expect, test } from "@playwright/test";

test("menu, match, flick and results", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByText("DESK RIVALS").first()).toBeVisible();
  await page.getByRole("link", { name: "Play", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Play", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Start match" }).click();
  await page.waitForURL(/\/match\//);
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.waitForTimeout(1500);

  // Wait for the player's turn (the CPU may open).
  await expect(page.getByText("Your turn")).toBeVisible({ timeout: 30_000 });
  const box = (await page.locator("canvas").first().boundingBox())!;
  // Seat 0's middle pen sits left of centre; drag back (left) and release.
  const sx = box.x + box.width / 2 - 435 * 0.66;
  const sy = box.y + box.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx - 40, sy, { steps: 4 });
  await page.mouse.move(sx - 110, sy + 10, { steps: 6 });
  await page.screenshot({ path: ".shots/aim.png" });
  await page.mouse.up();
  // The CPU answers, then it is the player's turn again (or the match is over).
  await expect(page.getByText("Your turn").or(page.getByText("Match over"))).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: ".shots/after.png" });
  expect(errors).toEqual([]);
});

test("secondary screens render", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const path of ["/pens", "/pens?tab=shop", "/compete", "/social", "/profile", "/settings", "/auth", "/online"]) {
    await page.goto(path);
    await page.waitForTimeout(900);
  }
  await page.goto("/pens");
  await page.waitForTimeout(800);
  await page.screenshot({ path: ".shots/pens.png" });
  expect(errors).toEqual([]);
});

test("works when the browser refuses cookies", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Simulate a browser that drops every Set-Cookie header (embedded preview,
  // strict privacy mode): the app must fall back to its session token.
  await context.route("**/api/**", async (route) => {
    // The SSE stream is long-lived; let it pass through untouched.
    if (route.request().url().includes("/api/realtime/stream")) return route.continue();
    const response = await route.fetch();
    const headers = { ...response.headers() };
    delete headers["set-cookie"];
    await route.fulfill({ response, headers });
  });
  await page.goto("/");
  await expect(page.getByText("playing as a guest")).toBeVisible({ timeout: 15_000 });

  await page.goto("/auth");
  await page.getByRole("button", { name: "Register" }).click();
  await page.getByPlaceholder("Username (3-20 letters, numbers, _)").fill(`nocookie${Date.now().toString().slice(-6)}`);
  await page.getByPlaceholder("Password (8+ characters)").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Save your recovery code")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "I have saved it" }).click();
  await page.waitForURL(/\/$/);
  await expect(page.getByText("playing as a guest")).toBeHidden({ timeout: 15_000 });

  await page.getByRole("link", { name: "Play", exact: true }).first().click();
  await page.getByRole("button", { name: "Start match" }).click();
  await page.waitForURL(/\/match\//);
  await expect(page.getByText("Your turn")).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
