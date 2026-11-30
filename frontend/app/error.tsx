"use client";

import { RefreshCw } from "lucide-react";

import { Button } from "@/design-system";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main" role="alert" className="container-x grid min-h-dvh place-items-center py-16">
      <div className="grid max-w-md gap-4">
        <h1 className="text-2xl tracking-tight">Something went wrong on this page</h1>
        <p className="text-fg-2">
          The rest of the app still works. Retry, and if it keeps happening, report it with this reference:{" "}
          <span className="font-mono text-sm">{error.digest ?? "client error"}</span>
        </p>
        <div>
          <Button onClick={() => reset()} leading={<RefreshCw className="size-4" aria-hidden />}>
            Retry
          </Button>
        </div>
      </div>
    </main>
  );
}
