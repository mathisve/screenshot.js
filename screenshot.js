#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const projectRoot = process.cwd();
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const NAV_TIMEOUT_MS = 60000;

const WAIT_UNTIL_VALUES = new Set([
  "load",
  "domcontentloaded",
  "networkidle0",
  "networkidle2",
]);

const PREFERS_COLOR_SCHEME_VALUES = new Set(["light", "dark"]);

function printHelp() {
  console.log(`Usage: screenshot-js [options] [url-or-html-path]
       node screenshot.js [options] [url-or-html-path]

Capture desktop and/or mobile screenshots with Puppeteer.

Arguments:
  url-or-html-path    Optional. https:// or http:// URL, file path to HTML, file:// URL,
                      or shorthand like localhost:3000. Omit to use ./index.html.

Options:
  --out-dir <dir>     Output directory (default: .local-screenshot/output)
  --prefix <name>     Stable filenames: <name>-desktop.png, <name>-mobile.png
                      (overwrites each run; no timestamp)
  --bearer-token <t>  Send Authorization: Bearer <t> on http(s) requests
  --http-basic <u:p>  HTTP Basic auth (user and password separated by first colon)
  --wait <seconds>    After each navigation, wait this long before capturing (decimal
                      ok, e.g. 2 or 1.5). If omitted, uses short defaults (1s / 0.9s).
  --wait-until <evt>  When navigation is "done": load | domcontentloaded | networkidle0 |
                      networkidle2 (default: networkidle2)
  --wait-for-selector <sel>  After navigation, wait until this CSS selector matches
  --prefers-color-scheme light|dark  Emulate CSS prefers-color-scheme (dark / light UI)
  --desktop           Include a desktop viewport capture (1440-wide)
  --mobile            Include a mobile viewport capture (390-wide)
                      Default if neither flag: desktop only. Pass both for two images.
  --json              Print one JSON object to stdout (ok, url, files, ...); errors too
  --no-sandbox        Pass --no-sandbox to Chromium (often needed in Docker/CI)
  --disable-setuid-sandbox  Pass --disable-setuid-sandbox to Chromium
  --ignore-certificate-errors  Accept invalid/self-signed TLS (local HTTPS dev)
  -h, --help          Show this message

Use only one of --bearer-token or --http-basic. Tokens in argv may be visible to
other processes; prefer env: --bearer-token "$MY_TOKEN"
`);
}

function validateWaitUntil(v) {
  const n = String(v).trim().toLowerCase();
  if (!WAIT_UNTIL_VALUES.has(n)) {
    throw new Error(
      `--wait-until must be one of: ${[...WAIT_UNTIL_VALUES].join(", ")}`
    );
  }
  return n;
}

function validatePrefersColorScheme(v) {
  const n = String(v).trim().toLowerCase();
  if (!PREFERS_COLOR_SCHEME_VALUES.has(n)) {
    throw new Error(
      `--prefers-color-scheme must be light or dark`
    );
  }
  return n;
}

function buildChromeArgs(opts) {
  const args = [];
  if (opts.chromeNoSandbox) args.push("--no-sandbox");
  if (opts.chromeDisableSetuidSandbox) args.push("--disable-setuid-sandbox");
  if (opts.chromeIgnoreCertificateErrors) {
    args.push("--ignore-certificate-errors");
  }
  return args;
}

function parseArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    process.exit(0);
  }

  const positionals = [];
  const opts = {
    outDir: path.join(projectRoot, ".local-screenshot", "output"),
    prefix: null,
    bearerToken: null,
    httpBasic: null,
    waitSeconds: null,
    captureDesktop: false,
    captureMobile: false,
    waitUntil: "networkidle2",
    waitForSelector: null,
    json: false,
    chromeNoSandbox: false,
    chromeDisableSetuidSandbox: false,
    chromeIgnoreCertificateErrors: false,
    prefersColorScheme: null,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--bearer-token") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--bearer-token requires a token");
      opts.bearerToken = v;
      continue;
    }
    if (a === "--http-basic") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--http-basic requires user:password");
      const idx = v.indexOf(":");
      if (idx < 0) {
        throw new Error("--http-basic must be user:password (first colon separates password)");
      }
      opts.httpBasic = { username: v.slice(0, idx), password: v.slice(idx + 1) };
      continue;
    }
    if (a === "--out-dir") {
      const v = argv[++i];
      if (!v) throw new Error("--out-dir requires a directory path");
      opts.outDir = path.resolve(projectRoot, v);
      continue;
    }
    if (a === "--prefix") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--prefix requires a value");
      opts.prefix = sanitizePrefix(v);
      continue;
    }
    if (a === "--wait") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--wait requires seconds");
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error("--wait must be a non-negative number");
      }
      opts.waitSeconds = n;
      continue;
    }
    if (a === "--wait-until") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--wait-until requires a value");
      opts.waitUntil = validateWaitUntil(v);
      continue;
    }
    if (a === "--wait-for-selector") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--wait-for-selector requires a CSS selector");
      opts.waitForSelector = v;
      continue;
    }
    if (a === "--prefers-color-scheme") {
      const v = argv[++i];
      if (v === undefined) {
        throw new Error("--prefers-color-scheme requires light or dark");
      }
      opts.prefersColorScheme = validatePrefersColorScheme(v);
      continue;
    }
    if (a === "--json") {
      opts.json = true;
      continue;
    }
    if (a === "--no-sandbox") {
      opts.chromeNoSandbox = true;
      continue;
    }
    if (a === "--disable-setuid-sandbox") {
      opts.chromeDisableSetuidSandbox = true;
      continue;
    }
    if (a === "--ignore-certificate-errors") {
      opts.chromeIgnoreCertificateErrors = true;
      continue;
    }
    if (a === "--desktop") {
      opts.captureDesktop = true;
      continue;
    }
    if (a === "--mobile") {
      opts.captureMobile = true;
      continue;
    }
    if (a.startsWith("--")) {
      throw new Error(`Unknown flag: ${a}`);
    }
    positionals.push(a);
  }
  if (positionals.length > 1) {
    throw new Error("Expected at most one URL or HTML path (non-flag argument)");
  }
  const out = { target: positionals[0] ?? null, ...opts };
  if (out.bearerToken && out.httpBasic) {
    throw new Error("Use only one of --bearer-token or --http-basic");
  }
  if (!out.captureDesktop && !out.captureMobile) {
    out.captureDesktop = true;
  }
  return out;
}

function sanitizePrefix(s) {
  const t = String(s)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!t) throw new Error("--prefix must contain at least one letter, digit, underscore, or hyphen");
  return t;
}

function resolveTarget(raw) {
  if (!raw) {
    const pagePath = path.join(projectRoot, "index.html");
    return {
      pageUrl: pathToFileURL(pagePath).href,
      fileCheck: true,
      label: path.basename(pagePath, path.extname(pagePath)) || "page",
    };
  }

  const trimmed = raw.trim();

  if (/^https?:\/\//i.test(trimmed)) {
    return {
      pageUrl: trimmed,
      fileCheck: false,
      label: urlToLabel(trimmed),
    };
  }

  if (trimmed.startsWith("file://")) {
    return {
      pageUrl: trimmed,
      fileCheck: false,
      label: urlToLabel(trimmed),
    };
  }

  if (
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(trimmed) ||
    /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(trimmed)
  ) {
    const withScheme = `http://${trimmed}`;
    return {
      pageUrl: withScheme,
      fileCheck: false,
      label: urlToLabel(withScheme),
    };
  }

  const abs = path.resolve(projectRoot, trimmed);
  return {
    pageUrl: pathToFileURL(abs).href,
    fileCheck: true,
    label: path.basename(abs, path.extname(abs)) || "page",
  };
}

function urlToLabel(urlString) {
  try {
    const u = new URL(urlString);
    if (u.protocol === "file:") {
      const base = path.basename(u.pathname) || "page";
      return base.replace(/\.[^.]+$/, "") || "page";
    }
    let host = u.hostname.replace(/\./g, "-");
    if (u.port) host += `-${u.port}`;
    const parts = u.pathname.replace(/\/$/, "").split("/").filter(Boolean);
    const seg = parts.length
      ? parts[parts.length - 1].replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 40)
      : "";
    return seg ? `${host}-${seg}` : host;
  } catch {
    return "screenshot";
  }
}

