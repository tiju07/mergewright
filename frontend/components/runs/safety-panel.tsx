import { AlertTriangle, ShieldCheck, ShieldX } from "lucide-react";

import type { RunDetail } from "@/lib/api/client";

export function SafetyPanel({ run }: { run: RunDetail }) {
  const findings = run.scanner_findings;
  if (findings == null) {
    return (
      <p className="text-sm text-muted-foreground">
        The safety scanner checks the final patch. It runs only when the agent submits a verified fix.
      </p>
    );
  }
  if (findings.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-ok">
        <ShieldCheck className="size-4" aria-hidden="true" /> No findings. The patch passed every safety
        check.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto" role="region" aria-label="Safety findings" tabIndex={0}>
      <table className="w-full min-w-[36rem] text-sm">
        <caption className="mb-3 text-left text-sm text-muted-foreground">
          Blocking findings stop the pull request; warnings are reported but allowed.
        </caption>
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="py-2 font-medium">
              Severity
            </th>
            <th scope="col" className="py-2 font-medium">
              Rule
            </th>
            <th scope="col" className="py-2 font-medium">
              Location
            </th>
            <th scope="col" className="py-2 font-medium">
              Detail
            </th>
          </tr>
        </thead>
        <tbody>
          {findings.map((f, i) => (
            <tr key={i} className="border-b align-top last:border-0">
              <td className="py-2 pr-3">
                {f.severity === "block" ? (
                  <span className="inline-flex items-center gap-1.5 text-bad">
                    <ShieldX className="size-4" aria-hidden="true" /> Blocks
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-warn">
                    <AlertTriangle className="size-4" aria-hidden="true" /> Warning
                  </span>
                )}
              </td>
              <td className="py-2 pr-3 font-mono text-xs">{f.rule}</td>
              <td className="break-all py-2 pr-3 font-mono text-xs">
                {f.path}
                {f.line != null && `:${f.line}`}
              </td>
              <td className="py-2">{f.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
