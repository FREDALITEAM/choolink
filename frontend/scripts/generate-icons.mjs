// Generates the PWA icons from public/brand/symbol.svg (DESIGN.md §4) with the installed Chrome:
//   node scripts/generate-icons.mjs
// Writes public/icons/{icon-192,icon-512,maskable-512,apple-touch-icon}.png, public/icons/favicon.svg and src/app/favicon.ico.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const NAVY = "#102D59";
const symbol = readFileSync("public/brand/symbol.svg", "utf8");
// The artwork without the title (decorative inside the icons) and without its own rounded background.
const artwork = symbol
  .replace(/<title>.*?<\/title>/, "")
  .replace(/ role="img" aria-label="ChooLink"/, "")
  .replace(/<rect x="1" y="1" width="62" height="62" rx="19" fill="#102D59"\/>/, "");

const page = (
  size,
  { full, scale },
) => `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;
  background:${full ? NAVY : "transparent"}">
  ${full ? artwork.replace("<svg ", `<svg width="${size * scale}" height="${size * scale}" `) : symbol.replace("<svg ", `<svg width="${size}" height="${size}" `)}
</div></body></html>`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const shot = async (size, opts) => {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.setContent(page(size, opts));
  const png = await p.screenshot({ omitBackground: !opts.full, type: "png" });
  await p.close();
  return png;
};

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", await shot(192, { full: false }));
writeFileSync("public/icons/icon-512.png", await shot(512, { full: false }));
// Maskable: full-bleed navy, artwork inside the 80% safe zone.
writeFileSync("public/icons/maskable-512.png", await shot(512, { full: true, scale: 0.72 }));
// iOS rounds the corners itself and shows transparency as black, so a full square.
writeFileSync("public/icons/apple-touch-icon.png", await shot(180, { full: true, scale: 0.86 }));
writeFileSync("public/icons/favicon.svg", symbol);

// favicon.ico: an ICO container holding PNG images (supported by every current browser).
const sizes = [16, 32, 48];
const pngs = [];
for (const s of sizes) pngs.push(await shot(s, { full: false }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s, 0);
  e.writeUInt8(s, 1);
  e.writeUInt8(0, 2);
  e.writeUInt8(0, 3);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  return e;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([header, ...entries, ...pngs]));

await browser.close();
console.log("icons written");
