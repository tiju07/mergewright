"use client";

import { useSearchParams } from "next/navigation";

import { LinkButton } from "@/design-system";
import { signInUrl } from "@/lib/api/client";

const REASONS: Record<string, string> = {
  access_denied: "You cancelled the authorisation on GitHub. Nothing was shared.",
  state_mismatch: "The sign-in link expired or was opened in another browser. Start again from this browser.",
  bad_verification_code:
    "GitHub rejected the sign-in code, usually because it was already used. Start again.",
  token_exchange_failed: "GitHub didn't return an access token. Try again in a moment.",
  user_lookup_failed: "Signed in, but GitHub didn't return your profile. Try again in a moment.",
  missing_code: "GitHub sent us back without a sign-in code. Start again.",
  not_configured:
    "Sign-in isn't set up on this server yet: the GitHub App's client ID and secret are missing.",
};

/** Full-stack build only: explains why GitHub sign-in failed. */
export function SignInError() {
  const reason = useSearchParams().get("reason") ?? "";
  return (
    <div className="grid max-w-xl justify-items-start gap-4">
      <p className="text-fg-2">{REASONS[reason] ?? "GitHub returned an unexpected error. Try again."}</p>
      {reason !== "not_configured" && <LinkButton href={signInUrl("/runs")}>Sign in with GitHub</LinkButton>}
    </div>
  );
}
