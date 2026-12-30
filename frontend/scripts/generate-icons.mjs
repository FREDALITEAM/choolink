// Generates the PWA icons, notification badge, screenshots and iOS splash screens from public/brand/symbol.svg:
//   node scripts/generate-icons.mjs
// Writes public/icons/{icon-192,icon-512,maskable-512,apple-touch-icon,notification-badge}.png,
// public/icons/favicon.svg, public/splash/*.png, public/splash/dark/*.png, public/screenshots/*.png and src/app/favicon.ico.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const NAVY = "#102D59";
const LIGHT_CANVAS = "#F5F7FA";
const DARK_CANVAS = "#0B111B";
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
// Push notifications use the ChooLink mark without the square PWA tile so the logo reads clearly beside the message.
{
  const notificationMark = artwork
    .replace(
      /<rect x="4" y="4" width="56" height="56" rx="17" fill="none" stroke="#fff" stroke-opacity="\.1" stroke-width="1\.5"\/>/,
      "",
    )
    .replace('viewBox="0 0 64 64"', 'viewBox="9 9 46 43"');
  const p = await browser.newPage({ viewport: { width: 192, height: 192 } });
  await p.setContent(`<!doctype html><html><body style="margin:0;width:192px;height:192px;display:grid;place-items:center;background:transparent">
    ${notificationMark.replace("<svg ", '<svg width="192" height="192" ')}
  </body></html>`);
  writeFileSync(
    "public/icons/notification-icon.png",
    await p.screenshot({ omitBackground: true, type: "png" }),
  );
  await p.close();
}
// Maskable: full-bleed navy, artwork inside the 80% safe zone.
writeFileSync("public/icons/maskable-512.png", await shot(512, { full: true, scale: 0.72 }));
// iOS rounds the corners itself and shows transparency as black, so a full square.
writeFileSync("public/icons/apple-touch-icon.png", await shot(180, { full: true, scale: 0.86 }));
writeFileSync("public/icons/favicon.svg", symbol);

// Monochrome alpha-only badge for Android notification status bar (96x96 white silhouette on transparent).
{
  const p = await browser.newPage({ viewport: { width: 96, height: 96 } });
  await p.setContent(`<!doctype html><html><body style="margin:0;background:transparent">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="96" height="96">
      <circle cx="32" cy="14" r="4" fill="#fff"/>
      <path d="M32 18v3.5" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M15 36.5a17 17 0 0 1 34 0H15Z" fill="#fff"/>
      <path d="M11 39.5h42M14.5 42.5h35c-3 4.2-9 6.5-17.5 6.5s-14.5-2.3-17.5-6.5Z" fill="#fff"/>
    </svg>
  </body></html>`);
  writeFileSync(
    "public/icons/notification-badge.png",
    await p.screenshot({ omitBackground: true, type: "png" }),
  );
  await p.close();
}

// iOS does not use the web manifest for its launch screen. Generate both light and dark splash screens.
const startupImages = [
  ["iphone-16-pro-max.png", 440, 956, 3],
  ["iphone-15-pro-max.png", 430, 932, 3],
  ["iphone-15-pro.png", 393, 852, 3],
  ["iphone-14-plus.png", 428, 926, 3],
  ["iphone-14-pro.png", 402, 874, 3],
  ["iphone-14.png", 390, 844, 3],
  ["iphone-se.png", 375, 667, 2],
  ["ipad-pro-12-9.png", 1024, 1366, 2],
  ["ipad-pro-11.png", 834, 1194, 2],
  ["ipad-10-2.png", 810, 1080, 2],
];
mkdirSync("public/splash/dark", { recursive: true });
for (const [file, width, height, scale] of startupImages) {
  for (const [dir, bg] of [
    ["public/splash", LIGHT_CANVAS],
    ["public/splash/dark", DARK_CANVAS],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: scale,
    });
    await p.setContent(
      `<html><body style="margin:0;width:100%;height:100%;background:${bg};display:grid;place-items:center"><img alt="" style="width:76px;height:76px" src="data:image/svg+xml,${encodeURIComponent(symbol)}"></body></html>`,
    );
    writeFileSync(`${dir}/${file}`, await p.screenshot({ type: "png" }));
    await p.close();
  }
}

