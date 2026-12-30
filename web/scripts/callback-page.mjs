// Self-contained page the local CLIs serve at their OAuth callback. No network assets: the CLI's
// loopback server is the only thing answering. The logo is the Edra mark (public/favicon.svg); status icons are Hugeicons paths (stroke 1.5); colors mirror
// the app's primary token.

const ICONS = {
  edra: '<path d="M7 78V43a43 40 0 0 1 86 0v35q0 2-2 2.5l-12.5 3.1Q76 84.2 76 81.7V44a26 26 0 0 0-52 0v37.7q0 2.5-2.5 1.9L9 80.5Q7 80 7 78Z"/><circle cx="50" cy="44" r="9.5"/><path transform="translate(5 8) scale(.9)" d="M35 66.5Q35 64 37.5 64.4Q44 65.5 48.5 69.8Q50 71.2 51.5 69.8Q56 65.5 62.5 64.4Q65 64 65 66.5V85Q65 87 63 87.5Q56 89 51.5 93.6Q50 95 48.5 93.6Q44 89 37 87.5Q35 87 35 85Z"/>',
  ok: '<path d="M5 14l3.5 3.5L19 6.5"/>',
  fail: '<path d="M18 6 6 18M18 18 6 6"/>',
};

const svg = (paths, size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/** @param {{ app: string, ok: boolean, heading: string, body: string }} page Fixed strings only; nothing here is escaped. */
export function callbackPage({ app, ok, heading, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${heading} · ${app}</title>
<style>
  :root { --bg: #fff; --fg: #18181b; --muted: #71717a; --border: #e4e4e7; --primary: oklch(0.527 0.154 150.069); --on-primary: oklch(0.982 0.018 155.826); --tint: oklch(0.527 0.154 150.069 / 12%); --bad: oklch(0.577 0.245 27.325); --bad-tint: oklch(0.577 0.245 27.325 / 12%); }
  @media (prefers-color-scheme: dark) { :root { --bg: #0a0a0a; --fg: #fafafa; --muted: #a1a1aa; --border: rgb(255 255 255 / 10%); --primary: oklch(0.448 0.119 151.328); --tint: oklch(0.696 0.17 162.48 / 16%); --bad: oklch(0.704 0.191 22.216); --bad-tint: oklch(0.704 0.191 22.216 / 16%); } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100svh; display: grid; place-items: center; padding: 24px 16px; background: var(--bg); color: var(--fg); font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
  main { width: 100%; max-width: 360px; display: flex; flex-direction: column; align-items: center; gap: 20px; text-align: center; }
  .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; }
  .logo { display: grid; }
  .status { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 9999px; background: var(--tint); color: var(--primary); margin-top: 12px; }
  .status.fail { background: var(--bad-tint); color: var(--bad); }
  @media (prefers-color-scheme: dark) { .status:not(.fail) { color: oklch(0.696 0.17 162.48); } }
  h1 { margin: 0; font-size: 22px; line-height: 1.25; font-weight: 600; letter-spacing: -0.01em; text-wrap: balance; }
  p { margin: 6px 0 0; color: var(--muted); text-wrap: balance; }
  code { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--fg); background: var(--border); padding: 1px 5px; border-radius: 4px; }
  .app { margin-top: 8px; padding-top: 16px; border-top: 1px solid var(--border); width: 100%; font-size: 13px; color: var(--muted); }
</style>
</head>
<body>
<main>
  <span class="brand"><span class="logo"><svg width="28" height="28" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${ICONS.edra}</svg></span>Edra</span>
  <span class="status${ok ? "" : " fail"}">${svg(ok ? ICONS.ok : ICONS.fail, 28)}</span>
  <div><h1>${heading}</h1><p>${body}</p></div>
  <div class="app">${app}</div>
</main>
</body>
</html>`;
}

/** Copy for an OAuth callback result; `error` comes from the query string and only selects a fixed message. */
export function callbackCopy({ ok, error }, { done, retry }) {
  if (ok) return { ok, heading: done, body: "Return to your terminal. You can close this tab." };
  if (error === "access_denied") return { ok, heading: "Access declined", body: `Nothing was connected. ${retry}` };
  return { ok, heading: "That didn't work", body: `The request expired or didn't match. ${retry}` };
}
