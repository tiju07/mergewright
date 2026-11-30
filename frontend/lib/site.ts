// Single rename point on the frontend; set PRODUCT_NAME in the root .env (passed as a build arg).
export const PRODUCT_NAME = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "Mergewright";
export const IS_STATIC = process.env.NEXT_PUBLIC_DEMO === "static";
/**
 * Canonical origin, read at build time by metadata, robots and the sitemap (server code only). The
 * static build defaults to the planned Cloudflare Pages address.
 */
export const SITE_URL =
  process.env.SITE_URL ??
  (IS_STATIC
    ? "https://mergewright.pages.dev"
    : (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:8080"));
export const TAGLINE =
  "A GitHub App that turns a labelled issue into a tested draft pull request. It reproduces the bug with a failing test in a locked-down sandbox, fixes it, and shows every step.";
