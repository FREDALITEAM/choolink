import type { MetadataRoute } from "next";

/** Keep the install launch canvas aligned with the first painted page background and unlock Rich Install UI. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ChooLink",
    short_name: "ChooLink",
    description:
      "Discover Ghanaian meals from local kitchens. Order for pickup or delivery, pay yourself, send a Pay for Me link, or ask the community to chip in.",
    start_url: "/?source=pwa",
    scope: "/",
    dir: "ltr",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#F5F7FA",
    theme_color: "#F5F7FA",
    lang: "en-GH",
    categories: ["food", "shopping"],
    prefer_related_applications: false,
    launch_handler: {
      client_mode: ["navigate-existing", "auto"],
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    screenshots: [
      {
        src: "/screenshots/mobile-home.png",
        sizes: "540x960",
        type: "image/png",
        form_factor: "narrow",
        label: "Discover meals, pay yourself, or share a Pay for Me link",
      },
      {
        src: "/screenshots/desktop-home.png",
        sizes: "1280x720",
        type: "image/png",
        form_factor: "wide",
        label: "ChooLink marketplace on desktop",
      },
    ],
    shortcuts: [
      {
        name: "Explore meals",
        short_name: "Explore",
        url: "/explore?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Community",
        short_name: "Community",
        url: "/community?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "My orders",
        short_name: "Orders",
        url: "/orders?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Vendor orders",
        short_name: "Vendor",
        url: "/vendor/orders?source=pwa",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
