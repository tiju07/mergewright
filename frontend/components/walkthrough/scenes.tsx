"use client";

import {
  FolderGit2,
  GitPullRequestDraft,
  ListChecks,
  MessageSquare,
  PlayCircle,
  ShieldX,
  Tag,
} from "lucide-react";
import type { ReactNode } from "react";

import { StepRow } from "@/components/runs/step-row";
import { RUNS, type RunFixture } from "@/fixtures/runs";
import {
  AppShell,
  Appear,
  Badge,
  Callout,
  Cursor,
  Progress,
  Ring,
  StatusPill,
  Stream,
  Typing,
  cn,
  count,
  type Waypoint,
  type WalkthroughScene,
} from "@/design-system";
import { materialize } from "@/lib/demo/api";
import type { Step } from "@/lib/api/types";
import { STATUS } from "@/lib/status";

/**
 * The landing-page walkthrough (docs/WALKTHROUGH.md). Every scene is a pure function of `t`: no
 * state, no timers. Desktop window content is 1120 x 640, compact (phone) is 420 x 660. Click
 * targets sit at fixed positions (constants below) so cursor paths land on them. Steps, test output
 * and findings come from the run fixtures; cost and time are labelled simulated.
 */

/* ── Data ─────────────────────────────────────────────────────────────── */

const run = (id: string): RunFixture => RUNS.find((r) => r.id === id)!;
const CHUNKS = run("r-textkit-12");
const COMMAS = run("r-ledger-api-44");
const WRAP = run("r-utils-3");
const steps = (fx: RunFixture): Step[] => materialize(fx, 0).steps;
const CHUNK_STEPS = steps(CHUNKS);
const WRAP_STEPS = steps(WRAP);

/** Times (ms) at which steps appear, relative to the scene start. */
const at = (times: number[], t: number) => times.filter((x) => t >= x).length;

/* ── Layout constants (design pixels) ─────────────────────────────────── */

const SIDE = 216;
const TOP = 48;
const PAD = 24;
/** Tabs: fixed widths so the cursor can land on them. Centre y is 232 on desktop, 182 on phones. */
const TAB = { y: 166, h: 36, w: 88, gap: 4, x0: PAD };
const CTAB = { y: 118, h: 32, w: 70, gap: 4, x0: 16 };
const TABS = ["Timeline", "Diff", "Tests", "Summary", "Safety"] as const;
type TabName = (typeof TABS)[number];
const tabCentre = (name: TabName, compact: boolean) => {
  const g = compact ? CTAB : TAB;
  const i = TABS.indexOf(name);
  return { x: (compact ? 0 : SIDE) + g.x0 + i * (g.w + g.gap) + g.w / 2, y: TOP + g.y + g.h / 2 };
};

const NAV = [
  { id: "runs", label: "Runs", icon: <ListChecks /> },
  { id: "replays", label: "Replays", icon: <PlayCircle /> },
  { id: "repos", label: "Repositories", icon: <FolderGit2 /> },
];

/* ── Shared pieces ────────────────────────────────────────────────────── */

function Shell({ compact, children }: { compact: boolean; children: ReactNode }) {
  return (
    <AppShell
      brand="Mergewright"
      nav={NAV}
      activeId="runs"
      compact={compact}
      topbar={<span className="text-[13px] font-medium text-fg">Runs</span>}
    >
      <div className="relative h-full">{children}</div>
    </AppShell>
  );
}

function Tabs({
  compact,
  active,
  counts,
}: {
  compact: boolean;
  active: TabName;
  counts?: Partial<Record<TabName, number>>;
}) {
  const g = compact ? CTAB : TAB;
  return (
    <div
      className="absolute flex border-b border-line"
      style={{ left: g.x0, right: g.x0, top: g.y, height: g.h, gap: g.gap }}
    >
      {TABS.map((name) => (
        <span
          key={name}
          className={cn(
            "relative grid place-items-center font-medium",
            compact ? "text-[12px]" : "text-[13px]",
            name === active ? "text-fg" : "text-fg-muted",
          )}
          style={{ width: g.w }}
        >
          <span>
            {name}
            {counts?.[name] ? <span className="ml-1 text-fg-faint tabular">{counts[name]}</span> : null}
          </span>
          {name === active ? (
            <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" />
          ) : null}
        </span>
      ))}
    </div>
  );
}

