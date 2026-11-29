// Lighthouse (mobile, default throttling) for the phase 10 pages:
//   LH_BASE_URL=http://localhost:3001 LH_MEAL_ID=<uuid> LH_CUSTOMER=<phone> LH_CUSTOMER_PASSWORD=… \
//   LH_VENDOR=<phone> LH_VENDOR_PASSWORD=… npm run lighthouse
// Signed-in pages get the session cookies from the app's own /api/session/login. Reports go to ./lighthouse-reports.
import { mkdirSync, writeFileSync } from "node:fs";
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";

const base = process.env.LH_BASE_URL ?? "http://localhost:3001";

async function sessionCookie(identifier, password) {
  if (!identifier || !password) return null;
  const res = await fetch(`${base}/api/session/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CL-Client": "web", Origin: base },
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) throw new Error(`login ${identifier}: ${res.status}`);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

const customer = await sessionCookie(process.env.LH_CUSTOMER, process.env.LH_CUSTOMER_PASSWORD);
const vendor = await sessionCookie(process.env.LH_VENDOR, process.env.LH_VENDOR_PASSWORD);
const pages = [
  { name: "home", path: "/" },
  ...(process.env.LH_MEAL_ID ? [{ name: "meal", path: `/meals/${process.env.LH_MEAL_ID}` }] : []),
  ...(customer ? [{ name: "checkout", path: "/checkout", cookie: customer }] : []),
  ...(vendor ? [{ name: "vendor-orders", path: "/vendor/orders", cookie: vendor }] : []),
];

mkdirSync("lighthouse-reports", { recursive: true });
const chrome = await chromeLauncher.launch({
  chromePath: process.env.CHROME_PATH,
  chromeFlags: ["--headless=new", "--no-first-run"],
});
const rows = [];
try {
  for (const page of pages) {
    const result = await lighthouse(`${base}${page.path}`, {
      port: chrome.port,
      output: "html",
      onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
      formFactor: "mobile",
      extraHeaders: page.cookie ? { Cookie: page.cookie } : undefined,
      disableStorageReset: false,
    });
    writeFileSync(`lighthouse-reports/${page.name}.html`, result.report);
    const c = result.lhr.categories;
    const score = (k) => Math.round((c[k]?.score ?? 0) * 100);
    const a = result.lhr.audits;
    rows.push({
      page: page.name,
      performance: score("performance"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
      seo: score("seo"),
      lcp: a["largest-contentful-paint"]?.displayValue,
      cls: a["cumulative-layout-shift"]?.displayValue,
      tbt: a["total-blocking-time"]?.displayValue,
    });
  }
} finally {
  chrome.kill();
}
console.table(rows);
