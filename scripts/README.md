# scripts

The dev tooling: the commands `package.json` exposes and the modules they share.
Nothing here ships — `files` in `package.json` decides that — so a change is
judged by `bun run check` and by the assets it writes under `assets/screens/`,
`assets/cards/`, `assets/covers/`, and `assets/tools/`.

## Commands

A name is a verb when the verb is the whole errand (`check`, `format`), or `<verb>:<target>` for
one member of it, so a command says what kind of work it is before it says what it is about.
`package.json` repeats no name twice and no value is a bare alias of another script: a value names
the file it runs, or chains the commands it runs (`check` and `check:all` name `scripts/check.ts`,
which runs the chain itself). Both lists are in one order — each verb's family in the order
`KINDS` declares them, members alphabetical within a family — so `sync:palette` sits beside
`sync:changelog` rather than above `check:format`, and this table reads in the manifest's order.
The surface has one owner, too: no published pack declares `scripts`, because the dev surface is
this workspace's and a pack's manifest is copied into a tarball that ships no `scripts/`.
`test/gates/rules/scripts-surface.ts` holds all four halves — the verbs this surface has, the rule a
value follows, the order, and the single owner.

| Command | What it does |
|---|---|
| `bun run check` | The gate a landing needs: a lock, then `check:format`, `check:types`, and the tests this branch reaches — `bun test --changed=main` plus the 38 files of `test/`, which read the tree rather than import it and so cannot be selected by a graph. It widens to the full sweep on its own when the change is the runner's (`package.json`, `tsconfig.json`, `bun.lock`, `bunfig.toml`, `test/helpers/preload.ts`), when there is no branch to narrow against, or when `git` cannot say — `planFor` in `scripts/check.ts` decides, and `scripts/check.test.ts` holds each answer. The chain runs as two lanes: format and types beside the test commands rather than before them, so a landing pays the slower lane instead of the sum. `--parallel=<n>` is carried into both test commands and nothing else, clamped to four, and a plan nobody asked for takes the machine's cores less one on every test command, capped at four — no run is slower for it, and the full sweep is half the time. A test step that took 30 s or more prints one line naming the flag, measured from the step rather than predicted from the selection. The run ends with one line naming what it ran — the plan `narrowed (this branch's suites + test/)`, or `widened` with the reason — then the command count, the elapsed time, and the step that went red. It is printed last, after both lanes, because a transcript is read through `tail`: the chain above the counts is what a truncating reader loses. There is no browser tier any more: the ordinary plan runs whatever `--changed=main` reaches, all 47 page suites included, and `--all` and every widened answer run the full sweep, so a slow local gate after a new page suite is the layer's cost rather than a list to curate. It used to say "no wrapper": the tests are Bun's, one file at a time, and every CI job and `publish.yml` run the chain. What earned the wrapper is the queue, not convenience: three panes gating at once starved browser suites into 30-second timeouts that were not defects, so a second run prints the holder and its time left and waits, a lock a killed run left is reclaimed, and a nested run does not wait on itself. The file is `<main>/.pi/cache/check.lock`, found through `git rev-parse --git-common-dir`, and the wait line prints that path with the time left — **`rm` it to clear a stuck lock**, after checking the pid it names is gone. The wait is capped so a lock left behind under a pid something else has since reused ends as a refusal naming the file rather than a hang. Before the chain it reclaims the machine's stale browser profiles (`sweep-profiles.ts`), which is the gate collecting what the gate leaves: one line with the count and the bytes when it reclaimed something, nothing on a quiet run. A slice is a directory (`bun run check:suite extensions/team/`), a change is `bun test --changed=main`, and a red run is the one `test/README.md` describes. |
| `bun run check:all` | The same wrapper with `--all`: `check:format`, `check:types`, and the full `bun test` sweep. It is what CI's three-OS matrix, the `compat` job and `publish.yml` run, and what a release owes — a landing pays the narrow `check` instead, and the wrapper widens it by itself when the tree gives it no narrower answer. One script means one lock and one case budget for both names. |
| `bun run check:format` | `biome format .` — the read-only half of `format`, and the first command `check` runs. |
| `bun run check:suite <path…> [--seconds n]` | One localised run, bounded: it starts `bun test` in its own process group, hands it the gate's case budget as `--timeout` (that flag is the only form that reaches a suite's hooks), and signals that group at its deadline — 600 s, or `--seconds` — with SIGTERM, then SIGKILL once a 5 s grace has passed. A `timeout N bun test …` wrapper cannot do this: it signals the command it started, and the `bun test` underneath outlives it, which is how five expired wrappers were found each holding a live child 20 to 80 minutes later (#1726). A SIGINT, SIGTERM or SIGHUP to the door is carried into the group the same way, so a caller that gives up on the call does not orphan the run. A run with no path is refused, because a run of everything is `bun run check`, which queues on `check.lock` and selects its own suites. What the door cannot reach is the run it never saw: a wrapper killed with SIGKILL leaves its group standing, and the next run's `slots:` line names it. |
| `bun run check:types` | `tsc --noEmit`, incremental into `.pi/cache/` — the second command `check` runs. |
| `bun run format` | `biome format --write .`. |
| `bun run verify:boards [--heights n] [--no-chrome] [--resize]` | The live sweep: opens every docked board in a real tmux session at 36, 24 and 18 rows — the default set, which is three runs and a few minutes; `--heights n` runs one height instead — and asserts four things per capture — the title rule names the place, the hint row sits above the closing rule, the closing rule is the last line, and exactly bytefly's two rows (or none, with `--no-chrome`) follow it. A miss at one height is listed under that height and no other. It needs tmux and a terminal, so it is not a phase of `check`: it is a hand run and can stand as a card's `verify`, and it exits non-zero on any miss. Captures are written to `$TMPDIR/boards-live/`. |
| `bun run verify:e2e [web\|tui]` | The paired end-to-end suites: with no argument it typechecks and runs both isolated workspace packages in order — `web-e2e` drives the shipped board page in headless Chrome, and `tui-e2e` drives the real board, plan review and codebase terminal surfaces through a headless `pi-tui` frame without Chrome — and `web` or `tui` restricts the run to one. Each package runs its own `tsc --noEmit` and then its sorted `tests/**/*.e2e.ts` paths through `bun test` at the package's case budget; an unknown argument exits 2 with the usage line. |
| `bun run verify:screens` | Read the record against the renderer: `frames.json` holds the fingerprint of the frame each picture was taken of, and this draws every pinned frame again — through the clock a capture uses — and reports each screen as `fresh`, `stale`, a `missing-picture` (a record with no PNG beside it), an `orphan` (a fingerprint for a screen the registry lost) or `unrecorded` (a screen that pins no size, so there is no frame to record). A picture behind the renderer is printed with the one command that fixes it, `bun run capture:screens <name>`, plus the `bun run sync:docs` the site's copies owe; a `chrome.webp` older than its PNG is named too, because the front page would serve an old hero under a fresh picture. It writes nothing — a fingerprint recorded without a capture is a green claim over a stale picture — and it exits non-zero only where it could compare: the frames are drawn for macOS, so off that platform it says so and compares nothing. |
| `bun run bench:browser` | Run each browser suite on its own and time it against its ceiling in `test/helpers/browser-budget.ts`, with the layer's total held too. Gates the per-file and total ceilings; the headroom in each number is what a loaded machine needs. |
| `bun run bench:load` | Report what a load costs, per extension: the local modules its entry evaluates at registration, how many of them are `lib/` and how many another entry pays again, and what that graph costs to import. Gates the graph only; the timings are a pre-release reading. |
| `bun run bench:render` | Render 500 and 2000 tool blocks at 80 and 120 columns through the real renderers and report lines, median/p95 frame time, heap per frame, and memo hits. Gates determinism; the timings are a pre-release reading. |
| `bun run render:tools <list\|render\|html\|gallery\|tools>` | The tool-renderings CLI: `list` names every rendering, `render <name> --width n` prints one block as ANSI on any OS, `html <out>` writes the gallery page, and `gallery <out>` / `tools <dir>` capture PNGs with Playwright driving the local Chrome; `capture:tool-pngs` is the one with its asset path filled in. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:board [--out <dir>]` | Render the board page and capture both tabs as full-page PNGs with Playwright driving the local Chrome. It starts the shipped board server over a fixture store in a temporary directory, so the image never names a real checkout; `--out`, `--width`, `--scale`, `--theme light\|dark`, `--wait`, and `--dialog card` (the card dialog — card 1, the fixture's fullest record — instead of the two tabs) tune the shot. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:cards [flow\|graphic\|board\|team\|parallel\|triage\|wechat\|ends\|release\|split\|black-box-hero\|black-box-tail\|agent-team-hero\|team-workflow]` | Capture the posting cards at 2× by default: the plan pair — `assets/cards/plan-flow.html`, prose-led, and `plan-flow-graphic.html`, graphic-led — the board four — `board.html`, the five lanes, one card's atoms and the lead's round, `board-team.html`, the three `team` verbs, `board-parallel.html`, three cards planned side by side and then executed side by side, each row crossing the `approve` and `review` lines, and `board-triage.html`, the lead reading 17 open cards once and sorting them into the waves that card then runs — `wechat.html`, one Pi session drawn between its two windows, the terminal and the phone — and `ends.html`, the set's product poster — three windows on one session in which the browser widens what the terminal shows and WeChat widens where it takes input, and the only card drawn at 1200×1500, the tallest frame a timeline shows uncropped, so it stops a feed reader who has never run the pack. `release.html`, the version poster — the five things a signature reads instead of a diff, over the release's own counts, for the version whose announcement it posts with. `split.html`, the packaging poster — the one install splitting into four, a column per package with the scoped name it installs as and the all-in-one still in the footer. `black-box-hero.html` and `black-box-tail.html` are the article's two figures: the box with five reads pointing back out of it, and the five lines in which a red suite read as a green gate. `agent-team-hero.html` is the second article's figure: three columns — the board, the bus, the seat — with the four moves a card makes under it. `team-workflow.html` is the workflow poster: three swimlanes — team, lead/seat, person — over the card's five stages, with the two pen gates marked. Naming cards captures only those, and `-o` names the output for a single card; `--scale` and `--wait` tune the shot, and a card whose content outgrows its box fails the run instead of being captured clipped. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:codebase [-o <file>] [--width 1280] [--scale 2] [--theme light\|dark] [--view browse\|review\|file]` | Render the codebase page over a generated repository and capture it as a full-page PNG with Playwright driving the local Chrome — one page, three drawings, one fixture — `scripts/shots/codebase.ts` draws all three from one served mount. The repository is built in a temporary directory and served through the shipped mount, so the images never name a real checkout. `--view browse` (the default) is the tree and its listing; `--view review` is the diff, with two comments posted through the page's own write route and one file marked reviewed, so the image shows a review rather than an empty page; `--view file` is the review page in its whole-file mode — one changed file's whole text in the pane the diff was in, landing on the line the shot names, with the rail and the comparison still around it. The three write `codebase-browse.png`, `codebase-review.png` and `codebase-file.png`, and the diff and file frames are shot with `--theme light` so the assets do not follow the machine's theme. `--scale 2` is the default, so a docs tag names the display size. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:covers [black-box]` | Capture an article's header image as a full-page PNG with Playwright driving the local Chrome: a 1600×900 box under `assets/covers/`, at 2× by default so the header stays crisp where a reader scales it. A cover sizes itself in `assets/covers/covers.css`, so `--width` is refused; `-o` names one file, and a cover whose content outgrows its box fails the run with the measured size instead of being captured clipped. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:plan` <plan.md> | Render one plan through the browser review page and capture it as a full-page PNG with Playwright driving the local Chrome, for checking a plan's Markdown layout. `-o`, `--width`, `--scale`, `--theme light\|dark` and `--wait` tune the shot; `--as owner\|viewer` picks the owner's page or the read-only view `/plan list`'s Enter opens, which has no control that writes and refuses `--draft`; `--draft <text>` starts the tab with one unsaved comment, the state a reload restores; `--save` presses Save feedback before the shot, so the frame shows the round Pi owns; and `--revision <plan.md>` starts serving a second plan after a pause, so the page follows a revision the way it follows a `present`. `--design <file>`, `--select`, `--intent` and `--assert` install and check a preview. `assets/screens/plan-review.png` is 1280×3254 at `--scale 1`, and doubled that is 6508 — 2,412 px past a feed's 4,096 px limit — so the sample plan this repository documents is only ever shot at `--scale 1`; a taller plan takes `--scale 1` too, or a crop of the region the shot is about. Set `PI_CHROME` for a non-default Chrome. |
| `bun run capture:screens [name…]` | Regenerate the screenshots and hero under `assets/screens/` (macOS only); naming screens captures only those. Every session frame is one window — 163×46 at Menlo 11, which is 2354×1322, the 16:9 box a post shows whole (the one `assets/cards/` draws itself in) — so the set reads as one terminal and a timeline does not crop it. The `chrome` screen is followed by `assets/screens/chrome.webp`, the front page's lighter copy, encoded from the PNG that capture just wrote — one command writes both, so the derivative cannot name an old version. |
| `bun run capture:tool-pngs` | Regenerate the one-PNG-per-tool files under `assets/tools/` from the same renderings. |
| `bun run report:notes X.Y.Z` | Print one changelog section for `gh release create`. |
| `bun run report:versions` | Print the Pi peer versions this tree resolves to; the compat job records them, and it writes a markdown table to `$GITHUB_STEP_SUMMARY` when GitHub sets one. |
| `bun run sync:changelog` | Make `[Unreleased]` match the cards the range since the newest tag landed: one bullet per card, joined from `card.landing.sha` and the merge that carried it, keeping the window's own lines and naming every commit it could not attribute. It writes the file and nothing else; the cut and its tag are the person's. |
| `bun run sync:design` | Render `themes/bytefly-design.html` from the two theme files through the kit's derivation, and write it only when it changed. The page was hand-written once and drifted a release behind the palette; the committed file is held to a fresh render, so a hand-edit is a red rather than a second opinion. |
| `bun run sync:docs [--dry-run]` | Make `docs/assets/` hold exactly the images the site's pages reference: each one is copied from this repository's `assets/`, a file no page names is removed, and a reference with no source under `assets/` is reported and left alone. `--dry-run` prints the same table and writes nothing. |
| `bun run sync:palette` | Write the palette the three stylesheets copy — `assets/cards/cards.css`, `assets/covers/covers.css` and `docs/assets/css/site.css` — from the kit's own derivation of `themes/bytefly-*.json`. Each value is replaced in place inside its own block, so the site's two `color-mix` tokens, the posters' line alphas and every layout token are left byte for byte: a run on a synced tree writes nothing, and a copy whose declaration a sheet lost is named while the run exits non-zero and writes no file. A recolour in a theme file is carried into all three by that one command; re-drawing the pictures from it is a person's capture. |
| `bun run migrate:config [--project <dir>]` | Move each per-extension `<name>.json` into the shared `bytefly.json`, once per machine and repository; `--dry-run` previews and `--keep` leaves the old files. How it behaves is in [`docs/configuration.md`](../docs/configuration.md#migrating-from-older-versions). |
| `bun run stage:packages [--into <dir>]` | Write what npm would publish, a directory per name: the five tarballs this workspace releases, four packs and the all-in-one that assembles them. npm never packs above a package root, so every facet's `workspace:*` range is answered here: each staged tree holds the sources its name declares, its own README.md — the two root entry READMEs for the all-in-one — the extension pages of the extensions it carries with the screenshots those pages load, a manifest carrying the base pack's version, and the range rewritten to that version. The pages come from one derivation (`shippedPages`), so a pack and the all-in-one cannot disagree about which picture a page names. It writes to `--into`, or a temporary directory, and prints the five paths; `publish.yml` stages into `$RUNNER_TEMP` and hands npm one directory per name. |

### What the gate can say about a picture

A picture's *content* is the one thing no suite here can read: nothing distinguishes a dark PNG shot on
an old canvas from one shot on the current palette, which is how 124 images went stale under a recolour
(#1653) while every test stayed green. So the gate holds what a file can be held to —
`test/pictures.test.ts`, in `bun run check`:

- **the recorded size** — `test/helpers/picture-sizes.json` is the header size of every committed
  picture under `assets/tools`, `assets/cards`, `assets/covers`, `assets/screens` and the site's copies.
  It is a record, not a generator: a recapture that lands at another size reddens, and re-recording is
  the same deliberate act as moving a ratchet;
- **the orphan** — an image in those groups that no record names, and a screen record `verify:screens`
  cannot match to a registered screen or a PNG;
- **the declared pair** — every sized `<img>` in `docs/` and both entry READMEs states its picture's
  size at the scale the capture shoots it (1× for the screens and posters, 2× for the codebase page);
- **the site's copies** — a dry run of `sync:docs` says it would copy and remove nothing.

The recapture is the half nothing stands in for: after a palette change, run each group's command
(`capture:tool-pngs`, `capture:cards`, `capture:covers`, `capture:screens`, `capture:codebase`,
`capture:plan`, `capture:board`), then `sync:docs`, then re-record the sizes.

## Layout

| Path | What it is |
|---|---|
| [`screenshots.ts`](./screenshots.ts) | The capture command: `render <name>` prints one frame as ANSI on any OS, a named screen captures only it, and no argument captures every frame, the hero among them. |
| [`screens/`](./screens/) | The frames: `stories.ts` is the spine — a person's errand, the capabilities it needs, and the pictures that prove them (`proves`), with each capability's package read from `packages/*/extensions/` — `index.ts` is the registry — the `Screen` type and `SCREENS`, one session window per frame, all shot at the same size — `session.ts` draws any of them from a `SessionFrame` (the turn, the rails, the composer or a panel, the footer) and `fixtures/stories/` is the data, so a story is a fixture rather than another hand-built window — `surface.ts` measures a frame's height where a pin would be a guess — `frames.ts` reads and writes `frames.json`, the fingerprint of the frame each capture was taken of and the grid it filled — `audit.ts` reads that record against a fresh render and says which picture is behind, `coverage.ts` adds the capability half (which page has no picture, which picture no page shows, which asset nothing claims), and `inventory.ts` is the one module that reads the tree for both — which package owns a capability, which asset each page shows, how a frame is drawn. |
| [`capture/`](./capture/) | The capture mechanisms. `terminal.ts` drives Terminal.app and `screencapture`; `chrome.ts`, `profile.ts` and `page.ts` drive Playwright against the local Chrome — `profile.ts` holds the window that puts a browser's profile where its owner says, and the one name for it; `webp.ts` encodes the front page's hero derivative from its PNG with that same Chrome, since nothing on this platform writes webp without a browser; `crop-title-bar.js` is the JXA crop, run by `osascript`. |
| [`shots/`](./shots/) | One CLI per captured page — `board.ts`, `file-browse.ts`, `plan-review.ts`, `code-review.ts`, `cards.ts`, `covers.ts` — plus `plan-review-capture.ts` for the review page's state. |
| [`tools/`](./tools/) | The tool-renderings CLI (`list`, `render`, `html`, `gallery`, `tools`) and `fixtures/`, one fixture per registered tool. `fixtures/board-store.ts` is the one module that is not a fixture: it seeds a board in a temp directory, and `test/helpers/board-page.ts` serves the shipped page over it, which is why the gallery, the picture, and the browser suite describe the same cards. |
| [`examples/`](./examples/) | Sample inputs a documented command takes, such as `plan-review.md` for `capture:plan`. |
| [`cli.ts`](./cli.ts), [`theme.ts`](./theme.ts), [`keybindings.ts`](./keybindings.ts), [`poll.ts`](./poll.ts), [`ansi-html.ts`](./ansi-html.ts), [`transcript-fixture.ts`](./transcript-fixture.ts) | Shared: flag parsing, the capture theme and page palette, the keybindings a capture installs so a drawn chord is the one a session shows, sleep and polling, the ANSI-to-HTML bridge, the transcript fixture. |
| `migrate-config.ts`, `release-notes.ts`, `peer-versions.ts`, `render-bench.ts`, `load-bench.ts`, `browser-bench.ts`, `changelog.ts`, `gate-lock.ts`, `suite.ts`, `boards-live.ts`, `e2e.ts`, `screens-audit.ts`, `sweep-profiles.ts` | One job each, under [Commands](#commands): the config migration, release notes, the peer versions, the three bench readings, the `[Unreleased]` derivation, the gate's machine-wide lock, the bound one localised run gets, the live terminal sweep, and the paired e2e runner — and `sweep-profiles.ts`, which reclaims the browser profiles earlier runs left in the temp root, in the machine's slots, in `outside/` where a run that could not be seated boots, and at any depth below a slot — because a boot can resolve the root inside a slot (#1626) — by name and age only — a slot whose record still names a holder is passed over whole, the one fact an mtime cannot see — and bounded by what can hold a profile rather than by how much debris the machine has collected: it reclaims Playwright's own `playwright-artifacts-*` directories, the second name Playwright leaves beside a profile, without ever opening one, and the gate reads the temp root itself once a day from a record beside its lock rather than once a run (measured 2026-12-11: 10.8 s per gate before, 30 ms after). Its `sweep` is what the gate calls before every `check` so the reclaim is not only a hand command. It is run as a file rather than through `bun run`, because a sweep is not one of this surface's nine verbs. |
| [`docs-assets.ts`](./docs-assets.ts) | The site's copies: `siteImages` reads the image each page references, resolved from the page's URL rather than its file, and `syncDocsAssets` copies what is missing or stale and removes what no page names. `test/site-docs.test.ts` reads the same rule, so the guard and the command cannot disagree. |
| [`palette.ts`](./palette.ts) | The palette's three copies: `STYLESHEETS` is the token each sheet declares and the kit token that owns it, `rewrite` replaces those values in place inside one block, and `syncPalette` is what `sync:palette` runs. It reads the copies only as the text it edits — every value comes from `lib/surface/web/tokens.ts` — and `palette.test.ts` states the owners again rather than importing them, so a wrong table here is a red there. |
| [`design-page.ts`](./design-page.ts) | The design page, rendered: `renderDesignPage` draws `themes/bytefly-design.html` from the two theme files through the kit's own derivation, and `sync:design` writes it only when it changed. The page was hand-written once and drifted a release behind the palette; `design-page.test.ts` holds the committed file to a fresh render, so a hand-edit is a red rather than a second opinion. |
| [`stage.ts`](./stage.ts) | What npm would publish, written out: `stagePack` copies a pack's own subtrees, ships its own README.md and the pages of the extensions it declares with the pictures those pages load (rerooting the README's relative links to the staged root), and rewrites its `workspace:` ranges to the base pack's version; `stageAllInOne` assembles the nineteen surfaces from the four packs with the base's skills and themes, its own pages from the same derivation, the two root entry READMEs, and no library copy — every entry names the library by its bare specifier — and `stageAll` writes all five. |
| [`packages.ts`](./packages.ts) | The five names one tag publishes: `PUBLISHED`, the all-in-one's `carries` and its nineteen-surface `order` (`bytefly` last, because the chrome draws over what the rest register), and the directory each name is staged into. |
| [`packages-smoke.ts`](./packages-smoke.ts) | The five tarballs, and what an install of them becomes: `smoke` stages each published name, packs the staged tree into a temporary directory, and judges what it carries — every `pi.extensions` entry present, no `.test.ts` shipped, every declared `skills`/`themes` path holding something, and the staged manifest signed for provenance with no range a registry cannot resolve. `installProblems` then puts the five into a `pi-install-` scratch tree, runs `bun install --prefer-offline` with the host peers linked in and every third-party name pinned to the version this checkout installed, and judges the install itself: each a real directory rather than a link, holding exactly its tarball's paths, no library copy in the all-in-one, the bare `@gavin-hu/pi-bytefly/lib/…` resolving inside the install, and every installed entry loading through the fake runtime and registering — `source: "registry"` judges a released version the same way, minus the tarball comparison. |

## The two capture mechanisms

A **terminal frame** is macOS-only: it is drawn by the shipped component with the
`bytefly-dark` theme inside a real Terminal.app window and captured with
`screencapture`, so the docs show the product rather than a mock. `bun run check`
renders every frame at three widths and fails when one leaves the terminal or
outgrows its `rows`, so a layout break is caught in CI even though no window can
be opened there. The capture also cuts Terminal's title bar off — its last
segment is the capture command's argv — and refuses a frame whose top row is not
the theme canvas, so a macOS that grows the bar stops the capture instead of
leaving a light seam down the picture.

A **browser page** is headless: Playwright drives the Chrome the machine already
has — `PI_CHROME`, else the usual bundles and the paths the three CI images use,
which is what lets a test drive the board page there too (`findChrome()` answers
`undefined` instead of throwing, so a test can skip and a capture cannot) — sizes
the window to the document before capturing, and sets the theme through the page's
own toggle so the header glyph and the page stay in step. Each page capture has a
fixture or a fixture project, so a refresh reproduces the same example.

Which mechanism an asset uses follows where it is drawn: a TUI component is a
frame in `screens/`, a page the package serves is a CLI in `shots/`, and a tool
block is `tools/`. No asset is assembled out of other assets: one picture drawn
from others is stale the moment one of them is recaptured, and nothing can tell.

## Fixtures

`screens/fixtures/` and `tools/fixtures/` hold hand-written data for a real
component, so a capture is reproducible and a test can render a frame without a
window. `examples/` differs in kind: it holds an input a command is given, not a
fixture the code imports. A new fixture goes in the directory of the mechanism
that draws it.

A fixture's root is taken literally. A shot that routes a directory through
`effectiveRealCwd` — `capture:codebase` does, because the review page's place
resolves its root — must withhold the session's `PI_WORKTREE_ROOT` while it builds,
or the picture is whatever checkout the session was in. The fixture's own builder
is the place for that, not the capture loop.

## When an asset is recaptured

- When its surface changed, or when a version it prints is behind. Nothing else.
- `assets/screens/chrome.png` prints two versions: the pack's, from `package.json`, and
  the host's, `VERSION` from `@earendil-works/pi-coding-agent`, which resolves
  through `bun.lock`. The hero therefore names the **compatibility floor**, not
  the `pi` on `PATH`, so a release recaptures it — and so does a floor raise.
- Every asset, the hero included, is drawn from a fixture by the shipped
  component, so a capture is reproducible: the same code renders the same frame,
  and a diff in the image is a diff in the product. Read the diff, not the
  checksum — two captures of one page sit 22 pixels apart at 1/255 each, which is
  rounding — and a diff in a word, a number, or a layout is a real one. A page
  that changed leaves its card behind until it is captured again. The hero is
  the `chrome` frame — the header, the key-hint rows, a nameplated message with
  its answer and an edit diff, the notice, the turn rule, the goal and todo
  rails, and the footer — padded to the window a session fills.
- A capture needs a real Terminal.app window, which is why CI cannot produce one
  and the release step names it.
- Every committed picture is dark, and none of the page shots is guaranteed light: a terminal frame is
  drawn with `themes/bytefly-dark.json`, and a page capture that leaves `--theme` unset follows the
  capturing machine's preference, so the committed shots are whatever that machine was. A palette
  change is therefore caught by `test/theme.test.ts` and `test/gates/rules/palette-copies.ts`, never by
  a picture; a light shot is a person's run, not a suite's.

## A script a doc names

A doc may only say `bun run <name>`: give the script a `package.json` entry and a
row in the [Commands](#commands) table here.
A `bun run` aimed at a file path rather than a declared script is refused by
`test/gates/rules/scripts-surface.ts`, so a command cannot be documented without being
discoverable and renameable.
