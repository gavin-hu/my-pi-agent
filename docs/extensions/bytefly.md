# bytefly — the terminal, explained

`bytefly` is the visible layer of the pack: the startup header, the two-line footer, the rail above
the composer, the nameplate, the turn rule, every tool block's frame, the run line, and `/bytefly`.

<img src="../../assets/screens/chrome.png" alt="A session wearing bytefly: the header naming `Pi v1.10.0` enhanced by `bytefly v0.35.1`, three rows of key hints, the nameplated question `who draws the transcript blocks — pi, or the pack?` with its one-line answer, the pack's own `edit src/greet.ts` block — `+1 −1` beside the call, and a four-line diff drawing the changed line twice, once struck and once added — the `job · 2 background jobs finished` notice with `j1 bun test · exit 0` and `j2 bun run check:all · exit 1` on their own rails, the turn rule reading `turn 3 · 1m12s · 1 tool`, the `Goal · active · Ship the bytefly chrome` and `Todos · 1/3 · Refreshing the screenshots` rails, the composer holding `re-shoot the hero from this frame`, and the two-line footer naming the seat behind its flag, the directory, the branch two commits ahead, and the mode, gauge, spend, and model" width="1740" height="931">

- **One theme for the whole chrome, and it is the brand's** — `bytefly-dark`, `bytefly-light`, or the system's: a blue glow on a night canvas, its violet above it.
- **The control center is the front door**: `/bytefly` lists every extension and skill with a checkbox and, at most, one verdict word, grouped under its pack — `Code`, `Team`, `WeChat`, `Base` — whichever door it came in through.
- **The footer is two rows with one job each**: the upper names who holds the session and where its work
  is — `⚑ <name>` in the seat, `⋈ <name>` on a team, then the directory itself anchored at `~` under home
  or `..` outside it, the branch with its distance from upstream, the worktree, the port — with decisions
  at the right margin: a failure, the mail waiting, records nothing could price. The lower leads with
  the session's mode and measures what is left.
