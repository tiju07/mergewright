import { AlertTriangle, ShieldCheck, ShieldX } from "lucide-react";

import { TBody, TD, TH, THead } from "@/design-system";
import type { RunDetail } from "@/lib/api/types";

/** The diff scanner's verdict on the final patch: blocking findings stop the pull request. */
export function SafetyPanel({ run }: { run: RunDetail }) {
  const findings = run.scanner_findings;
  if (findings == null) {
    return (
      <p className="text-sm text-fg-muted">
        The safety scanner checks the final patch. It runs only when the agent submits a verified fix.
      </p>
    );
  }
  if (findings.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-success">
        <ShieldCheck className="size-4" aria-hidden /> No findings. The patch passed every safety check.
      </p>
    );
  }
  const blocks = findings.filter((f) => f.severity === "block").length;
  return (
    <div className="grid gap-3">
      <p className="text-sm text-fg-2">
        {blocks > 0
          ? "Blocking findings stop the pull request: no branch is pushed and the issue gets a comment asking a person to review the patch here."
          : "Warnings are reported in the pull request but do not stop it."}
      </p>
      <div
        role="region"
        aria-label="Safety findings"
        tabIndex={0}
        className="overflow-x-auto rounded-lg border border-line bg-surface"
      >
        <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
          <caption className="sr-only">Safety scanner findings</caption>
          <THead>
            <tr>
              <TH>Severity</TH>
              <TH>Rule</TH>
              <TH>Location</TH>
              <TH>Detail</TH>
            </tr>
          </THead>
          <TBody>
            {findings.map((f, i) => (
              <tr key={i} className="align-top">
                <TD>
                  {f.severity === "block" ? (
                    <span className="inline-flex items-center gap-1.5 text-danger">
                      <ShieldX className="size-4" aria-hidden /> Blocks
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-warning">
                      <AlertTriangle className="size-4" aria-hidden /> Warning
                    </span>
                  )}
                </TD>
                <TD mono className="text-fg">
                  {f.rule}
                </TD>
                <TD mono className="break-all">
                  {f.path}
                  {f.line != null && `:${f.line}`}
                </TD>
                <TD>{f.message}</TD>
              </tr>
            ))}
          </TBody>
        </table>
      </div>
    </div>
  );
}
