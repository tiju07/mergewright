"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

import { Button } from "@/design-system";

/** Error state for a failed load: what failed, the server's reason, and a retry. */
export function LoadError({ what, error, onRetry }: { what: string; error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="grid justify-items-start gap-3 rounded-lg border border-line bg-surface p-6">
      <div className="flex items-center gap-2 font-medium text-fg">
        <AlertTriangle aria-hidden className="size-4 text-danger" />
        Couldn't load {what}
      </div>
      <p className="text-sm text-fg-muted">{error.message}</p>
      <Button
        variant="outline"
        size="sm"
        onClick={onRetry}
        leading={<RefreshCw className="size-4" aria-hidden />}
      >
        Retry
      </Button>
    </div>
  );
}
