import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { AppBanners } from "@/components/shared/AppBanners";
import { PwaClient } from "@/components/shared/PwaClient";
import { ConfigProvider } from "@/lib/config/ConfigProvider";
import { getConfig } from "@/lib/config/server";
import { Providers } from "./providers";
import { WebsiteSchema } from "@/features/seo/public";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-plus-jakarta-sans",
});

const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "ChooLink";
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.NEXT_PUBLIC_APP_URL ??
  "http://localhost:3001";
const defaultDescription =
  "Discover Ghanaian meals from local kitchens. Order for pickup or delivery, pay yourself, send a Pay for Me link, or ask the community to chip in.";

function AppShell({
  config,
  children,
}: {
  config: Awaited<ReturnType<typeof getConfig>>;
  children: ReactNode;
}) {
  return (
    <ConfigProvider config={config}>
      <WebsiteSchema />
      <AppBanners />
      <Suspense fallback={null}>
        <PwaClient />
      </Suspense>
      {children}
    </ConfigProvider>
  );
}

async function ConfiguredApp({ children }: { children: ReactNode }) {
  const config = await getConfig();
  return <AppShell config={config}>{children}</AppShell>;
}

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: appName,
  title: { default: appName, template: "%s | ChooLink" },
  description: defaultDescription,
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } }
    : {}),
  openGraph: {
    type: "website",
    siteName: appName,
    title: appName,
    description: defaultDescription,
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "ChooLink — Good food, good people.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: appName,
    description: defaultDescription,
    images: ["/opengraph-image"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icons/favicon.svg", type: "image/svg+xml" },
    ],
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180" },
  },
  appleWebApp: { capable: true, title: appName, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#102D59",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GH" className={`${plusJakartaSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Providers>
          <Suspense fallback={<AppShell config={null}>{children}</AppShell>}>
            <ConfiguredApp>{children}</ConfiguredApp>
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
