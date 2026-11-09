"use client";

import { WifiOff } from "lucide-react";

import { useOnline } from "@/lib/hooks/use-online";

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warn-bg px-4 py-2 text-sm text-warn"
    >
      <WifiOff className="size-4" aria-hidden="true" />
      You're offline. Live updates resume when the connection returns.
    </div>
  );
}
