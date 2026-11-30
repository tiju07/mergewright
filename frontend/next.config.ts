import type { NextConfig } from "next";

/**
 * Two build modes share one codebase:
 * - full (default, `pnpm build`): the standalone server the Docker image runs behind Caddy, talking
 *   to the FastAPI backend. Routes: `*.full.tsx` plus the shared pages.
 * - static (`NEXT_PUBLIC_DEMO=static`, `pnpm build:static`): a plain static export to out/ for
 *   Cloudflare Pages. No server code and no API calls; the workspace runs on typed fixtures.
 *   Routes: `*.static.tsx` plus the shared pages.
 *
 * `import { mode } from "app-mode"` is the single seam between the two: it resolves to
 * lib/mode/full.tsx or lib/mode/static.tsx, so the other mode's code (the HTTP client and sign-in,
 * or the demo data) never reaches the bundle.
 */
const isStatic = process.env.NEXT_PUBLIC_DEMO === "static";
const isDev = process.env.NODE_ENV === "development";
// Only ask browsers to upgrade subresources when the site itself is served over HTTPS: Safari
// applies the upgrade even on http://localhost, which breaks every stylesheet and script there.
const isHttps = (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://");

// Pages are statically prerendered, so nonces aren't available: Next's inline bootstrap scripts need
// 'unsafe-inline'. Mitigation: React escapes all output, tool/model text is never rendered as HTML,
// and connect/frame/object/base are locked down. See SECURITY.md. The static build's CSP lives in
// public/_headers.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://avatars.githubusercontent.com",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://github.com",
  "frame-ancestors 'none'",
  ...(isHttps ? ["upgrade-insecure-requests"] : []),
].join("; ");

const fullMode: NextConfig = {
  output: "standalone",
  pageExtensions: ["tsx", "ts", "full.tsx", "full.ts"],
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

// Security headers for the static site live in public/_headers (Cloudflare Pages reads it).
const staticMode: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  pageExtensions: ["tsx", "ts", "static.tsx", "static.ts"],
};

const nextConfig: NextConfig = {
  ...(isStatic ? staticMode : fullMode),
  poweredByHeader: false,
  reactStrictMode: true,
  turbopack: {
    resolveAlias: {
      "app-mode": isStatic ? "./lib/mode/static.tsx" : "./lib/mode/full.tsx",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
