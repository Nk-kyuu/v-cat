# PROJECT.md — VCAT Flipbook

> **Read this first.** Static flipbook site that renders one PDF (`public/book.pdf`) as a page-turning
> book. No backend, no database, no upload. Owner-facing docs (Thai) are in `README.md`.

## 1. What it is

- Online reader for the Thai VCAT assessment manual (Mahidol University), 30 A4 pages, but the code is
  book-agnostic: swap `public/book.pdf`, optionally edit `book.config.ts`, redeploy.
- Desktop: two-page spread with a realistic page curl. Narrow / portrait screens: one page at a time.
- Zoom, fullscreen, thumbnails (+ PDF bookmarks tab when present), QR code of the page URL with PNG download.

## 2. Repo layout

| Path | Purpose |
| --- | --- |
| `public/book.pdf` | The book. Copied as-is to `dist/`. |
| `book.config.ts` | `title`, `description`, `pdf`, `cover`, `shareUrl` — read by the app and by `vite.config.js` (HTML meta). |
| `index.html` | Static shell: SVG icon sprite, header, stage, toolbar, `<dialog>`s (drawer, QR). Loader/toolbar exist before JS. |
| `src/main.ts` | Boot: open PDF, build views, wire toolbar/keyboard/hash/fullscreen/pinch, error screens. |
| `src/pdf.ts` | pdf.js (legacy build) setup, `renderPage`, canvas→WebP/JPEG blob, error classification. |
| `src/renderer.ts` | `PageRenderer`: lazy, prioritised, one-at-a-time page/thumbnail rendering; blob-URL cache (96 MB cap). |
| `src/flipbook.ts` | `Flipbook` view: StPageFlip wrapper (sizing, orientation, cover centring, idle throttling, slow-device fallback). |
| `src/scrollview.ts` | `ScrollView` fallback view (vertical list). Used when the flip effect is unsupported or `?view=scroll`. |
| `src/zoom.ts` | `ZoomView`: overlay with native scrolling, sharp re-render at zoom, drag-pan, double-tap. |
| `src/drawer.ts` | Thumbnails (laid out as spreads) + outline tab. |
| `src/share.ts` | QR dialog, copy link, PNG download (qrcode lib is lazy-loaded). |
| `src/view.ts`, `src/dom.ts`, `src/env.d.ts` | View interface, DOM helpers, globals + page-flip type declarations. |
| `vite.config.js` | `base: './'`, PDF content hash → `__PDF_VERSION__`, HTML placeholders, copies pdf.js data to `dist/pdfjs/`. |
| `wrangler.jsonc` | Cloudflare **Pages** deploy config: project `v-cat` (= `v-cat.pages.dev`, the URL in printed QRs — never rename), `pages_build_output_dir: ./dist`. Pages serves `public/404.html` as a real 404. |
| `public/_headers`, `public/404.html` | Cache/security headers (honoured by Cloudflare); real 404 so a missing PDF isn't masked by an `index.html` fallback. |
| `.github/workflows/deploy-github-pages.yml` | Build on push to `main`; deploys only if GitHub Pages is enabled. |

## 3. Stack & commands

Vite 8 (rolldown) · TypeScript 7 (`tsc` native) · pdfjs-dist 6 (legacy build) · page-flip 2.0.7 · qrcode 1.5 ·
@fontsource/ibm-plex-sans-thai · wrangler 4.146.0 (dev, exact). Node ≥ 22.12 (`.nvmrc` = 22).

| Command | |
| --- | --- |
| `npm run dev` | dev server :5173 |
| `npm run build` | `dist/` (no type-check, so hosting builds stay simple) |
| `npm run preview` | serve `dist/` :4173 |
| `npm run check` | `tsc --noEmit` |
| `npm run deploy` | build + `wrangler pages deploy --branch main` (needs `npx wrangler login` once per machine). Wrangler is an exact-pinned devDependency so the tool that runs with Cloudflare credentials is lockfile/integrity-pinned — bump it deliberately. |

No automated test suite. Verified manually with headless Chrome (puppeteer) across phone/tablet/desktop sizes,
touch, keyboard, zoom, QR decode, error states, sub-folder hosting.

## 4. Architecture notes

- **Views** implement `View` (`visible()`, `pageSize()`, `next/prev/goTo`, …). `main.ts` only talks to the interface;
  `ZoomView` and `Drawer` sit on top of whichever view is active.
- **Rendering**: views call `renderer.want([{index, width}])` with the current spread first, then neighbours; the list is
  replaced on every turn, so nothing far away is ever rendered. Pages are `<img>` with blob URLs (not canvas) because
  page-flip clones page elements in portrait mode and a cloned canvas is blank.
- **Orientation**: `Flipbook.wantPortrait()` picks single page when a spread would be < 75 % of the single-page height;
  forced into page-flip through `settings.minWidth` (1 vs 100 000).
- **URL**: `#page=N` (1-based) mirrors the visible page; QR/share URL strips hash/query (`share.ts → bookUrl()`).

## 5. Conventions & gotchas

- page-flip internals are patched/used (`drawFrame`, `finishAnimation`, `touchPoint`, `isUserTouch`…). Safe only
  because the package is frozen at 2.0.7 — re-check `node_modules/page-flip/src` before upgrading.
- page-flip's injected CSS loads after ours: override with doubled selectors (`.book__flip.stf__parent`).
- `drawFrame` is throttled to run only while something moves; anything that changes pages without an animation must
  call `wake()` (done in `goToSpread`, `resize`, `changed`).
- `next()/prev()` call `settle()` first, otherwise a quick second click is swallowed.
- pdf.js data URLs (`cMapUrl`, …) must be absolute: the worker resolves them relative to itself.
- Pinch is captured on `window` (capture phase) so page-flip never sees two-finger touches.
- Keep `base: './'` — the same build must work at a domain root and under `/<repo>/` on GitHub Pages.

## 6. Status & where to go next

- Done: all requested features, responsive layout, fallbacks, error screens, Cloudflare/GitHub Pages config, README.
- **Live:** https://v-cat.pages.dev — Cloudflare Pages project `v-cat` (Direct Upload), deployed with `npm run deploy`.
  The earlier Worker at `v-cat.tinysteps.workers.dev` was deleted (account subdomain looked odd in the URL).
  New Pages projects are auto-delegated to Workers by wrangler ≥ 4.14x; this one was created with
  `wrangler pages project create --force` once — later commands target Pages directly, no `--force` needed.
  Cloudflare serves no HTTP range responses there, so pdf.js downloads the whole PDF before page 1 (loader shows %).
- Wrangler's auto-setup (Oct 2026) tried to add `@cloudflare/vite-plugin` + SPA fallback; removed on purpose — don't re-add.
- Direct Upload Pages projects can't be linked to Git in the dashboard; deploy-on-push would need a GitHub Action + API token.
- GitHub: `origin` → `github.com/Nk-kyuu/v-cat` returned "Repository not found" (not created yet or private without
  local credentials); nothing pushed.
- Ideas (not requested): Open Graph cover image generated at build, text selection/search layer, PWA offline.
