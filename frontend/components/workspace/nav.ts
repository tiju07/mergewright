import { mode } from "app-mode";
import { BarChart3, FolderGit2, ListChecks, PlayCircle, type LucideIcon } from "lucide-react";

export interface NavEntry {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV: NavEntry[] = [
  { href: mode.paths.runs, label: "Runs", icon: ListChecks },
  { href: mode.paths.replays, label: "Replays", icon: PlayCircle },
  { href: mode.paths.repos, label: "Repositories", icon: FolderGit2 },
];

export const EVALS: NavEntry = { href: mode.isDemo ? "/evals/" : "/evals", label: "Evals", icon: BarChart3 };

const strip = (p: string) => p.replace(/\/$/, "") || "/";

/** The nav entry a path belongs to; run pages belong to Runs. */
export function sectionOf(pathname: string): NavEntry {
  const path = strip(pathname);
  return (
    NAV.find((n) => strip(n.href) === path) ??
    NAV.slice(1).find((n) => path.startsWith(`${strip(n.href)}/`)) ??
    NAV[0]!
  );
}
