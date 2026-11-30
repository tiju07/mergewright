import type { StepKind } from "@/lib/api/types";
import { unifiedDiff } from "@/lib/demo/patch";

import { SOURCES, type SourcePath } from "./sources";

/**
 * Builds a run's steps the way the real runtime would print them, against the real seeded fixture
 * files. Tool outputs follow the formats in backend/agent/tools/*.py and backend/agent/testing.py.
 */

export interface StepSpec {
  kind: StepKind;
  tool: string | null;
  args: Record<string, unknown> | null;
  /** output_preview */
  out: string;
  /** Full output when it is longer than the preview. */
  full?: string;
  exit: number | null;
  /** Simulated step duration. */
  ms: number | null;
}

export interface TestResult {
  passed: number;
  failed: number;
  failing?: string[];
  /** pytest -q output body */
  body: string;
}

type Repo = "textkit" | "ledger";

const RUNTIME_REPRO =
  "[runtime] Reproduction confirmed: the new test fails. Source edits are now allowed. Make the minimal fix, then rerun this selector and the suite.";

export function suiteLine(r: Pick<TestResult, "passed" | "failed">): string {
  return `${r.failed === 0 ? "PASSED" : "FAILED"}: ${r.passed} passed, ${r.failed} failed`;
}

export function asDict(r: TestResult) {
  return {
    passed: r.passed,
    failed: r.failed,
    errors: 0,
    skipped: 0,
    failing: r.failing ?? [],
    ok: r.failed === 0,
  };
}

/** pytest -q output for a run where every test passes. */
export function passing(n: number, seconds = "0.05"): TestResult {
  const dots = ".".repeat(n);
  return { passed: n, failed: 0, body: `${dots.padEnd(72)} [100%]\n${n} passed in ${seconds}s` };
}

/** pytest -q output for one failing test. */
export function failing(testId: string, trace: string): TestResult {
  const name = testId.split("::").pop() ?? testId;
  const bar = (t: string, ch: string) => {
    const side = Math.max(2, Math.floor((78 - t.length - 2) / 2));
    return `${ch.repeat(side)} ${t} ${ch.repeat(side)}`;
  };
  const firstErr = trace.split("\n").find((l) => l.startsWith("E ")) ?? "";
  return {
    passed: 0,
    failed: 1,
    failing: [testId],
    body: [
      `${"F".padEnd(72)} [100%]`,
      bar("FAILURES", "="),
      bar(name, "_"),
      "",
      trace,
      bar("short test summary info", "="),
      `FAILED ${testId} - ${firstErr.replace(/^E\s+/, "")}`,
      "1 failed in 0.03s",
    ].join("\n"),
  };
}

