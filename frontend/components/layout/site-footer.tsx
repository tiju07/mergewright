import Link from "next/link";

import { PRODUCT_NAME } from "@/lib/brand";

export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL ?? "https://github.com/tiju07/patchpilot";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-screen-2xl flex-col gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>{PRODUCT_NAME} opens draft pull requests. It never merges.</p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/evals" className="hover:text-foreground">
            Evals
          </Link>
          <Link href="/replays" className="hover:text-foreground">
            Replays
          </Link>
          <a href={REPO_URL} className="hover:text-foreground">
            Source on GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
