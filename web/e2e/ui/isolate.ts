import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Page } from "@playwright/test";

// EDRA_UI_BUNDLE=<dir> serves a built preview (`vite build --config ui-preview/vite.config.mts`) instead of the running one.
const bundle = process.env.EDRA_UI_BUNDLE;
const types: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };

/** Fixture actions must never hit Supabase or any external service. */
export async function isolate(page: Page) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") throw new Error(`Unexpected external request: ${route.request().url()}`);
    if (!bundle) return route.continue();
    const path = url.pathname.startsWith("/assets/") ? url.pathname : "/index.html";
    await route.fulfill({ body: await readFile(join(bundle, path)), contentType: types[extname(path)] });
  });
}
