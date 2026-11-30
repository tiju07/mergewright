import { Suspense } from "react";

import { SignInError } from "@/components/workspace/sign-in-error";
import { Page } from "@/components/workspace/shell";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata({ title: "Sign-in problem", path: "/signin/error", index: false });

export default function SignInErrorPage() {
  return (
    <Page title="Sign-in didn't complete">
      <Suspense fallback={null}>
        <SignInError />
      </Suspense>
    </Page>
  );
}
