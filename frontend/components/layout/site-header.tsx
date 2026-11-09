"use client";

import { Menu, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { OPEN_PALETTE } from "@/components/layout/command-palette";
import { Logo } from "@/components/layout/logo";
import { NAV } from "@/components/layout/nav-links";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** Header with the current page highlighted. Dynamic routes stream it in (see `SiteHeaderShell`). */
export function SiteHeader() {
  return <HeaderBar pathname={usePathname()} />;
}

/** Same header without the active-page state: the prerendered fallback for dynamic routes. */
export function SiteHeaderShell() {
  return <HeaderBar pathname="" />;
}

function HeaderBar({ pathname }: { pathname: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label="Open navigation">
              <Menu aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72">
            <SheetHeader>
              <SheetTitle>
                <Logo className="flex items-center gap-2" />
              </SheetTitle>
            </SheetHeader>
            <nav aria-label="Main" className="flex flex-col gap-1 px-4">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center rounded-md px-3 text-sm",
                    isActive(item.href) ? "bg-accent text-accent-foreground font-medium" : "hover:bg-muted",
                  )}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </SheetContent>
        </Sheet>
        <Link href="/" className="flex items-center gap-2 rounded-md text-[15px]">
          <Logo className="flex items-center gap-2" />
        </Link>
        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                isActive(item.href)
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <Button
            variant="outline"
            size="sm"
            className="hidden h-9 w-56 justify-start text-muted-foreground lg:flex"
            onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}
          >
            <Search aria-hidden="true" /> Search
            <Kbd className="ml-auto">⌘K</Kbd>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 lg:hidden"
            aria-label="Search"
            onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}
          >
            <Search aria-hidden="true" />
          </Button>
          <ThemeToggle />
          <UserMenu pathname={pathname} />
        </div>
      </div>
    </header>
  );
}
