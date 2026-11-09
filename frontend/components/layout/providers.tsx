"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useState, type ReactNode } from "react";

import { Toaster } from "@/components/ui/sonner";
import { ApiError, signInUrl } from "@/lib/api/client";

const PROTECTED = ["/runs", "/repos"];

function onAuthError(error: unknown) {
  // Session expired while on a signed-in page: go back through sign-in and return here.
  if (!(error instanceof ApiError) || error.status !== 401) return;
  const path = window.location.pathname;
  if (PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) {
    window.location.assign(signInUrl(path + window.location.search));
  }
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError: onAuthError }),
        mutationCache: new MutationCache({ onError: onAuthError }),
        defaultOptions: {
          queries: {
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>
        {children}
        <Toaster position="bottom-right" />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