export function trajectory(repo: Repo, mutation?: { file: string; find: string; replace: string }) {
  const files: Record<string, string> = {};
  for (const [path, text] of Object.entries(SOURCES) as [SourcePath, string][]) {
    if (path.startsWith(`${repo}/`)) files[path.slice(repo.length + 1)] = text;
  }
  if (mutation) {
    const src = files[mutation.file];
    if (src === undefined || !src.includes(mutation.find))
      throw new Error(`mutation does not apply: ${mutation.file}`);
    files[mutation.file] = src.replace(mutation.find, mutation.replace);
  }
  const start: Record<string, string | null> = { ...files };
  const steps: StepSpec[] = [];
  const push = (s: StepSpec) => {
    steps.push(s);
    return t;
  };

  const t = {
    steps,
    files,
    system(out: string, opts: { full?: string; ms?: number; exit?: number | null } = {}) {
      return push({
        kind: "system",
        tool: null,
        args: null,
        out,
        full: opts.full,
        exit: opts.exit ?? null,
        ms: opts.ms ?? null,
      });
    },
    baseline(result: TestResult, ms = 1840) {
      return t.system(`baseline: python -m pytest -q -> ${suiteLine(result)}`, {
        full: result.body,
        ms,
        exit: 0,
      });
    },
    repoMap(paths: string[], ms = 410) {
      const map = paths
        .map((p) => {
          const lines = (files[p] ?? "").split("\n");
          const symbols = lines
            .map((l, i) => ({ l, i }))
            .filter(({ l }) => /^\s*(def|class) /.test(l))
            .map(
              ({ l, i }) => `${l.startsWith(" ") ? "    " : "  "}${l.trim().replace(/:$/, "")}  (L${i + 1})`,
            );
          return [p, ...symbols].join("\n");
        })
        .join("\n\n");
      return t.system("repo map built", { full: map, ms });
    },
    think(text: string) {
      return push({ kind: "thought_summary", tool: null, args: null, out: text, exit: null, ms: null });
    },
    search(pattern: string, opts: { pathGlob?: string; notes?: string; ms?: number } = {}) {
      const re = new RegExp(pattern);
      const hits = Object.entries(files)
        .filter(([p]) => p.endsWith(".py"))
        .flatMap(([p, text]) =>
          text
            .split("\n")
            .map((l, i) => (re.test(l) ? `${p}:${i + 1}:${l}` : null))
            .filter((x): x is string => x !== null),
        );
      const args: Record<string, unknown> = { pattern };
      if (opts.pathGlob) args.path_glob = opts.pathGlob;
      if (opts.notes) args.notes = opts.notes;
      return push({
        kind: "tool",
        tool: "search",
        args,
        out: hits.join("\n") || "No matches.",
        exit: hits.length ? 0 : 1,
        ms: opts.ms ?? 120,
      });
    },
    view(path: string, range?: { start: number; end: number }) {
      const lines = (files[path] ?? "").replace(/\n$/, "").split("\n");
      const from = range?.start ?? 1;
      const to = Math.min(range?.end ?? lines.length, lines.length);
      const width = String(to).length;
      const body = lines
        .slice(from - 1, to)
        .map((l, i) => `${String(from + i).padStart(width)}\t${l}`)
        .join("\n");
      const args: Record<string, unknown> = { path };
      if (range) Object.assign(args, range);
      return push({
        kind: "tool",
        tool: "view",
        args,
        out: `${path} (lines ${from}-${to} of ${lines.length})\n${body}`,
        exit: null,
        ms: 40,
      });
    },
    create(path: string, content: string, notes?: string) {
      files[path] = content;
      if (!(path in start)) start[path] = null;
      const args: Record<string, unknown> = { path, content };
      if (notes) args.notes = notes;
      return push({
        kind: "tool",
        tool: "create_file",
        args,
        out: `Created ${path} (${content.split("\n").length} lines).`,
        exit: null,
        ms: 30,
      });
    },
    edit(path: string, oldStr: string, newStr: string, notes?: string) {
      const text = files[path] ?? "";
      const args: Record<string, unknown> = { path, old_str: oldStr, new_str: newStr };
      if (notes) args.notes = notes;
      const at = text.indexOf(oldStr);
      if (at === -1) {
        const out = `old_str not found in ${path}. Check whitespace and indentation exactly; view the file to copy the current text.`;
        return push({ kind: "tool", tool: "edit", args, out, exit: null, ms: 25 });
      }
      const next = text.slice(0, at) + newStr + text.slice(at + oldStr.length);
      files[path] = next;
      const lines = next.split("\n");
      const first = next.slice(0, at).split("\n").length;
      const last = first + newStr.split("\n").length - 1;
      const lo = Math.max(1, first - 4);
      const hi = Math.min(lines.length, last + 4);
      const snippet = lines
        .slice(lo - 1, hi)
        .map((l, i) => `${String(lo + i).padStart(5)}\t${l}`)
        .join("\n");
      return push({
        kind: "tool",
        tool: "edit",
        args,
        out: `Edited ${path}:\n${snippet}`,
        exit: null,
        ms: 25,
      });
    },
    /** A source edit before the issue is reproduced: the workflow policy refuses it. */
    refusedEdit(path: string, oldStr: string, newStr: string) {
      const out = `Refused: ${path} is a source file and the issue is not reproduced yet. First write or change a test that fails because of this issue and run it with run_tests(selector=...). Source edits are accepted once that test fails.`;
      return push({
        kind: "tool",
        tool: "edit",
        args: { path, old_str: oldStr, new_str: newStr },
        out,
        exit: null,
        ms: 5,
      });
    },
    runTests(selector: string | null, result: TestResult, opts: { repro?: boolean; ms?: number } = {}) {
      const failingLine = result.failing?.length ? `\nFailing: ${result.failing.join(", ")}` : "";
      const note = opts.repro ? `\n\n${RUNTIME_REPRO}` : "";
      const out = `${suiteLine(result)}${failingLine}\n\n${result.body}${note}`;
      return push({
        kind: "tool",
        tool: "run_tests",
        args: selector ? { selector } : {},
        out,
        exit: result.failed ? 1 : 0,
        ms: opts.ms ?? (selector ? 690 : 1720),
      });
    },
    submit(summary: string, rootCause: string, out = "Submitted. Checks passed.") {
      return push({
        kind: "tool",
        tool: "submit",
        args: { summary, root_cause: rootCause },
        out,
        exit: null,
        ms: 2310,
      });
    },
    /** Unified diff of every file changed since the run started. */
    patch(): string {
      return Object.keys(files)
        .filter((p) => files[p] !== start[p])
        .sort()
        .map((p) => unifiedDiff(p, start[p] ?? null, files[p] ?? ""))
        .join("\n");
    },
  };
  return t;
}
