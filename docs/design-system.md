# Design system

Every terminal surface in this pack is drawn with one kit, and the kit is Pi's:
the same block grammar, the same color roles, the same glyphs, no private visual
language. The browser surfaces are drawn by four layers of their own instead, and each
derives from these themes: [the look](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/web/README.md)
(palette, reset, shell, components), [the assembly](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/page/README.md)
(atoms, class table, client fragments), [the wire](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/stream/README.md)
(the event stream both halves) and [the document](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/shared/markdown/README.md)
(the block scan and the one inline renderer).
This page is the terminal kit's rule set — what a mark means when you *read* a
screen, and what a surface must do when you *write* one. The module-by-module
contract that implements it lives beside the code, in
[`lib/surface/tui/README.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md);
the name of a function, a screen's members, and every ceiling are there, and this
page is what those modules exist to make easy.

## Reading the screen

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

A line that cannot fit is clipped, not wrapped: a summary that loses a cell ends in
`…`, priced into the width, so a narrow terminal never reads as the whole thing. A
resize is picked up on the next frame rather than at the next open.

The keys are shared: `Esc` closes, `j`/`k` and the arrows scroll, `g`/`G` and
`Home`/`End` jump. Every mouse interaction has a key path, and the hint row names the
rest.

## A tab strip is the summary row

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

## Color is a role

A surface names a role and the theme supplies the color, so switching `bytefly-dark`
for `bytefly-light` re-skins every screen without one of them changing. There is no
literal color anywhere in a surface: not a hex value, not an ANSI sequence, not a Pi
token inline. The roles are:

| Role | Paints | Means |
|---|---|---|
| `accent` | `accent` | The brand highlight: selection, focus, a model name. |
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
| `hue1` | `accent` | A category: blue. |
| `hue2` | `mdListBullet` | A category: purple. |
| `hue3` | `mdCode` | A category: pink. |
| `hue4` | `success` | A category: green. |
| `hue5` | `warning` | A category: amber. |
| `toolTitle` | `toolTitle` | A tool call's name. |
| `toolOutput` | `toolOutput` | A tool result's body. |

A role is not a token: six of these paint a color another one already paints, which
is the point of naming a role. The `Paints` column is what the kit maps to, never
something a surface writes — a surface names the role.

### A hue identifies, a verdict judges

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
a colour further from it (`test/theme-ramp.test.ts`). A ratio cannot hold this: the pale
step that read as the hotter of the two was the louder one on the canvas.

On a key, color means consequence: `accent` for a screen's primary action, `warn` for
one that discards state (a revert, a kill, a stop, a clear, a forget), and `bad` for
one that ends the session — `/wechat`'s control screen ships its logout in `bad`.
Keys that only navigate, scroll, or select stay `faint`, so a colored key is always
one worth a second thought.

## A glyph is one column and one meaning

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
| `⚑` | The lead of a team. |
| `⎇` | A branch. |
| `⑂` | A worktree. |
| `↺` | A rewind: the prompt snapshot it returns to. |
| `⬥` | A recorded state. |
| `\` | A code row that continues below, under the same mark. |

Four rules hold the vocabulary together; `lib/surface/tui/glyphs.test.ts` gates two of them:

- **One column.** Never wide, fullwidth, or emoji, which cost two columns in every
  profile. East-Asian *ambiguous* marks are allowed and are recorded as such, because
  a CJK-width profile draws those two.
- **One meaning.** No two marks may say the same thing. Two shapes that both read "go"
  are one too many, and only the words a mark says can catch it.
- **One ink per family**, a rule a reviewer holds rather than a gate — no table records a
  family. A slot's marks share a weight; a filled mark beside a hairline one reads as two.
- **One shape may serve several jobs**, declared once — an arrow is a join and a cue,
  a caret a running job and an open fold.

## Width is columns

Width is terminal columns, never string length: a CJK character or a combining mark
takes a different count than the characters in the source. Every line a surface
returns fits the width it was given, and the arithmetic starts from a width of at
least one.

## Text you did not type

Anything the model wrote, or a file contained, is neutralized before it reaches a
widget: control characters go, and the text collapses to a single line. A program's
own output is a different problem — a log file, a child's stdout, a tailed file — and
its escape sequences are removed whole rather than left behind as printable text.

What you can rely on as a reader: a log line, a filename, or a search result cannot
move the cursor, repaint the screen, or hide what follows it. What that means for the
trust boundary is [security](./security.md)'s subject.

## Building a surface

Reach down the ladder in order and stop at the first rung that works: Pi's own
`ctx.ui.select`, `confirm`, `input`, and `editor`; then `notify`, `setStatus`, and
`setWidget`; then the pi-tui components. Only a surface that needs its own layout and
input gets its own renderer, and nothing ever builds a second terminal renderer.

Then the rules, in one line each:

- A color comes from a role.
- A width is in terminal columns, and a line that cannot fit loses a cell to `…`.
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
whose entries rise only when the reason is written beside one. `COLLAPSED_ROWS` is a
ratchet — an entry per shipped block at 80 columns, its module and suite in the [terminal
kit's README](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md) — and
`test/dependencies.test.ts` a gate: a new row, primitive, or glyph is argued at one of them.

## Related docs

| Topic | Document |
|---|---|
| The chrome these rules draw: header, footer, notices, the control center | [bytefly](./extensions/bytefly.md) |
| Every tool and command, by name | [Tools and commands](./tools-and-commands.md) |
| Themes, and the settings that choose one | [Configuration](./configuration.md) |
| What leaves the machine, and what text is trusted | [Security](./security.md) |
| Every surface, one page each | [All extensions](./extensions/README.md) |
