# lib/surface — what serves, draws and follows a page

The layer above the record and below the extensions: everything a page needs from the first byte of
its request to the last frame of its stream. `lib/README.md` owns the module-by-module inventory;
this file is the map of the four directories and the one question each answers.

## Four directories, four questions

- [`web/`](./web/README.md) — **how a page looks**: the tokens, reset, media answers, shell,
  `bf-*` components and the `pageSheet` that lays them down in five layers. A page's own rules are
  the last layer; there is no second palette, focus ring or dialog in `web/`'s address.
- [`page/`](./page/README.md) — **how a document is assembled**: `pageFrame` and `appHead`, the
  atoms (`docHead`, `dialog`, `tabs`, `liveBadge`), the class tables, the client runtime, and the
  fragment `bundle()` that turns typed page source into the script a browser runs.
- [`http/`](./http/) — **how a request is answered**: the envelope guards (method, `Host`,
  `Origin`, JSON body), the response builders and shared headers (CSP, `Permissions-Policy`,
  no-store / no-cache, weak ETags, gzip negotiation), loopback path parsing, the mount contract and
  the per-call bearer token.
- [`stream/`](./stream/README.md) — **how a page stays current**: the server registry that keeps
  open SSE sinks keyed by caller and the client state machine (`connecting`, `live`, `reconnecting`,
  `dead`) that every served page folds its stream through.

[`tui/`](./tui/README.md) is the sibling surface for the terminal, sharing the same token-to-role
discipline; [`browser.ts`](./browser.ts) only opens a URL in the default browser and holds no page
state.

## What a page composes

A served page is a document assembled by `pageFrame` or `pageSheet`, answered by one of the page
routers (Plan review, Code Review, Browse, Team Board/Desk) under the loopback `serve` server. Its
stylesheet is a single same-origin file (`PAGE_CSS_PATH`, `/app.css`) served with a weak ETag and
`Cache-Control: no-cache`, not inline markup — the page's CSP allows `style-src 'self'` and no
inline style attribute. Theme slots arrive through `/theme.js`, which `serve` rewrites per session
and serves through the same cacheable asset response as the page's client script and kit modules.

The data path stays one shape: the server renders HTML with a JSON island (or a client-rendered
shell) carrying no trusted markup from model or file text, the browser paints through `textContent`
and the shared client runtime, and writes go through token-guarded routes with a stale-preview
conflict check. Nothing in `surface/` reads the record or session state; the extensions hand it
plain values. The TUI kit composes Pi's own UI primitives (`@earendil-works/pi-tui`) and theme/glyph
types (`@earendil-works/pi-coding-agent`), and no surface module imports `lib/record/`.
The kit is base-owned and names no facet: the plan review ships in base, and facet pages (code
browse/review, team board/desk) mount their own routers and stylesheets from their packs while
importing the same kit, so a missing facet removes only its page.

## Where a new rule belongs

A look rule goes in `web/` as a token or a `bf-*` component; a document structure or shared browser
helper goes in `page/` (declared by the pages that reach it, per `lib/README.md`); a request policy
goes in `http/` once and is applied by every router; a liveness rule goes in `stream/` as a
transition, with the page supplying only its words. A page keeps its own markup, wording, class
names and stylesheet, and imports the kit — never the other page.
