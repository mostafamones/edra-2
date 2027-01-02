#!/usr/bin/env node
/**
 * Reproducible local runtime performance benchmark for Edra web (production Vite build served
 * via `vite preview` + real `workerd` Worker against the deterministic in-process Supabase mock).
 *
 * Usage:
 *   node web/scripts/perf-measure.mjs [--web-dir <path>] [--runs 5] [--constrained-runs 3] [--out <file.json>] [--skip-build]
 *
 * Clearly distinguishes local workerd + local mock measurements from hosted Cloudflare/Supabase timings.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createGzip } from "node:zlib";
import { chromium } from "playwright";

function ensureLocalTlsCert() {
  const dir = join(tmpdir(), "edra-perf-tls");
  const keyPath = join(dir, "key.pem");
  const certPath = join(dir, "cert.pem");
  if (!existsSync(keyPath) || !existsSync(certPath)) {
    mkdirSync(dir, { recursive: true });
    const candidates = [
      "openssl",
      "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
      "C:\\Program Files\\Git\\ucrt64\\bin\\openssl.exe",
    ];
    let ok = false;
    for (const bin of candidates) {
      try {
        execFileSync(
          bin,
          [
            "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", keyPath, "-out", certPath, "-days", "7",
            "-subj", "/CN=edra.localhost",
            "-addext", "subjectAltName=DNS:edra.localhost,DNS:*.edra.localhost,IP:127.0.0.1",
          ],
          { stdio: "ignore" },
        );
        ok = true;
        break;
      } catch {
        // try next openssl candidate
      }
    }
    if (!ok) throw new Error("openssl not found; required to run local HTTPS production benchmark");
  }
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

const COMPRESSIBLE = /^(?:text\/|application\/(?:javascript|json|xml|xhtml\+xml)|image\/svg\+xml)/i;

const MIME = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function loadHeadersRules(clientDir) {
  const file = join(clientDir, "_headers");
  if (!existsSync(file)) return [];
  const rules = [];
  let current = null;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      const pattern = new RegExp(`^${line.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      current = { pattern, headers: {} };
      rules.push(current);
    } else if (current) {
      const idx = line.indexOf(":");
      if (idx > 0) current.headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    }
  }
  return rules;
}

function startHttpsProxy(listenPort, targetPort, clientDir) {
  const tls = ensureLocalTlsCert();
  const agent = new http.Agent({ keepAlive: false, maxSockets: 12 });
  const headerRules = loadHeadersRules(clientDir);
  const proxy = https.createServer(tls, (req, res) => {
    const acceptEncoding = String(req.headers["accept-encoding"] ?? "");
    const reqPath = (req.url ?? "/").split("?")[0];
    // Serve static build assets directly like Cloudflare Static Assets + public/_headers, avoiding Miniflare asset-bridge stalls.
    if ((req.method === "GET" || req.method === "HEAD") && reqPath !== "/" && !reqPath.includes("..")) {
      const filePath = join(clientDir, reqPath.replace(/^\/+/, ""));
      if (existsSync(filePath) && !filePath.endsWith("_headers") && !filePath.endsWith(".assetsignore")) {
        try {
          const body = readFileSync(filePath);
          const ext = reqPath.slice(reqPath.lastIndexOf(".")).toLowerCase();
          const ct = MIME[ext] ?? "application/octet-stream";
          const outHeaders = { "content-type": ct };
          for (const rule of headerRules) {
            if (rule.pattern.test(reqPath)) Object.assign(outHeaders, rule.headers);
          }
          const shouldGzip = req.method !== "HEAD" && acceptEncoding.includes("gzip") && COMPRESSIBLE.test(ct);
          if (shouldGzip) {
            outHeaders["content-encoding"] = "gzip";
            outHeaders["vary"] = "Accept-Encoding";
            res.writeHead(200, outHeaders);
            const gz = createGzip({ level: 6 });
            gz.pipe(res);
            gz.end(body);
          } else {
            outHeaders["content-length"] = String(body.length);
            res.writeHead(200, outHeaders);
            res.end(req.method === "HEAD" ? undefined : body);
          }
          return;
        } catch {
          // Directory or unreadable path falls through to Worker SSR.
        }
      }
    }

    const { connection: _conn, ...fwdHeaders } = req.headers;
    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        path: req.url,
        method: req.method,
        agent,
        timeout: 15_000,
        headers: { ...fwdHeaders, "accept-encoding": "identity", "x-forwarded-proto": "https" },
      },
      (upRes) => {
        const status = upRes.statusCode ?? 502;
        const outHeaders = { ...upRes.headers, connection: "close" };
        const ct = String(outHeaders["content-type"] ?? "");
        const shouldGzip =
          req.method !== "HEAD" &&
          status !== 204 &&
          status !== 304 &&
          acceptEncoding.includes("gzip") &&
          !outHeaders["content-encoding"] &&
          COMPRESSIBLE.test(ct);
        if (shouldGzip) {
          delete outHeaders["content-length"];
          outHeaders["content-encoding"] = "gzip";
          outHeaders["vary"] = outHeaders["vary"] ? `${outHeaders["vary"]}, Accept-Encoding` : "Accept-Encoding";
          res.writeHead(status, outHeaders);
          const gz = createGzip({ level: 6 });
          upRes.pipe(gz).pipe(res);
        } else {
          res.writeHead(status, outHeaders);
          upRes.pipe(res);
        }
      },
    );
    upstream.on("timeout", () => {
      console.error(`[https-proxy] upstream timeout: ${req.method} ${req.headers.host}${req.url}`);
      upstream.destroy(new Error("upstream timeout"));
    });
    upstream.on("error", (err) => {
      console.error(`[https-proxy] upstream error: ${req.method} ${req.headers.host}${req.url}: ${err.message}`);
      if (!res.headersSent) res.writeHead(502, { connection: "close" });
      res.end();
    });
    res.on("close", () => {
      if (!res.writableEnded) upstream.destroy();
    });
    if (req.method === "GET" || req.method === "HEAD") upstream.end();
    else req.pipe(upstream);
  });
  return new Promise((resolveProxy, rejectProxy) => {
    proxy.once("error", rejectProxy);
    proxy.listen(listenPort, "127.0.0.1", () => resolveProxy(proxy));
  });
}

function parseArgs(argv) {
  const opts = {
    webDir: realpathSync(resolve(process.cwd())),
    runs: 5,
    constrainedRuns: 3,
    port: 3180,
    supabasePort: 54381,
    skipBuild: false,
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--web-dir") opts.webDir = realpathSync(resolve(argv[++i]));
    else if (arg === "--runs") opts.runs = Number(argv[++i]);
    else if (arg === "--constrained-runs") opts.constrainedRuns = Number(argv[++i]);
    else if (arg === "--port") opts.port = Number(argv[++i]);
    else if (arg === "--supabase-port") opts.supabasePort = Number(argv[++i]);
    else if (arg === "--out") opts.out = resolve(argv[++i]);
    else if (arg === "--skip-build") opts.skipBuild = true;
  }
  return opts;
}

function summarize(values) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const pick = (p) => nums[Math.min(nums.length - 1, Math.max(0, Math.ceil((p / 100) * nums.length) - 1))];
  return {
    n: nums.length,
    p50: Number(pick(50).toFixed(1)),
    p95: Number(pick(95).toFixed(1)),
    min: Number(nums[0].toFixed(1)),
    max: Number(nums[nums.length - 1].toFixed(1)),
  };
}

function summarizeRuns(runs, expectedRuns = runs.length) {
  const completed = runs.filter((r) => r && !r.incomplete);
  const incomplete = runs.length - completed.length;
  const keys = Object.keys(completed[0] ?? {});
  const out = { completedRuns: completed.length, incompleteRuns: incomplete, expectedRuns };
  for (const key of keys) {
    if (typeof completed[0][key] === "number") {
      out[key] = summarize(completed.map((r) => r[key]));
    }
  }
  return out;
}

const OBSERVER_INIT = () => {
  window.__edraPerf = { lcp: 0, fcp: 0, cls: 0, longTaskCount: 0, longTaskMs: 0, tbt: 0 };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") window.__edraPerf.fcp = entry.startTime;
      }
    }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      if (entries.length) window.__edraPerf.lcp = entries[entries.length - 1].startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__edraPerf.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__edraPerf.longTaskCount += 1;
        window.__edraPerf.longTaskMs += entry.duration;
        window.__edraPerf.tbt += Math.max(0, entry.duration - 50);
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {
    // Unsupported PerformanceObserver entry types are ignored.
  }
};

async function waitReady(port, hostHeader) {
  for (let attempt = 0; attempt < 240; attempt++) {
    const ok = await new Promise((resolveReady) => {
      const req = http.get(
        { hostname: "127.0.0.1", port, path: "/auth/login", headers: { host: hostHeader } },
        (res) => {
          res.resume();
          res.on("end", () => resolveReady(res.statusCode === 200));
        },
      );
      req.on("error", () => resolveReady(false));
      req.setTimeout(5000, () => {
        req.destroy();
        resolveReady(false);
      });
    });
    if (ok) return;
    await delay(250);
  }
  throw new Error(`Preview server did not become ready on port ${port}`);
}

async function measureLoad(context, url, readySelector, options = {}) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (options.constrained) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
  }

  let totalRequests = 0;
  let jsRequests = 0;
  let cachedRequests = 0;
  let transferBytes = 0;
  let jsBytes = 0;

  await cdp.send("Network.enable");
  const reqUrls = new Map();
  cdp.on("Network.requestWillBeSent", (evt) => {
    reqUrls.set(evt.requestId, evt.request.url);
  });
  cdp.on("Network.responseReceived", (evt) => {
    totalRequests += 1;
    if (evt.response.fromDiskCache || evt.response.fromMemoryCache || evt.response.status === 304) {
      cachedRequests += 1;
    }
    if (evt.type === "Script" || evt.response.mimeType?.includes("javascript")) {
      jsRequests += 1;
    }
  });
  cdp.on("Network.loadingFinished", (evt) => {
    const bytes = evt.encodedDataLength || 0;
    transferBytes += bytes;
    const u = reqUrls.get(evt.requestId) ?? "";
    if (u.endsWith(".js") || u.endsWith(".mjs")) jsBytes += bytes;
  });

  await page.addInitScript(OBSERVER_INIT);

  const startedAt = performance.now();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 });
  if (readySelector) {
    await page.locator(readySelector).first().waitFor({ state: "visible", timeout: 45_000 });
  }
  const timeToVisibleMs = performance.now() - startedAt;
  // Wait for load event (longer budget on constrained networks) and pending LCP/longtask observers.
  let loadTimedOut = false;
  await page.waitForLoadState("load", { timeout: options.constrained ? 25_000 : 10_000 }).catch(() => {
    loadTimedOut = true;
  });
  await page.waitForTimeout(150);

  const navAndPerf = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      ttfbMs: nav ? nav.responseStart - nav.requestStart : 0,
      domContentLoadedMs: nav ? nav.domContentLoadedEventEnd - nav.startTime : 0,
      loadMs: nav ? nav.loadEventEnd - nav.startTime : 0,
      ...window.__edraPerf,
    };
  });
  const metrics = await cdp.send("Performance.getMetrics");
  const metricMap = Object.fromEntries(metrics.metrics.map((m) => [m.name, m.value]));

  const result = {
    incomplete: loadTimedOut || navAndPerf.loadMs === 0,
    ttfbMs: navAndPerf.ttfbMs,
    fcpMs: navAndPerf.fcp,
    lcpMs: navAndPerf.lcp,
    cls: Number((navAndPerf.cls * 1000).toFixed(2)) / 1000,
    domContentLoadedMs: navAndPerf.domContentLoadedMs,
    loadMs: navAndPerf.loadMs,
    timeToVisibleMs,
    longTaskCount: navAndPerf.longTaskCount,
    tbtMs: navAndPerf.tbt,
    scriptDurationMs: (metricMap.ScriptDuration ?? 0) * 1000,
    layoutDurationMs: (metricMap.LayoutDuration ?? 0) * 1000,
    jsHeapUsedMb: (metricMap.JSHeapUsedSize ?? 0) / (1024 * 1024),
    totalRequests,
    jsRequests,
    cachedRequests,
    transferKb: transferBytes / 1024,
    jsTransferKb: jsBytes / 1024,
  };

  if (options.keepOpen) return { page, result };
  await page.close();
  return { page: null, result };
}

async function signInStaff(context, appOrigin) {
  const page = await context.newPage();
  await page.goto(`${appOrigin}/auth/login`, { waitUntil: "networkidle", timeout: 45_000 });
  await page.getByLabel("Mobile number", { exact: true }).fill("01000000001");
  await page.getByLabel("Password", { exact: true }).fill("golden-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Toggle Sidebar" }).waitFor({ state: "visible", timeout: 25_000 });
  await page.close();
}

async function signInStudent(context, learnOrigin) {
  const page = await context.newPage();
  await page.goto(`${learnOrigin}/auth/login`, { waitUntil: "networkidle", timeout: 45_000 });
  await page.getByLabel("Mobile number", { exact: true }).fill("01000000002");
  await page.getByLabel("Password", { exact: true }).fill("student-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/auth/"), { timeout: 25_000 });
  await page.close();
}

async function measureSpaNav(page, action, waitReadyFn) {
  const t0 = performance.now();
  await action();
  await waitReadyFn();
  return performance.now() - t0;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const previewPort = opts.port + 1;
  const marketingOrigin = `https://edra.localhost:${opts.port}`;
  const appOrigin = `https://app.edra.localhost:${opts.port}`;
  const learnOrigin = `https://learn.edra.localhost:${opts.port}`;
  const supabaseOrigin = `http://127.0.0.1:${opts.supabasePort}`;

  const env = {
    ...process.env,
    NODE_ENV: "production",
    EDRA_E2E_PORT: String(opts.port),
    EDRA_E2E_SUPABASE_PORT: String(opts.supabasePort),
    VITE_EDRA_MARKETING_ORIGIN: marketingOrigin,
    VITE_EDRA_APP_ORIGIN: appOrigin,
    VITE_EDRA_LEARN_ORIGIN: learnOrigin,
    EDRA_MARKETING_ORIGIN: marketingOrigin,
    EDRA_APP_ORIGIN: appOrigin,
    EDRA_LEARN_ORIGIN: learnOrigin,
    VITE_EDRA_COOKIE_DOMAIN: "edra.localhost",
    EDRA_DEV_TUNNEL_HOST: "",
    VITE_SUPABASE_URL: supabaseOrigin,
    VITE_SUPABASE_PUBLISHABLE_KEY: "playwright-placeholder-key",
  };
  process.env.EDRA_E2E_SUPABASE_PORT = String(opts.supabasePort);

  const viteBin = resolve(opts.webDir, "node_modules/vite/bin/vite.js");
  if (!opts.skipBuild) {
    console.error(`[perf-measure] Building production bundle in ${opts.webDir}...`);
    const build = spawn(process.execPath, [viteBin, "build"], { cwd: opts.webDir, env, stdio: "inherit" });
    const code = await new Promise((res, rej) => {
      build.once("error", rej);
      build.once("exit", (c) => res(c ?? 1));
    });
    if (code !== 0) process.exit(code);
  }

  // Always load the deterministic Supabase stand-in from the target workspace.
  const supabaseModule = await import(pathToFileURL(resolve(opts.webDir, "e2e/golden/supabase.mjs")).href);
  const supabase = await supabaseModule.startSupabase();

  const server = spawn(
    process.execPath,
    [viteBin, "preview", "--host", "127.0.0.1", "--port", String(previewPort), "--strictPort"],
    { cwd: opts.webDir, env, stdio: "pipe" },
  );
  server.stderr?.on("data", (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.error(`[vite-preview] ${text}`);
  });
  const httpsProxy = await startHttpsProxy(opts.port, previewPort, resolve(opts.webDir, "dist/client"));

  let browser;
  try {
    await waitReady(previewPort, `app.edra.localhost:${opts.port}`);
    console.error(`[perf-measure] Preview server ready on https://*.edra.localhost:${opts.port}. Launching Chromium...`);
    const launchArgs = ["--host-resolver-rules=MAP edra.localhost 127.0.0.1, MAP *.edra.localhost 127.0.0.1"];
    for (const candidate of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ headless: true, ...(candidate ? { channel: candidate } : {}), args: launchArgs });
        console.error(`[perf-measure] Launched Chromium (${candidate ?? "playwright-bundled"}).`);
        break;
      } catch {
        // try next installed Chromium channel
      }
    }
    if (!browser) throw new Error("No Chromium/Chrome/Edge browser executable found for Playwright.");

    const report = {
      measuredAt: new Date().toISOString(),
      environment: "local-production-build-workerd-in-memory-supabase",
      webDir: opts.webDir,
      runs: opts.runs,
      constrainedRuns: opts.constrainedRuns,
      scenarios: {},
    };

    async function newIsolatedContext() {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        serviceWorkers: "block",
        ignoreHTTPSErrors: true,
      });
      // Do NOT install a broad context.route() interceptor here, as Playwright disables Chromium's HTTP
      // cache when route interception is active; only silence Supabase Realtime WebSockets.
      await ctx.routeWebSocket(`${supabaseOrigin.replace("http", "ws")}/**`, () => {});
      return ctx;
    }

    // 1. Marketing "/" cold + warm
    console.error("[perf-measure] 1/6 Marketing / cold + warm...");
    {
      const cold = [];
      const warm = [];
      for (let i = 0; i < opts.runs; i++) {
        const ctx = await newIsolatedContext();
        cold.push((await measureLoad(ctx, `${marketingOrigin}/`, "main, h1")).result);
        warm.push((await measureLoad(ctx, `${marketingOrigin}/`, "main, h1")).result);
        await ctx.close();
      }
      report.scenarios["marketing_home_cold"] = summarizeRuns(cold);
      report.scenarios["marketing_home_warm"] = summarizeRuns(warm);
    }

    // 2. Marketing "/" constrained (4x CPU + Slow 4G)
    console.error("[perf-measure] 2/6 Marketing / constrained (4x CPU + Slow 4G)...");
    {
      const runs = [];
      for (let i = 0; i < opts.constrainedRuns; i++) {
        const ctx = await newIsolatedContext();
        runs.push((await measureLoad(ctx, `${marketingOrigin}/`, "main, h1", { constrained: true })).result);
        await ctx.close();
      }
      report.scenarios["marketing_home_constrained_4x_slow4g"] = summarizeRuns(runs);
    }

    // 3. Login "/auth/login" cold
    console.error("[perf-measure] 3/6 Login /auth/login cold...");
    {
      const cold = [];
      for (let i = 0; i < opts.runs; i++) {
        const ctx = await newIsolatedContext();
        cold.push((await measureLoad(ctx, `${appOrigin}/auth/login`, "h1, button[type='submit']")).result);
        await ctx.close();
      }
      report.scenarios["auth_login_cold"] = summarizeRuns(cold);
    }

    // 4. Staff Dashboard cold + warm + Students cold
    console.error("[perf-measure] 4/6 Staff Dashboard + Students + SPA navs...");
    {
      const dashCold = [];
      const dashWarm = [];
      const studentsCold = [];
      const navTimings = {
        toStudentsMs: [],
        studentsSearchFilterMs: [],
        toAssessmentsMs: [],
        toSchedulesMs: [],
        toAnnouncementsMs: [],
        switchAcademyMs: [],
      };
      for (let i = 0; i < opts.runs; i++) {
        supabase.reset();
        const ctx = await newIsolatedContext();
        await signInStaff(ctx, appOrigin);
        // Clear browser HTTP cache via fresh context with copied auth cookies for true cold authenticated load.
        const cookies = await ctx.cookies();
        await ctx.close();

        const coldCtx = await newIsolatedContext();
        await coldCtx.addCookies(cookies);
        dashCold.push((await measureLoad(coldCtx, `${appOrigin}/alpha-academy`, "button[aria-label='Toggle Sidebar'], button:has-text('Toggle Sidebar')")).result);
        dashWarm.push((await measureLoad(coldCtx, `${appOrigin}/alpha-academy`, "button[aria-label='Toggle Sidebar'], button:has-text('Toggle Sidebar')")).result);
        await coldCtx.close();

        const studentsCtx = await newIsolatedContext();
        await studentsCtx.addCookies(cookies);
        const { page, result } = await measureLoad(studentsCtx, `${appOrigin}/alpha-academy/students`, "text=Amira Hassan", { keepOpen: true });
        studentsCold.push(result);

        // Interaction responsiveness: filter students directory by search query
        const searchBox = page.getByPlaceholder(/search/i).first();
        if (await searchBox.isVisible().catch(() => false)) {
          navTimings.studentsSearchFilterMs.push(
            await measureSpaNav(
              page,
              () => searchBox.fill("Dina"),
              () => page.getByText("Dina Mostafa").waitFor({ state: "visible", timeout: 10_000 }),
            ),
          );
          await searchBox.fill("");
        }

        // SPA navigation timings inside authenticated staff shell
        const clickLink = async (hrefPart, readyFn) => {
          const link = page.locator(`a[href*="${hrefPart}"]`).first();
          if (await link.isVisible().catch(() => false)) {
            return measureSpaNav(page, () => link.click(), readyFn);
          }
          return null;
        };
        const toAssessments = await clickLink("/alpha-academy/assessments", () =>
          page.getByText("Algebra homework").waitFor({ state: "visible", timeout: 15_000 }),
        );
        if (toAssessments !== null) navTimings.toAssessmentsMs.push(toAssessments);

        const toSchedules = await clickLink("/alpha-academy/schedules", async () => {
          await page.waitForURL(/\/alpha-academy\/schedules/, { timeout: 15_000 });
          await page.locator("main h1, main button, main table").first().waitFor({ state: "visible", timeout: 15_000 });
        });
        if (toSchedules !== null) navTimings.toSchedulesMs.push(toSchedules);

        const toAnnouncements = await clickLink("/alpha-academy/announcements", async () => {
          await page.waitForURL(/\/alpha-academy\/announcements/, { timeout: 15_000 });
          await page.locator("main h1, main button").first().waitFor({ state: "visible", timeout: 15_000 });
        });
        if (toAnnouncements !== null) navTimings.toAnnouncementsMs.push(toAnnouncements);

        const toStudents = await clickLink("/alpha-academy/students", () =>
          page.getByText("Amira Hassan").waitFor({ state: "visible", timeout: 15_000 }),
        );
        if (toStudents !== null) navTimings.toStudentsMs.push(toStudents);

        // Academy switch alpha -> beta
        const switcherBtn = page.getByRole("button", { name: /^Switch academy, current: / });
        if (await switcherBtn.isVisible().catch(() => false)) {
          navTimings.switchAcademyMs.push(
            await measureSpaNav(
              page,
              async () => {
                await switcherBtn.click();
                await page.getByRole("menuitem", { name: /Beta Academy/i }).first().click();
              },
              async () => {
                await page.waitForURL(/\/beta-academy/, { timeout: 15_000 });
                await page.getByRole("button", { name: /Switch academy, current:.*Beta Academy/i }).waitFor({ state: "visible", timeout: 15_000 });
              },
            ),
          );
        }

        await page.close();
        await studentsCtx.close();
      }
      report.scenarios["staff_dashboard_cold"] = summarizeRuns(dashCold);
      report.scenarios["staff_dashboard_warm"] = summarizeRuns(dashWarm);
      report.scenarios["staff_students_cold"] = summarizeRuns(studentsCold);
      report.scenarios["staff_spa_interactions"] = Object.fromEntries(
        Object.entries(navTimings).map(([k, v]) => [k, summarize(v)]),
      );
    }

    // 5. Staff Students constrained (4x CPU + Slow 4G)
    console.error("[perf-measure] 5/6 Staff Students constrained (4x CPU + Slow 4G)...");
    {
      const runs = [];
      for (let i = 0; i < opts.constrainedRuns; i++) {
        supabase.reset();
        const ctx = await newIsolatedContext();
        await signInStaff(ctx, appOrigin);
        const cookies = await ctx.cookies();
        await ctx.close();

        const coldCtx = await newIsolatedContext();
        await coldCtx.addCookies(cookies);
        runs.push((await measureLoad(coldCtx, `${appOrigin}/alpha-academy/students`, "text=Amira Hassan", { constrained: true })).result);
        await coldCtx.close();
      }
      report.scenarios["staff_students_constrained_4x_slow4g"] = summarizeRuns(runs);
    }

    // 6. Student Portal Home cold + warm + SPA navs
    console.error("[perf-measure] 6/6 Student Portal Home + SPA navs...");
    {
      const studentCold = [];
      const studentWarm = [];
      const studentNav = { toLessonsMs: [], toAssignmentsMs: [], toExamsMs: [] };
      for (let i = 0; i < opts.runs; i++) {
        supabase.reset();
        const ctx = await newIsolatedContext();
        await signInStudent(ctx, learnOrigin);
        const cookies = await ctx.cookies();
        await ctx.close();

        const coldCtx = await newIsolatedContext();
        await coldCtx.addCookies(cookies);
        studentCold.push((await measureLoad(coldCtx, `${learnOrigin}/`, "main, nav")).result);
        const { page, result } = await measureLoad(coldCtx, `${learnOrigin}/`, "main, nav", { keepOpen: true });
        studentWarm.push(result);

        for (const [key, href] of [
          ["toLessonsMs", "/lessons"],
          ["toAssignmentsMs", "/assignments"],
          ["toExamsMs", "/exams"],
        ]) {
          const link = page.locator(`a[href="${href}"]`).first();
          if (await link.isVisible().catch(() => false)) {
            studentNav[key].push(
              await measureSpaNav(page, () => link.click(), async () => {
                await page.waitForURL(new RegExp(`${href}$`), { timeout: 15_000 });
                await page.locator("main h1, main h2, main button, main a").first().waitFor({ state: "visible", timeout: 15_000 });
              }),
            );
          }
        }
        await page.close();
        await coldCtx.close();
      }
      report.scenarios["student_home_cold"] = summarizeRuns(studentCold);
      report.scenarios["student_home_warm"] = summarizeRuns(studentWarm);
      report.scenarios["student_spa_interactions"] = Object.fromEntries(
        Object.entries(studentNav).map(([k, v]) => [k, summarize(v)]),
      );
    }

    const json = JSON.stringify(report, null, 2);
    if (opts.out) await writeFile(opts.out, json);
    console.log(json);
  } finally {
    await browser?.close();
    httpsProxy.close();
    server.kill("SIGTERM");
    await supabase.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
