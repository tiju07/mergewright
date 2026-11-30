import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";

export const WEBHOOK_SECRET = process.env.E2E_WEBHOOK_SECRET ?? "demo-webhook-secret";

/** Zero serious or critical axe violations. */
export async function expectAccessible(page: Page, context: string): Promise<void> {
  // Let entrance transitions settle: axe would measure contrast mid-fade.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    context,
  ).toEqual([]);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function signIn(page: Page, next = "/runs"): Promise<void> {
  await page.goto(`/api/auth/github/login?next=${encodeURIComponent(next)}`);
  await page.waitForURL((url) => url.pathname === next);
}

export async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  // Foundry theme: the saved choice is applied to <html data-theme> before first paint.
  await page.evaluate((t) => localStorage.setItem("foundry-theme", t), theme);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

export async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: false });
  await info.attach(name, { path: info.outputPath(`${name}.png`), contentType: "image/png" });
}

/** Label demo-org/live#1 through a signed webhook, as GitHub would. */
export async function triggerLiveRun(baseURL: string): Promise<void> {
  const repo = {
    id: 5005,
    full_name: "demo-org/live",
    private: true,
    default_branch: "main",
    owner: { login: "demo-org", type: "Organization" },
  };
  const body = JSON.stringify({
    action: "labeled",
    label: { name: "agent:attempt" },
    sender: { login: "demo", type: "User" },
    issue: { number: 1, title: "chunks() drops the last partial chunk", labels: [{ name: "agent:attempt" }] },
    repository: repo,
    installation: { id: 77 },
  });
  const sig = "sha256=" + createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");
  const res = await fetch(`${baseURL}/github/webhook`, {
    method: "POST",
    body,
    headers: {
      "X-GitHub-Event": "issues",
      "X-GitHub-Delivery": randomUUID(),
      "X-Hub-Signature-256": sig,
      "Content-Type": "application/json",
    },
  });
  expect(res.status).toBe(202);
}

/** Id of the newest run on demo-org/live, via the API with the page's session. */
export async function latestLiveRun(page: Page): Promise<string | null> {
  const res = await page.request.get("/api/runs?repo=demo-org/live&limit=1");
  const body = (await res.json()) as { items: { id: string }[] };
  return body.items[0]?.id ?? null;
}

/** Find a run the way a person would: search the runs list, open the newest match. */
export async function openRun(page: Page, title: string): Promise<void> {
  if (new URL(page.url()).pathname !== "/runs") await page.goto("/runs");
  await page.getByRole("searchbox", { name: "Search runs" }).fill(title);
  await page
    .getByRole("link", { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(title);
}
