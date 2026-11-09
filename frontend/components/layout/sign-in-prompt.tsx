import { LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { signInUrl } from "@/lib/api/client";

export function SignInPrompt({ next, what }: { next: string; what: string }) {
  return (
    <div className="flex max-w-xl flex-col items-start gap-3 rounded-md border p-6">
      <h2 className="text-lg font-semibold">Sign in to see {what}</h2>
      <p className="text-sm text-muted-foreground">
        You'll see runs and settings for repositories where the app is installed and your GitHub account has
        access. Public demo runs are on the Replays page without signing in.
      </p>
      <Button asChild className="h-11 sm:h-9">
        <a href={signInUrl(next)}>
          <LogIn aria-hidden="true" /> Sign in with GitHub
        </a>
      </Button>
    </div>
  );
}
