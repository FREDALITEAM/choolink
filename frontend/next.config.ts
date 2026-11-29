import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";

const dev = process.env.NODE_ENV !== "production";
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
// Where food photos come from when the backend stores them in R2 (R2_PUBLIC_BASE_URL there). Images skip the optimiser,
// so the browser loads them from that origin directly. Local storage serves them same-origin through /uploads.
const imagesOrigin = (() => {
  try {
    return process.env.IMAGES_ORIGIN ? new URL(process.env.IMAGES_ORIGIN).origin : "";
  } catch {
    return "";
  }
})();

/**
 * Content Security Policy. Next.js inlines its bootstrap scripts in pages that are prerendered (Cache Components), so
 * nonces are not possible and inline scripts are allowed; everything else is same-origin only. Paystack is reached by a
 * full-page redirect, which a CSP does not restrict. In development the overlay needs eval and a websocket.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${imagesOrigin ? ` ${imagesOrigin}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  ...(appUrl.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  ...(appUrl.startsWith("https://")
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  typedRoutes: true,
  // Vendor images from the local storage driver come back as /uploads/... paths; serve them from the backend, same-origin.
  async rewrites() {
    const api = (process.env.API_URL ?? "").replace(/\/+$/, "");
    return [
      // the offline fallback is a self-contained static page (see public/offline.html)
      { source: "/offline", destination: "/offline.html" },
      ...(api ? [{ source: "/uploads/:path*", destination: `${api}/uploads/:path*` }] : []),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Payment return pages: the shell is prerendered, but no cache may keep anything about a payment.
      ...["/payment/:path*", "/payments/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      })),
      // The delivery link is a bearer token in the URL: never cache the page, never index it.
      // The service worker must be checked for updates on every visit.
      { source: "/serwist/:path*", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      {
        source: "/delivery/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSerwist(nextConfig);
