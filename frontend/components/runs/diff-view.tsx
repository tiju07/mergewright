"use client";

import { ChevronDown, ChevronRight, FileMinus2, FilePen, FilePlus2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Diff, Hunk, parseDiff, type FileData } from "react-diff-view";

import { Button, cn } from "@/design-system";
import { useIsDesktop } from "@/lib/hooks/use-media-query";

function counts(file: FileData): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const h of file.hunks) {
    for (const c of h.changes) {
      if (c.type === "insert") add++;
      else if (c.type === "delete") del++;
    }
  }
  return { add, del };
}

const fileName = (f: FileData) => (f.type === "delete" ? f.oldPath : f.newPath);
const anchor = (f: FileData) => `file-${fileName(f).replace(/[^a-zA-Z0-9]+/g, "-")}`;

function Counts({ file }: { file: FileData }) {
  const { add, del } = counts(file);
  return (
    <span className="flex shrink-0 gap-2 text-xs tabular">
      <span className="text-success">+{add}</span>
      <span className="text-danger">-{del}</span>
    </span>
  );
}

/** Split view on desktop, unified on smaller screens; a file list to jump around; per-file collapse. */
export default function DiffView({ patch }: { patch: string }) {
  const files = useMemo(() => parseDiff(patch, { nearbySequences: "zip" }), [patch]);
  const desktop = useIsDesktop();
  const [view, setView] = useState<"split" | "unified" | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const viewType = view ?? (desktop ? "split" : "unified");
  if (files.length === 0) return <p className="text-sm text-fg-muted">The patch is empty.</p>;

  const toggle = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Changed files" className="grid gap-2 lg:sticky lg:top-16">
        <h2 className="label">
          {files.length} file{files.length === 1 ? "" : "s"} changed
        </h2>
        <ul className="grid gap-0.5 text-sm">
          {files.map((f) => {
            const Icon = f.type === "add" ? FilePlus2 : f.type === "delete" ? FileMinus2 : FilePen;
            return (
              <li key={fileName(f)}>
                <a
                  href={`#${anchor(f)}`}
                  className="flex min-h-9 items-center gap-2 rounded-md px-2 hover:bg-surface-2"
                >
                  <Icon className="size-4 shrink-0 text-fg-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg-2">{fileName(f)}</span>
                  <Counts file={f} />
                </a>
              </li>
            );
          })}
        </ul>
        <div className="hidden gap-1 lg:flex" role="group" aria-label="Diff layout">
          {(["split", "unified"] as const).map((v) => (
            <Button
              key={v}
              size="sm"
              variant={viewType === v ? "secondary" : "ghost"}
              aria-pressed={viewType === v}
              onClick={() => setView(v)}
            >
              {v === "split" ? "Split" : "Unified"}
            </Button>
          ))}
        </div>
      </nav>
      <div className="grid min-w-0 gap-4">
        {files.map((f) => {
          const name = fileName(f);
          const open = !collapsed.has(name);
          return (
            <section
              key={name}
              id={anchor(f)}
              aria-label={name}
              className="scroll-mt-20 overflow-hidden rounded-lg border border-line bg-surface"
            >
              <h3>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(name)}
                  className="flex min-h-10 w-full items-center gap-2 border-b border-line bg-bg-subtle px-3 text-left text-sm hover:bg-surface-2"
                >
                  {open ? (
                    <ChevronDown className="size-4" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">
                    {f.type === "rename" ? `${f.oldPath} to ${f.newPath}` : name}
                  </span>
                  <Counts file={f} />
                </button>
              </h3>
              {open && (
                <div className="overflow-x-auto" role="region" tabIndex={0} aria-label={`Changes in ${name}`}>
                  <Diff
                    viewType={viewType}
                    diffType={f.type}
                    hunks={f.hunks}
                    className={cn(viewType === "split" ? "min-w-[56rem]" : "min-w-[32rem]")}
                  >
                    {(hunks) => hunks.map((h) => <Hunk key={h.content} hunk={h} />)}
                  </Diff>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
