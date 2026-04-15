# screenshot.js

Small Puppeteer helper so an LLM (or you) can capture browser screenshots while iterating on a UI—local HTML, dev servers, or any public URL.

**LLM / automation:** see **[`LLM.md`](./LLM.md)** for a full flag list, JSON contract, execution flow, and copy-paste examples.

## Setup

- Node.js 18+ recommended
- From this directory: `npm install` (installs Puppeteer)

Run from the project root (where `index.html` lives if you use the default without arguments).

### Run from anywhere (global CLI)

After `npm install` in this repo:

```bash
npm link
```

That installs a `screenshot-js` command on your PATH (points at this checkout). Then from **any directory**:

```bash
screenshot-js https://example.com
screenshot-js --prefix latest --desktop --mobile http://localhost:3000
```

Paths and `./index.html` are resolved from your **current working directory**, not from where the package lives.

To remove the link: `npm unlink -g screenshot-js` (or `npm unlink screenshot-js` from this folder, depending on npm version).

**Alternative without linking:** from anywhere, run the file by absolute path:

```bash
node /path/to/screenshot.js/screenshot.js --prefix latest https://example.com
```

Or `npx` if you publish or use a git dependency (not needed for local `npm link`).

## Usage

```bash
node screenshot.js                    # screenshot ./index.html (file URL)
node screenshot.js https://example.com
node screenshot.js http://localhost:3000
node screenshot.js localhost:3000   # same as http://localhost:3000
node screenshot.js ./other.html       # relative path → file URL
node screenshot.js file:///absolute/path/to/page.html
node screenshot.js --help              # or -h: print options and exit
```

**Which viewports:** **`--desktop`** and **`--mobile`** pick what gets captured. If you pass **neither**, only **desktop** runs (one PNG). Pass **`--mobile`** alone for only mobile. Pass **both** for two PNGs (same as before this flag existed).

**Stable paths (same filenames every run):** pass `--prefix` so outputs use fixed names like `{prefix}-desktop.png` / `{prefix}-mobile.png` (no timestamp; overwritten each run). Optionally set `--out-dir` (default: `.local-screenshot/output`).

```bash
node screenshot.js --prefix latest https://example.com          # desktop only (default)
node screenshot.js --mobile --prefix latest https://example.com
node screenshot.js --desktop --mobile --prefix latest https://example.com
node screenshot.js --out-dir ./shots --prefix review http://localhost:3000
```

Flags can go before or after the URL.

**Default:** no argument loads `index.html` in the current working directory (same as before). The file must exist.

**Remote / dev servers:** pass an `http://` or `https://` URL. Puppeteer loads it like a normal browser (localhost, LAN IPs, and public sites all work).

### Chromium launch flags

Optional flags forward the matching Chromium arguments (nothing is passed by default):

| Flag | Chromium argument |
|------|---------------------|
| `--no-sandbox` | `--no-sandbox` — common in **Docker** / locked-down CI when the sandbox cannot be used |
| `--disable-setuid-sandbox` | `--disable-setuid-sandbox` — often paired with `--no-sandbox` in containers |
| `--ignore-certificate-errors` | `--ignore-certificate-errors` — **self-signed or misconfigured HTTPS** (local dev); weakens TLS validation |

Combine as needed, e.g. `node screenshot.js --no-sandbox --disable-setuid-sandbox --ignore-certificate-errors https://localhost:3443`.

**Shorthand:** `localhost:3000` and `127.0.0.1:8080` (with optional path) are rewritten to `http://…` so you do not have to type the scheme.

### Authentication (http/https only)

Use **one** of these; they are ignored for `file://` pages.

| Flag | Use when |
|------|----------|
| `--http-basic user:password` | The site uses **HTTP Basic** auth (browser login prompt, or `net::ERR_INVALID_AUTH_CREDENTIALS` without a token). Only the **first** `:` splits username from password; the rest belongs to the password. |
| `--bearer-token <token>` | The app expects **`Authorization: Bearer …`** on requests (common for API gateways and some private UIs). |

Examples:

```bash
node screenshot.js --http-basic 'admin:secret' https://containers.homek8s.com/
node screenshot.js --bearer-token "$TOKEN" https://api.example.com/dashboard
```

Do not pass both flags. Putting secrets on the command line can expose them in shell history and process listings; prefer environment variables (e.g. `--bearer-token "$HOMELAB_TOKEN"`).

### Navigation timing

**`--wait-until <event>`** — When Puppeteer considers navigation finished. One of: `load`, `domcontentloaded`, `networkidle0`, `networkidle2` (default **`networkidle2`**). Use `load` or `domcontentloaded` when `networkidle2` never settles (SPAs, websockets, long polling).

**`--wait-for-selector <css>`** — After navigation, wait until this CSS selector matches (same timeout as navigation, 60s). Useful when the shell mounts after JS runs (`#root`, `[data-ready]`, etc.).

**`--wait <seconds>`** — After navigation (and optional selector wait), wait this many seconds **before** capturing. Decimals are allowed (`--wait 1.5`).

**`--prefers-color-scheme light|dark`** — Emulate the CSS [`prefers-color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme) media feature so `@media (prefers-color-scheme: dark)` / `light` styles apply (dark UI vs light UI). Set **before** navigation on each viewport. Omit the flag to use Chromium’s default.

If you omit `--wait`, the script uses short built-in delays (about 1s after desktop load, 0.9s after mobile). When `--wait` is set, each capture uses that delay after its navigation.

```bash
node screenshot.js --wait-until domcontentloaded http://localhost:3000
node screenshot.js --wait-for-selector "#app" --wait 2 https://example.com
node screenshot.js --prefix latest --wait 2.5 https://example.com
node screenshot.js --prefers-color-scheme dark --prefix theme https://example.com
```

### JSON output (`--json`)

Print a **single JSON object** on stdout (no human-readable lines). On success: `ok`, `url`, `files` (each entry has `variant` and absolute `path`), `waitUntil`, `waitForSelector`, `prefersColorScheme`, `chromeArgs`. On failure: `ok: false`, `error`, and `url` when known. Exit code **1** on error.

```bash
node screenshot.js --json --prefix latest https://example.com
```

## Output

PNG files go under `.local-screenshot/output/` unless you pass `--out-dir`.

By default you get **one** full-page **desktop** capture (1440×920). With **`--mobile`** you can get **mobile** (390×844) instead or in addition (`--desktop --mobile`).

**Naming:** With `--prefix myrun` you get predictable paths like `myrun-desktop.png` / `myrun-mobile.png` for whichever viewports ran. Without `--prefix`, names include a label from the URL plus a timestamp. Paths are printed to the terminal when finished.
