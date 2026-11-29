import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3001";
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/pay/",
        "/delivery/",
        "/payment/",
        "/payments/",
        "/orders",
        "/account",
        "/vendor/",
        "/admin",
        "/community/",
        "/login",
        "/register",
        "/verify",
        "/forgot",
        "/reset",
        "/api/",
        "/cart",
        "/checkout",
        "/search",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
