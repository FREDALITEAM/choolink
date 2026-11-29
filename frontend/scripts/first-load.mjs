// First-load JavaScript of a page, gzipped, as a modern browser downloads it (noModule scripts excluded):
//   node scripts/first-load.mjs http://localhost:3001/ [more urls…]
import { gzipSync } from "node:zlib";

const urls = process.argv.slice(2);
if (urls.length === 0) urls.push("http://localhost:3001/");
for (const url of urls) {
  const html = await (await fetch(url)).text();
  const srcs = [...html.matchAll(/<script\b([^>]*)>/g)]
    .map((m) => m[1])
    .filter((attrs) => !/\bnoModule\b|\bnomodule\b/i.test(attrs))
    .map((attrs) => /\bsrc="([^"]+)"/.exec(attrs)?.[1])
    .filter(Boolean);
  let total = 0;
  for (const src of new Set(srcs)) {
    const body = Buffer.from(await (await fetch(new URL(src, url))).arrayBuffer());
    total += gzipSync(body).length;
  }
  console.log(`${url}  ${srcs.length} scripts  ${(total / 1024).toFixed(1)} KB gzip`);
}
