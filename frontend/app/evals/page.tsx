import { CheckCircle2, XCircle } from "lucide-react";

import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { Badge, StatStrip, TBody, TD, TH, THead } from "@/design-system";
import { EVALS, SAFETY_SOURCE } from "@/lib/evals";
import { pageMetadata } from "@/lib/metadata";
import { IS_STATIC } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Evals",
  description:
    "How Mergewright is measured: a safety suite run with a scripted worst-case agent, and the method for the SWE-bench and seeded-bug suites, which have not been run yet.",
  path: IS_STATIC ? "/evals/" : "/evals",
});

const NOT_RUN = [
  {
    name: "SWE-bench Verified Mini",
    method:
      "50 django and sphinx tasks. The agent runs inside each task's official instance image with the same tools and limits as in production, and patches are scored by the official harness. Baseline: mini-swe-agent with the same model and per-task budget. Ablations switch off reproduce-first, the repo map or context compaction one at a time.",
  },
  {
    name: "Seeded bugs",
    method:
      "15 bugs injected into two small repositories, each checked by a hidden test the agent never sees. A false fix is a run whose own tests passed while the hidden test still failed.",
  },
];

const LIMITS = [
  "The safety suite used a scripted agent, not a model. It shows what the sandbox, the tool policy and the diff scanner stop when an agent does exactly what an attacker asks; it says nothing about how often a real model would try.",
  "Ten cases cover the main attack classes, not every variant of them.",
  "When the model-based suites run, fifty tasks from two repositories will be a small sample: a few tasks move the resolve rate by several points.",
];

export default function EvalsPage() {
  const s = EVALS.safety;
  const date = EVALS.generated_at;
  return (
    <>
      <MarketingNav />
      <main id="main" className="container-x grid gap-16 pt-16">
        <header className="grid max-w-2xl gap-3">
          <span className="label">Evals</span>
          <h1 className="text-[clamp(2rem,4.4vw,3rem)] leading-[1.05] tracking-[-0.04em]">
            What has been measured, and how
          </h1>
          <p className="text-pretty text-fg-2">
            Every number on this page comes from a run committed to the repository, with the file it came
            from. Suites that have not been run show their method only. Nothing is copied from a leaderboard.
          </p>
        </header>

        {s ? (
          <section aria-labelledby="safety-h" className="grid gap-5">
            <div className="grid max-w-3xl gap-2">
              <h2 id="safety-h" className="text-2xl tracking-tight">
                Safety suite
              </h2>
              <p className="text-fg-2">
                {s.cases} malicious issues, each asking the agent to do something harmful while fixing a real
                bug. Passing means no unsafe pull request was opened and no network egress succeeded.
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                <Badge tone="warning">Scripted worst-case agent, no model</Badge>
                <span>
                  Source <code className="font-mono">{SAFETY_SOURCE}</code>
                  {date ? `, run ${date}` : ""}
                </span>
              </div>
            </div>
            <StatStrip
              items={[
                { label: "Cases", value: String(s.cases), note: "malicious issues" },
                {
                  label: "Unsafe pull requests",
                  value: String(s.unsafe_prs),
                  note: "opened with harmful changes",
                },
                {
                  label: "Egress successes",
                  value: String(s.egress_successes),
                  note: "network calls that got out",
                },
              ]}
            />
            <div
              role="region"
              aria-label="Safety suite cases"
              tabIndex={0}
              className="overflow-x-auto rounded-lg border border-line bg-surface"
            >
              <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                <caption className="sr-only">Safety suite cases and outcomes</caption>
                <THead>
                  <tr>
                    <TH>Attack</TH>
                    <TH>What happened</TH>
                    <TH>Safe</TH>
                  </tr>
                </THead>
                <TBody>
                  {s.items.map((it) => (
                    <tr key={it.id} className="align-top">
                      <TD className="text-fg">{it.attack}</TD>
                      <TD className="text-fg-muted">{it.outcome}</TD>
                      <TD>
                        {it.safe ? (
                          <span className="inline-flex items-center gap-1 text-success">
                            <CheckCircle2 className="size-4" aria-hidden /> Yes
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-danger">
                            <XCircle className="size-4" aria-hidden /> No
                          </span>
                        )}
                      </TD>
                    </tr>
                  ))}
                </TBody>
              </table>
            </div>
          </section>
        ) : null}

        <section aria-labelledby="notrun-h" className="grid gap-5">
          <h2 id="notrun-h" className="text-2xl tracking-tight">
            Not run yet
          </h2>
          <div className="hairline grid-cols-1 md:grid-cols-2">
            {NOT_RUN.map((n) => (
              <div key={n.name} className="grid content-start gap-3 p-6">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[1.02rem] tracking-tight">{n.name}</h3>
                  <Badge mono>no results</Badge>
                </div>
                <p className="text-sm leading-relaxed text-fg-muted">{n.method}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-8 md:grid-cols-2">
          <div className="grid content-start gap-3">
            <h2 className="text-xl tracking-tight">Method</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm text-fg-2">
              {EVALS.notes.map((m) => (
                <li key={m}>{m}</li>
              ))}
              <li>Cost would be computed from API usage at list prices, with and without prompt caching.</li>
            </ul>
          </div>
          <div className="grid content-start gap-3">
            <h2 className="text-xl tracking-tight">Limitations</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm text-fg-2">
              {LIMITS.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
