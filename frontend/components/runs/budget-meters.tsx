"use client";

import { useEffect, useState } from "react";

import { Simulated } from "@/components/workspace/sim";
import { cn } from "@/design-system";
import type { RunDetail } from "@/lib/api/types";
import { formatCost, formatDuration } from "@/lib/format";
import { STATUS } from "@/lib/status";

function Meter({
  label,
  value,
  max,
  display,
  simulated,
}: {
  label: string;
  value: number;
  max: number;
  display: string;
  simulated?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const tone = pct >= 90 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-accent";
  return (
    <div className="grid min-w-0 gap-2 px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="label">{label}</span>
          {simulated ? <Simulated /> : null}
        </span>
        <span className="text-[13px] whitespace-nowrap tabular text-fg">{display}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-valuetext={display}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", tone)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** Steps, spend and time against the run's budget. */
export function BudgetMeters({ run }: { run: RunDetail }) {
  const active = STATUS[run.status].active;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  const elapsed =
    run.wall_s ?? (run.started_at ? Math.max(0, (now - new Date(run.started_at).getTime()) / 1000) : 0);
  const cost = Number(run.cost_usd);
  const maxCost = Number(run.budget.max_cost_usd);
  return (
    <section aria-label="Budget" className="hairline grid-cols-1 sm:grid-cols-3">
      <Meter
        label="Steps"
        value={run.steps}
        max={run.budget.max_steps}
        display={`${run.steps} of ${run.budget.max_steps}`}
      />
      <Meter
        label="Spend"
        value={cost}
        max={maxCost}
        display={`${formatCost(cost)} of ${formatCost(maxCost)}`}
        simulated
      />
      <Meter
        label="Time"
        value={elapsed}
        max={run.budget.max_wall_s}
        display={`${formatDuration(elapsed)} of ${formatDuration(run.budget.max_wall_s)}`}
        simulated
      />
    </section>
  );
}
