# lib/tui — the shared terminal design system

The primitives every interactive surface in this package draws with — rules, rows,
columns, gauges, panes, glyphs, colour roles, and the tool-transcript kit — and the
rule set they exist to make easy. Pi's own
[Terminal UI](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs/tui.md)
and [Themes](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs/themes.md)
docs are normative above both, and a surface that re-derives chrome, glyphs, or scroll
math instead of importing it is the bug this directory exists to prevent.

The first half below is what a mark means when you *read* a screen and what a surface
must do when you *write* one; the second half is the map — which primitive carries
which rule, which member a screen subclasses, and which gate holds the number. The kit is
base-owned and names no facet: base screens use it alone, and facet packs contribute their
footer cells through `registerFooterContribution`/`collectFooterCells`
([`footer-slot.ts`](./footer-slot.ts)) and contribute their own screens from their packs. With a
facet absent its cells and screens are not registered; no base module reads a facet directory.
`GLYPHS` and `STATUS_KEYS` are the shared neutral vocabulary — a facet reuses the mark or key it
needs. Browser surfaces are drawn by four layers of their own instead, each deriving from these
themes: [the look](../web/README.md) (palette, reset, shell, components),
[the assembly](../page/README.md) (atoms, class table, client fragments),
[the wire](../stream/README.md) (the event stream both halves), and
[the document](../../base/markdown/README.md) (the block scan and the one inline
renderer).

## What a screen must do

### Reading the screen

A **tool block** is its call line and one body row, with one leading blank line and
nothing trailing — the host owns the spacing between blocks. The call line carries
the outcome, so a success that adds no fact draws nothing beneath it, and a third row
has to earn itself: rows you did not ask for are the answer itself or they are behind
the expand hint. A block never prints what a widget, a footer status, or a dedicated
screen already shows, because you read it there; no blank row belongs inside one,
and a row that only restates the row above it is noise.

A block's outcome belongs on its call line, in a word: a path's range, a file's line
count, a command's exit status and duration. The body is the artifact and nothing else —
the code that was written, the output that was read — so a failure is stated there
rather than in a sentence at the bottom, where the last row is the one the eye reaches
last. An empty row inside a body is air, with one exception: a blank line a program
printed is its data, and a surface trims only the rows it spent itself.

Compact by default, expanded for detail: a widget is a label first, one line, with
more on demand or on a dedicated screen. A block shows your own line and the result
it produced, while the model keeps the prose — so an error's instructions wait behind
the expand hint rather than appearing at every rejection.

