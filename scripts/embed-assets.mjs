import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["/", "public/index.html", "text/html; charset=utf-8"],
  ["/index.html", "public/index.html", "text/html; charset=utf-8"],
  ["/app.js", "public/app.js", "text/javascript; charset=utf-8"],
  ["/styles.css", "public/styles.css", "text/css; charset=utf-8"],
  ["/manifest.webmanifest", "public/manifest.webmanifest", "application/manifest+json"],
  ["/sw.js", "public/sw.js", "text/javascript; charset=utf-8"],
  ["/icons/icon.svg", "public/icons/icon.svg", "image/svg+xml"]
];
const assets = {};
for (const [url, path, contentType] of files) {
  assets[url] = { contentType, body: await readFile(resolve(root, path), "utf8") };
}
const output = "export const EMBEDDED_ASSETS: Record<string, { contentType: string; body: string }> = " +
  JSON.stringify(assets, null, 2) + ";\n";
await writeFile(resolve(root, "src/embedded-assets.ts"), output, "utf8");
