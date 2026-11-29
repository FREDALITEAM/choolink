import type { MetadataRoute } from "next";

/** The web app manifest (phase 9). Colours from DESIGN.md: canvas background, navy theme. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ChooLink",
    short_name: "ChooLink",
    description:
      "Discover Ghanaian meals from local kitchens. Order for pickup or delivery, pay yourself, send a Pay for Me link, or ask the community to chip in.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F7FA",
    theme_color: "#102D59",
    lang: "en-GH",
    categories: ["food", "shopping"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      {
        name: "Explore",
        url: "/explore?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Orders",
        url: "/orders?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Vendor orders",
        url: "/vendor/orders?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
