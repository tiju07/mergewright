# Design system requests

Gaps found in Foundry (`~/Desktop/PlayingAround/design-system/`) while building the Mergewright static
demo. The design system was not changed; the vendored copy in `frontend/design-system/` is identical
to its source. Each item has a local fix in this project, named below, that can be removed once
Foundry covers it.

| # | Area | What is missing or wrong | Local fix |
|---|---|---|---|
| 1 | Server components | `buttonClass`, `ABOUT_ME_URL` and `themeInitScript` come from `"use client"` modules, so a Next.js server component cannot call or read them. Suggest moving plain values and helpers to a module without `"use client"`. | `frontend/components/marketing/links.tsx` (`ButtonLink`, `AboutMeButton`, `AboutMeLink`), `frontend/lib/theme-script.ts` (copy of the init script, same storage key). |
| 2 | Theme | `useTheme` keeps state per component, so two toggles on one page disagree after one is used. Suggest a shared store that follows `data-theme` and the system setting. | `frontend/lib/theme.ts` and `frontend/components/layout/theme-toggle.tsx`. |
| 3 | Contrast | Light `--success` (#0b7d55) and `--warning` (#a8590a) text on their soft backgrounds measure about 4.4:1 (axe `color-contrast`, used by `StatusPill` and toned `Badge`). | Token overrides at the top of `frontend/app/globals.css` (#08704c, #92500a). |
| 4 | Contrast | `Tabs` prints counts in `text-fg-faint`, below AA on both canvases. Counts carry information. | `[role="tab"] .text-fg-faint` set to `--fg-muted` in `frontend/app/globals.css`. |
| 5 | Largest Contentful Paint | The hero rise-in starts at `opacity: 0`; Chrome does not count a fully transparent first paint, so the headline is never the LCP element. 0.01 looks the same. | `@keyframes foundry-rise` redefined in `frontend/app/globals.css`. |
| 6 | Touch targets | `IconButton` and `ThemeToggle` are 32 px; touch screens need 44 px (WCAG 2.5.8). | `@media (pointer: coarse)` minimum sizes in `frontend/app/globals.css`. |
| 7 | AppShell | Nav items are buttons with `onNavigate`, not links, and there is no phone drawer, so a routed app cannot use it directly. | The product uses its own shell in Foundry style (`frontend/components/workspace/shell.tsx`); the walkthrough scenes use Foundry `AppShell` and `AppShell compact`. |
| 8 | Missing components | No dialog or drawer, switch, select, segmented control, toast or command palette. | Built on native elements in Foundry style: `frontend/components/workspace/dialog.tsx` (`<dialog>`, centre, left, right and bottom placements), `select.tsx`, `toast.tsx`, `command-palette.tsx`; the switch is in `frontend/components/repos-view.tsx` and the speed control in `frontend/components/runs/replay-controls.tsx`. Worth adding to Foundry. |
| 9 | Table | The `Table` wrapper scrolls horizontally but cannot take focus (axe `scrollable-region-focusable` on phones) and has no label prop. | Own focusable `role="region"` wrappers around `THead`/`TBody` in the run panels and the evals page. |
| 10 | SiteNav | No slot for a quiet secondary link such as "Sign in"; it can only go among the anchors, which hide below `md`. | "Sign in" passed as a normal nav link in `frontend/components/marketing/chrome.tsx`, and repeated in the footer. |
| 11 | Lint | `SiteNav`, `SiteFooter` and `ClosedAuthCard` use `<a href="/">` (rule `@next/next/no-html-link-for-pages`) and `useTheme` sets state in an effect (`react-hooks/set-state-in-effect`). | Both rules off for `design-system/**` only in `frontend/eslint.config.mjs`. |
| 12 | Walkthrough | `Hero` wraps its children in a 0.32 s delayed rise; under reduced motion the delay still applies, so the walkthrough is near-transparent for a moment. Harmless, but screenshot tests must wait for it. | The scene screenshot test waits for `document.getAnimations()` to finish (`frontend/tests/e2e-static/walkthrough.spec.ts`). |
