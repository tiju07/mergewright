import type { Metadata } from "next";

import { RunsView } from "@/components/runs/runs-view";

export const metadata: Metadata = { title: "Runs", robots: { index: false } };

export default function RunsPage() {
  return (
    <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Runs</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every attempt on repositories you can access, newest first.
        </p>
      </div>
      <RunsView />
    </div>
  );
}
