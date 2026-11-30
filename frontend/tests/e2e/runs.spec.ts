import { expect, test } from "@playwright/test";

import {
  expectAccessible,
  expectNoHorizontalScroll,
  latestLiveRun,
  openRun,
  setTheme,
  shot,
  signIn,
  triggerLiveRun,
} from "./helpers";

test.describe("signed-in flows", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("runs list → run detail → diff, tests, safety, PR link", async ({ page }, info) => {
    await expect(page.getByRole("searchbox", { name: "Search runs" })).toBeVisible();
    await expectAccessible(page, "runs list");
    await openRun(page, "slugify(None) crashes");

    await expect(page.getByText("Draft PR opened").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Draft PR #/ }).first()).toHaveAttribute(
      "href",
      /\/pull\/\d+/,
    );
    await expect(page.getByRole("meter", { name: "Steps" })).toBeVisible();
    const steps = page.getByRole("list", { name: "Run steps" }).getByRole("button");
    await expect(steps.first()).toBeVisible();
    await steps.filter({ hasText: "Run full test suite" }).first().click();
    const detail = page.getByRole("article");
    await expect(detail.getByText(/PASSED: \d+ passed/).first()).toBeVisible();
    await expectAccessible(page, "run detail");
    await shot(page, info, "run-detail-light");
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: "Diff" }).click();
    await expect(page.getByRole("navigation", { name: "Changed files" })).toContainText("textkit/strings.py");
    await expect(page.locator(".diff").first()).toBeVisible();
    await page.getByRole("tab", { name: "Tests" }).click();
    await expect(page.getByText("No regressions against the baseline")).toBeVisible();
    await page.getByRole("tab", { name: "Safety" }).click();
    await expect(page.getByText("The patch passed every safety check")).toBeVisible();
    await expectNoHorizontalScroll(page);

    await setTheme(page, "dark");
    await page.getByRole("tab", { name: "Timeline" }).click();
    await expectAccessible(page, "run detail dark");
    await shot(page, info, "run-detail-dark");
  });

  test("blocked run explains the scanner findings", async ({ page }) => {
    await openRun(page, "parse_amount fails on thousands separators");
    await expect(page.getByText("Needs review").first()).toBeVisible();
    await page.getByRole("tab", { name: "Safety" }).click();
    await expect(page.getByRole("cell", { name: "secret:github-token" })).toBeVisible();
  });

  test("replay controls: play, pause, speed, scrub, keyboard", async ({ page }) => {
    await openRun(page, "Can't withdraw the entire balance");
    const replay = page.getByRole("group", { name: "Replay" });
    await expect(replay).toContainText(/(\d+) \/ \1 events/); // finished runs open fully revealed
    const total = Number((await replay.textContent())!.match(/\/ (\d+) events/)![1]);
    await replay.getByRole("button", { name: /Replay from the start/ }).click();
    await expect(replay.getByRole("button", { name: "Pause replay" })).toBeVisible();
    await replay.getByRole("button", { name: "Pause replay" }).click();
    const paused = await replay.textContent();
    await page.waitForTimeout(1500);
    expect(await replay.textContent()).toBe(paused); // really paused
    await replay.getByRole("radio", { name: "4 times speed" }).click();
    await replay.getByRole("button", { name: "Play replay" }).click();
    await expect(replay).toContainText(`${total} / ${total} events`, { timeout: 15_000 });
    const slider = replay.getByRole("slider", { name: "Replay position" });
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(replay).toContainText(`0 / ${total} events`);
    await page.keyboard.press("ArrowRight");
    await expect(replay).toContainText(`1 / ${total} events`);
  });

  test("live run streams steps, then cancel works on a second run", async ({ page, baseURL }) => {
    const newLiveRun = async (): Promise<string> => {
      const before = await latestLiveRun(page);
      await triggerLiveRun(baseURL!);
      let id = before;
      await expect(async () => {
        id = await latestLiveRun(page);
        expect(id).not.toBe(before);
      }).toPass({ timeout: 15_000 });
      return id!;
    };

    await page.goto(`/runs/${await newLiveRun()}`);
    const steps = page.getByRole("list", { name: "Run steps" }).getByRole("button");
    await expect(steps.first()).toBeVisible({ timeout: 30_000 });
    const early = await steps.count();
    await expect(async () => expect(await steps.count()).toBeGreaterThan(early)).toPass({ timeout: 20_000 });
    await expect(page.getByText("Draft PR opened").first()).toBeVisible({ timeout: 40_000 });

    await page.goto(`/runs/${await newLiveRun()}`);
    await page.getByRole("button", { name: "Cancel run" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel run" }).click();
    await expect(page.getByText("Cancelled").first()).toBeVisible({ timeout: 30_000 });
  });

  test("keyboard: j/k move through steps, ? opens help, Cmd+K opens the palette", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "hardware keyboard shortcuts are a desktop feature");
    await openRun(page, "slugify(None) crashes");
    await expect(page.getByRole("list", { name: "Run steps" })).toBeVisible();
    await page.keyboard.press("j");
    await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  });

  test("repositories page shows installed repos", async ({ page }) => {
    await page.goto("/repos");
    await expect(page.getByRole("heading", { name: "demo-org/textkit" })).toBeVisible();
    await expectAccessible(page, "repos");
  });
});
