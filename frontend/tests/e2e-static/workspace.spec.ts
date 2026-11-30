import { expect, openMenu, test } from "./fixtures";

/** The Explore workspace on fixtures: every action plays a scripted simulation. */

test("runs list: demo bar, filters and search", async ({ page }) => {
  await page.goto("/app/");
  await expect(page.getByText("Demo workspace, simulated data.")).toBeVisible();
  await expect(page.getByText("Cost, duration and times are simulated.")).toBeVisible();
  const runs = page
    .getByRole("link", { name: /parse_amount fails on thousands separators/ })
    .filter({ visible: true });
  await expect(runs).toHaveCount(1);
  await page.getByLabel("Filter by status").selectOption("failed");
  await expect(
    page.getByRole("link", { name: /wrap\(\) with default width/ }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(runs).toHaveCount(0);
  await page.getByLabel("Filter by status").selectOption("all");
  await page.getByRole("searchbox", { name: "Search runs" }).fill("nothing matches this");
  await expect(page.getByText("No runs match these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(runs).toHaveCount(1);
});

test("a finished run: steps, diff, tests, summary and safety", async ({ page }) => {
  await page.goto("/app/runs/r-textkit-12/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "chunks() drops the last partial chunk",
  );
  await expect(page.getByText("Draft PR opened").first()).toBeVisible();
  const steps = page.getByRole("list", { name: "Run steps" }).getByRole("button");
  await expect(steps).toHaveCount(12);
  await steps.filter({ hasText: "Run full test suite" }).click();
  const detail = page.getByRole("article").filter({ visible: true });
  await expect(detail.getByText(/PASSED: 8 passed/).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Diff" }).click();
  await expect(page.getByRole("navigation", { name: "Changed files" })).toContainText(
    "textkit/collections.py",
  );
  await expect(page.locator(".diff").first()).toBeVisible();
  await page.getByRole("tab", { name: "Tests" }).click();
  await expect(page.getByText("No regressions against the baseline")).toBeVisible();
  await page.getByRole("tab", { name: "Summary" }).click();
  await expect(page.getByText("Draft pull request #13")).toBeVisible();
  await page.getByRole("tab", { name: /Safety/ }).click();
  await expect(page.getByText("The patch passed every safety check")).toBeVisible();
});

test("the blocked run explains the scanner finding", async ({ page }) => {
  await page.goto("/app/runs/r-ledger-api-44/");
  await expect(page.getByText("Needs review").first()).toBeVisible();
  await expect(page.getByText(/safety scanner blocked the patch/)).toBeVisible();
  await page.getByRole("tab", { name: /Safety/ }).click();
  await expect(page.getByRole("cell", { name: "secret:github-token" })).toBeVisible();
  await page.getByRole("tab", { name: "Diff" }).click();
  await expect(page.getByText('"ghp_<demo token, redacted>"').first()).toBeVisible();
});

test("the live run streams steps, then opens a draft PR", async ({ page }) => {
  await page.goto("/app/runs/r-live-1/");
  const steps = page.getByRole("list", { name: "Run steps" }).getByRole("button");
  await expect(steps.first()).toBeVisible();
  const early = await steps.count();
  await expect(async () => expect(await steps.count()).toBeGreaterThan(early)).toPass({ timeout: 10_000 });
  await expect(page.getByText("Draft PR opened").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Draft PR #2").first()).toBeVisible();
});

test("cancel the live run (simulated)", async ({ page }) => {
  await page.goto("/app/runs/r-live-1/");
  await page.getByRole("button", { name: "Cancel run" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByText("Simulated: run cancelled.")).toBeVisible();
  await expect(page.getByText("Cancelled").first()).toBeVisible();
});

test("replay controls: play, pause, speed and scrub", async ({ page }) => {
  await page.goto("/app/runs/r-ledger-31/");
  const replay = page.getByRole("group", { name: "Replay" });
  await expect(replay).toContainText("13 / 13 events");
  await replay.getByRole("button", { name: "Replay from the start" }).click();
  await expect(replay.getByRole("button", { name: "Pause replay" })).toBeVisible();
  await replay.getByRole("button", { name: "Pause replay" }).click();
  await replay.getByRole("radio", { name: "4 times speed" }).click();
  await expect(replay.getByRole("radio", { name: "4 times speed" })).toHaveAttribute("aria-checked", "true");
  await replay.getByRole("button", { name: "Play replay" }).click();
  await expect(replay).toContainText("13 / 13 events", { timeout: 15_000 });
  await replay.getByRole("slider", { name: "Replay position" }).fill("3");
  await expect(replay).toContainText("3 / 13 events");
});

test("replays open a run, and the policy refusal shows in the steps", async ({ page }) => {
  await page.goto("/app/replays/");
  await page.getByRole("link", { name: /truncate\(\) cuts text/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("truncate()");
  await page.goto("/app/runs/r-ledger-31/");
  await expect(page.getByText("Refused by policy")).toBeVisible();
});

test("enable a repository (simulated) and read its .agent.yml", async ({ page }) => {
  await page.goto("/app/repos/");
  const toggle = page.getByRole("switch", { name: "Agent enabled on demo-org/utils" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(page.getByText("Simulated: enabled on demo-org/utils")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByText(".agent.yml is valid").first().click();
  await expect(page.getByLabel(".agent.yml for demo-org/textkit")).toContainText(
    "test_command: python -m pytest -q",
  );
});

test("command palette finds a run", async ({ page, isMobile }) => {
  await page.goto("/app/");
  // Runs loaded means the page has hydrated and the shortcut listener is attached.
  await expect(page.getByText("Cost, duration and times are simulated.")).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: "Search and jump" }).filter({ visible: true }).click();
  else await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByRole("combobox", { name: "Search runs or type a page" });
  await input.fill("slugify");
  await expect(page.getByRole("option", { name: /slugify\(None\) crashes/ })).toBeVisible();
  await input.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("slugify(None) crashes");
});

test("the menu drawer navigates on small screens", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phones and small tablets only");
  await page.goto("/app/");
  await openMenu(page);
  await page.getByRole("link", { name: "Repositories" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Repositories");
});

test("an unknown run id is a 404 page", async ({ page }) => {
  const res = await page.goto("/app/runs/r-nope-1/");
  expect(res?.status()).toBe(404);
});