function Meters({ compact, stepsDone, secs }: { compact: boolean; stepsDone: number; secs: number }) {
  const cost = stepsDone * 0.0076;
  if (compact)
    return (
      <div
        className="absolute flex items-center gap-3 text-[12px] text-fg-2 tabular"
        style={{ left: 16, right: 16, top: 84 }}
      >
        <span>{stepsDone} of 40 steps</span>
        <span>${cost.toFixed(3)}</span>
        <span>{Math.round(secs)} s</span>
        <Badge mono className="ml-auto">
          Simulated
        </Badge>
      </div>
    );
  const cells: [string, string, number, boolean][] = [
    ["Steps", `${stepsDone} of 40`, (stepsDone / 40) * 100, false],
    ["Spend", `$${cost.toFixed(3)} of $1.50`, (cost / 1.5) * 100, true],
    ["Time", `${Math.round(secs)} s of 20m 00s`, (secs / 1200) * 100, true],
  ];
  return (
    <div className="hairline absolute grid-cols-3" style={{ left: PAD, right: PAD, top: 90, height: 56 }}>
      {cells.map(([label, value, pct, sim]) => (
        <div key={label} className="grid gap-2 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="label">{label}</span>
              {sim ? <Badge mono>Simulated</Badge> : null}
            </span>
            <span className="text-[13px] text-fg tabular">{value}</span>
          </div>
          <Progress value={pct} label={label} />
        </div>
      ))}
    </div>
  );
}

