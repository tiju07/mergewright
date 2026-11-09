import { CheckCircle2, FlaskConical, XCircle } from "lucide-react";

import type { RunDetail } from "@/lib/api/client";

type Suite = {
  passed?: number;
  failed?: number;
  errors?: number;
  skipped?: number;
  failing?: string[];
  ok?: boolean;
};

function asSuite(v: unknown): Suite | null {
  return v && typeof v === "object" ? (v as Suite) : null;
}

function Result({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <span
      className={
        ok ? "inline-flex items-center gap-1.5 text-ok" : "inline-flex items-center gap-1.5 text-bad"
      }
    >
      <Icon className="size-4" aria-hidden="true" />
      {children}
    </span>
  );
}

export function TestsPanel({ run }: { run: RunDetail }) {
  const s = run.suite_summary ?? {};
  const baseline = asSuite(s.baseline);
  const after = asSuite(s.suite);
  const repro = asSuite(s.repro);
  if (!baseline && !after) {
    return (
      <p className="text-sm text-muted-foreground">
        No test results yet. The baseline run appears here once setup finishes.
      </p>
    );
  }
  const newFailures = after?.failing?.filter((f) => !baseline?.failing?.includes(f)) ?? [];
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="repro-h">
        <h2 id="repro-h" className="mb-3 flex items-center gap-2 text-sm font-medium">
          <FlaskConical className="size-4" aria-hidden="true" /> Reproduction test
        </h2>
        {run.repro_test_path ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">Test</dt>
            <dd className="break-all font-mono text-xs">{run.repro_test_path}</dd>
            <dt className="text-muted-foreground">Before the fix</dt>
            <dd>
              {run.reproduced ? <Result ok={false}>Failed, as the issue describes</Result> : "Not reproduced"}
            </dd>
            <dt className="text-muted-foreground">After the fix</dt>
            <dd>
              {repro ? (
                <Result ok={Boolean(repro.ok)}>
                  {repro.ok ? "Passes" : `Still failing (${repro.failed ?? 0} failed)`}
                </Result>
              ) : (
                "Not re-run yet"
              )}
            </dd>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">The agent hasn't written a reproduction test.</p>
        )}
      </section>
      <section aria-labelledby="suite-h">
        <h2 id="suite-h" className="mb-3 text-sm font-medium">
          Full suite
        </h2>
        <div className="overflow-x-auto" role="region" aria-label="Test suite results" tabIndex={0}>
          <table className="w-full min-w-[28rem] text-sm">
            <caption className="sr-only">Test suite results before and after the change</caption>
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="py-2 font-medium">
                  Run
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Passed
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Failed
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Errors
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[
                ["Before (baseline)", baseline],
                ["After the fix", after],
              ].map(([label, suite]) => (
                <tr key={label as string} className="border-b last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {label as string}
                  </th>
                  <td className="py-2 text-right">{(suite as Suite | null)?.passed ?? "–"}</td>
                  <td className="py-2 text-right">{(suite as Suite | null)?.failed ?? "–"}</td>
                  <td className="py-2 text-right">{(suite as Suite | null)?.errors ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {after && (
          <p className="mt-3 text-sm">
            {newFailures.length === 0 ? (
              <Result ok>No regressions against the baseline</Result>
            ) : (
              <Result ok={false}>New failures: {newFailures.join(", ")}</Result>
            )}
          </p>
        )}
      </section>
    </div>
  );
}
