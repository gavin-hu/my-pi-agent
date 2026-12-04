# bytefly — the terminal, explained

`bytefly` is the visible layer of the pack: the startup header, the two-line
footer, the user-message nameplate, the rule that closes each turn, the frame every
tool block is drawn in, the working line on the composer, and the `/bytefly`
control center where extensions, skills, and settings are switched.

<img src="../../assets/screens/chrome.png" alt="A session wearing bytefly: the startup nameplate, the user message label and rule, a tool block with its result on the rail, and the footer with location, modes, context, spend, and model" width="1678" height="1264">

- **One theme for the whole chrome** — `bytefly-dark` or `bytefly-light`, or the
  system's preference.
- **The control center is the front door**: `/bytefly` lists every extension and
  skill with a checkbox and, at most, one verdict word.
- **The footer tells you where you are**: location, modes, alerts on one line;
  context, spend, tokens, and model on the other.

## What you can do

| What you want | What to do |
|---|---|
| Open the control center | `/bytefly` |
| Switch an extension or skill on or off | `Space` on its row |
| Change a setting | `/bytefly settings`, then `Space` on the value |
| Pick a theme | the `Theme` row in Settings |
| Write a change for this project only | `s` switches Global ↔ Project; Project is the default |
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

The header says what is off, each tab carries its count, and the body lists one
row per resource: name, checkbox, one verdict word, and the focused row's path
beside it. The glyph column is for problems only — `!` on a row Pi refused — so an
enabled row and an off one differ by the box and the word `off`, not by a second
glyph. The tab row's right edge states the scope a change is written to
(`scope: Project`), and the note under it names the personal file the rows tagged
`· Global` live in. When the list scrolls, the range row says which group it is
showing (`Setup · 4–15 of 15`) instead of a bare ordinal. `Tab` moves between
Extensions, Skills, and Settings; `?` shows every key, and while it is open the key
table takes the body's width rather than the fact pane's. The divider beside the
focused row is accented, so the row and its facts read as one line.

The block beside (or under) the focused row says where its `Space` lands: `Writes`
names the list entry a toggle adds, `Stored in` names the settings file whose path
carries the scope, and an extension that ships a page gets `Doc` with
`docs/extensions/<name>.md`. `Enter` grows the block — `Doc`, a skill's own file and
its description, the `bytefly.json` section an extension owns (`── board`) or the one
a setting lives in — and anything the block cannot fit says so: `… N more lines`,
followed by `· Enter to expand` when the block is drawing under a short list.

The pointer does what the keys do: a click on a tab opens that section, a click on
the `scope:` chip switches scope, a click on a row's box column focuses that row and
toggles it, and a click anywhere else in a row only moves the focus. The boxes come
from the row the frame drew, so a click lands on the name it reads.

## Reference

**Commands.** `/bytefly [extension]` opens Extensions; `/bytefly settings`,
`/bytefly skills`; `/bytefly prices` names anything the session could not price;
`/bytefly update` re-runs the update check; `/bytefly upgrade` installs what it
found, behind a confirmation. Outside the TUI each prints its listing instead of
mounting the screen.

**Keys.** Eight, one per verb. `Esc` closes — clearing a filter or an editor first,
and applying what is pending once the screen is gone — and in the filter editor it puts
back the query `/` was pressed with; `←/→` (or `Tab`) changes
section; `Space` toggles a row or edits a value; `Enter` is the one growth — it
expands the focused row's facts, and shows the `bytefly.json` section the row lives
in, on Settings and on an extension that owns one; `u` resets — a
setting to its default, a resource row's Project override away; `s` switches scope —
Project by default in a trusted project, Global in an untrusted one; `/` filters,
matching a row's verdict word or a setting's origin as well as its text, and `Ctrl+U`
clears it while the editor is open; `?` lists
every key, and stays on the hint row at any width. Movement — `↑/↓ j/k`, `g G`, `[ ]` —
is never on the hint row; `?` names it.

**The surfaces.** The header replaces Pi's when `quietStartup` is on. The footer's
left line carries location, mode, and alerts; the right carries a context gauge,
session spend, tokens, cache, and the model. The chip beside the location is the name
the team knows this session by — the label a join settled for it, the page's seat after
`/board` — read from the session's own record, so a `/new` or a `/reload` draws it again on
the next frame instead of losing it. Pi's own session name never stands
in, so a session that has not joined draws no chip. A join draws it on the frame the command
returns and an exit clears it there, without waiting for a turn; a record whose process has ended
stops naming a teammate within two seconds, while one whose heartbeat merely aged does not, because
a paused pane whose process still runs is still on the team. A project states its team in `bytefly.json`'s
`team` section (the **Teammates** row); one that states none gets five names, a `[]` is how a
project draws no chip, and a name a join takes is drawn while its session is on
the bus. Each turn closes
with a rule naming its number, duration, tools, and outcome. Every tool block leads
with its call line and hangs its result on the rail. Notices from any extension draw
at the transcript margin with a severity rail.

**Updates.** Once per session a check names the packages that are behind and marks the header with this
package's marker and Pi's own, replacing Pi's startup update blocks with the one themed notice. The result is
cached in `~/.pi/agent/bytefly/update.json`. `PI_OFFLINE` skips it, and nothing about the session is sent:
[security](../security.md) says what leaves the machine.

## Limits

- The chrome, the footer, the working line, and the control screen are interactive
  surfaces: a print, JSON, or RPC run gets the listings and the notices, not the
  frame.
- OS notifications need a channel the OS accepts; a TTY is required for the OSC
  methods, so a headless run falls back to an OS-level notification or none.
- The update check is a suggestion, never an automatic install.

## Settings

The screen is the catalogue: the sixteen descriptors in screen order. Those are the
preferences a session changes: sixteen preferences across five headings — Setup,
Notifications, Session, Board, Team — plus the fourteen `bytefly.json` rows it
can write. All sixteen are listed in either scope: the three personal-file rows,
**Startup screen** and **Theme** in Pi's `settings.json`, **Currency** in the
personal `bytefly.json`, are read when the session starts and land on reload, so
Project draws them disabled and tagged `· Global`. A heading names the job rather than the
section a value lives in, so the pen sits with the names — **Who signs**, **Spot-check
waiver**, **Teammates** under **Team** — and **Board** holds the three WIP limits. The list is capped at sixteen rows so the screen fits a 30-row
terminal: the catalogue stops scrolling at 29 rows wide and 33 in a single column, and a
shorter terminal scrolls the list rather than the frame. The scope line reads
`bytefly: Settings · Project · 16 settings`.

To switch the extension off, toggle `bytefly` in `/bytefly`: Pi's own header,
footer, and tool blocks take over, and every other extension keeps working.

## Learn more

- [Configuration keys](../configuration-reference.md) — every key, with its default.
- The sections behind the screen: [`chrome`](../configuration-reference.md#chrome--transcript-chrome),
  [`price`](../configuration-reference.md#price--cost-calculation), and [`notify`](../configuration-reference.md#notify--os-notifications).
- [`serve`](../extensions/serve.md) — the chip in the footer while a page is open.
- [`plan`](../extensions/plan.md) — the `Shift+Tab` chord the editor binds.
- [Design system](../design-system.md) — the vocabulary these blocks and screens are drawn with.
- [Install](../install.md) — what to do after a fresh install.
