import { Lock } from "lucide-react";
import Link from "next/link";

/** Sidebar footer in the static demo: there are no accounts, and it says so. */
export function DemoAccount() {
  return (
    <div className="flex items-start gap-2 rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-fg-muted">
      <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <p>
        Read-only demo. Sign-in is closed.{" "}
        <Link href="/login/" className="text-fg-2 underline underline-offset-2 hover:text-fg">
          Why
        </Link>
      </p>
    </div>
  );
}
