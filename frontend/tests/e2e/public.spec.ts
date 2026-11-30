import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalScroll, setTheme } from "./helpers";

test.describe("public pages", () => {
  test("landing: hero, demo, sections; accessible in both themes", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("tested draft pull request");
    await expect(page.getByRole("link", { name: "Explore the app" }).first()).toHaveAttribute(
      "href",
      "/runs",
    );
    await expect(
      page.getByRole("heading", { name: "From a labelled issue to a draft pull request" }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectAccessible(page, "landing light");
    await setTheme(page, "dark");
    await expectAccessible(page, "landing dark");
  });

  test("replays lists finished public runs and opens one", async ({ page }) => {
    await page.goto("/replays");
    const card = page.getByRole("link", { name: /chunks\(\) drops the last partial chunk/ }).first();
    await expect(card).toBeVisible();
    await expectAccessible(page, "replays");
    await card.click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("chunks()");
    await expect(page.getByRole("group", { name: "Replay" })).toBeVisible();
  });

  test("private runs are hidden from visitors", async ({ page }) => {
    await page.goto("/runs");
    await expect(page.getByRole("heading", { name: "Sign in to see your runs" })).toBeVisible();
  });

  test("evals shows only measured results, with method and limitations", async ({ page }) => {
    await page.goto("/evals");
    await expect(page.getByRole("heading", { name: "Safety suite" })).toBeVisible();
    await expect(page.getByText("scripted worst-case agent", { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Limitations" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Method" })).toBeVisible();
    await expectAccessible(page, "evals");
  });

  test("unknown routes get the 404 page", async ({ page }) => {
    const res = await page.goto("/definitely-not-here");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
  });

  test("320 px wide has no horizontal page scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ["/", "/replays", "/evals"]) {
      await page.goto(path);
      await expectNoHorizontalScroll(page);
    }
  });
});
