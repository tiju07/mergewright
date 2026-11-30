import { mode } from "app-mode";

import { SkipLink } from "@/components/layout/skip-link";
import { SiteFooter, SiteNav, type SiteLink } from "@/design-system";
import { PRODUCT_NAME } from "@/lib/site";

/** Navigation and footer for the marketing pages. About me comes from the design system. */
const NAV: SiteLink[] = [
  { label: "Demo", href: "/#demo" },
  { label: "How it works", href: "/#how" },
  { label: "Features", href: "/#features" },
  { label: "FAQ", href: "/#faq" },
  { label: "Sign in", href: mode.paths.signIn },
];

const FOOTER: SiteLink[] = [
  { label: "Explore the app", href: mode.paths.runs },
  { label: "Replays", href: mode.paths.replays },
  { label: "Evals", href: mode.isDemo ? "/evals/" : "/evals" },
  { label: "Sign in", href: mode.paths.signIn },
];

export function MarketingNav() {
  return (
    <>
      <SkipLink />
      <SiteNav name={PRODUCT_NAME} links={NAV} cta={{ label: "Watch the demo", href: "/#demo" }} />
    </>
  );
}

export function MarketingFooter() {
  return (
    <SiteFooter
      name={PRODUCT_NAME}
      tagline="A GitHub App that reproduces a bug with a failing test, fixes it in a sandbox and opens a draft pull request for a person to review."
      links={FOOTER}
    />
  );
}
