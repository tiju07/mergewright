"use client";

import { mode } from "app-mode";
import { ArrowUpRight, Menu, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useState, type ReactNode } from "react";

import { OfflineBanner } from "@/components/layout/offline-banner";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { CommandPalette } from "@/components/workspace/command-palette";
import { DemoBar } from "@/components/workspace/demo-bar";
import { Dialog } from "@/components/workspace/dialog";
import { EVALS, NAV, sectionOf, type NavEntry } from "@/components/workspace/nav";
import { ShortcutHelp } from "@/components/workspace/shortcut-help";
import { ABOUT_ME_URL, IconButton, Kbd, Logo, cn } from "@/design-system";
import { useHotkeys } from "@/lib/hooks/use-hotkeys";
import { PRODUCT_NAME } from "@/lib/site";

function NavLinks({ active, onNavigate }: { active: NavEntry | null; onNavigate?: () => void }) {
  return (
    <nav aria-label="Workspace" className="grid gap-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const current = active?.href === href;
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors duration-100",
              current ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <Icon aria-hidden className="size-4 opacity-80" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveNavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return <NavLinks active={sectionOf(usePathname() ?? "")} onNavigate={onNavigate} />;
}

function SectionLabel() {
  return <>{sectionOf(usePathname() ?? "").label}</>;
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-5 px-3 py-4">
      <Link href="/" className="w-fit rounded-sm px-2" aria-label={`${PRODUCT_NAME} home`}>
        <Logo name={PRODUCT_NAME} />
      </Link>
      {/* Active state streams in on dynamic routes; the plain list is the prerendered fallback. */}
      <Suspense fallback={<NavLinks active={null} />}>
        <ActiveNavLinks onNavigate={onNavigate} />
      </Suspense>
      <div className="mt-auto grid gap-3 border-t border-line pt-3">
        <mode.Account />
        <div className="flex items-center justify-between gap-2 px-1 text-[13px]">
          <span className="flex gap-3">
            <Link href={EVALS.href} className="text-fg-muted hover:text-fg">
              Evals
            </Link>
            <a
              href={ABOUT_ME_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-fg-muted hover:text-fg"
            >
              About me
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
          </span>
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}

/** Product chrome for both builds: sidebar on desktop, a drawer on phones, the demo bar in the demo. */
export function WorkspaceShell({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  useHotkeys({ "?": () => setHelp(true) });

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Sidebar"
          className="sticky top-0 hidden h-dvh w-[232px] shrink-0 border-r border-line bg-bg-subtle lg:block"
        >
          <SidebarBody />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          {mode.isDemo ? <DemoBar /> : <OfflineBanner />}
          <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-line bg-bg px-3 sm:px-5">
            <span className="lg:hidden">
              <IconButton label="Open menu" onClick={() => setDrawer(true)} className="border-transparent">
                <Menu className="size-4" aria-hidden />
              </IconButton>
            </span>
            <Link href="/" className="rounded-sm lg:hidden" aria-label={`${PRODUCT_NAME} home`}>
              <Logo name={PRODUCT_NAME} />
            </Link>
            <span className="hidden text-[13px] font-medium text-fg lg:inline">
              <Suspense fallback={null}>
                <SectionLabel />
              </Suspense>
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={openPalette}
                className="hidden h-8 items-center gap-2 rounded-md border border-line px-2.5 text-[13px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg sm:inline-flex"
              >
                <Search aria-hidden className="size-4" />
                Search and jump
                <Kbd>Ctrl K</Kbd>
              </button>
              <IconButton
                label="Search and jump"
                onClick={openPalette}
                className="border-transparent sm:hidden"
              >
                <Search className="size-4" aria-hidden />
              </IconButton>
              <span className="lg:hidden">
                <ThemeToggle className="border-transparent" />
              </span>
            </div>
          </header>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
            {children}
          </main>
        </div>
      </div>
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        title="Menu"
        placement="left"
        hideTitle
        className="bg-bg-subtle"
      >
        <SidebarBody onNavigate={() => setDrawer(false)} />
      </Dialog>
      <CommandPalette open={palette} onOpenChange={setPalette} onHelp={() => setHelp(true)} />
      <ShortcutHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
}

/** Standard page frame inside the shell: title, one-line description, actions, then content. */
export function Page({
  title,
  description,
  actions,
  children,
  wide,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("mx-auto grid w-full gap-6 px-4 py-6 sm:px-6", wide ? "max-w-[1400px]" : "max-w-6xl")}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-medium tracking-tight text-fg">{title}</h1>
          {description ? <p className="mt-1 max-w-prose text-sm text-fg-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}
