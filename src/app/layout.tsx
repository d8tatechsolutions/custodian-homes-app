import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "@/app/globals.css";
import { DeviceSavesSync } from "@/components/favourites/DeviceSavesSync";
import { LanguageSync } from "@/components/i18n/T";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { ThemeProvider } from "@/components/ThemeProvider";
import { THEME_BOOT_SCRIPT, THEME_COLORS } from "@/components/theme-colors";
import { AuthProvider } from "@/hooks/use-auth";
import { BRAND, BRAND_TITLE, BRAND_TITLE_TEMPLATE, getAppUrl } from "@/lib/brand";

// Served from this site (no request to Google at page load), preloaded, and
// sized to avoid text jumping when the font arrives.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["opsz"],
});

const DESCRIPTION =
  "Find homes, manage properties, and connect tenants, caretakers, and owners on one platform.";

const appOrigin = getAppUrl();

export const metadata: Metadata = {
  // Without this every canonical/OG URL resolves against localhost in
  // production. Accept a host-only value in case the env var omits the scheme.
  metadataBase: new URL(/^https?:\/\//.test(appOrigin) ? appOrigin : `https://${appOrigin}`),
  title: {
    default: BRAND_TITLE,
    template: BRAND_TITLE_TEMPLATE,
  },
  description: DESCRIPTION,
  applicationName: BRAND.name,
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  // Home-screen app on iPhone/iPad. The manifest itself is linked only on
  // phones and tablets (see PwaRegister), so desktops never offer to install.
  appleWebApp: {
    capable: true,
    title: BRAND.shortName,
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  keywords: ["rentals", "property", "tenant management", "Kenya", "housing"],
  authors: [{ name: BRAND.name }],
  creator: BRAND.name,
  publisher: BRAND.name,
  openGraph: {
    type: "website",
    locale: "en_KE",
    url: BRAND.url,
    siteName: BRAND.name,
    title: BRAND_TITLE,
    description: DESCRIPTION,
    images: [
      {
        url: "/images/hero-building.jpg",
        width: 1600,
        height: 1200,
        alt: BRAND.name,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_TITLE,
    description: DESCRIPTION,
    creator: "@custodianhomes",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

// viewport-fit=cover lets the app use the full screen on phones with a notch,
// Dynamic Island or gesture bar; the safe-area padding keeps content clear.
// The status bar takes the page background (updated live by ThemeProvider).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        {/* Older iPhones open the home-screen app full screen only with this tag. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/* Applies the saved light/dark theme before first paint (no flash). */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, trusted script */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <ThemeProvider>
          <AuthProvider>
            <DeviceSavesSync />
            <LanguageSync />
            {children}
          </AuthProvider>
        </ThemeProvider>
        <Toaster position="top-right" richColors />
        <PwaRegister />
      </body>
    </html>
  );
}
