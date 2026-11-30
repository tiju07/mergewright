import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { parseDiff } from "react-diff-view";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { REPOS } from "@/fixtures/repos";
import { LIVE_RUN_ID, RUNS } from "@/fixtures/runs";
import { materialize } from "@/lib/demo/api";
import evals from "@/data/evals-summary.json";

/** Schema checks: a malformed fixture fails CI instead of breaking the demo at runtime. */

const FIXTURES = join(__dirname, "../../fixtures");

const Status = z.enum([
  "queued",
  "starting",
  "running",
  "succeeded",
  "failed",
  "budget_exceeded",
  "blocked",
  "cancelled",
]);
const Suite = z.object({
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failing: z.array(z.string()),
  ok: z.boolean(),
});
const Step = z.object({
  idx: z.number().int().nonnegative(),
  kind: z.enum(["thought_summary", "tool", "system"]),
  tool: z.enum(["search", "view", "edit", "create_file", "run_tests", "submit", "bash"]).nullable(),
  args: z.record(z.string(), z.unknown()).nullable(),
  output_preview: z.string().min(1),
  has_full_output: z.boolean(),
  exit_code: z.number().int().nullable(),
  duration_ms: z.number().int().nonnegative().nullable(),
  input_tokens: z.number().int().positive().nullable(),
  output_tokens: z.number().int().positive().nullable(),
  created_at: z.iso.datetime(),
});
const Run = z.object({
  id: z.string().regex(/^r-[a-z-]+-\d+$/),
  repo: z.string().regex(/^[a-z-]+$/),
  issueNumber: z.number().int().positive(),
  title: z.string().min(5),
  body: z.string().min(10),
  trigger: z.enum(["label", "comment", "review", "eval"]),
  triggeredBy: z.string(),
  startedMinutesAgo: z.number().nonnegative(),
  status: Status,
  isPublic: z.boolean(),
  prNumber: z.number().int().positive().nullable(),
  failureReason: z.string().nullable(),
  findings: z
    .array(
      z.object({
        rule: z.string(),
        severity: z.enum(["block", "warn"]),
        path: z.string(),
        line: z.number().int().nullable(),
        message: z.string(),
      }),
    )
    .nullable(),
  reproTestPath: z.string().nullable(),
  reproduced: z.boolean().nullable(),
  testsPassed: z.boolean().nullable(),
  suite: z.object({ baseline: Suite, suite: Suite.optional(), repro: Suite.optional() }),
  patch: z.string().nullable(),
  source: z.string().min(10),
});

describe("run fixtures", () => {
  it("match the schema", () => {
    for (const r of RUNS) Run.parse(r);
  });

  it("have unique ids and one live run", () => {
    expect(new Set(RUNS.map((r) => r.id)).size).toBe(RUNS.length);
    expect(RUNS.filter((r) => r.id === LIVE_RUN_ID)).toHaveLength(1);
  });

  it("only use the fictional demo-org repositories", () => {
    const names = new Set(REPOS.map((r) => r.full_name));
    for (const r of RUNS) expect(names.has(`demo-org/${r.repo}`)).toBe(true);
  });

  it("produce valid steps with contiguous indexes", () => {
    for (const r of RUNS) {
      const steps = materialize(r, Date.UTC(2026, 10, 1)).steps;
      expect(steps.length).toBeGreaterThan(5);
      steps.forEach((s, i) => {
        Step.parse(s);
        expect(s.idx).toBe(i);
        if (s.kind === "tool") expect(s.tool).not.toBeNull();
        else expect(s.tool).toBeNull();
      });
    }
  });

  it("start every run with the baseline test run, as the runtime does", () => {
    for (const r of RUNS)
      expect(r.steps[0]?.out).toMatch(/^baseline: python -m pytest -q -> PASSED: 7 passed, 0 failed$/);
  });

  it("have patches that parse and change files", () => {
    for (const r of RUNS.filter((x) => x.patch !== null)) {
      const files = parseDiff(r.patch!);
      expect(files.length, r.id).toBeGreaterThan(0);
      for (const f of files) expect(f.hunks.length, `${r.id} ${f.newPath}`).toBeGreaterThan(0);
    }
  });

  it("keep outcomes consistent with the status", () => {
    for (const r of RUNS) {
      const submitted = r.steps.some((s) => s.tool === "submit");
      if (r.status === "succeeded") {
        expect(r.prNumber, r.id).not.toBeNull();
        expect(r.findings?.some((f) => f.severity === "block")).toBeFalsy();
        expect(submitted).toBe(true);
        expect(r.suite.suite?.ok).toBe(true);
      } else expect(r.prNumber, r.id).toBeNull();
      if (r.status === "blocked") expect(r.findings?.some((f) => f.severity === "block")).toBe(true);
      if (r.status === "failed") expect(r.failureReason).toMatch(/loop detected/);
    }
  });

  it("show a source edit refused before a reproduction, and the reproduction before every fix", () => {
    const withdraw = RUNS.find((r) => r.id === "r-ledger-31")!;
    expect(withdraw.steps.some((s) => s.out.startsWith("Refused: ledger/account.py is a source file"))).toBe(
      true,
    );
    for (const r of RUNS) {
      const repro = r.steps.findIndex((s) => s.out.includes("Reproduction confirmed"));
      const firstSourceEdit = r.steps.findIndex(
        (s) =>
          s.tool === "edit" && !String(s.args?.path).startsWith("tests/") && !s.out.startsWith("Refused"),
      );
      if (firstSourceEdit !== -1) expect(repro, r.id).toBeLessThan(firstSourceEdit);
    }
  });
});

describe("repository fixtures", () => {
  it("are unique and only textkit is public", () => {
    expect(new Set(REPOS.map((r) => r.id)).size).toBe(REPOS.length);
    expect(REPOS.filter((r) => !r.private).map((r) => r.full_name)).toEqual(["demo-org/textkit"]);
    for (const r of REPOS) expect((r.config as { raw: string }).raw).toMatch(/^language: python/);
  });
});

describe("credentials", () => {
  // Patterns from backend/safety/diff_scanner.py. No frontend fixture may contain one.
  const PATTERNS = [
    /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/,
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    /\bsk-ant-[A-Za-z0-9_-]{20,}/,
    /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/,
    /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
    /\bAIza[0-9A-Za-z_-]{35}\b/,
    /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY/,
    /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  ];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) =>
      statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)],
    );

  it("no fixture file or built fixture contains a credential-shaped string", () => {
    const texts = [
      ...files(FIXTURES).map((f) => readFileSync(f, "utf8")),
      JSON.stringify(RUNS),
      JSON.stringify(REPOS),
    ];
    for (const text of texts) for (const p of PATTERNS) expect(p.test(text), String(p)).toBe(false);
  });
});

describe("evals summary", () => {
  it("only carries the safety suite, labelled as a scripted run without a model", () => {
    expect(Object.keys(evals).sort()).toEqual(["available", "generated_at", "notes", "safety"]);
    expect(evals.safety.model).toBe("scripted worst-case agent (no LLM)");
    expect(evals.safety.items).toHaveLength(evals.safety.cases);
  });
});
