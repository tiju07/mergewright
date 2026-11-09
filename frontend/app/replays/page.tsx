import type { Metadata } from "next";

import { ReplaysView } from "@/components/runs/replays-view";

export const metadata: Metadata = {
  title: "Replays",
  description:
    "Watch recorded runs on the public demo repository, step by step: reproduce, fix, verify, open a draft PR.",
};

export default function ReplaysPage() {
  return (
    <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="max-w-prose">
        <h1 className="text-2xl font-semibold tracking-tight">Replays</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Finished runs on the public demo repository. Open one and press play to watch it step by step.
          Replays are read-only; visitors can't start runs.
        </p>
      </div>
      <ReplaysView />
    </div>
  );
}
