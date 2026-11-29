import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd } from "./JsonLd";

function renderedJsonLd(value: unknown) {
  const markup = renderToStaticMarkup(<JsonLd value={value} />);
  const match = markup.match(/<script type="application\/ld\+json">([^<]*)<\/script>/);
  expect(match).not.toBeNull();
  return JSON.parse(match![1].replace(/\\u003c/g, "<"));
}

describe("SEO JSON-LD templates", () => {
  it("parses FAQ, breadcrumb, item, organization, and menu schemas", () => {
    const templates = [
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: [{ "@type": "Question", name: "How do I order?", acceptedAnswer: { "@type": "Answer", text: "Choose a live meal and checkout." } }],
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: "https://choolink.com/" }],
      },
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        itemListElement: [{ "@type": "ListItem", position: 1, name: "Jollof", url: "https://choolink.com/meals/meal-1" }],
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "ChooLink",
        url: "https://choolink.com",
        logo: "https://choolink.com/icons/icon-512.png",
      },
      {
        "@context": "https://schema.org",
        "@type": "Restaurant",
        name: "Auntie Akos Kitchen",
        address: { "@type": "PostalAddress", addressLocality: "Osu", addressRegion: "Greater Accra", addressCountry: "GH" },
        hasMenu: { "@type": "Menu", hasMenuSection: [{ "@type": "MenuSection", name: "Meals", hasMenuItem: [{ "@type": "MenuItem", name: "Jollof", offers: { "@type": "Offer", price: "45.00", priceCurrency: "GHS" } }] }] },
      },
    ];

    for (const template of templates) {
      const parsed = renderedJsonLd(template);
      expect(parsed["@context"]).toBe("https://schema.org");
      expect(parsed["@type"]).toBe(template["@type"]);
    }
  });

  it("escapes HTML-sensitive characters safely", () => {
    const parsed = renderedJsonLd({ "@type": "Thing", name: "<script>alert(1)</script>" });
    expect(parsed.name).toBe("<script>alert(1)</script>");
  });
});
