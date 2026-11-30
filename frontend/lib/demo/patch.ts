/**
 * Unified diff for the demo fixtures, laid out like `git diff`: an LCS line diff grouped into hunks
 * with three lines of context. Quadratic in file length, which is fine for the small fixture files.
 */
type Op = { kind: " " | "-" | "+"; text: string; a: number; b: number };

function lineOps(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) ops.push({ kind: " ", text: a[i]!, a: i++, b: j++ });
    // Deletions before insertions, as git prints them.
    else if (i < n && (j >= m || lcs[i + 1]![j]! >= lcs[i]![j + 1]!))
      ops.push({ kind: "-", text: a[i]!, a: i++, b: j });
    else ops.push({ kind: "+", text: b[j]!, a: i, b: j++ });
  }
  return ops;
}

export function unifiedDiff(path: string, before: string | null, after: string, context = 3): string {
  const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
  const b = after.replace(/\n$/, "").split("\n");
  const ops = lineOps(a, b);
  const changed = ops.map((o, k) => (o.kind !== " " ? k : -1)).filter((k) => k >= 0);
  if (changed.length === 0) return "";

  // Group changes whose context windows touch into one hunk.
  const groups: [number, number][] = [];
  for (const k of changed) {
    const last = groups.at(-1);
    if (last && k - last[1] <= context * 2) last[1] = k;
    else groups.push([k, k]);
  }
  const header =
    before === null
      ? [`diff --git a/${path} b/${path}`, "new file mode 100644", "--- /dev/null", `+++ b/${path}`]
      : [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`];
  const hunks = groups.map(([first, last]) => {
    const slice = ops.slice(Math.max(0, first - context), Math.min(ops.length, last + context + 1));
    const aLines = slice.filter((o) => o.kind !== "+").length;
    const bLines = slice.filter((o) => o.kind !== "-").length;
    const aStart = slice[0]!.a;
    const bStart = slice[0]!.b;
    const range = (start: number, count: number) => (count === 0 ? `${start},0` : `${start + 1},${count}`);
    return [
      `@@ -${range(aStart, aLines)} +${range(bStart, bLines)} @@`,
      ...slice.map((o) => `${o.kind}${o.text}`),
    ].join("\n");
  });
  return [...header, ...hunks].join("\n");
}
