/**
 * How the full system is designed, as one inline SVG in Foundry colours (tokens, so both themes
 * work). The public demo does not run any of this; it replays fixtures in the browser.
 */
type Box = { x: number; y: number; w: number; label: string; sub: string; accent?: boolean };

const BOXES: Box[] = [
  { x: 20, y: 40, w: 170, label: "GitHub", sub: "label, comment, review" },
  { x: 230, y: 40, w: 170, label: "API", sub: "FastAPI, signed webhooks" },
  { x: 440, y: 40, w: 170, label: "Queue", sub: "Redis + arq" },
  { x: 650, y: 40, w: 170, label: "Worker", sub: "permissions, budgets" },
  { x: 650, y: 170, w: 170, label: "Agent loop", sub: "one tool call per turn", accent: true },
  { x: 860, y: 170, w: 170, label: "Model API", sub: "prompt caching" },
  {
    x: 20,
    y: 170,
    w: 380,
    label: "Dashboard",
    sub: "live steps over SSE; runs, steps and patches in Postgres and S3",
  },
  { x: 650, y: 300, w: 170, label: "Sandbox", sub: "no secrets, no network" },
  { x: 440, y: 300, w: 170, label: "Package proxy", sub: "the only reachable host" },
  { x: 230, y: 300, w: 170, label: "Diff scanner", sub: "the last gate", accent: true },
  { x: 20, y: 300, w: 170, label: "Draft PR", sub: "or needs human review" },
];

const H = 64;
const c = (b: Box) => ({ cx: b.x + b.w / 2, cy: b.y + H / 2 });
const byLabel = (l: string) => BOXES.find((b) => b.label === l)!;

/** [from, to, label] edges, drawn as straight hairlines with an arrow. */
const EDGES: [string, string, string?][] = [
  ["GitHub", "API"],
  ["API", "Queue"],
  ["Queue", "Worker"],
  ["Worker", "Agent loop"],
  ["Agent loop", "Model API"],
  ["Agent loop", "Sandbox", "tools"],
  ["Sandbox", "Package proxy"],
  ["Sandbox", "Diff scanner", "git diff"],
  ["Diff scanner", "Draft PR"],
  ["Agent loop", "Dashboard", "steps"],
];

function edgePoints(a: Box, b: Box) {
  const A = c(a);
  const B = c(b);
  const horizontal = Math.abs(A.cy - B.cy) < 1;
  if (horizontal) {
    const dir = B.cx > A.cx ? 1 : -1;
    return { x1: A.cx + (dir * a.w) / 2, y1: A.cy, x2: B.cx - (dir * b.w) / 2, y2: B.cy };
  }
  const dir = B.cy > A.cy ? 1 : -1;
  return { x1: A.cx, y1: A.cy + (dir * H) / 2, x2: B.cx, y2: B.cy - (dir * H) / 2 };
}

export function ArchitectureDiagram() {
  return (
    <figure className="grid gap-3">
      <div
        className="overflow-x-auto rounded-lg border border-line bg-bg-subtle p-4"
        role="region"
        aria-label="Architecture diagram"
        tabIndex={0}
      >
        <svg
          viewBox="0 0 1050 390"
          className="h-auto w-full min-w-[720px]"
          role="img"
          aria-labelledby="arch-title arch-desc"
        >
          <title id="arch-title">Mergewright architecture</title>
          <desc id="arch-desc">
            A GitHub webhook reaches the API, which queues a job in Redis. A worker checks permissions and
            budgets and starts the agent loop. The loop asks the model for one tool call per turn and runs it
            in a sandbox that has no secrets and reaches only a package proxy. Steps stream to the dashboard
            and are stored in Postgres and S3. The final git diff goes through the diff scanner, which either
            allows a draft pull request or asks for human review.
          </desc>
          <defs>
            <marker
              id="arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L8,4 L0,8 z" fill="var(--fg-muted)" />
            </marker>
          </defs>
          {EDGES.map(([from, to, label]) => {
            const p = edgePoints(byLabel(from), byLabel(to));
            return (
              <g key={`${from}-${to}`}>
                <line {...p} stroke="var(--line-strong)" strokeWidth="1.25" markerEnd="url(#arrow)" />
                {label ? (
                  <text
                    x={(p.x1 + p.x2) / 2 + (p.x1 === p.x2 ? 6 : 0)}
                    y={(p.y1 + p.y2) / 2 + (p.x1 === p.x2 ? 4 : -6)}
                    textAnchor={p.x1 === p.x2 ? "start" : "middle"}
                    fontSize="11"
                    fill="var(--fg-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {BOXES.map((b) => (
            <g key={b.label}>
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={H}
                rx="8"
                fill={b.accent ? "var(--accent-soft)" : "var(--surface)"}
                stroke={b.accent ? "var(--accent)" : "var(--line-strong)"}
              />
              <text x={b.x + 14} y={b.y + 27} fontSize="14" fontWeight="500" fill="var(--fg)">
                {b.label}
              </text>
              <text x={b.x + 14} y={b.y + 46} fontSize="11.5" fill="var(--fg-muted)">
                {b.sub}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <figcaption className="text-xs text-fg-muted">
        How the full system is designed. The public demo on this site runs none of it: it replays fixtures in
        your browser.
      </figcaption>
    </figure>
  );
}
