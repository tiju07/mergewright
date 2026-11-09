import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { OfflineBanner } from "@/components/layout/offline-banner";
import { Providers } from "@/components/layout/providers";
import { ShortcutHelp } from "@/components/layout/shortcut-help";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader, SiteHeaderShell } from "@/components/layout/site-header";
import { PRODUCT_NAME } from "@/lib/brand";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:8080";
const DESCRIPTION =
  "A GitHub App that turns a labelled issue into a draft pull request: it reproduces the bug with a failing test in a locked-down sandbox, fixes it, and shows its work.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${PRODUCT_NAME}: issue to tested draft PR`, template: `%s · ${PRODUCT_NAME}` },
  description: DESCRIPTION,
  applicationName: PRODUCT_NAME,
  openGraph: {
    type: "website",
    siteName: PRODUCT_NAME,
    title: PRODUCT_NAME,
    description: DESCRIPTION,
    url: "/",
  },
  twitter: { card: "summary_large_image", title: PRODUCT_NAME, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fcfcfd" },
    { media: "(prefers-color-scheme: dark)", color: "#101318" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} antialiased`}
    >
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <Providers>
          <OfflineBanner />
          <Suspense fallback={<SiteHeaderShell />}>
            <SiteHeader />
          </Suspense>
          <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
            {children}
          </main>
          <SiteFooter />
          <CommandPalette />
          <ShortcutHelp />
        </Providers>
      </body>
    </html>
  );
}