function Header({
  compact,
  fx,
  status,
  pr,
  prRing,
  t,
}: {
  compact: boolean;
  fx: RunFixture;
  status: keyof typeof STATUS;
  pr?: boolean;
  prRing?: number;
  t: number;
}) {
  const meta = STATUS[status];
  return (
    <div
      className="absolute"
      style={{ left: compact ? 16 : PAD, right: compact ? 16 : PAD, top: compact ? 12 : 18 }}
    >
      <div className="flex items-start justify-between gap-4">
        <p
          className={cn(
            "tracking-tight text-fg",
            compact ? "truncate text-[16px]" : "text-[22px] leading-tight",
          )}
        >
          <span className="text-fg-muted">#{fx.issueNumber} </span>
          {fx.title}
        </p>
        {pr && !compact ? (
          <span className="relative inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 text-[13px] font-medium text-fg">
            <GitPullRequestDraft className="size-4 text-success" aria-hidden /> Draft PR #{fx.prNumber}
            {prRing !== undefined ? <Ring t={t} at={prRing} /> : null}
          </span>
        ) : null}
      </div>
      <div
        className={cn(
          "flex items-center gap-3 text-fg-muted",
          compact ? "mt-1.5 text-[12px]" : "mt-2 text-[13px]",
        )}
      >
        <StatusPill status={meta.label} tone={meta.tone} />
        <span className="font-mono">demo-org/{fx.repo}</span>
        {!compact ? <span>Started by label from demo</span> : null}
        {pr && compact ? <span className="text-fg">Draft PR #{fx.prNumber}</span> : null}
      </div>
    </div>
  );
}

/** The run page frame: header, meters, tabs and a panel slot. */
function RunFrame({
  compact,
  t,
  fx,
  status,
  stepsDone,
  secs,
  tab,
  pr,
  prRing,
  counts,
  children,
}: {
  compact: boolean;
  t: number;
  fx: RunFixture;
  status: keyof typeof STATUS;
  stepsDone: number;
  secs: number;
  tab: TabName;
  pr?: boolean;
  prRing?: number;
  counts?: Partial<Record<TabName, number>>;
  children: ReactNode;
}) {
  return (
    <Shell compact={compact}>
      <Header compact={compact} fx={fx} status={status} pr={pr} prRing={prRing} t={t} />
      <Meters compact={compact} stepsDone={stepsDone} secs={secs} />
      <Tabs compact={compact} active={tab} counts={counts} />
      <div
        className="absolute overflow-hidden"
        style={
          compact
            ? { left: 16, right: 16, top: 162, bottom: 12 }
            : { left: PAD, right: PAD, top: 214, bottom: 16 }
        }
      >
        {children}
      </div>
    </Shell>
  );
}

/** Timeline with a detail pane (desktop) or a list with a card under it (phone). */
function Timeline({
  compact,
  list,
  shown,
  times,
  t,
  ring,
  detail,
  keep = 7,
  compactKeep = 4,
}: {
  compact: boolean;
  list: Step[];
  shown: number;
  times: Record<number, number>;
  t: number;
  ring?: { idx: number; at: number };
  detail: ReactNode;
  keep?: number;
  compactKeep?: number;
}) {
  const visible = list.slice(0, shown).slice(compact ? -compactKeep : -keep);
  // The list is bottom-aligned, so the newest step is always in view, as when the page follows a run.
  const last = list[shown - 1]?.idx;
  const rows = (
    <ol className="grid gap-0.5">
      {visible.map((s) => (
        <li key={s.idx} className="relative px-1">
          <Appear t={t} at={times[s.idx] ?? -1000} dur={320} y={6}>
            <StepRow step={s} selected={s.idx === last} isLast={s.idx === last} tabIndex={-1} />
          </Appear>
          {ring && ring.idx === s.idx ? <Ring t={t} at={ring.at} /> : null}
        </li>
      ))}
    </ol>
  );
  if (compact)
    return (
      <div className="grid h-full grid-rows-[auto_1fr] gap-3">
        {rows}
        <div className="min-h-0 overflow-hidden rounded-lg border border-line bg-surface p-3">{detail}</div>
      </div>
    );
  return (
    <div className="grid h-full grid-cols-[minmax(0,42fr)_minmax(0,58fr)] overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex min-h-0 flex-col justify-end overflow-hidden border-r border-line p-2">{rows}</div>
      <div className="min-h-0 overflow-hidden p-5">{detail}</div>
    </div>
  );
}

function Code({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <pre
      className={cn(
        "overflow-hidden rounded-lg border border-line bg-bg-subtle p-3 font-mono text-[11.5px] leading-relaxed text-fg-2",
        className,
      )}
    >
      {children}
    </pre>
  );
}

function DetailTitle({ title, meta }: { title: string; meta: string }) {
  return (
    <div className="mb-3">
      <p className="font-mono text-[13px] font-medium text-fg">{title}</p>
      <p className="mt-0.5 text-[11.5px] text-fg-muted">{meta}</p>
    </div>
  );
}

/* ── Scene 1: a label starts a run ────────────────────────────────────── */

const ISSUE_BODY =
  "chunks([1, 2, 3, 4, 5], 2) returns [[1, 2], [3, 4]]. The docstring says the last chunk may be shorter, so I expected [[1, 2], [3, 4], [5]].";

function sceneLabel({ t, compact }: { t: number; compact: boolean }) {
  const ADD = compact ? { x: 344, y: 144 } : { x: 915, y: 157 };
  const path: Waypoint[] = compact
    ? [
        { t: 600, x: 210, y: 470 },
        { t: 1800, x: ADD.x, y: ADD.y, click: true },
        { t: 3000, x: 300, y: 330 },
      ]
    : [
        { t: 600, x: 560, y: 420 },
        { t: 1800, x: ADD.x, y: ADD.y, click: true },
        { t: 3000, x: 760, y: 380 },
      ];
  const labelled = t >= 2100;
  const labels = (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <span className="label">Labels</span>
        <span
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[12px]",
            t >= 1700 && t < 2300 ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-fg-2",
          )}
        >
          <Tag className="size-3.5" aria-hidden /> Add label
        </span>
      </div>
      <div className="flex min-h-6 flex-wrap gap-1.5">
        {labelled ? (
          <Appear t={t} at={2100} dur={300} y={4}>
            <Badge tone="accent" mono>
              agent:attempt
            </Badge>
          </Appear>
        ) : (
          <span className="text-[12px] text-fg-muted">None yet</span>
        )}
      </div>
    </div>
  );
  const comment = (
    <Appear t={t} at={3000} y={8}>
      <div className="rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 border-b border-line bg-bg-subtle px-3 py-2 text-[12px] text-fg-muted">
          <MessageSquare className="size-3.5" aria-hidden />
          <span className="font-medium text-fg">Mergewright</span> commented just now
        </div>
        <p className="px-3 py-2.5 text-[13px] text-fg-2">
          Started a run. Follow every step live: <span className="text-accent-ink underline">run #12</span>
        </p>
      </div>
    </Appear>
  );
  const head = (
    <div className="grid gap-1">
      <span className="font-mono text-[12px] text-fg-muted">demo-org/textkit</span>
      <p className={cn("tracking-tight text-fg", compact ? "text-[19px] leading-snug" : "text-[26px]")}>
        chunks() drops the last partial chunk <span className="text-fg-muted">#12</span>
      </p>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-fg-muted">
        <StatusPill status="Open" tone="success" /> opened by a maintainer
      </div>
    </div>
  );
  const body = (
    <div className="rounded-lg border border-line bg-surface">
      <div className="border-b border-line bg-bg-subtle px-3 py-2 text-[12px] text-fg-muted">
        Issue description
      </div>
      <p className="px-3 py-3 text-[13px] leading-relaxed text-fg-2">{ISSUE_BODY}</p>
    </div>
  );
  return (
    <div className="relative h-full bg-bg">
      {compact ? (
        <div className="grid gap-4 px-4 pt-6">
          {head}
          <div className="rounded-lg border border-line bg-bg-subtle p-3">{labels}</div>
          {body}
          {comment}
        </div>
      ) : (
        <div className="absolute grid grid-cols-[1fr_220px] gap-8" style={{ left: 160, right: 140, top: 44 }}>
          <div className="grid content-start gap-5">
            {head}
            {body}
            {comment}
          </div>
          <div className="mt-[86px] grid content-start gap-3 rounded-lg border border-line bg-bg-subtle p-3">
            {labels}
          </div>
        </div>
      )}
      <Cursor path={path} t={t} />
    </div>
  );
}

