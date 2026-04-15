# screenshot.js — reference for agents and automation

This file is a **feature catalog** for `screenshot.js`: how to invoke it, what each flag does, and copy-paste examples. Install deps with `npm install` in the repo.

**Global command (optional):** after `npm install`, run `npm link` in this repo to get a `screenshot-js` command on your PATH (same flags). Output paths and `./index.html` use your **current working directory**.

**Command shape:**

```bash
screenshot-js [options] [url-or-html-path]
# or, from the repo:
node screenshot.js [options] [url-or-html-path]
```

- **One optional positional** URL or path. **Flags may appear before or after** the URL.
- **Help:** `screenshot-js --help` or `node screenshot.js --help` (`-h`).

---

## 1. What the tool does

1. Launches headless Chromium (Puppeteer).
2. For each requested viewport (**desktop** and/or **mobile**), opens a **new page**, navigates to the target, then:
   - `goto` with `--wait-until` (default `networkidle2`, timeout 60s)
   - optional `--wait-for-selector` (60s timeout)
   - optional `--wait` seconds (or built-in ~1s desktop / ~0.9s mobile if `--wait` omitted)
3. Saves **full-page** PNGs to disk.
4. Prints human lines **or** a single JSON line on stdout (`--json`). Exit code **1** on failure when using `--json` (and JSON error on stdout).

**Viewports (fixed in code):** desktop 1440×920, mobile 390×844 (mobile uses `isMobile: true`), `deviceScaleFactor: 2`.

---

## 2. Target (`url-or-html-path`) — optional

| You pass | Meaning |
|----------|---------|
| *(nothing)* | `index.html` in the **current working directory** (must exist). |
| `https://…` / `http://…` | That URL. |
| `localhost:3000` / `127.0.0.1:8080` / `[::1]:…` | Rewritten to `http://…`. |
| `./foo.html` or absolute path | Resolved to a `file://` URL; file must exist. |
| `file:///…` | Used as-is. |

---

## 3. All flags (quick reference)

| Flag | Value | Effect |
|------|--------|--------|
| `--out-dir` | directory | Output folder (default `.local-screenshot/output`, resolved from cwd). |
| `--prefix` | string | Stable filenames: `{prefix}-desktop.png`, `{prefix}-mobile.png` (no timestamp; overwrites). Allowed chars: letters, digits, `_`, `-`. |
| `--desktop` | — | Include desktop capture. |
| `--mobile` | — | Include mobile capture. |
| *(neither)* | — | **Default: desktop only** (same as only `--desktop`). |
| `--bearer-token` | token | Sets `Authorization: Bearer …` on http(s) requests. **Mutually exclusive with `--http-basic`.** |
| `--http-basic` | `user:password` | HTTP Basic auth; **only the first `:`** splits user vs password. **Mutually exclusive with `--bearer-token`.** |
| `--wait` | seconds | Extra delay after navigation (+ optional selector) before screenshot. Decimals OK. If omitted, defaults ~1s (desktop) / ~0.9s (mobile) per capture. |
| `--wait-until` | event | `load` \| `domcontentloaded` \| `networkidle0` \| `networkidle2` (default **`networkidle2`**). |
| `--wait-for-selector` | CSS selector | After `goto`, wait until element exists (60s). |
| `--prefers-color-scheme` | `light` \| `dark` | Emulate CSS `prefers-color-scheme` before navigation (themed dark/light UI). |
| `--json` | — | Single JSON object on stdout; errors too; `chromeArgs` listed on success. |
| `--no-sandbox` | — | Passes `--no-sandbox` to Chromium. |
| `--disable-setuid-sandbox` | — | Passes `--disable-setuid-sandbox` to Chromium. |
| `--ignore-certificate-errors` | — | Passes `--ignore-certificate-errors` (self-signed / bad TLS). |
| `-h`, `--help` | — | Help text; exits 0. |

**Chromium:** Extra launch args are **empty by default**. Add only the flags you need (Docker often uses `--no-sandbox` and `--disable-setuid-sandbox`).

---

## 4. JSON output contract (`--json`)

**Success (one line):**

```json
{
  "ok": true,
  "url": "https://example.com/",
  "files": [
    { "variant": "desktop", "path": "/abs/path/to/prefix-desktop.png" }
  ],
  "waitUntil": "networkidle2",
  "waitForSelector": null,
  "prefersColorScheme": null,
  "chromeArgs": []
}
```

**Failure (one line, exit code 1):**

```json
{
  "ok": false,
  "error": "message",
  "url": "https://…" | null
}
```

`url` may be `null` if the error happens before the target is resolved.

---

## 5. Showcase — copy-paste recipes

**Minimal — local `index.html`, desktop only, timestamped filenames**

```bash
node screenshot.js
```

**Public HTTPS, desktop only, stable paths for agents**

```bash
node screenshot.js --prefix latest https://example.com
```

**Desktop + mobile, stable names**

```bash
node screenshot.js --desktop --mobile --prefix latest https://example.com
```

**Mobile only**

```bash
node screenshot.js --mobile --prefix mobile https://example.com
```

**Custom output directory**

```bash
node screenshot.js --out-dir ./shots --prefix run1 https://example.com
```

**SPA / noisy network — finish on DOM, wait for app root, then pause**

```bash
node screenshot.js --wait-until domcontentloaded --wait-for-selector "#root" --wait 2 --prefix spa http://localhost:5173
```

**Dark theme (emulated `prefers-color-scheme: dark`)**

```bash
node screenshot.js --prefers-color-scheme dark --prefix dark https://example.com
```

**Bearer token (use env to avoid leaking token in shell history)**

```bash
node screenshot.js --bearer-token "$TOKEN" --prefix auth https://api.example.com/ui
```

**HTTP Basic (password can contain `:` after the first colon)**

```bash
node screenshot.js --http-basic 'user:pass' --prefix p https://staging.example.com/
```

**JSON for scripting — parse stdout as JSON**

```bash
node screenshot.js --json --prefix out https://example.com
```

**Docker / CI — sandbox flags + optional bad TLS**

```bash
node screenshot.js --no-sandbox --disable-setuid-sandbox --ignore-certificate-errors --prefix local https://localhost:3443
```

**Combined: JSON, both viewports, SPA-friendly wait, stable files**

```bash
node screenshot.js --json --desktop --mobile --prefix latest \
  --wait-until domcontentloaded --wait-for-selector "main" --wait 1.5 \
  https://example.com
```

---

## 6. Pitfalls (for agents)

1. **`--bearer-token` and `--http-basic`** cannot be used together.
2. **Auth and Bearer headers** apply only to **http(s)**; not used for `file://`.
3. **Default is desktop only** — add `--mobile` or `--desktop --mobile` explicitly when you need mobile.
4. **No Chromium hardening flags by default** — add `--ignore-certificate-errors` for typical local HTTPS dev certs.
5. **`--prefix`** overwrites the same files each run; timestamps are only used when `--prefix` is omitted.
6. **Navigation timeout** is 60s for `goto` and for `wait-for-selector`.

---

## 7. Output files

- Default directory: `.local-screenshot/output/`.
- Names: `{prefix}-desktop.png` / `{prefix}-mobile.png` with `--prefix`, else `{label}-{variant}-{iso-timestamp}.png`.

---

*This document mirrors `screenshot.js` behavior; if something disagrees with the code, the code wins.*
