import type { ReactNode } from "react";

import { DemoAccount } from "@/components/workspace/demo-account";
import { createDemoApi } from "@/lib/demo/api";

import type { Mode } from "./types";

/** The static demo: fixtures instead of the backend, no accounts, no sign-in. */

function Open({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export const mode: Mode = {
  isDemo: true,
  data: createDemoApi(),
  paths: {
    runs: "/app/",
    run: (id) => `/app/runs/${id}/`,
    replays: "/app/replays/",
    repos: "/app/repos/",
    signIn: "/login/",
  },
  RequireSignIn: Open,
  Account: DemoAccount,
  InstallAction: () => null,
};