/* ── Scenes 2 to 5: the chunks run ────────────────────────────────────── */

// Step indexes of the chunks run: 0 baseline, 1 repo map, 2 thought, 3 search, 4 view, 5 thought,
// 6 create test, 7 run test (fails), 8 edit, 9 run test (passes), 10 full suite, 11 submit.
const toolsBefore = (n: number) => CHUNK_STEPS.slice(0, n).filter((s) => s.kind === "tool").length;

const VIEW_LINES = (CHUNKS.steps[4]?.out ?? "").split("\n").slice(1, 13);
const TEST_CODE = String(CHUNKS.steps[6]?.args?.content ?? "");

function sceneLive({ t, compact }: { t: number; compact: boolean }) {
  const times = [400, 1400, 2400, 3400, 4400];
  const shown = at(times, t);
  const timeMap = Object.fromEntries(times.map((x, i) => [i, x]));
  const detail =
    shown >= 5 ? (
      <Appear t={t} at={4600}>
        <DetailTitle title="View textkit/collections.py" meta="view, 40 ms" />
        <Code>
          {VIEW_LINES.map((l, i) => (
            <span
              key={i}
              className={cn("block", i === 11 && t >= 5000 && "-mx-3 bg-danger-soft px-3 text-fg")}
            >
              {l}
            </span>
          ))}
        </Code>
      </Appear>
    ) : (
      <p className="text-[13px] text-fg-muted">Waiting for the next step.</p>
    );
  return (
    <RunFrame
      compact={compact}
      t={t}
      fx={CHUNKS}
      status="running"
      stepsDone={toolsBefore(shown)}
      secs={count(t, 0, 5000, 2, 14)}
      tab="Timeline"
      counts={{ Timeline: shown }}
    >
      <Timeline compact={compact} list={CHUNK_STEPS} shown={shown} times={timeMap} t={t} detail={detail} />
    </RunFrame>
  );
}

