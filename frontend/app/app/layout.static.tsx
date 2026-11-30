import type { ReactNode } from "react";

import { Providers } from "@/components/workspace/providers";
import { WorkspaceShell } from "@/components/workspace/shell";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata({
  title: "Explore the demo workspace",
  description:
    "A read-only Mergewright workspace on simulated data: runs, live steps, diffs, tests and safety findings.",
  path: "/app/",
});

/** The static demo's Explore workspace: open, read-only, with the demo bar. */
export default function ExploreLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Providers>
  );
}
