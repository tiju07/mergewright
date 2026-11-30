import { Skeleton } from "@/design-system";

export function RunDetailSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading run"
      className="mx-auto grid w-full max-w-[1400px] gap-5 px-4 py-6 sm:px-6"
    >
      <Skeleton className="h-4 w-16" />
      <Skeleton className="h-7 w-full max-w-2xl" />
      <Skeleton className="h-5 w-full max-w-md" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
      <Skeleton className="h-9 w-80 max-w-full" />
      <div className="grid gap-3">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-7 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function RunListSkeleton({ rows = 6, label = "Loading runs" }: { rows?: number; label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="grid divide-y divide-line rounded-lg border border-line bg-surface"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-5 w-24 rounded-full" />
          <Skeleton className="hidden h-4 w-12 sm:block" />
          <Skeleton className="hidden h-4 w-16 sm:block" />
        </div>
      ))}
    </div>
  );
}
