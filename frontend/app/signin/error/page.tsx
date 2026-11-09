import type { Metadata } from "next";
import { Suspense } from "react";

import { SignInError } from "@/components/layout/sign-in-error";

export const metadata: Metadata = { title: "Sign-in problem", robots: { index: false } };

export default function SignInErrorPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-1 flex-col items-start justify-center gap-4 px-4 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">Sign-in didn't complete</h1>
      <Suspense fallback={null}>
        <SignInError />
      </Suspense>
    </div>
  );
}
