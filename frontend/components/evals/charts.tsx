"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { VariantResult } from "@/lib/evals";

/** Charts are a visual summary of the tables next to them, which carry the same numbers. */
export function ResolveRateChart({ variants }: { variants: VariantResult[] }) {
  const data = variants.map((v) => ({ name: v.label, rate: Math.round(v.resolve_rate * 1000) / 10 }));
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 44)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24 }}>
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis type="number" domain={[0, 100]} unit="%" stroke="var(--muted-foreground)" fontSize={12} />
        <YAxis type="category" dataKey="name" width={150} stroke="var(--muted-foreground)" fontSize={12} />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)" }}
        />
        <Bar dataKey="rate" name="Resolved %" fill="var(--chart-1)" radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function StepsHistogram({ variant }: { variant: VariantResult }) {
  const buckets = new Map<string, number>();
  for (const s of variant.steps) {
    const lo = Math.floor(s / 10) * 10;
    const key = `${lo}–${lo + 9}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  const data = [...buckets.entries()]
    .sort((a, b) => Number(a[0].split("–")[0]) - Number(b[0].split("–")[0]))
    .map(([range, count]) => ({ range, count }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ right: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="range" stroke="var(--muted-foreground)" fontSize={12} />
        <YAxis allowDecimals={false} stroke="var(--muted-foreground)" fontSize={12} width={32} />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)" }}
        />
        <Bar dataKey="count" name="Tasks" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
