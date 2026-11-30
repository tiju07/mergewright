import type { Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";

import { baseMetadata, pageMetadata } from "@/lib/metadata";
import { themeInitScript } from "@/lib/theme-script";

export const metadata = { ...baseMetadata, ...pageMetadata({ path: "/" }) };

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#08090a" },
  ],
};

/** Shared by both build modes: Foundry violet accent, the saved theme applied before first paint. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-accent="violet" suppressHydrationWarning>
      <body className="min-h-dvh">
        {/* First in <body>: runs before any content paints, so the saved theme never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {children}
      </body>
    </html>
  );
}