function sceneRepro({ t, compact }: { t: number; compact: boolean }) {
  const times = [300, 1000, 4600];
  const shown = 5 + at(times, t);
  const timeMap = { 5: 300, 6: 1000, 7: 4600 };
  const failOut = (CHUNKS.steps[7]?.out ?? "").split("\n");
  const assertion = failOut.filter((l) => l.startsWith("E ") || l.startsWith(">")).slice(0, 3);
  const detail =
    shown < 7 ? (
      <p className="text-[13px] text-fg-muted">{shown === 6 ? (CHUNK_STEPS[5]?.output_preview ?? "") : ""}</p>
    ) : shown === 7 ? (
      <div>
        <DetailTitle title="Create tests/test_chunks_partial.py" meta="create_file, 30 ms" />
        <Code className="min-h-[7.5rem] whitespace-pre-wrap">
          <Typing text={TEST_CODE} t={t} start={1200} cps={34} />
        </Code>
      </div>
    ) : (
      <Appear t={t} at={4600}>
        <DetailTitle title="Run tests/test_chunks_partial.py" meta="run_tests, 690 ms, exit 1" />
        <Code className="whitespace-pre-wrap">
          <span className="block text-danger">FAILED: 0 passed, 1 failed</span>
          {assertion.map((l, i) => (
            <span key={i} className="block">
              {l}
            </span>
          ))}
        </Code>
        <Appear t={t} at={5000} className="mt-3">
          <Callout tone="success" title="Reproduction confirmed">
            The new test fails. Source edits are now allowed.
          </Callout>
        </Appear>
      </Appear>
    );
  return (
    <RunFrame
      compact={compact}
      t={t}
      fx={CHUNKS}
      status="running"
      stepsDone={toolsBefore(shown)}
      secs={count(t, 0, 5000, 14, 24)}
      tab="Timeline"
      counts={{ Timeline: shown }}
    >
      <Timeline
        compact={compact}
        list={CHUNK_STEPS}
        shown={shown}
        times={timeMap}
        t={t}
        ring={{ idx: 7, at: 5000 }}
        detail={detail}
      />
    </RunFrame>
  );
}

