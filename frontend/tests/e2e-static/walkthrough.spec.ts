import { expect, test } from "./fixtures";

const TITLES = [
  "A label starts a run",
  "Watch it work, live",
  "Reproduce the bug first",
  "Fix it, then prove it",
  "A draft PR with evidence",
  "A leaked credential blocks the PR",
  "It stops when it is stuck",
];

test("hero text and buttons render before the walkthrough", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Label an issue. Get back a tested draft pull request.",
  );
  await expect(page.getByText("Interactive demo, simulated data").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore the app" }).first()).toHaveAttribute("href", "/app/");
});

test("the walkthrough autoplays and steps through every scene", async ({ page }) => {
  await page.goto("/");
  const region = page.getByRole("region", { name: "Product walkthrough" });
  await region.scrollIntoViewIfNeeded();
  await expect(region.getByRole("button", { name: "Pause walkthrough" })).toBeVisible();
  await expect(region.getByText(`Step 1 of ${TITLES.length}`)).toBeVisible();
  await region.getByRole("button", { name: "Pause walkthrough" }).click();
  for (let i = 0; i < TITLES.length; i++) {
    await expect(region.getByText(`Step ${i + 1} of ${TITLES.length}`)).toBeVisible();
    await expect(region.locator('[aria-live="polite"]')).toContainText(TITLES[i]!);
    if (i < TITLES.length - 1) await region.getByRole("button", { name: "Next step" }).click();
  }
  await expect(region.getByRole("button", { name: "Next step" })).toBeDisabled();
});

test("reduced motion: no autoplay, final frames, previous and next", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("/");
  const region = page.getByRole("region", { name: "Product walkthrough" });
  await region.scrollIntoViewIfNeeded();
  await expect(region.getByRole("button", { name: /Play walkthrough|Pause walkthrough/ })).toHaveCount(0);
  // The first scene shows its final state: the Mergewright comment is there.
  await expect(region.getByText("Started a run. Follow every step live:")).toBeAttached();
  await region.getByRole("button", { name: "Next step" }).click();
  await expect(region.getByText(`Step 2 of ${TITLES.length}`)).toBeVisible();
  await region.getByRole("button", { name: "Previous step" }).click();
  await expect(region.getByText(`Step 1 of ${TITLES.length}`)).toBeVisible();
  await ctx.close();
});

for (const theme of ["light", "dark"] as const) {
  test(`frames of every scene, ${theme}`, async ({ page }, info) => {
    // Reduced motion shows each scene's final frame, so the screenshots are deterministic.
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
    await page.goto("/");
    // The sticky site nav would cover part of the window in an element screenshot.
    await page.addStyleTag({ content: "header.sticky { position: static !important; }" });
    const region = page.getByRole("region", { name: "Product walkthrough" });
    await region.scrollIntoViewIfNeeded();
    // Let the hero's entrance (a short delay even under reduced motion) finish.
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
    for (let i = 0; i < TITLES.length; i++) {
      await expect(region.getByText(`Step ${i + 1} of ${TITLES.length}`)).toBeVisible();
      await region.screenshot({
        path: `tests/e2e-static/artifacts/screens/${info.project.name}/scene-${i + 1}-${theme}.png`,
      });
      if (i < TITLES.length - 1) await region.getByRole("button", { name: "Next step" }).click();
    }
  });
}
