import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-1 flex-col items-start justify-center gap-4 px-4 py-24">
      <p className="text-sm text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">This page doesn't exist</h1>
      <p className="text-muted-foreground">Check the address, or start from the runs list.</p>
      <div className="flex gap-2">
        <Button asChild className="h-11 sm:h-9">
          <Link href="/runs">Go to runs</Link>
        </Button>
        <Button asChild variant="outline" className="h-11 sm:h-9">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </div>
  );
}
