import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import { Providers } from "./providers";
import "./globals.css";

// Self-hosted variable fonts (latin subset) from @fontsource-variable, served by next/font.
// Only Inter and Poppins, which every first paint uses, are preloaded: a preload goes ahead of the
// page's scripts, and the others load when text first needs them (fonts.test.ts). Measured on /login
// over a slow connection, first paint came sooner (1.1 s to 0.8 s) but LCP later (1.3 s to 1.7 s).
const spaceGrotesk = localFont({
  src: "../../node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2",
  weight: "300 700",
  variable: "--font-space-grotesk",
  display: "swap",
  preload: false,
});

const inter = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
  display: "swap",
  preload: false,
});

// ENMO's brand fonts (Poppins for Latin, Tajawal for Arabic), the same TTFs the renderers use
// (packages/providers/fonts), so a client's previews match its renders.
const poppins = localFont({
  src: [
    { path: "../../../../packages/providers/fonts/Poppins-Medium.ttf", weight: "500" },
    { path: "../../../../packages/providers/fonts/Poppins-SemiBold.ttf", weight: "600" },
  ],
  variable: "--font-poppins-file",
  display: "swap",
});

const tajawal = localFont({
  src: [
    { path: "../../../../packages/providers/fonts/Tajawal-Medium.ttf", weight: "500" },
    { path: "../../../../packages/providers/fonts/Tajawal-Bold.ttf", weight: "700" },
  ],
  variable: "--font-tajawal-file",
  display: "swap",
  // A fallback after Inter and Poppins, and first only in Tajawal client previews (--font-tajawal),
  // so only Arabic text and those previews download it.
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "ENMO OS", template: "%s · ENMO OS" },
  description: "ENMO's workspace for planning, making, approving and scheduling client content.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f5f5f7",
  colorScheme: "light dark",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The boot script may set data-theme before React hydrates, so that attribute can differ.
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${inter.variable} ${jetbrainsMono.variable} ${poppins.variable} ${tajawal.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-void font-sans text-paper antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