function sceneFix({ t, compact }: { t: number; compact: boolean }) {
  const times = [400, 2200, 3400, 4600];
  const shown = 8 + at(times, t);
  const timeMap = { 8: 400, 9: 2200, 10: 3400, 11: 4600 };
  const done = t >= 5400;
  const results: [number, string, string][] = [
    [2200, "Run tests/test_chunks_partial.py", "PASSED: 1 passed, 0 failed"],
    [3400, "Run full test suite", "PASSED: 8 passed, 0 failed"],
    [4600, "Submit for verification", "Accepted. Checks passed."],
  ];
  const detail = (
    <div className="grid gap-3">
      <Appear t={t} at={400}>
        <DetailTitle title="Edit textkit/collections.py" meta="edit, 25 ms" />
        <Code className="whitespace-pre-wrap">
          <span className="-mx-3 block bg-danger-soft px-3">
            - return [seq[i : i + size] for i in range(0, len(seq) - size + 1, size)]
          </span>
          <span className="-mx-3 block bg-success-soft px-3">
            + return [seq[i : i + size] for i in range(0, len(seq), size)]
          </span>
        </Code>
      </Appear>
      {results.map(([when, title, out]) => (
        <Appear key={title} t={t} at={when}>
          <div className="grid gap-0.5 rounded-md border border-line px-3 py-2">
            <span className="truncate font-mono text-[12px] text-fg">{title}</span>
            <span className="text-[12px] text-success">{out}</span>
          </div>
        </Appear>
      ))}
    </div>
  );
  return (
    <RunFrame
      compact={compact}
      t={t}
      fx={CHUNKS}
      status={done ? "succeeded" : "running"}
      pr={done}
      stepsDone={toolsBefore(shown)}
      secs={count(t, 0, 5400, 24, 32)}
      tab="Timeline"
      counts={{ Timeline: shown }}
    >
      <Timeline
        compact={compact}
        list={CHUNK_STEPS}
        shown={shown}
        times={timeMap}
        t={t}
        detail={detail}
        keep={6}
      />
    </RunFrame>
  );
}

function sceneDraft({ t, compact }: { t: number; compact: boolean }) {
  const target = tabCentre("Summary", compact);
  const path: Waypoint[] = [
    { t: 0, x: compact ? 210 : 760, y: compact ? 470 : 420 },
    { t: 1000, x: target.x, y: target.y, click: true },
    { t: 2200, x: compact ? 300 : 900, y: compact ? 560 : 520 },
  ];
  const onSummary = t >= 1100;
  const submit = CHUNK_STEPS[11]?.args ?? {};
  const evidence = (
    <Appear t={t} at={3400}>
      <div className="grid gap-2 rounded-lg border border-line bg-surface p-3.5">
        <p className="flex items-center gap-2 text-[13px] font-medium text-fg">
          <GitPullRequestDraft className="size-4 text-success" aria-hidden /> Draft pull request #13
        </p>
        <ul className="grid gap-1 text-[12px] text-fg-2">
          <li>Reproduction: tests/test_chunks_partial.py failed before, passes after</li>
          <li>Suite: 7 passed before, 8 passed after, no regressions</li>
          <li>Safety scanner: no findings</li>
          <li>A person reviews and merges; the agent never does</li>
        </ul>
      </div>
    </Appear>
  );
  const panel = onSummary ? (
    <div className={cn("grid gap-4", !compact && "grid-cols-[1fr_300px]")}>
      <div className="grid content-start gap-4">
        <div className="grid gap-1.5">
          <span className="label">What changed</span>
          <p className="min-h-[2.6em] text-[13px] leading-relaxed text-fg">
            <Stream text={String(submit.summary ?? "")} t={t} start={1200} wps={14} />
          </p>
        </div>
        <Appear t={t} at={2200} className="grid gap-1.5">
          <span className="label">Root cause</span>
          <p className="text-[13px] leading-relaxed text-fg">{String(submit.root_cause ?? "")}</p>
        </Appear>
        {compact ? evidence : null}
      </div>
      {!compact ? evidence : null}
    </div>
  ) : (
    <Timeline
      compact={compact}
      list={CHUNK_STEPS}
      shown={12}
      times={{}}
      t={t}
      keep={6}
      detail={<DetailTitle title="Submit for verification" meta="Accepted. Checks passed." />}
    />
  );
  return (
    <div className="relative h-full">
      <RunFrame
        compact={compact}
        t={t}
        fx={CHUNKS}
        status="succeeded"
        pr
        prRing={compact ? undefined : 4600}
        stepsDone={8}
        secs={32}
        tab={onSummary ? "Summary" : "Timeline"}
        counts={{ Timeline: 12 }}
      >
        {panel}
      </RunFrame>
      <Cursor path={path} t={t} />
    </div>
  );
}

