"use client";

import "./globals.css";

/** Last-resort boundary: replaces the root layout, so it brings its own <html>. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" data-accent="violet">
      <body className="grid min-h-dvh place-items-center px-6">
        <main id="main" className="max-w-md text-center">
          <h1 className="text-2xl tracking-tight">The app hit an unexpected error</h1>
          <p className="mt-3 text-fg-muted">
            Reload to try again. If it keeps happening, the reference below helps find it.
          </p>
          {error.digest && <p className="mt-2 font-mono text-xs text-fg-muted">Reference {error.digest}</p>}
          <button
            type="button"
            onClick={reset}
            className="mt-6 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
