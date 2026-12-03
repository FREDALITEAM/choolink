import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";

const dev = process.env.NODE_ENV !== "production";
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
// Public R2/custom image host. Images skip optimization and load from this origin in the browser.
const imageUrl = process.env.NEXT_PUBLIC_IMAGE_ORIGIN
  ? new URL(process.env.NEXT_PUBLIC_IMAGE_ORIGIN)
  : null;
if (
  imageUrl &&
  (!["https:", "http:"].includes(imageUrl.protocol) ||
    imageUrl.username !== "" ||
    imageUrl.password !== "" ||
    imageUrl.pathname !== "/" ||
    imageUrl.search !== "" ||
    imageUrl.hash !== "")
) {
  throw new Error("NEXT_PUBLIC_IMAGE_ORIGIN must be an HTTP(S) origin without a path or credentials.");
}
const imageOrigin = imageUrl?.origin ?? "";

/**
 * Content Security Policy. Next.js inlines its bootstrap scripts in pages that are prerendered (Cache Components), so
 * nonces are not possible and inline scripts are allowed. The configured image host is allowed for images and service
 * worker fetches only. The API is accessed through the same-origin BFF, fonts are bundled by next/font, and Paystack
 * checkout is a full-page redirect rather than an embedded script/frame. In development the overlay needs eval and a
 * websocket.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${imageOrigin ? ` ${imageOrigin}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${imageOrigin ? ` ${imageOrigin}` : ""}${dev ? " ws: wss:" : ""}`,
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
  images: {
    remotePatterns: imageUrl
      ? [
          {
            protocol: imageUrl.protocol === "https:" ? "https" : "http",
            hostname: imageUrl.hostname,
            ...(imageUrl.port ? { port: imageUrl.port } : {}),
            pathname: "/**",
          },
        ]
      : [],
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
      // The service worker must be checked for updates on every visit.
      { source: "/serwist/:path*", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // Delivery and Pay for Me links carry a bearer token in the URL, and the e-mail confirmation link one in the query:
      // never cache these pages, never index them, never leak the address as a referrer.
      ...["/delivery/:path*", "/pay/:path*", "/verify-email"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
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