async function main() {
  let pageUrl = null;
  let jsonOutput = false;

  try {
    const {
      target,
      outDir,
      prefix,
      bearerToken,
      httpBasic,
      waitSeconds,
      captureDesktop,
      captureMobile,
      waitUntil,
      waitForSelector,
      json,
      chromeNoSandbox,
      chromeDisableSetuidSandbox,
      chromeIgnoreCertificateErrors,
      prefersColorScheme,
    } = parseArgs(process.argv);

    const chromeArgs = buildChromeArgs({
      chromeNoSandbox,
      chromeDisableSetuidSandbox,
      chromeIgnoreCertificateErrors,
    });

    jsonOutput = json;

    const resolved = resolveTarget(target);
    pageUrl = resolved.pageUrl;
    const { fileCheck, label } = resolved;

    if (fileCheck) {
      const filePath = new URL(pageUrl);
      if (filePath.protocol !== "file:") {
        throw new Error(`Expected file URL for local check, got ${pageUrl}`);
      }
      const localPath = fileURLToPath(filePath);
      if (!fs.existsSync(localPath)) {
        throw new Error(`Could not find file at ${localPath}`);
      }
    }

    function outputFilename(variant) {
      if (prefix) {
        return `${prefix}-${variant}.png`;
      }
      return `${label}-${variant}-${stamp}.png`;
    }

    fs.mkdirSync(outDir, { recursive: true });

    const files = {};
    if (captureDesktop) {
      files.desktop = path.join(outDir, outputFilename("desktop"));
    }
    if (captureMobile) {
      files.mobile = path.join(outDir, outputFilename("mobile"));
    }

    async function applyAuth(page) {
      if (!/^https?:/i.test(pageUrl)) return;
      if (bearerToken) {
        await page.setExtraHTTPHeaders({ Authorization: `Bearer ${bearerToken}` });
      }
      if (httpBasic) {
        await page.authenticate(httpBasic);
      }
    }

    async function applyPrefersColorScheme(page) {
      if (!prefersColorScheme) return;
      await page.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: prefersColorScheme },
      ]);
    }

    function waitAfterNavigationMs(variant) {
      if (waitSeconds != null) {
        return waitSeconds * 1000;
      }
      return variant === "desktop" ? 1000 : 900;
    }

    async function sleep(ms) {
      await new Promise((r) => setTimeout(r, ms));
    }

    async function navigateAndSettle(page, variant) {
      await page.goto(pageUrl, {
        waitUntil,
        timeout: NAV_TIMEOUT_MS,
      });
      if (waitForSelector) {
        await page.waitForSelector(waitForSelector, { timeout: NAV_TIMEOUT_MS });
      }
      await sleep(waitAfterNavigationMs(variant));
    }

    const browser = await puppeteer.launch({
      headless: true,
      args: chromeArgs,
    });

    const fileEntries = [];

    try {
      if (captureDesktop) {
        const page = await browser.newPage();
        await applyAuth(page);
        await page.setViewport({ width: 1440, height: 920, deviceScaleFactor: 2 });
        await applyPrefersColorScheme(page);
        await navigateAndSettle(page, "desktop");
        await page.screenshot({ path: files.desktop, fullPage: true });
        fileEntries.push({
          variant: "desktop",
          path: path.resolve(files.desktop),
        });
        await page.close();
      }

      if (captureMobile) {
        const mobile = await browser.newPage();
        await applyAuth(mobile);
        await mobile.setViewport({
          width: 390,
          height: 844,
          isMobile: true,
          deviceScaleFactor: 2,
        });
        await applyPrefersColorScheme(mobile);
        await navigateAndSettle(mobile, "mobile");
        await mobile.screenshot({ path: files.mobile, fullPage: true });
        fileEntries.push({
          variant: "mobile",
          path: path.resolve(files.mobile),
        });
        await mobile.close();
      }
    } finally {
      await browser.close();
    }

    if (jsonOutput) {
      console.log(
        JSON.stringify({
          ok: true,
          url: pageUrl,
          files: fileEntries,
          waitUntil,
          waitForSelector: waitForSelector ?? null,
          prefersColorScheme: prefersColorScheme ?? null,
          chromeArgs,
        })
      );
    } else {
      console.log("Screenshots created:");
      fileEntries.forEach((f) => console.log(`- ${f.path}`));
    }
  } catch (err) {
    if (jsonOutput || process.argv.includes("--json")) {
      console.log(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          url: pageUrl,
        })
      );
      process.exit(1);
    }
    throw err;
  }
}

await main();