// Branded PWA screenshots for Android Chrome's Rich Install Sheet (narrow + wide).
mkdirSync("public/screenshots", { recursive: true });
{
  const mobile = await browser.newPage({ viewport: { width: 540, height: 960 } });
  await mobile.setContent(`<!doctype html><html><body style="margin:0;font-family:system-ui,sans-serif;background:#F5F7FA;color:#102D59;display:flex;flex-direction:column;height:100vh">
    <div style="height:64px;background:#fff;border-bottom:1px solid #E2E6EC;display:flex;align-items:center;padding:0 20px;gap:12px">
      <img src="data:image/svg+xml,${encodeURIComponent(symbol)}" width="36" height="36" alt="">
      <strong style="font-size:20px;letter-spacing:-0.03em">ChooLink</strong>
    </div>
    <div style="padding:20px;display:flex;flex-direction:column;gap:16px;flex:1">
      <div style="background:linear-gradient(135deg,#0B1F3E,#102D59 60%,#1A3D72);color:#fff;border-radius:24px;padding:28px 24px">
        <span style="display:inline-block;padding:6px 12px;border-radius:99px;background:rgba(255,255,255,.12);color:#DDAF36;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase">Good food, good people</span>
        <h1 style="margin:14px 0 8px;font-size:32px;line-height:1.1;font-weight:800">Order food online in Ghana</h1>
        <p style="margin:0;font-size:15px;line-height:1.45;color:rgba(255,255,255,.8)">Discover local kitchens, pay yourself, or share a Pay for Me link.</p>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div style="background:#fff;border:1px solid #E2E6EC;border-radius:18px;padding:14px">
          <div style="height:110px;border-radius:12px;background:#F0F4FA;display:grid;place-items:center;margin-bottom:10px">
            <img src="data:image/svg+xml,${encodeURIComponent(symbol)}" width="44" height="44" alt="">
          </div>
          <div style="font-weight:700;font-size:15px">Jollof &amp; Grilled Chicken</div>
          <div style="color:#5F6673;font-size:12px;margin-top:4px">Live status &amp; pickup alerts</div>
          <div style="color:#102D59;font-weight:800;font-size:16px;margin-top:10px">GH₵45.00</div>
        </div>
        <div style="background:#fff;border:1px solid #E2E6EC;border-radius:18px;padding:14px">
          <div style="height:110px;border-radius:12px;background:#FBF1D6;display:grid;place-items:center;margin-bottom:10px">
            <img src="data:image/svg+xml,${encodeURIComponent(symbol)}" width="44" height="44" alt="">
          </div>
          <div style="font-weight:700;font-size:15px">Waakye Special</div>
          <div style="color:#5F6673;font-size:12px;margin-top:4px">Pay yourself or Pay for Me</div>
          <div style="color:#102D59;font-weight:800;font-size:16px;margin-top:10px">GH₵38.00</div>
        </div>
      </div>
    </div>
    <div style="height:68px;background:#fff;border-top:1px solid #E2E6EC;display:grid;grid-template-columns:repeat(5,1fr);align-items:center;text-align:center;font-size:11px;font-weight:700;color:#5F6673">
      <span style="color:#102D59">Home</span><span>Explore</span><span>Community</span><span>Orders</span><span>Account</span>
    </div>
  </body></html>`);
  writeFileSync("public/screenshots/mobile-home.png", await mobile.screenshot({ type: "png" }));
  await mobile.close();

  const desktop = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await desktop.setContent(`<!doctype html><html><body style="margin:0;font-family:system-ui,sans-serif;background:#F5F7FA;color:#102D59;display:flex;flex-direction:column;height:100vh">
    <div style="height:68px;background:#fff;border-bottom:1px solid #E2E6EC;display:flex;align-items:center;padding:0 48px;gap:14px">
      <img src="data:image/svg+xml,${encodeURIComponent(symbol)}" width="38" height="38" alt="">
      <strong style="font-size:22px;letter-spacing:-0.03em">ChooLink</strong>
      <div style="margin-left:auto;display:flex;gap:24px;font-size:14px;font-weight:600;color:#5F6673">
        <span style="color:#102D59">Explore</span><span>Community</span><span>Orders</span>
      </div>
    </div>
    <div style="max-width:1120px;margin:32px auto;width:100%;padding:0 48px;box-sizing:border-box">
      <div style="background:linear-gradient(135deg,#0B1F3E,#102D59 60%,#1A3D72);color:#fff;border-radius:28px;padding:44px;display:flex;justify-content:space-between;align-items:center;gap:40px">
        <div style="max-width:560px">
          <span style="display:inline-block;padding:6px 12px;border-radius:99px;background:rgba(255,255,255,.12);color:#DDAF36;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase">Good food, good people</span>
          <h1 style="margin:16px 0 12px;font-size:42px;line-height:1.1;font-weight:800">Order food online in Ghana with ChooLink</h1>
          <p style="margin:0;font-size:16px;line-height:1.5;color:rgba(255,255,255,.8)">Discover local kitchens nearby. Pay yourself, send a Pay for Me link, or ask the community to chip in.</p>
        </div>
        <div style="width:160px;height:160px;border-radius:32px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);display:grid;place-items:center;flex-shrink:0">
          <img src="data:image/svg+xml,${encodeURIComponent(symbol)}" width="92" height="92" alt="">
        </div>
      </div>
    </div>
  </body></html>`);
  writeFileSync("public/screenshots/desktop-home.png", await desktop.screenshot({ type: "png" }));
  await desktop.close();
}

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
console.log("icons, splashes, badge and screenshots written");
