"use client";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-xl flex-1 flex-col items-start justify-center gap-4 px-4 py-24"
    >
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong on this page</h1>
      <p className="text-muted-foreground">
        The rest of the app still works. Retry, and if it keeps happening, report it with this reference:
        <span className="ml-1 font-mono text-sm">{error.digest ?? "client error"}</span>
      </p>
      <Button onClick={() => retry()} className="h-11 sm:h-9">
        <RefreshCw aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}
