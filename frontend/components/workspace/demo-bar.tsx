import { Info } from "lucide-react";
import Link from "next/link";

/** Shown on every Explore screen of the static demo. */
export function DemoBar() {
  return (
    <div
      role="note"
      className="flex min-h-9 shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-3 py-1.5 text-[13px] text-fg-2 sm:px-5"
    >
      <Info aria-hidden className="size-4 shrink-0 text-accent-ink" />
      <p className="min-w-0 flex-1">
        <span className="font-medium text-fg">Demo workspace, simulated data.</span>{" "}
        <span className="hidden sm:inline">
          Runs replay recorded agent steps on fictional repositories. Nothing you do is saved.
        </span>
      </p>
      <Link href="/" className="shrink-0 font-medium text-accent-ink underline-offset-4 hover:underline">
        Back to the tour
      </Link>
    </div>
  );
}
