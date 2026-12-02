import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { LANGUAGE_BOOT_SCRIPT } from "@/i18n/language";
import { THEME_BOOT_SCRIPT, THEME_COLOR } from "@/lib/theme";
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

// The same letters for the interface in Arabic, drawn larger: beside Inter at the same size Tajawal
// looks a step smaller. Apart from the one above, which client previews must show at its true size.
const tajawalInterface = localFont({
  src: [
    { path: "../../../../packages/providers/fonts/Tajawal-Medium.ttf", weight: "400 500" },
    { path: "../../../../packages/providers/fonts/Tajawal-Bold.ttf", weight: "600 800" },
  ],
  variable: "--font-tajawal-interface-file",
  display: "swap",
  preload: false,
  declarations: [
    { prop: "size-adjust", value: "112%" },
    { prop: "unicode-range", value: "U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF" },
  ],
});

export const metadata: Metadata = {
  title: { default: "ENMO OS", template: "%s · ENMO OS" },
  description: "ENMO's workspace for planning, making, approving and scheduling client content.",
  robots: { index: false, follow: false },
  // Added to an iPhone's home screen it opens as an app, with the status bar over our own header.
  appleWebApp: { capable: true, title: "ENMO OS", statusBarStyle: "default" },
  // Phone numbers and dates in a brief are text, not links Safari invents.
  formatDetection: { telephone: false, date: false, address: false, email: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Edge to edge on a phone: the header and the bottom bar pad themselves clear of the notch and
  // the home indicator (--safe-top, --safe-bottom in globals.css). Zooming is never turned off.
  viewportFit: "cover",
  // Android shrinks the page for the keyboard, so a pinned composer stays above it.
  interactiveWidget: "resizes-content",
  // Light as served; lib/theme syncThemeColor follows the appearance the person chose.
  themeColor: THEME_COLOR.light,
  colorScheme: "light dark",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The boot scripts may set data-theme, lang and dir before React hydrates, so those can differ.
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${inter.variable} ${jetbrainsMono.variable} ${poppins.variable} ${tajawal.variable} ${tajawalInterface.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: LANGUAGE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-void font-sans text-paper antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
