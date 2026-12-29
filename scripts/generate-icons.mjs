// Renders the PNG icons from public/icon.svg. Run once after changing it: node scripts/generate-icons.mjs
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const svg = await readFile("public/icon.svg", "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, scale] of [
  ["icon-192", 192, 1], ["icon-512", 512, 1], ["icon-maskable-512", 512, 0.8], ["apple-touch-icon", 180, 1],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0;background:#ffd02e;display:grid;place-items:center;height:100vh}
    svg{width:${size * scale}px;height:${size * scale}px}</style>${svg}`);
  await page.screenshot({ path: `public/${name}.png` });
}
await browser.close();
