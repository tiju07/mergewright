"use client";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // Replaces the root layout, so it can't rely on providers, fonts or the stylesheet.
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          margin: 0,
          padding: "4rem 1rem",
          background: "#fcfcfd",
          color: "#16181d",
        }}
      >
        <main role="alert" style={{ maxWidth: "36rem", margin: "0 auto" }}>
          <h1 style={{ fontSize: "1.5rem" }}>The app failed to load</h1>
          <p style={{ color: "#5b6270" }}>
            Reload to try again. Reference: <code>{error.digest ?? "client error"}</code>
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              minHeight: 44,
              padding: "0 1rem",
              borderRadius: 8,
              border: 0,
              background: "#2e5bda",
              color: "#fff",
              fontSize: "1rem",
            }}
          >
            Retry
          </button>
        </main>
      </body>
    </html>
  );
}
