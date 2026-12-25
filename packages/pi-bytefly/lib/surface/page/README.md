# lib/page — how a document is assembled

The trust wall and the atoms, the class table, the dialog scripts, the client runtime and the
fragment graph that builds a page's script: the assembly, and nothing that decides how it looks.
The look is [`../web/`](../web/); the wire is [`../stream/`](../stream/); the document is
[`../markdown/`](../../base/markdown/). Both loopback pages are assembled here —
[`../../extensions/plan/web/web-page.ts`](../../../extensions/plan/web/web-page.ts) and
[`packages/pi-bytefly-team/extensions/team/page.ts`](../../../../../packages/pi-bytefly-team/extensions/team/page.ts) — and the module-by-module
inventory is the `page/` row of [`../README.md`](../../README.md).

## One body, one builder, one published name

Three surfaces render pages from a bundle held as a template literal, and each had written
the same three helpers for itself: an element builder, a "did this key land in a field?"
test, and a status line's paint. No type checker and no AST scan compares text inside a
string, so the plan's `el(tag, className)` and the board's `el(tag, className, text)` were
two builders, and the plan compared `INPUT` where the board lowercased the tag.

`client-script.ts` holds the bodies in the order a client reads them and exports
`CLIENT_RUNTIME_JS` — with `RUNTIME_PROVIDES`, the names they bind, so a page that splices the
runtime under `bundle()` declares what it gets. A page carries it the way it carries `plural` and
its class table: the source crosses the boundary, and the page runs the function instead of a copy
of it.

The bodies are JavaScript on purpose — no annotation survives into the string, and no
backtick or `${` may appear in one. The DOM is reached through `globalThis`, because this
project compiles without a DOM lib; the cast names the guarantee the page makes.

What stays page-side: what a state *says*. `paintStatus` owns the text, its tooltip, and
the `bf-status--<tone>` class; `paintLive` owns the live state's tone modifier, its word,
and its tooltip — and the board composes `live · 3m` while browse puts the stream's own
`up 2m 14s · 37 requests` in the hover. A shared runtime that also decided the wording
would be a second copy of the page's voice.

## The script is a graph, not a concatenation

A page's client is assembled from fragments, and [`bundle.ts`](./bundle.ts) is the one assembler:
a `Fragment` names what its source binds (`provides`), what it reads from another (`needs`), its
source, and — for a body spliced inside another's function, which is where a page keeps its state —
the host and token it lands at (`into`).

