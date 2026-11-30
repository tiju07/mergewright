"use client";

import { WifiOff } from "lucide-react";

import { useOnline } from "@/lib/hooks/use-online";

/** Full-stack build: live updates pause while the browser is offline. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm text-warning"
    >
      <WifiOff className="size-4" aria-hidden />
      You're offline. Live updates resume when the connection returns.
    </div>
  );
}