A **diff body** is the one body that wraps rather than clipping, because the tail of a code
row is the fact and not a summary. Three fields, one per row: the number, right-aligned to
the widest the diff carries; the mark (`+`, `-`, or a space); the code. A row that does not
fit ends in `\` and continues at the same content column under a blank number and a blank
mark, so a continuation still reads as the same side of the change. A hunk opens on
`@@ old new`, and the block folds to its budget with a counted tail — `… 31 more lines` —
so the only ellipsis a diff draws is a number of lines it hid, never a line it cut.

A **list screen** arrives in the dock, in the same frame every time: a header rule
naming the screen, an optional summary, the rows, the focused row's detail, a hint row
of keys, and a closing rule. It budgets the dock's slot and never the terminal: the rows
under the editor slot are the footer's, and a screen that claims them loses its own
closing rule to them. The slot is not a screen's to compute — the pack that draws below
it publishes its height (`lib/surface/tui/dock.ts`) and the mount hands the screen
`terminal − the larger of that chrome and the host's own footer − the dock's own edge`,
re-read every frame so a footer appearing or a terminal resizing is the next frame's
business. With no pack footer up those rows are still spent: Pi draws its own path and
status rows there, so a pack without bytefly budgets for them rather than for the whole
terminal — **two rows, and a third while any of the pack's status chips is up**. That third
row is Pi's, folded out of every extension status at once, so it is one row however many
chips are up, and a registered bar covers all three in its own rows rather than adding to
them. A chip this pack did not write — another extension's, or the host's own — is a row the
dock cannot see, and the price it can prove is the one it charges. Nothing is drawn as a box; a heading
is a plain `─` rule with a title.

The focused row is accented, not merely marked — the `❯` says where the keys are, and
the color says which row is live.

A line that cannot fit is clipped, not wrapped: a summary or hint row that loses a
cell or a key ends in `…`, priced into the width, so a narrow terminal never reads
as the whole thing. A resize is picked up on the next frame rather than at the next open.

The keys are shared: `Esc` closes, `j`/`k` and the arrows scroll, `g`/`G` and
`Home`/`End` jump. Every mouse interaction has a key path, and the hint row names the
rest; when the row runs out of columns, the dropped keys leave `…`.

### The ten-point block rubric

Ten rules hold a tool block's shape; [`extensions/tool-surface.test.ts`](../../../extensions/tool-surface.test.ts)
names the same ids in the same order and fails when they drift. Its `GAPS` ledger seeds
today's failures and shrinks as each one is fixed.

1. **`call-line`** — one line naming the tool and its subject; clipped at width, never wrapped.
2. **`outcome`** — the settled result's first row carries the outcome in a word (range, count, exit/duration, shape); a success that adds no fact draws no row.
3. **`compact`** — collapsed is compact and says nothing twice: no row repeats the call line or the row above, no interior blank unless the sample declares program air.
4. **`expand`** — every hidden row is named by `expandHint` (`ctrl+o`), and expanding shows the rest.
5. **`streaming`** — an incomplete call ends in `…`; a progress call draws a working state and partial never reads as a rejection.
6. **`width`** — result rows are built at the drawn width (`LinesAtWidth`/`TailResult`/`reuseBuilding`, not bare `Text`); rows clip with a priced `…`, prose wraps.
7. **`sanitize`** — untrusted text is sanitized at the boundary: no control/escape bytes survive and call labels stay one line.
8. **`error`** — failure is stated in `bad` ink in the body; collapsed shows its first sentence plus the expand hint, expanded shows every line.
9. **`artifact`** — the body is the artifact only: no widget/footer restatement; the diff body is the documented wrapping exception (existing `diff` suite).
10. **`height`** — collapsed height at 80 columns is pinned in `COLLAPSED_ROWS`; a raise is a review decision, not a side effect.

### A tab strip is the summary row

A screen with several **places** — scopes, lanes, states — draws one strip and nothing
else: the summary row the frame already spends, so a place costs no row of its own. What a
strip is *not* is a place to put facts, and the five rules that keep it honest are the ones
every tabbed board has broken at least once.

- **A place, not a verdict.** A cell is the place's name and its count, and the count is
  what that place lists — never what a filter left, so a place a reader is not on still
  answers. A count that needs acting on is a judgement, and a judgement goes on the title
  rule's right-hand run instead (`not on the bus`, `project untrusted`), where it is
  measured as one run and leaves whole. Inside a cell it would read as a second, quieter
  selection — and because the fit drops whole cells from the tail, it would be the first
  thing a narrow terminal lost.
- **A fact on the rule is about the place the rule names.** The rule says `Plans · Closed`, so
  the figure beside it is what `Closed` holds and moves when `Tab` does; a store's total
  belongs on a line that names the store (`/plans`' notice names it and its directory).
  Two scopes on one line is the one mistake a reader cannot see: the number is right for
  something, and the line says it is right for the place underneath it.
- **One ink per cell.** The live place wears `accent` on its *name and its count*; every
  other place wears `faint` on both. A tab whose name is one role and whose count is
  another reads as two things, and a `warn` count inside a place that is not live reads as
  a tab nobody can select.
- **The rule above it names the place.** Colour is never the only mark: the title rule
  reads `Sessions · Mail`, `Plans · Unsigned`, `Bytefly · Skills`, so a cell the fit
  dropped still leaves the reader knowing where they are, and `Tab` still reaches it.
- **An empty store still draws.** A fixed list of places is the map of what `Tab` reaches,
  and a fresh store has the same places as a full one: four zeroes are a fact, and a
  missing strip advertises a key that still works. What answers with nothing is a summary a
  screen *derives* from its rows — a count of records that do not exist yet is not a fact
  worth a row, and an empty cell list is how a screen says so.

The row itself belongs to the kit: `·` between cells and `…` for the loss, both painted
`meta`, the indent from the frame, whole cells dropped rather than clipped in half. `Tab`
and `Shift+Tab` ring the places, and the hint row says `Tab section` — one key, one word,
on every screen. A wizard is the exception that proves the rule: its strip must not drop a
question, so it wraps with `flowCells` and is not a place strip.

A served page answers the same question in its own medium, and the answer is one decision. A strip
there has three meanings — panels it swaps, a filter that narrows a pane, routes it links to — and
the mode a page asks for is the whole of it: the roles and the ink travel together, so a tablist
inks its place and a filter fills it, and the count rides the cell's own ink. Two things the
terminal cannot do, the page can: a strip wraps rather than dropping a cell, and a printed page
keeps its strip, because on paper it is the only record of what the page was filtered to. The rule
both media share is the count's — a cell says what its place lists, never what a filter left.

### Color is a role

A surface names a role and the theme supplies the color, so switching `bytefly-cool`
for `bytefly-warm` re-skins every screen without one of them changing. There is no
literal color anywhere in a surface: not a hex value, not an ANSI sequence, not a Pi
token inline. The roles are:

| Role | Paints | Means |
|---|---|---|
| `accent` | `accent` | The brand highlight: selection, focus, a model name. |
| `signature` | `borderAccent` | The brand's second tone: the mark's lower block, never a category, verdict or body ink. |
| `title` | `accent` | A screen, section, or panel title. |
| `label` | `text` | Primary body text. |
| `meta` | `muted` | Secondary text: counts, paths, summaries. |
| `faint` | `dim` | Tertiary text and de-emphasis — and the keys that only navigate. |
| `rule` | `borderMuted` | A divider. |
| `ruleStrong` | `border` | A heavier divider. |
| `ok` | `success` | Success. |
| `warn` | `warning` | Warning. |
| `bad` | `error` | Error. |
| `info` | `muted` | A neutral notice. |
| `wait` | `mdListBullet` | Someone is waiting on you: a reply owed, a question asked. |
| `hue1` | `accent` | A category: the brand ink. |
| `hue2` | `mdListBullet` | A category: the waiting-state ink. |
| `hue3` | `mdCode` | A category: the code ink. |
| `hue4` | `success` | A category: the ok ink. |
| `hue5` | `warning` | A category: the warn ink. |
| `toolTitle` | `toolTitle` | A tool call's name. |
| `toolOutput` | `toolOutput` | A tool result's body. |
| `human` | `customMessageLabel` | A person's own message: the warm anchor. |

A role is not a token: several of these paint a color another one already paints, which
is the point of naming a role. The mark wears the brand's two tones: `accent` is the wing
the pack is named for and `signature` is its second tone; `mdListBullet`, `mdCode`,
`success` and `warning` carry the waiting state, the code, the diffs and the warnings. The
`Paints` column is what the kit maps to, never something a surface writes — a surface names
the role.

#### A hue identifies, a verdict judges

`ok` / `warn` / `bad` say how something *is*, so a surface that shows one is making a
judgement. `hue1`…`hue5` say only which category a row belongs to, which is what a
table or a bar needs to be told apart at a glance — and the table above is where two
of them land on a token a verdict already uses. That is why one surface keeps one
vocabulary: a screen that paints hues keeps its verdicts to the gauge, a status word,
or a feedback line, and a hue never lands in a slot that also carries a judgement.
Nothing is encoded by color alone, either: the label, the order, and the printed
number say what the hue repeats.

**A ramp is one family, and the one a gate holds.** Pi's seven reasoning levels are a
scale rather than seven roles, and on the editor's border the level is the ink alone —
the word in this pack's footer is an addition the theme cannot count on. So
`thinkingOff`…`thinkingMax` is the exception to the family rule above: each
neighbouring pair is held at least eight OKLab steps apart, and the grey tail is ordered
by contrast instead, because `thinkingOff` is a stage quieter than `thinkingMinimal`, not
a colour further from it. A ratio cannot hold this: the pale
step that read as the hotter of the two was the louder one on the canvas.

On a key, color means consequence: `accent` for a screen's primary action, `warn` for
one that discards state (a revert, a kill, a stop, a clear, a forget), and `bad` for
one that ends the session — `/wechat`'s control screen ships its logout in `bad`.
Keys that only navigate, scroll, or select stay `faint`, so a colored key is always
one worth a second thought.

### A glyph is one column and one meaning

The vocabulary a reader meets most:

| Mark | Reads as |
|---|---|
| `❯` | The prompt, and the row the keys act on. |
| `▸` | A job that is running. |
| `✗` | A job that failed. |
| `⊘` | Something stopped. |
| `⊝` | Something killed. |
| `◌` | Pending: not started yet. |
| `◒` | Half done. |
| `✓` | Done, or a check that passed. |
| `✕` | Crossed out: cancelled, removed, failed a check. |
| `⚠` | Attention: detached, or a finding worth reading. |
| `⚑` | A position is held. |
| `⋈` | Two sessions joined. |
| `⎇` | A branch. |
| `⑂` | A worktree. |
| `↺` | A rewind: the prompt snapshot it returns to. |
| `⬥` | A recorded state. |
| `→` | An edge that always runs: one state becomes another. |
| `⇢` | An edge a step may not take: its predicate can still say no. |
| `∥` | Two steps waiting on one, drawn side by side. |
| `⇉` | One step that runs many: a fan-out's group header. |
| `⇇` | Many runs feeding one step: a fan-out's tail fact. |
| `–` | A step that ran nothing: skipped, or never reached. |
| `⇒` | A contract a step's output parsed as. |
| `↳` | What a step feeds, and work handed to another agent. |
| `×` | How many runs stand behind one row. |
| `\` | A code row that continues below, under the same mark. |

Four rules hold the vocabulary together:

- **One column.** Never wide, fullwidth, or emoji, which cost two columns in every
  profile. East-Asian *ambiguous* marks are allowed and are recorded as such, because
  a CJK-width profile draws those two.
- **One meaning.** No two marks may say the same thing. Two shapes that both read "go"
  are one too many, and only the words a mark says can catch it.
- **One ink per family**, a rule a reviewer holds rather than a gate — no table records a
  family. A slot's marks share a weight; a filled mark beside a hairline one reads as two.
- **One shape may serve several jobs**, declared once — an arrow is a join and a cue,
  a caret a running job and an open fold.

### Width is columns

Width is terminal columns, never string length: a CJK character or a combining mark
takes a different count than the characters in the source. Every line a surface
returns fits the width it was given, and the arithmetic starts from a width of at
least one.

### Text you did not type

Anything the model wrote, or a file contained, is neutralized before it reaches a
widget: control characters go, and the text collapses to a single line. A program's
own output is a different problem — a log file, a child's stdout, a tailed file — and
its escape sequences are removed whole rather than left behind as printable text.

What you can rely on as a reader: a log line, a filename, or a search result cannot
move the cursor, repaint the screen, or hide what follows it.

### Building a surface

Reach down the ladder in order and stop at the first rung that works: Pi's own
`ctx.ui.select`, `confirm`, `input`, and `editor`; then `notify`, `setStatus`, and
`setWidget`; then the pi-tui components. Only a surface that needs its own layout and
input gets its own renderer, and nothing ever builds a second terminal renderer.

Then the rules, in one line each:

- A color comes from a role.
- A width is in terminal columns, and a line that cannot fit loses a cell to `…`.
- A row keeps its label: the trailing cell is priced down to leave `ROW_HOLD` columns for
  the label, and it yields whole parts, its last one first, so a narrow terminal loses a
  fact rather than half a word (`rows.ts`). A `pair` row is the exception its caller asked
  for, and `hold: 0` is the escape.
- A block that builds a line builds it at the width it is drawn at: `LinesAtWidth.building`
  turns the width into the line, so a summary drops a whole cell and a row keeps its facts,
  instead of a string being assembled for an 80-column terminal and cut at 40. A line handed
  to Pi's `Text` wraps, and the wrapped row has no rail — it reads as part of the body.
- A screen never subtracts: it declares its sections and the frame returns the body rows
  it left, so no surface keeps its own count of the chrome around its body. A screen is a
  value (`lib/surface/tui/screen.ts`): a surface hands over its words and its rows, and the
  kit is the one place a width, an ink or a height is decided.
- A glyph is one column, one meaning, and one recorded weight.
- Text you did not type is sanitized at the boundary.
- A widget is derived from state and never authoritative; a frame that derives its
  lines from another memoizes them by width and by identity, and drops the memo when
  it is invalidated.
- Keys are matched by the shared matcher, and the shared bindings stay shared.

The ceilings are not prose. A gate is a test that fails a change; a ratchet is a ledger
whose entries rise only when the reason is written beside one. `COLLAPSED_ROWS`, in
[`extensions/tool-surface.test.ts`](../../../extensions/tool-surface.test.ts), is a ratchet
— an entry per captured tool at 80 columns — and a new row, primitive, or glyph is argued
at one of them.

## Primitives

**A screen is a value.** [`screen.ts`](./screen.ts) is the entry: a `Screen` describes a title, an
attention run, a strip or summary, lead rows, a body and its key-hint row — no width, no theme, no
escape code — and `placeScreen` prices and draws it in one walk, with `screenComponent` mounting one
as Pi's own `Component`. A surface hands over data; it never holds a line, a width or an ink. The
body's height is the rows' own: [`rows.ts`](./rows.ts)' `ListRow.fold` lets a row clip to one line or
wrap under its own label column, and `listRowLines` is what the walk calls.

Reach for a `lib/surface/tui/` primitive before composing your own: `plainRule` /
`titleRule` for a heading, `listRow` / `statusRow` / `checkbox` for a list,
`gaugeBar` for a meter, `emptyState` for an empty screen, `cells` / `flowCells` for
two columns, `LinePane` for a scrollable log, `ListCursor` /
`IdCursor` for selection, `byRunningFirst` for a live list's order,
`DockList` / `DockListScreen` for a docked list, with or without a pane, `TailResult` for a tool result
that lists rows, heads several row sections, or tails output, `screenFooter` for a
screen's own last three rows, `ConfirmState` before a destructive action, and
`ComposeState` when the answer is a line of text rather than y/N.

## The block frame

A block's shape is [the rule above](#reading-the-screen);
what this module spends is its height. Every package fixture's height at 80 columns is a
ceiling, and an entry that rises is a review decision rather than a gate's. `edit` is the one
built-in measured, because its diff is the one body this package draws
(`extensions/bytefly/transcript/block/diff.ts`); Pi's other renderers stay unmeasured so a ceiling here
cannot pin the host's release cadence.

`plainRule` / `titleRule` draw the rule a block or a screen is framed with, and a
renderer composes its body from the kit rather than printing rows of its own.

## Docked list screens

Every docked screen is `placeScreen` (a subclass of `DockListScreen` for a list with a
pane): the title rule, an optional summary or place strip and its blank line, whatever the
screen places itself, the body, an optional range row, an optional detail block, the
key-hint row, and the closing rule. The frame owns that
spacing, so a screen never hand-rolls it — including the blank line above the detail
block, which keeps a footnote from reading as one more row.

**The dock's slot is a value, not a screen's guess.** [`dock.ts`](./dock.ts) holds the
height the pack draws below the editor slot: a surface registers what it draws there
(bytefly's two-line bar, or nothing when bytefly is not loaded, and then Pi's own footer is
what the slot keeps — `HOST_FOOTER_ROWS` is the floor, plus the one row Pi folds every
extension status into while one of the pack's chips is up), the mount hands the screen
`dockSlot(terminal − the larger of that chrome and the host's footer − the dock's own edge)`
on every frame, and no screen reads `terminal.rows` itself. The chip row is recorded where
the keys live: `setChip` beside `STATUS_KEYS` in [`glyphs.ts`](./glyphs.ts) writes a chip and
says it is up in one call, `chipRows()` answers one row however many chips are up, and a
registered bar is not charged for it. The entries live on the process through
[`host/process-state.ts`](../../host/process-state.ts), because a `lib/` module may hold no state and Pi gives each extension its own module cache.

**The frame owns the height too, and it is the only thing that does.** A surface
describes a `Screen` — title, attention, strip or summary, lead rows, body, range,
detail, hint — and [`placeScreen`](./screen.ts) prices it, windows the body and draws
it in one walk; the screen gets the lines, and the cursor takes `room`, the rows the
body had. `frameCost` is the same arithmetic without a viewport, and `detailBlockRows(n)`
prices a detail block for a surface that counts its own frame. Nothing keeps a chrome
constant of its own: six screens holding 5, 6 and 7 for the same frame disagreed with
each other until the walk replaced them.

The closing rule is not decoration: Pi's built-in selectors draw one under the
list and over the footer, and the editor a docked screen replaces draws its own,
so a screen that ends on a blank removes the dock's bottom edge. A screen that
lays out its own rows closes its block with `screenFooter(theme, width, hint)`;
a screen whose row above the hint varies places `plainRule` itself.

A list that **opens a pane over one row** — `/jobs`, `/mails` —
subclasses [`dock-screen.ts`](./dock-screen.ts) instead of
re-assembling the frame. [`dock-list.ts`](./dock-list.ts)'s `DockList` owns the list
frame, the `IdCursor`, the navigation and wheel keys, the y/N confirmation, the
one-line feedback notice (which any key clears, in either mode), verbs and
[`place-memory.ts`](./place-memory.ts); `DockListScreen` adds the two modes,
the `LinePane`, live detail refresh, detail verbs and the range rows. The subclass supplies `rows`, `idOf`,
`rowLine`, `detailBlock`, `summaryCells`, `listHints(rows)`, `detailHints(row)`,
`detailFor`, and `handleVerb`. Keep the ordering in `rows()` (the base reads
it once per render) and return it by stable id, so a live re-sort cannot move the
cursor or swap the open pane out from under the reader.

Four optional members cover what a richer screen needs, and each defaults to
what a plain list wants — do not hand-roll the frame to get one of them:

- `DetailContents.facts()` — rows *above* the scrollable body: the verdict the pane
  is open on, key/value facts, a legend. They are rows, not an answer about a width:
  the frame prices and clips them, so a run that finishes under an open pane
  re-derives a word instead of re-wrapping a line the width it was built at.
- `liveDetail()` — set it when the pane's source changes between frames on its
  own (a child's output) rather than on a poll. The base then re-reads
  `detailById` while rendering, without asking for another frame, and closes the
  pane if the row is gone.
- `detailById(id)` — the poll source job and watch read every 500 ms; omit it
  when nothing polls the pane.
- `handleDetailVerb(key, row)` — a verb that also works while reading the pane
  (`c` collect, `x` cancel). Return `true` for the keys it claimed; everything
  else falls through to the pane's scroll keys.

A pane is a log by default: it opens at the tail and its subtitle says
`following` or `paused`. Two more fields cover the other body:

- `DetailContents.text` — prose instead of `lines`, wrapped to the width the pane
  renders at and re-wrapped on a resize. One source line is one paragraph; a blank
  line stays blank. `lines` remains the right shape for output that is already
  split.
- `DetailContents.tail: false` — a prose or list pane opens at the top and never
  claims to follow anything. Leave it out for a log.

A screen whose list is one of several **places** — scopes, lanes, states — overrides
`headerLabel()` (the rule's name), `summaryCells()` (the strip) and `emptyLabel()` (the
empty-list line), so `Tab` can change what is listed without a second renderer; both
labels default to the screen's options, and `attention()` puts a judgement about the whole
store on the rule rather than in a cell. The strip is [`strip.ts`](./strip.ts)'s: a place is a
`TabPlace` in a `PlaceTable` — the keys, the labels and the empty lines — and `placeLabel`,
`placeEmpty`, `stepPlace` and `tabPlaces(table, count)` are the four readers a screen calls, so the
count selector is the only part a board writes itself. `tabCells` / `tabRow` draw the row, `nextTab`
rings the places, and the word the hint row prints is `TAB_HINT` — so `/mails`, `/jobs`,
`/plans`, `/memory` and `/bytefly` draw one row from one author. It is the design
system's
[rule above](#a-tab-strip-is-the-summary-row):
a place per cell, one ink per cell, and every fact on the rule.

A table of verbs — what a key offers on a row, what it asks first, and what it
answers — is [`verbs.ts`](./verbs.ts)'s, generic over the row and the context, so two
screens cannot hold two copies of one key and a key cannot be offered where it does
nothing: `verbHints` prints its footer line, and `DockListScreen.pressVerb` presses it, so the
hint and the press are one decision.

A destructive action asks through [`confirm.ts`](./confirm.ts):
`ConfirmState.ask(prompt, accept)` holds the question, `resolve(data)` accepts on
`y`/`Y`, dismisses on `n`/`N`/Esc/`q`, and returns `undefined` for any
other key — `Enter` included — so neither a stray arrow nor a reflex Enter can
answer the question. The prompt ends in `? y/N`.

An act whose answer is text asks through [`compose.ts`](./compose.ts) instead:
the screen calls `compose(prompt, submit)` and the field replaces the footer's hint
row until Enter hands `submit` the trimmed body, or Esc drops it. An empty body is a
dismissal, and the field claims every key while it is open — so what a person types
cannot reach the list underneath.

The detail block carries footnotes about the focused row: what the row does not
already say. Never repeat its label, verdict, or duration — the row is one line
above, and a second copy is noise the reader has to compare. Prose that the hint
row already says with keys does not belong there either; a sentence that long is
clipped mid-word at the widths the screen runs at.

## Color roles

The rule — a role, never a literal, and what a reader may conclude from a color — is
[the rule above](#color-is-a-role).
`paint(theme, role, text)` resolves a `TuiRole` through `TUI_TOKENS`, the one place
the kit names a Pi token, its tool vocabulary (`toolTitle`, `toolOutput`) included, so
a renderer draws a tool block the way it draws a list. Use the shared
`selectionMarker`, `GLYPHS`, `SEPARATORS`, and `STATUS_KEYS` instead of retyping their
literals, `screenHint` / Pi's `keyHint` for the hint row, and `screenFooter` for the
hint row with its blank and closing rule.

A list accents the focused row's label (`labelRole: selected ? "accent" : "label"`).
`ScreenHint.color` is a `TuiRole`, so a key is painted by the page's rule rather than
by taste.

## Glyph records

The vocabulary and its four rules are
[the rule above](#a-glyph-is-one-column-and-one-meaning),
and the table there is held against `GLYPHS`. This file owns the record: `GLYPHS`
holds the literal and `GLYPH_SPECS` the facts about it, one record per name — the `ink`
class, the measured East-Asian `width`, and the one thing it `says`. A glyph without a
record, or a record without a glyph, does not compile, and one shape that serves
several jobs declares them with `also`.

Keep a vocabulary glyph imported rather than typed as a literal in shipped source. A browser
surface is out of that reach: a mark inside `content:"▸"` is a font glyph with no column to
spend. Where a line must spell one, it says why — `reasonFor`'s body is serialized for the
page, where an import would not exist.

## Width utilities

The rule is [above](#width-is-columns).
Use `visibleWidth`, `truncateToWidth`, and `wrapTextWithAnsi`, and start the
arithmetic from `Math.max(1, width)`. `fitCells` prices the clipped cell itself, so a
caller passes a width and gets a line that fits. Size from the live viewport —
`placeScreen`'s `room`, `viewportRows`, and `ListCursor`, fed by a `ViewportRowsSource`
(number or getter) with a sensible fallback — so a resize is picked up. `fallback` is *body* rows,
not a terminal height: the frame's own cost is not subtracted from it, which is the trap
each converted screen inherits from `viewportRows`. List screens stay docked; only the plan
review uses `FULL_SCREEN_OVERLAY`.

## Sanitizing text

The rule is [above](#text-you-did-not-type). The choice this file makes is which function:
`sanitizeLine` for anything bound for a widget or the
terminal, and `stripControlChars` alone for multi-line text that must keep its
newlines.

Program output — a log file, a child's stdout, a tailed file — goes through
`sanitizeUntrustedLine` instead. It removes OSC, CSI, and single-character escapes
whole (so the printable tail of an escape never reaches the terminal), then resolves
`\r` the way a terminal would, squeezes whitespace, and clips. `sanitizeLine` would
leave `[31m` behind, because it turns ESC into a space.

## Spelling a command

Two readers, two spellings, and only the terminal's is the kit's. The markdown mark — a
backticked span, `` `card land <id>` `` — belongs to the model channel: a tool's result, a
refusal, an injected marker. It is read there by the model and should name a door the surface registers.

A terminal line is plain text, so a command in it is spelled bare: `/lead take`. A
backtick there prints as itself, which is a mark that reads as markup to nobody. The edge
is where the mark comes off: `plainDoor` in
[`../../base/text.ts`](../../base/text.ts) unmarks a span that opens with
`/` and leaves every other span alone, so `--why`, `all:true` and a glob keep their
punctuation. It is called where a line leaves for a person, never inside a row renderer —
`say()`, a `/lead` answer, `notify()`, and `DockListScreen`'s `say` press, which unmarks a
screen's own line for every surface at once.

A sentence both channels print is written once, marked, and unmarked at the terminal edge.
Two constants for one sentence is the drift this section exists to name: the board's
mistype line showed a terminal reader its door wrapped in backticks for six versions.

## Keys

`matchesKey` / `Key` match a binding, and the bindings the page lists are the ones
every surface answers. A screen that scrolls a window rather than moving a cursor maps
`navIntent` (or `navigateScroll`) to its own offset arithmetic and keeps only its
screen-specific letters local; the fullscreen plan review is that case — the shared
six keys come from `navIntent`, while its page letters (`b`, space) and half-page
(`ctrl+u/u`, `ctrl+d/d`) stay its own.

## Components

Implement `Component` with `invalidate()`, update an instance in place, read live
state on each render, and call `requestRender()` only after state changes. Never
hold themed strings in state unless `invalidate()` rebuilds them.

Pi renders the whole tree every frame, so a component that derives its lines from
another one memoizes them with `RenderCache` — `lines()` keyed on width and the
source lines' identity, or `keyed()` for a component with no inner component (a
header's view, a footer's snapshot), keyed on the parts it read: primitives by
value, an object such as the theme by identity — and drops the memo in
`invalidate()`. Re-deriving every line per frame is what makes a long transcript
feel slow. The rule the memo serves — a widget is derived from state, never
authoritative — is [the rule above](#building-a-surface).

## Focus

Reserve the name `focused` for a real focus `get` / `set` pair. Pi's `setFocus`
duck-types a focusable with `"focused" in component` and then assigns a boolean
there, so any other member of that name — a method, say — is silently shadowed
and the first call throws at runtime.

## Tests

A capability suite groups the modules it covers and asserts fields, width
bounds, ordering, and glyphs — never literal column padding. An extension's
screen coverage lives in its declared capability suite.
