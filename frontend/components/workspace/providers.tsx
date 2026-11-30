"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mode } from "app-mode";
import { useState, type ReactNode } from "react";

import { Toaster } from "@/components/workspace/toast";
import { ApiError } from "@/lib/api/types";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError: (e) => mode.onError?.(e) }),
        mutationCache: new MutationCache({ onError: (e) => mode.onError?.(e) }),
        defaultOptions: {
          queries: {
            // Client errors won't fix themselves; transient ones get two more tries.
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
