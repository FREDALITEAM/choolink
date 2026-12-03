import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { AppBanners } from "@/components/shared/AppBanners";
import { BootShell } from "@/components/shared/BootShell";
import { NavigationProgress } from "@/components/shared/NavigationProgress";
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
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3001";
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
        <NavigationProgress />
      </Suspense>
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
  themeColor: "#F5F7FA",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GH" className={`${plusJakartaSans.variable} h-full antialiased`}>
      <head>
        <style>{`html,body{min-height:100%;margin:0;background:#F5F7FA}#cl-boot{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#F5F7FA;transition:opacity .2s ease}#cl-boot.cl-boot-ready{opacity:0;pointer-events:none}.cl-boot-inner{display:grid;justify-items:center;gap:18px;color:#102D59;font:600 16px system-ui,sans-serif}.cl-boot-mark{width:72px;height:72px;object-fit:contain}.cl-boot-spinner{width:22px;height:22px;border:2px solid #d6deea;border-top-color:#102D59;border-radius:50%;animation:cl-spin .8s linear infinite}@keyframes cl-spin{to{transform:rotate(360deg)}}.thank-you-card{animation:cl-thank-you-in .45s ease-out both}@keyframes cl-thank-you-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}@media(prefers-reduced-motion:reduce){.cl-boot-spinner,.thank-you-card{animation:none;transition:none}}`}</style>
        {[
          [
            "iphone-16-pro-max.png",
            "(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-15-pro-max.png",
            "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-15-pro.png",
            "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-14-plus.png",
            "(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-14-pro.png",
            "(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-14.png",
            "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)",
          ],
          [
            "iphone-se.png",
            "(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2)",
          ],
          [
            "ipad-pro-12-9.png",
            "(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2)",
          ],
          [
            "ipad-pro-11.png",
            "(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2)",
          ],
          [
            "ipad-10-2.png",
            "(device-width: 810px) and (device-height: 1080px) and (-webkit-device-pixel-ratio: 2)",
          ],
        ].map(([file, media]) => (
          <link key={file} rel="apple-touch-startup-image" href={`/splash/${file}`} media={media} />
        ))}
      </head>
      <body className="flex min-h-full flex-col">
        <BootShell />
        <Providers>
          <Suspense fallback={<AppShell config={null}>{children}</AppShell>}>
            <ConfiguredApp>{children}</ConfiguredApp>
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