A page *may* instead be served as an ES module that imports the kit. The plan review is the first
(#1301): [`client-script.ts`](./client-script.ts), [`client/base.ts`](./client/base.ts) and
`../../base/markdown/inline.ts` each export a `*_MODULE_JS` rendering beside their spliced one —
`moduleSource` is `pageSource` with one `export ` in front — so a page that imports the kit and a
page that splices it carry the same bodies, made from one list rather than two. A module page's
router answers its `/kit/*.js` paths beside its own script, before the token guard: a browser
fetching an `import` carries no credential. What it gives up is this section's refusals — a module
resolves its own names — so a module page owes the checks a bundle gets for free: its import block
pinned, every kit name its body reads covered by an import, and a browser suite that boots it.

`bundle()` refuses what would otherwise be a `ReferenceError` on somebody's first paint: two
fragments named one thing, two owners of one bind, a need nothing in the fragment's scope binds (a
body spliced into a *third* fragment's closure is not in scope), a host that is not a fragment or is
itself spliced, a token the host does not spell, two fragments at one token, a cycle, and a hole
nothing filled. The rest is a stable topological order — a fragment after what it needs, and
fragments with no edge in the order they were declared, which is the load order a page's top-level
statements rely on.

Four pages splice the kit *inside* their one closure, so those fragments are `into` the page's own
and their top-level graph is one node; the board is the page that exercises the order, because its
class table binds `N` before the nine fragments that read it. Each served script runs against a
document that holds none of its markup, and a page's list keeps the fragment that binds what it
reads.

## One toolbar, one bar, one footer

A served page's chrome is a fixed head and foot with one scroll box between them, and each
band has one job:

- `.bf-app__head` is two rows, split by a plain `.bf-app__rule`, on the page's own canvas and
  closed by one hairline: a bar above a flat sheet needs no elevation of its own. One atom writes
  it, `appHead`: a page passes its name, its subject, its facts and its controls, and a head with
  no control row is one row and gets no rule. `.bf-app__id`
  carries the lockup, the subject (`pageSubject`: mono, grows, truncates its head so a path keeps
  the folder being read), the live line and the reload, with `.bf-app__chrome` (key sheet, theme
  toggle) at the end — a page that serves no key sheet passes `keys: false` and the chrome zone
  draws the toggle alone; `.bf-app__ctl` is the page's own controls and nothing else, and a page adds
  its own class to either row with `identityClass` / `controlsClass`.
- `.bf-app__main` is the only scroller, so a lane's head or a column's caption pins to it.
- `.bf-app__foot` is one `.bf-footer__facts` line naming where the content came from and
  what it holds. It wraps rather than truncating, and it states no fact the head owns: the
  live state is the head's, not a footer clause.

The live state is `liveBadge`: one atom emits the state line and its reload control together,
and neither is a pill — a glyph and a word in the tone's own colour, and a rule is what a
state earns only when it is a tag. The line is not a live region — the header is where a
reader looks for the state, not a place to announce every repaint — and the reload is the
one action a page whose stream has gone can offer. It is a control rather than a confirm
dialog because nothing here has a consequence to confirm: nothing is unsaved, and a modal
over a stale page covers what the reader can still use. Reloading is not a write, so the
rule that a served page offers no write surface holds.

`liveBind` in `client/status.ts` is the pair's client half, one body all four served pages
share: it paints through `paintLive`/`paintLiveState`, reveals the reload once and keeps it
revealed, reveals on `dead` unless the page says it is settled, and binds the single reload
click. A page keeps only its meaning — its `words` override, `suffix`, `title`, `settled` rule
and its own triggers for `stale()` — and no page carries its own reload listener or reveal
policy.

## A body crosses as page source

A page holds a helper's *body*, under its own name: a fragment splices one function's source, because
a bundle has no import graph. The host transpiles an extension before it runs it, though, and it
rewrites a call to an **imported** binding into a member of that module's namespace — `sameLabel(a, b)`
becomes `(0, _sessionLabel.sameLabel)(a, b)` — so a body written in one module and needed in another
reached the page calling a module nothing holds: `_sessionLabel is not defined`, on the first paint,
with every static check green, because `bun`'s transpiler leaves the call site alone.

`pageSource` ([`../../base/text.ts`](../../base/text.ts)) writes the member back to the name it exports, in both
forms a body can use, so a spliced body may call a helper the page also holds whatever module declares
it — which is what the class table and the Markdown renderer already assumed. `moduleSource`, beside
it, is the same strip for a page that imports the kit rather than splicing it. A default import it
refuses rather than splicing a page that throws: the local name it stood for is gone, and a body that
needs one belongs with it. A page's hole it refuses too: a host fills its own tokens before a body
arrives, so one that comes in with the body is text nothing fills — and carrying it costs the
*host's* name, which is how the board's `render` was blamed for a comment `reasonFor` held.

Every `*_JS` constant crosses through it.

## The document's walk is one body, and two pages import it

[`markdown-view.ts`](./markdown-view.ts) is the block half of Markdown — headings, paragraphs, fences,
tables, lists, quotes — as one body, `MARKDOWN_VIEW_JS`, which a page splices into its own scope. The
review's page splices it, and a card's note draws through it too, which is what makes the module a
shared body rather than one page's private helper in a shared address: a `lib/` module's home is
derived from who reaches it, so a second entrant is not a courtesy — it is the licence.

Three things the policy a page passes may differ on, and nothing else: `block`, a block the page draws itself (the plan's
claim/proof row is its notation, not a document's), `heading`, the tag a heading takes or `null` for a
page that refuses a ladder (a note), and `inline`, its own inline renderer. The wrapper is not among
them: the walk writes a block's *content* into the element it is handed, so the review keeps its
`bf-block` with the rail and the comment anchors, and a note wears none.

**It writes no measure.** Nothing in the body reads a width or sets one, and `no-measure` is the law
that says so; the fold a reader sees is the sheet's, on a row the emitter left whole.

## Name a class once, in a table

A page's document is TypeScript and its client is a string inside a template literal, so
the two halves cannot import from each other: a class name used to be a literal in each,
and one assembled at runtime (`"board-card__reason" + kind`) could not be found by
reading either half. That is how a class reaches a stylesheet with no rule behind it —
an unstyled element, and nothing fails.

So a page declares its vocabulary once, in a `ClassNames` table beside its own modules,
and both halves read it: the document interpolates `${N.toolbar}`, the bundle carries
`namesScript(table)`. A name is then a symbol, and a test can compare the set a page
wears with the set its stylesheet draws, in both directions.

`namesScript` is the boundary, and it throws rather than trusting a caller: a value must
be `KEBAB` — lowercase, hyphenated — because the table is spliced into a template
literal, and a backtick would end the string while `${` would interpolate at build time.
The global it binds must be a JavaScript identifier. The table's *keys* are the page's
own English; its *values* are what CSS matches, and nothing else in the page may spell
one.

## Element and script contracts

These names are one agreement between a page, its client, and tests:

| Contract | Owner |
|---|---|
| `#theme-toggle` with a `.theme-glyph` | `themeToggle()` (`atoms.ts`) |
| `THEME_JS_PATH` served by both routers, with the session's slots substituted by `serve` | `theme.ts` / `serve/theme.ts` |
| `html[data-theme]` — the active palette key (`cool`, `cool-light`, `warm`, `warm-light`, …) | `THEME_JS` / `THEME_TOGGLE_JS` |
| `html[data-light-palette]` / `html[data-dark-palette]` — the slot palette keys | `THEME_JS` |
| `pi-web-theme` in `localStorage` — the reader's `light` or `dark` appearance choice | `WEB_THEME_STORAGE_KEY` |
| `#keys-dialog` (native `<dialog>`, hidden) and `#keys-close` | `keysSheet` (`atoms.ts`) / `dialog()` (`dialog.ts`) |
| `#keys-open` | `keysButton` (`atoms.ts`) |
| `<dialog class="bf-dialog" hidden aria-labelledby>` wrapping `.bf-dialog__panel[tabindex="-1"]` | `dialog()` (`dialog.ts`) |
| `html[data-modality]` — `keyboard` or `pointer` | `INPUT_MODALITY_JS` / `MODALITY_ATTR` (`modality.ts`) |
| `.bf-live` with its `.bf-live__glyph`, `.bf-live__spin` and `.bf-live__text` parts, and `#reload-hint` | `liveBadge()` (`atoms.ts`), painted and bound by `liveBind` (`client/status.ts`) |
| the page's own sheet trigger id | `keysDialogScript(triggerId)` |
| `window.bfKeys` — `open` / `toggle` / `close` / `isOpen` | `dialogScript` |

`dialog({ id, labelId, panelClass?, body })` is the one modal markup helper: every page renders
its dialogs through it, so the native `<dialog>` wrapper, its hidden closed state, its labelled
heading and its `tabindex="-1"` panel cannot be omitted. `dialogScript(options)` is the one modal
implementation: it opens with `showModal()` and closes with `close()`, syncs `hidden` around both,
focuses `[autofocus]` else the panel else the first tabbable control, closes on a backdrop click,
closes on `Esc` in the capture phase with the native `cancel` as fallback (so a page's keymap
cannot peel a different layer first), guards focus back inside while open, restores focus to the
opener, an explicit return-to id, the trigger or a focusable main region — never body, a hidden
node or a detached one — and exposes `window[globalName]`. Its `open(returnToId?)` accepts that
explicit fallback id. It renders nothing when the element is absent, so a page can embed it
unconditionally. A page adds only its own confirm button's listener.

`tablistScript(options)` lives in `tabs.ts` beside `tabStrip`, and is the one tablist implementation,
and it exists because the four things a
tablist owes are the four a page restates: the selection read through `aria-selected`, one tab stop,
the panel each tab names through `aria-controls`, and the arrows in the drawn order. The markup is
the state — the script keeps only the value it last painted, and starts from whichever tab the page
served, so a frame cannot undo an address a reader opened. It tells the page through one `bf:tab`
event, because what a view *is* (its address, its frame, what a panel holds) is the page's, and it
selects from the page through `window[globalName].select(value)`. A page that serves no tablist, or
whose strip a frame replaced, wires nothing rather than throwing on its first paint.

`THEME_JS` is the pre-paint bootstrap and lives in the head; the static routers serve the
default slots, while `serve` wraps each mount and replaces only a successful `/theme.js`
body with `themeScript(webThemeSlots(pi.getSettings().theme))` so the page follows the
session's Pi theme (a single theme stating both canvases fills both slots and follows the
system; one stating only its own pins its appearance; a light/dark pair maps to light/dark
slots). `THEME_TOGGLE_JS` reads the slot attributes, toggles the appearance,
follows the system until the reader chooses, and then keeps the `light|dark` choice;
neither page reloads for a theme. Both also settle the tab: `markIcon` answers the
*system* in plain markup, the losing icon says `not all` (never an empty attribute),
`markIcons` points at the light icon only when the active palette key is the light slot's,
and it recolours both icons from the active palette's `--accent` and `--signature`, so a
theme other than the default keeps its own mark in the tab.

## A file has one body

`renderFileBody` (`packages/pi-bytefly-code/extensions/codebase/page/file.ts`, which the two pages
import by name since #1696) is the numbered panel a whole file is read in, and both
pages that read one compose it — the review's file route and the browse file page. It returns the
`<pre>` and whether the highlight pass ran out of steps, so the page that draws it is the page that
says so; the panel is focusable, because a box that scrolls has to be reachable from the keyboard.

**The page picks the wrap mode; the body draws it.** `wrap` is the option (`true` unless a page
says otherwise), and the body writes the kit's own class — `bf-code--wrap`, or `bf-code--nowrap`
for the reader who refuses — so the button and the lines it flips are one decision, and a page never
grows a second body to answer the question. The kit states the widths and why
(`web/components/code.ts`): a line folds at and below `CODE_WRAP_MAX_PX`, and a folded row resumes
under the code column, because `--code-gutter` is the number column's one lever. A second body is
how two pages reading one file stop matching — the review's file route used to carry one, a diff
gutter with no sign and one number, and it is gone.

## Markup atoms and escaping

`docHead`, `appHead`, `markIcon`, `tabTitle`, `themeToggle`, `chip`, `button`, `outline`, `keysSheet`,
`keysButton`, `liveBadge`, `menu`, `notice`, and `pageFooter` return strings; `dialog` and `tabStrip`
return `Html`. `notice` writes the kit's `bf-notice` callout — tone, caption, sentence, optional
action and trusted body — so a page names a callout's words rather than its box. `outline` writes the kit's `bf-outline` recipe around the list a page's client fills,
so every section list starts as the same titled `nav` and keeps only its own link slots. `menu` is the
disclosure's one entry: it emits the kit's `bf-menu` `<details>` with a `bf-menu__trigger` summary, a
`bf-menu__list` of `bf-menu__item` rows (or a `listId` a client fills), and an optional `bf-menu__meta`
tail, so a page names only its anchor modifier and width. `tabStrip` (in `tabs.ts`) is the strip's one entry: its `mode` decides the roles
and the paint together, so a page
names what its strip of places *means* — panels it swaps, a filter that narrows a pane, routes it
links to — rather than which attributes to write. Its twin for a strip a frame fills is
`tabItemNode` in [`client/dom.ts`](./client/dom.ts), because a bundle cannot call this one.
`appHead` is the header's one entry: the lockup, the subject and the chrome zone are its own
parts, so a page names its product and subject rather than drawing the rows. The chrome zone
draws the key sheet's trigger unless the page passes `keys: false` — a page that includes no
sheet has no control to draw, and the file view and a refusal are both such pages. `docHead` emits the
page's one same-origin stylesheet link under its mount (`PAGE_CSS_PATH`, never an inline `<style>`) and
links the mark as the tab icon — two SVG
data URIs from the same blocks the lockup draws, the dark one plain and the light
one behind `prefers-color-scheme` — because an icon is its own document and
cannot read the page's tokens until the tab script recolours it from the active palette.

`tabTitle` is where the three served pages' tab titles agree: `<page> · <subject> ·
<count>`, the page's name lowercase and the same word `appHead`'s `product` carries, a part
the page does not have left out rather than drawn empty. The board's count is live, so
its page repaints the title on every frame and the body crosses into the bundle as
`TAB_TITLE_JS`, the way `plural` does — one shape for the string, not two. Every dynamic **value** goes through `escapeHtml` from
[`../../base/escape.ts`](../../base/escape.ts); the fields documented as trusted (`css`, an
`icon` glyph, an attribute key, a client id) are code-authored constants, never
model or file text. A page that renders its own document follows the same rule.

The kit is HTML and CSS only; plan text stays out of the page markup and arrives
through the review's JSON island, so the client writes `textContent` and never
markup.

## Markup is a type

`lib/base/html.ts` holds the brand a markup slot takes: `Html`, `raw()` for source this repository
wrote, and `escaped()` for a value. Only `Html` reaches `docHead({head, body})`, so a plain string in
a markup slot is a compile error rather than the forty-fifth string concatenation — the place an
escape gets forgotten. Keep the string boundary honest on the other side: a spliced body names
nothing of its own with a leading underscore, and spells none of the four forms `.replace` reads in
a replacement.

## Keyboard

Every interactive element gets the one focus ring from [`../web/reset.ts`](../web/reset.ts); a
component must not declare its own, or the ring disappears surface by surface. The reset rings
`:focus-visible` and, under `html[data-modality="keyboard"]`, `:focus`, so a script focus after a
key shows the ring. A dialog is a native modal `<dialog>` opened with `showModal()`, so the browser
keeps the top layer inert and `Tab` inside it. Within a page, `j`/`k`, arrows, and `?` follow the TUI's vocabulary
where they mean the same thing; the browse tree is one tab stop with arrows, and
`Enter` follows the focused link.

## Tests

[`bundle.test.ts`](./bundle.test.ts) holds the graph's refusals on fragments written for the case.
A module page is not in that table — nothing there resolves an `import` — so the plan review's guards
sit with its own script: the import block pinned, the kit names its body reads, and a browser suite
that boots the served page. The kit's own
markup, escaping and contract cases are in [`../web/web.test.ts`](../web/web.test.ts), which reads
this directory's atoms; a page's suite adds what only its own document can say.
