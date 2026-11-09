import { Ban, EyeOff, GitPullRequestDraft, KeyRound, Network, ShieldCheck, UserCheck } from "lucide-react";
import Link from "next/link";

import { REPO_URL } from "@/components/layout/site-footer";
import { DemoRun } from "@/components/marketing/demo-run";
import { Button } from "@/components/ui/button";
import { PRODUCT_NAME } from "@/lib/brand";
import { EVALS } from "@/lib/evals";
import { formatCost, percent } from "@/lib/format";

const INSTALL_URL = process.env.NEXT_PUBLIC_INSTALL_URL ?? "/repos";

const STEPS = [
  [
    "Reproduce",
    "Finds the relevant code and writes a test that fails because of the bug. Source edits are refused until that test fails.",
  ],
  ["Fix", "Makes the smallest change that addresses the root cause, through exact-match edits only."],
  [
    "Verify",
    "Reruns the new test until it passes, then the full suite, which must not regress against the run before the fix.",
  ],
  [
    "Scan",
    "Checks the diff for credentials, CI or dependency-source changes, skipped or deleted tests, and protected paths.",
  ],
  [
    "Open a draft PR",
    "With the summary, root cause, test evidence, steps and cost. It never merges; a person decides.",
  ],
] as const;

const SAFETY = [
  [
    KeyRound,
    "No secrets in the sandbox",
    "The GitHub token stays with the orchestrator, which pushes the branch from outside the container.",
  ],
  [Network, "No network", "Sandboxes reach a package proxy and nothing else. Everything else fails at DNS."],
  [
    ShieldCheck,
    "Hard limits",
    "CPU, memory, process and disk caps, a read-only root filesystem, no privileges, a wall-clock deadline.",
  ],
  [
    UserCheck,
    "Only maintainers can start it",
    "Triggers need write access to the repository; bots and the app's own comments are ignored.",
  ],
  [
    EyeOff,
    "Issue text is untrusted",
    "Instructions inside issues, files or test output can't override the policy the tools enforce.",
  ],
  [Ban, "Budget caps", "Per-run step, cost and time budgets, and a daily spending cap per installation."],
] as const;

export default function Home() {
  const sw = EVALS.available ? EVALS.swebench?.variants.find((v) => v.id === "patchpilot") : undefined;
  const seeded = EVALS.available ? EVALS.seeded : undefined;
  return (
    <>
      <section className="mx-auto grid w-full max-w-screen-xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1fr_minmax(0,30rem)] lg:gap-16 lg:pt-16">
        <div className="flex max-w-xl flex-col gap-6">
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Label an issue. Get back a tested draft pull request.
          </h1>
          <p className="text-lg text-muted-foreground text-pretty">
            {PRODUCT_NAME} is a GitHub App. It reproduces the bug with a failing test in a sandbox that has no
            secrets and no internet, fixes it, proves the suite still passes, and shows you every step it
            took.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-11">
              <a href={INSTALL_URL}>
                <GitPullRequestDraft aria-hidden="true" /> Install on GitHub
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-11">
              <Link href="/replays">Watch a replay</Link>
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Open source.{" "}
            <a href={REPO_URL} className="underline underline-offset-4 hover:text-foreground">
              Read the code on GitHub
            </a>
            .
          </p>
        </div>
        <DemoRun />
      </section>

      <section aria-labelledby="how-h" className="border-t bg-muted/30">
        <div className="mx-auto w-full max-w-screen-xl px-4 py-16 sm:px-6">
          <h2 id="how-h" className="text-2xl font-semibold tracking-tight">
            How a run works
          </h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex flex-col gap-2">
                <span
                  className="flex size-7 items-center justify-center rounded-full border bg-background text-sm font-medium tabular-nums"
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <h3 className="font-medium">{title}</h3>
                <p className="text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="safety-h" className="border-t">
        <div className="mx-auto w-full max-w-screen-xl px-4 py-16 sm:px-6">
          <h2 id="safety-h" className="text-2xl font-semibold tracking-tight">
            Built to run untrusted code
          </h2>
          <p className="mt-2 max-w-prose text-muted-foreground">
            The agent executes code from repositories and acts on text from strangers. The sandbox and the
            tools enforce the rules, so safety doesn't depend on the model behaving.
          </p>
          <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {SAFETY.map(([Icon, title, body]) => (
              <li key={title} className="flex gap-3">
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <h3 className="font-medium">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {(sw || seeded) && (
        <section aria-labelledby="evals-h" className="border-t bg-muted/30">
          <div className="mx-auto w-full max-w-screen-xl px-4 py-16 sm:px-6">
            <h2 id="evals-h" className="text-2xl font-semibold tracking-tight">
              Measured, not claimed
            </h2>
            <dl className="mt-8 grid gap-6 sm:grid-cols-3">
              {sw && (
                <div>
                  <dt className="text-sm text-muted-foreground">SWE-bench Verified Mini, resolved</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums">{percent(sw.resolve_rate, 1)}</dd>
                </div>
              )}
              {sw?.cost_per_task_usd != null && (
                <div>
                  <dt className="text-sm text-muted-foreground">Average cost per task</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums">
                    {formatCost(sw.cost_per_task_usd)}
                  </dd>
                </div>
              )}
              {seeded && (
                <div>
                  <dt className="text-sm text-muted-foreground">Seeded bugs fixed (hidden tests)</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums">
                    {seeded.fixed}/{seeded.tasks}
                  </dd>
                </div>
              )}
            </dl>
            <Link
              href="/evals"
              className="mt-6 inline-block text-sm text-primary underline-offset-4 hover:underline"
            >
              Full results, baseline comparison and method
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