- **The `edit` block is the pack's**: its diff is drawn from the tool's own `details.diff`,
  so every row keeps its mark and number, a long row breaks under a trailing `\` instead of
  losing them, and the call line carries the size of the change.
- **A call names its file short**: relative to the session's directory, `~/…` under home.

## What you can do

| What you want | What to do |
|---|---|
| Open the control center | `/bytefly` |
| Switch an extension or skill on or off | `Space` on its row |
| Change a setting | `/bytefly settings`, then `Space` on the value |
| Pick a theme | the `Theme` row in Settings |
| Choose where a change is written | the `Where changes are written` row in Settings, `Space` to flip it, or `s` from any section; Project is the default |
| Drop a project override | `u` on the row |
| See only what needs a look | `/`, then `off`, `not loaded`, or `hidden` |
| Find a row | `/`, then type |
| See what is waiting | a changed row reads `off · pending`; the header counts them |
| Apply what you changed | `Esc` to close, then confirm the reload — it names each write and its file |
| Check for a newer package | `/bytefly update` |
| Turn OS notifications on | `/bytefly settings` → Notifications |

## Try it

```text
/bytefly
```

The title names the section you are in, the header says what is off, and each tab carries
its count, so a narrow terminal loses a whole section to `…` rather than half a name. The
body lists one row per resource: the box, the name, one verdict word, and a glyph only on
a row that needs a look — so an enabled row and an off one differ by the box and the word
`off`, not by a second mark. When the list scrolls, the range row names the group it is
showing (`Setup · 4–15 of 17`), and an empty section says where its rows come from.

Under the list, two lines say what the row above cannot. `Path` names the file a
resource was resolved from and `Writes` the entry `Space` adds; a refused skill puts its
reason there instead. A setting answers with `Stored in` — the scope and file its value was
read from — and `About`, or, where both documents differ, the file it outranks:
`Shadowed  Global · <file>`, and `Replaced` for a list. Either line becomes the transition
while a change waits: `Pending off → on, saved, not applied`.

Settings opens on one row above the catalogue: `Where changes are written`, `Project` or
`Global`, flipped with `Space` or with `s` anywhere. Project is the default in a trusted project;
the choice is remembered in `~/.pi/agent/bytefly/panel.json`, and untrusted offers Global only.

There is no pointer on this screen and no key list: the hint row names the seven actions.

## Reference

**Commands.** `/bytefly [extension]` opens Extensions; `/bytefly settings`, `/bytefly skills`;
`/bytefly prices` names anything the session could not price; `/bytefly update` re-runs the
update check; `/bytefly upgrade` installs what it found, behind a confirmation.

**Keys.** Seven, one per action. `Esc` closes — clearing a filter or an editor first, and applying what is pending
once the screen is gone; in the filter editor it puts back the query `/` was pressed with, and on a filtered list the
first press widens the list instead; `Tab` changes section, wrapping; `Space` acts on the focused row — a resource
toggles, a setting changes or opens its editor, the scope row flips; `s` flips the scope from any section, the same
flip that row's `Space` makes; `u` resets — a setting to its default, a resource row's Project override away, and
only where it can do something, which is why a list hints it in Project scope alone; `/` filters, matching a row's
verdict word, a setting's origin, or a heading's `not installed` as well as its text. Movement is the kit's rather
than this screen's — `↑/↓ j/k`, PgUp/PgDn, Home/End, `g G` — so it moves this list the way it moves every list in
the pack and the hint row spends no columns saying so.

**The surfaces.** The header replaces Pi's when `quietStartup` is on. The footer's upper line carries the place — `⚑
gavin`, the directory the session is in (spelled `~` under home, `..` anywhere else, its leading segments spent before
its tail), the branch with its distance from upstream, the worktree, the page port — and, at its right margin, a
failure, the mail waiting and whatever else asks for a decision; the lower line leads with the session's mode and then
carries the context gauge, spend, child-run spend, tokens, cache, and the model. The mode's two forms are one width,
so a mode change moves nothing beside it: the gauge starts in the same column on every frame. The branch chip says
whether the work has landed as its own wide forms — `⎇ main +2 −3`, `−3` alone when only the upstream moved, `+2`
alone when it did not — with a zero side never printed, no count on a detached head or an untracked branch, and the
counts giving up their columns before the branch does. `⋈` marks a teammate and `⚑` the seat, each beside the exact
name of the session holding it: the name is never cut, the seat is stated once, and a session on no team draws neither
that cell nor a mail count. The branch's counts and the inbox count are reads taken where a run settles — an install,
a turn's start and its end, a branch change, a two-second tick — never on a frame. Every count is one badge — glyph, space
and the number at rest, the space gone together when the line tightens, an extension's chip too. The name is the label a
join settled for this session, read from its own record, so a `/new` or a `/reload` draws it again; Pi's own session name
never stands in, and a record whose process ended stops naming a teammate within two seconds while one whose heartbeat
merely aged does not, because a paused pane still runs. A project states its team in `bytefly.json`'s `team` section
(the **Names** row); one that states none gets five names, and an empty list draws no cell. Each turn closes with
a rule naming its number, duration, tools, and outcome. Every tool block leads with its call line and hangs its result
on the rail, and notices from any extension draw at the transcript margin with a severity rail. A search or a
listing draws ten rows at rest and counts the rest; the expand key shows the whole body. A hidden thinking run
draws no row — `chrome.thinking` puts a label back, and `Ctrl+T` shows the content either way. The composer's rules
carry one role — `warn` while planning, `accent` otherwise — and the working line rides the top rule in that ink.

**Updates.** Once per session a check names the packages that are behind and marks the header with this pack's
marker and Pi's own, replacing Pi's startup update blocks with the one themed notice — a single facet or this
repository's git checkout counts as the pack too. It caches the result in `~/.pi/agent/bytefly/update.json`;
`PI_OFFLINE` skips it, and nothing about the session is sent — [security](../security.md) says what leaves the machine.

## Limits

- The chrome, the footer, the working line and the control screen are interactive: a print, JSON or RPC
  run gets the listings and the notices, not the frame.
- OS notifications need a channel the OS accepts; a TTY is required for the OSC
  methods, so a headless run falls back to an OS-level notification or none.
- The update check is a suggestion, never an automatic install.

## Settings

The screen is the catalogue: the sixteen descriptors in screen order. Those are the preferences a session
changes: sixteen preferences across four headings (Setup, Notifications, Session, Team) plus the
fourteen `bytefly.json` rows it writes, all listed in both scopes. A heading names a job, not a section: **Team**
holds the three WIP limits, the pen's two words and the names it draws from — **Plan limit**, **Execute limit**,
**Cards per session**, **Who signs**, **Spot-check waiver**, **Names**. A heading whose extension this install does not have says so —
`Team (6) · not installed` — while its rows stay listed and editable, and `/` plus `not installed` finds it. One
row above the catalogue is the screen's own — **Where changes are written**, the scope every write uses, not a
preference any file holds. It is capped at sixteen rows so the screen fits a 32-row terminal: nine rows of frame,
the scope row, the settings, and the two rows the footer under it keeps. A shorter terminal scrolls the list, not
the frame. The text listing keeps its own headline, `bytefly: Settings · Project · 16 settings`.

To switch the extension off, toggle `bytefly` in `/bytefly`: Pi's own header,
footer, and tool blocks take over, and every other extension keeps working.

## Learn more

- [Configuration keys](../configuration.md) — every key, with its default.
- The sections behind the screen: [`chrome`](../configuration.md#chrome--transcript-chrome),
  [`price`](../configuration.md#price--cost-calculation), and [`notify`](../configuration.md#notify--os-notifications).
- [`serve`](../extensions/serve.md) — the chip in the footer while a page is open.
- [`plan`](../extensions/plan.md) — the `Shift+Tab` chord the editor binds.
- [Design system](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md) — the vocabulary these blocks and screens are drawn with.
- [Install](../install.md) — what to do after a fresh install.
