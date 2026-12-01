import { createSerwistRoute } from "@serwist/turbopack";

const route = createSerwistRoute({
  swSrc: "src/sw.ts",
  // esbuild-wasm is the default on Windows; the native package is installed.
  useNativeEsbuild: true,
  esbuildOptions: {
    define: {
      "process.env.NEXT_PUBLIC_IMAGE_ORIGIN": JSON.stringify(
        process.env.NEXT_PUBLIC_IMAGE_ORIGIN ?? "",
      ),
    },
  },
  // The app shell only: styles, fonts and icons. Scripts are cached on first use by the worker (CacheFirst), so a phone
  // does not download the vendor and admin code on its first visit.
  globPatterns: [
    ".next/static/**/*.{css,woff2}",
    "public/icons/*",
    "public/brand/*",
    "public/splash/*",
    "public/offline.html",
  ],
  additionalPrecacheEntries: [
    {
      url: "/?source=pwa",
      revision:
        process.env.VERCEL_GIT_COMMIT_SHA ??
        process.env.GITHUB_SHA ??
        "local",
    },
  ],
});

// Cache Components does not allow the `dynamic` and `revalidate` segment options the helper also returns; the route is
// static through generateStaticParams.
export const { generateStaticParams, GET } = route;
