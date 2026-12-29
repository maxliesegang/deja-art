import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { APP_NAME, APP_TAGLINE, COMMONS_API, PICTURE_ORIGINS, SPARQL_ENDPOINT, WIKIDATA_API } from "./src/config.ts";

/** Fills in the app name, and in builds lets the browser enforce that only Wikidata and Wikimedia Commons are contacted. */
function html(): Plugin {
  const policy = [
    "default-src 'self'",
    `connect-src 'self' ${[SPARQL_ENDPOINT, WIKIDATA_API, COMMONS_API].map((url) => new URL(url).origin).join(" ")}`,
    `img-src 'self' data: ${PICTURE_ORIGINS.join(" ")}`,
    "font-src 'self' data:",
    // React Aria adds a small style element at runtime.
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "app-html",
    transformIndexHtml: {
      order: "pre",
      handler: (source, { server }) => ({
        html: source.replaceAll("%APP_NAME%", APP_NAME).replaceAll("%APP_TAGLINE%", APP_TAGLINE),
        tags: server
          ? []
          : [{
              tag: "meta",
              attrs: { "http-equiv": "Content-Security-Policy", content: policy },
              injectTo: "head-prepend" as const,
            }],
      }),
    },
  };
}

export default defineConfig({
  // Relative paths, so the build also runs in a subfolder.
  base: "./",
  plugins: [
    react(),
    html(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      workbox: { globPatterns: ["**/*.{js,css,html,woff2}"] },
      manifest: {
        name: APP_NAME,
        short_name: APP_NAME,
        description: APP_TAGLINE,
        lang: "de",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#ffd02e",
        theme_color: "#ffd02e",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  test: { include: ["tests/unit/**/*.test.ts"] },
});