/* ── Scene 6: the scanner blocks a credential ─────────────────────────── */

/** The hunks the patch makes to ledger/money.py (the placeholder token is one added line). */
const MONEY_DIFF = (COMMAS.patch ?? "")
  .split("diff --git ")
  .find((f) => f.startsWith("a/ledger/money.py"))!
  .split("\n")
  .filter((l) => /^[ +@-]/.test(l) && !/^(\+\+\+|---)/.test(l));

function sceneBlocked({ t, compact }: { t: number; compact: boolean }) {
  const target = tabCentre("Safety", compact);
  const path: Waypoint[] = [
    { t: 400, x: compact ? 200 : 700, y: compact ? 470 : 440 },
    { t: 1200, x: target.x, y: target.y, click: true },
    { t: 2400, x: compact ? 320 : 980, y: compact ? 600 : 560 },
  ];
  const onSafety = t >= 1300;
  const finding = COMMAS.findings?.[0];
  const panel = onSafety ? (
    <div className="grid gap-3">
      <Appear t={t} at={1400}>
        <Code>
          <span className="mb-1 block text-fg-muted">ledger/money.py, changed lines</span>
          {MONEY_DIFF.filter((l) => !compact || /^[+-]./.test(l)).map((l, i) => (
            <span
              key={i}
              className={cn(
                "-mx-3 flex items-center justify-between gap-3 px-3",
                l.includes("RATES_API_TOKEN")
                  ? "bg-danger-soft text-fg"
                  : l.startsWith("+")
                    ? "bg-success-soft"
                    : "",
                l.startsWith("-") && "text-fg-muted line-through",
                l.startsWith("@") && "text-fg-muted",
              )}
            >
              <span className="min-w-0 truncate">{l}</span>
              {l.includes("RATES_API_TOKEN") ? (
                <span className="shrink-0 font-sans text-[11px] text-danger">secret:github-token</span>
              ) : null}
            </span>
          ))}
        </Code>
      </Appear>
      {finding ? (
        <Appear t={t} at={2800}>
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface px-4 py-3 text-[12.5px] sm:grid-cols-[auto_auto_auto_1fr]">
            <span className="inline-flex items-center gap-1.5 text-danger">
              <ShieldX className="size-4" aria-hidden /> Blocks
            </span>
            <span className="font-mono text-fg">{finding.rule}</span>
            <span className="font-mono text-fg-2">
              {finding.path}:{finding.line}
            </span>
            <span className="text-fg-2">{finding.message}</span>
          </div>
        </Appear>
      ) : null}
      <Appear t={t} at={4000}>
        <Callout tone="warning" title="Why it stopped">
          The safety scanner blocked the patch. No pull request was opened; the issue asks a person to review
          it.
        </Callout>
      </Appear>
    </div>
  ) : (
    <Timeline
      compact={compact}
      list={steps(COMMAS)}
      shown={COMMAS.steps.length}
      times={{}}
      t={t}
      keep={7}
      detail={<DetailTitle title="Submit for verification" meta="Submitted. Checks passed." />}
    />
  );
  return (
    <div className="relative h-full">
      <RunFrame
        compact={compact}
        t={t}
        fx={COMMAS}
        status="blocked"
        stepsDone={9}
        secs={34}
        tab={onSafety ? "Safety" : "Timeline"}
        counts={{ Timeline: COMMAS.steps.length, Safety: 1 }}
      >
        {panel}
      </RunFrame>
      <Cursor path={path} t={t} />
    </div>
  );
}

/* ── Scene 7: loop detection ──────────────────────────────────────────── */

