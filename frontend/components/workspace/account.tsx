"use client";

import { LogIn, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { toast } from "@/components/workspace/toast";
import { Button, LinkButton, Skeleton } from "@/design-system";
import { api, signInUrl } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";

/** Account parts of the full-stack build: GitHub sign-in, the user menu and the install link. */

export function SignInPrompt({ next, what }: { next: string; what: string }) {
  return (
    <div className="grid max-w-xl justify-items-start gap-3 rounded-lg border border-line bg-surface p-6">
      <h2 className="text-lg tracking-tight">Sign in to see {what}</h2>
      <p className="text-sm text-fg-muted">
        You'll see runs and settings for repositories where the app is installed and your GitHub account has
        access. Public demo runs are on the Replays page without signing in.
      </p>
      <LinkButton href={signInUrl(next)} leading={<LogIn className="size-4" aria-hidden />}>
        Sign in with GitHub
      </LinkButton>
    </div>
  );
}

export function RequireSignIn({ what, next, children }: { what: string; next: string; children: ReactNode }) {
  const me = useMe();
  if (me.isPending)
    return (
      <div role="status" aria-label="Loading" className="grid gap-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (!me.data?.user) return <SignInPrompt next={next} what={what} />;
  return <>{children}</>;
}

export function InstallAction() {
  const me = useMe();
  if (!me.data?.install_url) return null;
  return (
    <LinkButton href={me.data.install_url} size="sm">
      Install the app on a repository
    </LinkButton>
  );
}

export function UserMenu() {
  const { data, isPending } = useMe();
  const router = useRouter();
  if (isPending) return <Skeleton className="h-9 w-full" />;
  const user = data?.user;
  if (!user)
    return (
      <LinkButton href={signInUrl("/runs")} variant="outline" size="sm" className="w-full">
        Sign in with GitHub
      </LinkButton>
    );
  const signOut = async () => {
    const { response } = await api.POST("/api/auth/logout");
    if (response.ok) {
      router.push("/");
      router.refresh();
    } else toast("Couldn't sign out. Try again.", "danger");
  };
  return (
    <div className="flex items-center gap-2 px-1">
      {user.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- avatars come from GitHub's CDN, sized by CSS
        <img src={user.avatar_url} alt="" className="size-6 rounded-full" />
      ) : null}
      <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{user.login}</span>
      <Button variant="ghost" size="sm" onClick={signOut} leading={<LogOut className="size-4" aria-hidden />}>
        Sign out
      </Button>
    </div>
  );
}
