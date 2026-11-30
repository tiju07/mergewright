"use client";

import { useQuery } from "@tanstack/react-query";
import { mode } from "app-mode";
import { Keyboard, ListChecks, Moon, Sun, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { Dialog } from "@/components/workspace/dialog";
import { EVALS, NAV } from "@/components/workspace/nav";
import { cn } from "@/design-system";
import { setTheme } from "@/lib/theme";

type Item = { id: string; label: string; hint?: string; icon: LucideIcon; run: () => void };

/** Ctrl or Cmd + K: search runs by title or issue number, jump to a page, switch theme. */
export function CommandPalette({
  open,
  onOpenChange,
  onHelp,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onHelp: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const search = useDeferredValue(query.trim());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const runs = useQuery({
    queryKey: ["palette-runs", search],
    queryFn: () => mode.data.listRuns({ q: search, limit: 6 }),
    enabled: open && search.length > 0,
    staleTime: 10_000,
  });

  const close = () => {
    onOpenChange(false);
    setQuery("");
    setCursor(0);
  };
  const go = (href: string) => {
    close();
    router.push(href);
  };

  const items = useMemo<Item[]>(() => {
    const q = search.toLowerCase();
    const pages: Item[] = [...NAV, EVALS].map((n) => ({
      id: n.href,
      label: n.label,
      hint: "Page",
      icon: n.icon,
      run: () => go(n.href),
    }));
    const actions: Item[] = [
      {
        id: "light",
        label: "Light theme",
        hint: "Theme",
        icon: Sun,
        run: () => (setTheme("light"), close()),
      },
      { id: "dark", label: "Dark theme", hint: "Theme", icon: Moon, run: () => (setTheme("dark"), close()) },
      {
        id: "keys",
        label: "Keyboard shortcuts",
        hint: "Help",
        icon: Keyboard,
        run: () => (close(), onHelp()),
      },
    ];
    const found: Item[] = (runs.data?.items ?? []).map((r) => ({
      id: r.id,
      label: `#${r.issue_number} ${r.issue_title}`,
      hint: r.repo_full_name ?? undefined,
      icon: ListChecks,
      run: () => go(mode.paths.run(r.id)),
    }));
    return [...found, ...[...pages, ...actions].filter((i) => !q || i.label.toLowerCase().includes(q))];
    // go and close only close over stable setters and the router
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, runs.data, onHelp]);

  const active = Math.min(cursor, Math.max(0, items.length - 1));

  return (
    <Dialog open={open} onClose={close} title="Command palette" hideTitle className="self-start sm:mt-[12vh]">
      <div className="border-b border-line px-4 py-3">
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
          aria-label="Search runs or type a page"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(items.length - 1, c + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              items[active]?.run();
            }
          }}
          placeholder="Search runs by title or #number, or type a page"
          className="h-9 w-full bg-transparent text-sm text-fg outline-none placeholder:text-fg-faint"
        />
      </div>
      <ul id="palette-list" role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-2">
        {items.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-fg-muted">
            {runs.isFetching ? "Searching" : "No matches."}
          </li>
        ) : (
          items.map((it, i) => (
            <li
              key={it.id}
              id={`palette-${it.id}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setCursor(i)}
              onClick={it.run}
              className={cn(
                "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-3 py-1.5 text-sm",
                i === active ? "bg-surface-3 text-fg" : "text-fg-2",
              )}
            >
              <it.icon aria-hidden className="size-4 shrink-0 text-fg-muted" />
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.hint ? <span className="shrink-0 text-xs text-fg-muted">{it.hint}</span> : null}
            </li>
          ))
        )}
      </ul>
    </Dialog>
  );
}