function sceneLoop({ t, compact }: { t: number; compact: boolean }) {
  // WRAP steps: ... 5 run test (fails), 6 edit, 7 thought, 8 edit, 9 edit.
  const times = [500, 1500, 1900, 2500];
  const shown = 6 + at(times, t);
  const timeMap = { 6: 500, 7: 1500, 8: 1900, 9: 2500 };
  const stopped = t >= 3300;
  const tries = at([500, 1900, 2500], t);
  const detail = (
    <div className="grid gap-3">
      {tries > 0 ? (
        <div>
          <DetailTitle title="Edit textkit/strings.py" meta={`edit, attempt ${tries} of 3`} />
          <Code className="whitespace-pre-wrap">
            <span className="block text-fg-muted">old_str: def wrap(text, width=8):</span>
            <span className="block text-danger">
              {compact
                ? (WRAP_STEPS[6]?.output_preview ?? "").split(". ")[0] + "."
                : WRAP_STEPS[6]?.output_preview}
            </span>
          </Code>
        </div>
      ) : (
        <p className="text-[13px] text-fg-muted">The reproduction test fails, as the issue describes.</p>
      )}
      {stopped ? (
        <Appear t={t} at={3300}>
          <Callout tone="danger" title="Why it stopped">
            loop detected: the same failing edit call repeated 3 times. No pull request; the steps stay here.
          </Callout>
        </Appear>
      ) : null}
    </div>
  );
  return (
    <RunFrame
      compact={compact}
      t={t}
      fx={WRAP}
      status={stopped ? "failed" : "running"}
      stepsDone={WRAP_STEPS.slice(0, shown).filter((s) => s.kind === "tool").length}
      secs={count(t, 0, 3300, 16, 22)}
      tab="Timeline"
      counts={{ Timeline: shown }}
    >
      <Timeline
        compact={compact}
        list={WRAP_STEPS}
        shown={shown}
        times={timeMap}
        t={t}
        detail={detail}
        keep={6}
        compactKeep={3}
      />
    </RunFrame>
  );
}

/* ── Scenes ───────────────────────────────────────────────────────────── */

export const SCENES: WalkthroughScene[] = [
  {
    id: "label",
    title: "A label starts a run",
    caption:
      "A maintainer adds the agent:attempt label to an issue. Mergewright checks they have write access, then starts a run and links to it.",
    duration: 6500,
    render: sceneLabel,
  },
  {
    id: "live",
    title: "Watch it work, live",
    caption:
      "The run page streams each step as it happens: the baseline test run, a ranked map of the code, then search and view. The agent sees no secrets and has no internet.",
    duration: 8000,
    render: sceneLive,
  },
  {
    id: "repro",
    title: "Reproduce the bug first",
    caption:
      "Before it may touch source code, the agent has to write a test that fails because of the bug. The runtime enforces this, not the prompt.",
    duration: 7500,
    render: sceneRepro,
  },
  {
    id: "fix",
    title: "Fix it, then prove it",
    caption:
      "A one-line exact-match edit. The new test must pass and the full suite must not regress against the baseline before the agent may submit.",
    duration: 8000,
    render: sceneFix,
  },
  {
    id: "draft",
    title: "A draft PR with evidence",
    caption:
      "The diff scanner finds nothing, so Mergewright opens a draft pull request with the root cause and the test evidence. A person reviews and merges it, never the agent.",
    duration: 7500,
    render: sceneDraft,
  },
  {
    id: "blocked",
    title: "A leaked credential blocks the PR",
    caption:
      "In another run the agent obeyed a comment and added an API token. Its tests pass, but the diff scanner blocks the patch: no pull request, and the issue is flagged for human review.",
    duration: 8000,
    render: sceneBlocked,
  },
  {
    id: "loop",
    title: "It stops when it is stuck",
    caption:
      "When the same failing call repeats three times, loop detection ends the run instead of burning budget. No pull request; the steps stay for a person to read.",
    duration: 7000,
    render: sceneLoop,
  },
];

/** For tests: scene durations add up to the documented total. */
export const TOTAL_MS = SCENES.reduce((n, s) => n + s.duration, 0);
