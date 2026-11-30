import { CheckCircle2, FlaskConical, XCircle } from "lucide-react";
import type { ReactNode } from "react";

import { TBody, TD, TH, THead } from "@/design-system";
import type { RunDetail } from "@/lib/api/types";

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

function Result({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <span
      className={
        ok ? "inline-flex items-center gap-1.5 text-success" : "inline-flex items-center gap-1.5 text-danger"
      }
    >
      <Icon className="size-4 shrink-0" aria-hidden />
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
      <p className="text-sm text-fg-muted">
        No test results yet. The baseline run appears here once setup finishes.
      </p>
    );
  }
  const newFailures = after?.failing?.filter((f) => !baseline?.failing?.includes(f)) ?? [];
  return (
    <div className="grid gap-8">
      <section aria-labelledby="repro-h" className="grid gap-3">
        <h2 id="repro-h" className="flex items-center gap-2 text-[15px] font-medium">
          <FlaskConical className="size-4" aria-hidden /> Reproduction test
        </h2>
        {run.repro_test_path ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-fg-muted">Test</dt>
            <dd className="font-mono text-xs break-all text-fg">{run.repro_test_path}</dd>
            <dt className="text-fg-muted">Before the fix</dt>
            <dd>
              {run.reproduced ? (
                <Result ok={false}>Failed, as the issue describes</Result>
              ) : (
                "Not reproduced yet"
              )}
            </dd>
            <dt className="text-fg-muted">After the fix</dt>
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
          <p className="text-sm text-fg-muted">The agent hasn't written a reproduction test.</p>
        )}
      </section>
      <section aria-labelledby="suite-h" className="grid gap-3">
        <h2 id="suite-h" className="text-[15px] font-medium">
          Full suite
        </h2>
        <div
          role="region"
          aria-label="Test suite results"
          tabIndex={0}
          className="overflow-x-auto rounded-lg border border-line bg-surface"
        >
          <table className="w-full min-w-[26rem] border-collapse text-left text-sm">
            <caption className="sr-only">Test suite results before and after the change</caption>
            <THead>
              <tr>
                <TH>Run</TH>
                <TH className="text-right">Passed</TH>
                <TH className="text-right">Failed</TH>
                <TH className="text-right">Errors</TH>
              </tr>
            </THead>
            <TBody>
              {(
                [
                  ["Before (baseline)", baseline],
                  ["After the fix", after],
                ] as const
              ).map(([label, suite]) => (
                <tr key={label}>
                  <TD className="text-fg">{label}</TD>
                  <TD className="text-right tabular">{suite?.passed ?? "Not run"}</TD>
                  <TD className="text-right tabular">{suite?.failed ?? "Not run"}</TD>
                  <TD className="text-right tabular">{suite?.errors ?? "Not run"}</TD>
                </tr>
              ))}
            </TBody>
          </table>
        </div>
        {after && (
          <p className="text-sm">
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
