"use client";

import { useQuery } from "@tanstack/react-query";
import { BarChart3, FolderGit2, Keyboard, ListChecks, Monitor, Moon, PlayCircle, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { api, unwrap } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";

export const OPEN_PALETTE = "patchpilot:open-palette";
export const OPEN_SHORTCUTS = "patchpilot:open-shortcuts";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { setTheme } = useTheme();
  const { data: me } = useMe();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE, onOpen);
    };
  }, []);

  const search = query.trim();
  const runs = useQuery({
    queryKey: ["palette-runs", search],
    queryFn: () => unwrap(api.GET("/api/runs", { params: { query: { q: search, limit: 8 } } })),
    enabled: open && search.length > 0 && Boolean(me?.user),
    staleTime: 10_000,
  });

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      description="Jump to a run, a page or a setting"
    >
      <CommandInput
        placeholder="Search runs by issue number or title, or type a page"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        {runs.data && runs.data.items.length > 0 && (
          <CommandGroup heading="Runs">
            {runs.data.items.map((r) => (
              <CommandItem
                key={r.id}
                value={`run ${r.issue_number} ${r.issue_title} ${r.id}`}
                onSelect={() => go(`/runs/${r.id}`)}
              >
                <ListChecks aria-hidden="true" />
                <span className="truncate">
                  #{r.issue_number} {r.issue_title}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">{r.repo_full_name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          <CommandItem onSelect={() => go("/runs")}>
            <ListChecks aria-hidden="true" /> Runs
          </CommandItem>
          <CommandItem onSelect={() => go("/repos")}>
            <FolderGit2 aria-hidden="true" /> Repositories
          </CommandItem>
          <CommandItem onSelect={() => go("/replays")}>
            <PlayCircle aria-hidden="true" /> Replays
          </CommandItem>
          <CommandItem onSelect={() => go("/evals")}>
            <BarChart3 aria-hidden="true" /> Evals
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Theme">
          <CommandItem
            onSelect={() => {
              setTheme("light");
              setOpen(false);
            }}
          >
            <Sun aria-hidden="true" /> Light theme
          </CommandItem>
          <CommandItem
            onSelect={() => {
              setTheme("dark");
              setOpen(false);
            }}
          >
            <Moon aria-hidden="true" /> Dark theme
          </CommandItem>
          <CommandItem
            onSelect={() => {
              setTheme("system");
              setOpen(false);
            }}
          >
            <Monitor aria-hidden="true" /> Match system
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Help">
          <CommandItem
            onSelect={() => {
              setOpen(false);
              window.dispatchEvent(new Event(OPEN_SHORTCUTS));
            }}
          >
            <Keyboard aria-hidden="true" /> Keyboard shortcuts
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
