"use client";

import { ChevronDown, ChevronRight, FileMinus2, FilePen, FilePlus2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Diff, Hunk, parseDiff, type FileData } from "react-diff-view";

import { Button } from "@/components/ui/button";
import { useIsDesktop } from "@/lib/hooks/use-media-query";
import { cn } from "@/lib/utils";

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

/** Split view on desktop, unified on smaller screens; a file list to jump around; per-file collapse. */
export default function DiffView({ patch }: { patch: string }) {
  const files = useMemo(() => parseDiff(patch, { nearbySequences: "zip" }), [patch]);
  const desktop = useIsDesktop();
  const [view, setView] = useState<"split" | "unified" | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const viewType = view ?? (desktop ? "split" : "unified");
  if (files.length === 0) return <p className="text-sm text-muted-foreground">The patch is empty.</p>;

  const toggle = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <nav aria-label="Changed files" className="lg:sticky lg:top-20 lg:w-64 lg:shrink-0">
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">
          {files.length} file{files.length === 1 ? "" : "s"} changed
        </h2>
        <ul className="flex flex-col gap-0.5 text-sm">
          {files.map((f) => {
            const { add, del } = counts(f);
            const Icon = f.type === "add" ? FilePlus2 : f.type === "delete" ? FileMinus2 : FilePen;
            return (
              <li key={fileName(f)}>
                <a
                  href={`#${anchor(f)}`}
                  className="flex min-h-11 items-center gap-2 rounded-md px-2 hover:bg-muted lg:min-h-9"
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{fileName(f)}</span>
                  <span className="text-xs tabular-nums text-ok">+{add}</span>
                  <span className="text-xs tabular-nums text-bad">−{del}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 hidden gap-1 lg:flex" role="group" aria-label="Diff layout">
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
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {files.map((f) => {
          const name = fileName(f);
          const open = !collapsed.has(name);
          const { add, del } = counts(f);
          return (
            <section
              key={name}
              id={anchor(f)}
              aria-label={name}
              className="scroll-mt-20 overflow-hidden rounded-md border"
            >
              <h3>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(name)}
                  className="flex min-h-11 w-full items-center gap-2 bg-muted/60 px-3 text-left text-sm hover:bg-muted"
                >
                  {open ? (
                    <ChevronDown className="size-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-4" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">
                    {f.type === "rename" ? `${f.oldPath} → ${f.newPath}` : name}
                  </span>
                  <span className="text-xs tabular-nums text-ok">+{add}</span>
                  <span className="text-xs tabular-nums text-bad">−{del}</span>
                </button>
              </h3>
              {open && (
                <div className="overflow-x-auto" tabIndex={0} aria-label={`Changes in ${name}`}>
                  <Diff
                    viewType={viewType}
                    diffType={f.type}
                    hunks={f.hunks}
                    className={cn(viewType === "split" && "min-w-[56rem]", "min-w-[32rem]")}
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
