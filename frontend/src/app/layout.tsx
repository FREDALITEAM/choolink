import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import Script from "next/script";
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

const SPLASH_DEVICES = [
  [
    "iphone-16-pro-max.png",
    "(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3)",
  ],
  [
    "iphone-14-plus.png",
    "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2)",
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
] as const;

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
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F7FA" },
    { media: "(prefers-color-scheme: dark)", color: "#0B111B" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-GH"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} h-full antialiased`}
    >
      <head>
        <Script id="cl-boot-watchdog" strategy="beforeInteractive">
          {`(() => {
            const showMessage = (message) => {
              const boot = document.getElementById("cl-boot");
              const text = document.getElementById("cl-boot-message");
              if (!boot || !text || boot.classList.contains("cl-boot-ready")) return;
              boot.classList.add("cl-boot-delayed");
              text.textContent = message;
            };
            window.setTimeout(() => {
              showMessage(navigator.onLine
                ? "ChooLink is taking longer than usual to open. Your connection may be slow. Please try again."
                : "You appear to be offline. Check your connection, then try again.");
            }, 12000);
            window.addEventListener("offline", () => {
              showMessage("You appear to be offline. Check your connection, then try again.");
            });
            window.addEventListener("online", () => {
              const boot = document.getElementById("cl-boot");
              if (boot?.classList.contains("cl-boot-delayed")) {
                showMessage("Connection restored. Tap below to try opening ChooLink again.");
              }
            });
            document.addEventListener("click", (event) => {
              if (event.target instanceof Element && event.target.closest("#cl-boot-retry")) {
                event.preventDefault();
                window.location.reload();
              }
            });
          })();`}
        </Script>
        <Script id="cl-theme-init" strategy="beforeInteractive">
          {`(() => {
            let preference = "system";
            try {
              const stored = localStorage.getItem("choolink.theme");
              if (stored === "system" || stored === "light" || stored === "dark") preference = stored;
            } catch {}
            const dark = preference === "dark" ||
              (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
            const root = document.documentElement;
            root.dataset.themePreference = preference;
            root.dataset.theme = dark ? "dark" : "light";
            root.style.colorScheme = dark ? "dark" : "light";
            const color = dark ? "#0B111B" : "#F5F7FA";
            document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
              meta.content = color;
            });
          })();`}
        </Script>
        <style>{`
          html,body{min-height:100%;margin:0;background:var(--color-canvas,#F5F7FA)}
          #cl-boot{position:fixed;inset:0;z-index:9999;box-sizing:border-box;display:grid;place-items:center;overflow:hidden;padding:max(24px,env(safe-area-inset-top)) 24px max(24px,env(safe-area-inset-bottom));background:radial-gradient(ellipse at 50% 40%,#fff 0%,#f7f9fd 48%,#eaf0f8 100%);transition:opacity .25s ease}
          #cl-boot.cl-boot-ready{opacity:0;pointer-events:none}
          .cl-boot-inner{position:relative;z-index:1;display:grid;justify-items:center;gap:22px;box-sizing:border-box;width:min(100%,360px);padding:36px 28px 30px;border:1px solid rgba(255,255,255,.9);border-radius:32px;background:rgba(255,255,255,.78);box-shadow:0 24px 80px rgba(16,45,89,.1),inset 0 1px 0 #fff;color:#102D59;font:500 15px/1.5 system-ui,sans-serif;text-align:center;backdrop-filter:blur(16px)}
          .cl-boot-mark-wrap{display:grid;place-items:center;width:96px;height:96px;border:1px solid rgba(16,45,89,.06);border-radius:29px;background:linear-gradient(145deg,#fff,#edf3fb);box-shadow:0 12px 30px rgba(16,45,89,.1)}
          .cl-boot-mark{width:64px;height:64px;object-fit:contain}
          .cl-boot-copy{display:grid;gap:4px}
          .cl-boot-title{margin:0;font:800 21px/1.25 system-ui,sans-serif;letter-spacing:-.04em}
          .cl-boot-tagline{margin:0;color:#66758c;font:500 14px/1.45 system-ui,sans-serif}
          .cl-boot-loading{display:flex;align-items:center;gap:10px;color:#60718b;font:600 13px/1 system-ui,sans-serif}
          .cl-boot-spinner{box-sizing:border-box;width:18px;height:18px;border:2px solid #d6deea;border-top-color:#102D59;border-radius:50%;animation:cl-spin .8s linear infinite}
          .cl-boot-glow{position:absolute;width:270px;height:270px;border-radius:50%;filter:blur(2px);pointer-events:none}
          .cl-boot-glow-one{top:-150px;right:-110px;background:radial-gradient(circle,rgba(244,187,78,.2),transparent 70%)}
          .cl-boot-glow-two{bottom:-170px;left:-120px;background:radial-gradient(circle,rgba(69,126,194,.15),transparent 70%)}
          .cl-boot-connection{display:none;justify-items:center;gap:12px;width:100%;padding-top:2px}
          .cl-boot-connection-icon{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#fff3d8;color:#8a5b08;font:800 15px/1 system-ui,sans-serif}
          .cl-boot-connection p{margin:0;color:#53647c;font:500 13px/1.55 system-ui,sans-serif}
          .cl-boot-connection button{min-height:48px;width:100%;border:0;border-radius:14px;background:#102D59;color:#fff;font:700 14px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
          #cl-boot.cl-boot-delayed .cl-boot-loading{display:none}
          #cl-boot.cl-boot-delayed .cl-boot-connection{display:grid}
          @keyframes cl-spin{to{transform:rotate(360deg)}}
          .thank-you-card{animation:cl-thank-you-in .45s ease-out both}
          @keyframes cl-thank-you-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
          html[data-theme="dark"] #cl-boot{background:radial-gradient(ellipse at 50% 40%,#162133 0%,#0d1522 55%,#0b111b 100%)}
          html[data-theme="dark"] .cl-boot-inner{border-color:rgba(255,255,255,.08);background:rgba(19,28,43,.86);box-shadow:0 24px 80px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06);color:#edf2f8}
          html[data-theme="dark"] .cl-boot-mark-wrap{border-color:rgba(255,255,255,.08);background:linear-gradient(145deg,#1f2d42,#131d2d);box-shadow:0 12px 30px rgba(0,0,0,.35)}
          html[data-theme="dark"] .cl-boot-tagline,html[data-theme="dark"] .cl-boot-loading{color:#9aa8be}
          html[data-theme="dark"] .cl-boot-spinner{border-color:#2b3b54;border-top-color:#e4b842}
          html[data-theme="dark"] .cl-boot-connection p{color:#b8c7dc}
          html[data-theme="dark"] .cl-boot-connection-icon{background:#332914;color:#ffd46b}
          html[data-theme="dark"] .cl-boot-connection button{background:#e4b842;color:#0c1b33}
          @media(max-height:520px){.cl-boot-inner{gap:14px;padding:24px}.cl-boot-mark-wrap{width:72px;height:72px;border-radius:23px}.cl-boot-mark{width:50px;height:50px}}
          @media(prefers-reduced-motion:reduce){.cl-boot-spinner,.thank-you-card{animation:none}#cl-boot{transition:none}}
        `}</style>
        {SPLASH_DEVICES.map(([file, media]) => (
          <link
            key={`light-${file}-${media}`}
            rel="apple-touch-startup-image"
            href={`/splash/${file}`}
            media={`(prefers-color-scheme: light) and ${media}`}
          />
        ))}
        {SPLASH_DEVICES.map(([file, media]) => (
          <link
            key={`dark-${file}-${media}`}
            rel="apple-touch-startup-image"
            href={`/splash/dark/${file}`}
            media={`(prefers-color-scheme: dark) and ${media}`}
          />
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
