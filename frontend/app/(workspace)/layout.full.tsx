import type { ReactNode } from "react";

import { Providers } from "@/components/workspace/providers";
import { WorkspaceShell } from "@/components/workspace/shell";

/** The real product's workspace (full-stack build): GitHub sign-in, live data from the API. */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Providers>
  );
}
