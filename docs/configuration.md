# Configuration

Most extensions need no configuration. Everything that can be changed lives under one
top-level section of one document, `bytefly.json`, named for its owner or the concept it
holds — bytefly itself owns three (`price`, `notify`, `chrome`).

This page answers both halves: where a setting lives and how to change one, then every
key, section by section, with its type, default, and bounds.

## Contents

- [Where a setting lives](#where-a-setting-lives)
- [Change a setting](#change-a-setting)
- [What people usually change](#what-people-usually-change)
- [Look up a key](#look-up-a-key)
- [Document metadata](#document-metadata)
- [`board` — the shared feature board](#board--the-shared-feature-board)
- [`pen` — the board's pen](#pen--the-boards-pen)
- [`team` — the project's own team](#team--the-projects-own-team)
- [`price` — cost calculation](#price--cost-calculation)
- [`notify` — OS notifications](#notify--os-notifications)
- [`chrome` — transcript chrome](#chrome--transcript-chrome)
- [`file-read` — document and spreadsheet extraction](#file-read--document-and-spreadsheet-extraction)
- [`codebase` — the tree's limits and the diff a review reads](#codebase--the-trees-limits-and-the-diff-a-review-reads)
- [`job` — background jobs](#job--background-jobs)
- [`watch` — file and command watchers](#watch--file-and-command-watchers)
- [`plan` — the store's bound and the entry door](#plan--the-stores-bound-and-the-entry-door)
- [`memory` — durable notes](#memory--durable-notes)
- [`rewind` — snapshots](#rewind--snapshots)
- [`subagent` — delegated runs](#subagent--delegated-runs)
- [`serve` — the session's page server](#serve--the-sessions-page-server)
- [`todo` — the todo widget](#todo--the-todo-widget)
- [`web-access` — search and fetch](#web-access--search-and-fetch)
- [`wechat` — the WeChat bridge](#wechat--the-wechat-bridge)
- [`worktree` — isolated worktrees](#worktree--isolated-worktrees)
- [`session-bus` — mail retention](#session-bus--mail-retention)
- [Migrating from older versions](#migrating-from-older-versions)
- [Environment variables](#environment-variables)
- [State](#state)
- [Learn more](#learn-more)

## Where a setting lives

A value resolves in three layers, each later one over the previous:

1. the loader's built-in default;
2. `<agent-dir>/bytefly.json` — the global document, in Pi's agent directory
   (`PI_CODING_AGENT_DIR`, usually `~/.pi/agent`);
3. `<checkout>/.pi/bytefly.json` — the project document, in the repository the session
   belongs to; outside a worktree that is `<cwd>/.pi/bytefly.json`.

A key set in the project file overrides the same key from the global file; a key
the project file leaves out keeps the global value. The project document is the
repository's: every reader — the board, `/bytefly settings`, and each extension's own
config — resolves it at the checkout's root, so inside a worktree it is the checkout's
`.pi/bytefly.json`, and a copy written in the worktree is read by nobody. Edit the
checkout's file when you mean the repository's setting.
The last file that states a value wins, and the settings screen writes a single key
into whichever file the scope selector names.

| Scope | File | Applies to | Written by |
|---|---|---|---|
| Global | `<agent-dir>/bytefly.json` | every session on this machine | the settings screen's **Global** scope, or a hand edit |
| Project | `<checkout>/.pi/bytefly.json` | this project: the repository the session belongs to | the settings screen's **Project** scope, or a hand edit |

Three exceptions are worth knowing:

- **Pi's own settings.** The **Startup screen** and **Theme** rows write Pi's
  `settings.json` rather than `bytefly.json`, and are Global only because Pi
  exposes no project scope for them. The screen keeps both rows listed in
  **Project** and draws them disabled, tagged `· Global`, so the catalogue reads
  the same in both scopes and `Space` says where the change belongs. The other Pi
  preferences the screen once carried — output padding and the hardware cursor —
  stay in Pi's own `/settings`.
- **One key at a time.** The screen writes only the key you changed, preserving
  every sibling, other section, and metadata key.
- **Metadata.** `$schema` and `version` are ignored by the loaders: `migrate:config`
  stamps `version` when it is missing, and nothing warns about it. See
  [Document metadata](#document-metadata).

A missing or malformed document is ignored, so a broken file never blocks a
session; the settings screen shows the defaults instead.

## Change a setting

Two ways in, and the same two destinations. If the row exists in `/bytefly settings`, change it there: the screen validates
the value and writes one key. If it does not, edit the section's table below in
the file for the scope you want, and the next session reads it.

**From the settings screen.**

1. Run `/bytefly settings` (`/bytefly`, then `→`, opens the same section).
2. The scope opens on **Project** in a trusted project, and on **Global** in one
   Pi does not trust — the only scope a project file can be written in. `s`
   switches between them, and the tab row's right edge says which one writes.
3. Move with `↑`/`↓`, then `Space` or `Enter` to change the value: a switch
   toggles, a choice cycles, and a text row opens an editor saved with `Enter`.
4. `u` removes the key so its default applies again; it refuses for **Startup
   screen** and **Theme**, which are Pi's own rows, and for a Project row that
   only inherits Global. `J` shows the stored section as JSON.
5. Close the screen and accept the reload it offers.

**By hand.**

1. Open `<agent-dir>/bytefly.json` for every project, or `<cwd>/.pi/bytefly.json`
   for one. Create the file if it does not exist.
2. Put the key under its section, as a dotted path flattened into nested objects:

   ```json
   {
     "version": 1,
     "chrome": { "rail": "│" },
     "job": { "wakeOnFinish": true }
   }
   ```

3. Save valid JSON; a malformed file is ignored.
   The next session picks the value up.
## What people usually change

| I want to… | Where |
|---|---|
| get a desktop alert when a turn, a job, or a question needs me | **Desktop notifications** in `/bytefly settings` |
| see costs in another currency | **Currency** in `/bytefly settings` |
| set the cost precision after choosing a currency | [`price.currency.decimals`](#price--cost-calculation) |
| change the rail glyph beside tool results | [`chrome.rail`](#chrome--transcript-chrome) |
| put a label on a hidden thinking run, or none at all | [`chrome.thinking`](#chrome--transcript-chrome) |
| use the light palette, or follow the system's preference | **Theme** in `/bytefly settings`, or `theme` in Pi's own settings |
| keep more snapshots, or turn off the pre-restore one | [`rewind.max`](#rewind--snapshots), [`rewind.safetySnapshot`](#rewind--snapshots) |
| wake the agent when a job finishes, or keep jobs after exit | **Resume after a job**, [`job.detachedByDefault`](#job--background-jobs) |
| wake the agent on a watcher match | [`watch.wakeOnMatch`](#watch--file-and-command-watchers) |
| stop injecting memory notes | [`memory.inject`](#memory--durable-notes) |
| choose the worktree base, branch prefix, fetch, or prune age | [`worktree`](#worktree--isolated-worktrees) |
| pin the port every page of a session shares, so a bookmarked URL survives a restart | [`serve`](#serve--the-sessions-page-server) |
| use a self-hosted search service or a Brave key | [`web-access`](#web-access--search-and-fetch) |
| change document read limits | [`file-read`](#file-read--document-and-spreadsheet-extraction) |
| raise the board's WIP limits, say who signs and whether a check may be waived, or say who is on the team | **Plan limit**, **Execute limit**, **Who signs**, **Spot-check waiver**, **Teammates** in `/bytefly settings`, or [`board`](#board--the-shared-feature-board), [`pen`](#pen--the-boards-pen) and [`team`](#team--the-projects-own-team) |

`/bytefly settings` is a shortlist of the preferences a session changes — sixteen
rows across five headings (Setup, Notifications, Session, Board, and Team), named in
bold above. Everything else — the tuning numbers, the
cosmetic labels, and the settings Pi's own `/settings` owns — is the file or Pi's
screen; the key list below has all of it.

## Look up a key

Every key is listed below, section by section, with its type, default, and
bounds. The key column is the dotted path inside the section, so
`currency.decimals` under `price` is the document's `price.currency.decimals`. A
key whose value is a free-form map or an array of objects gets one row, with its
child shape described under the table.

The sections, by what they are for:

| Group | Sections |
|---|---|
| Plan and delegate | [`board`](#board--the-shared-feature-board), [`pen`](#pen--the-boards-pen), [`todo`](#todo--the-todo-widget), [`job`](#job--background-jobs), [`watch`](#watch--file-and-command-watchers), [`subagent`](#subagent--delegated-runs) |
| Keep your work safe | [`worktree`](#worktree--isolated-worktrees), [`rewind`](#rewind--snapshots), [`memory`](#memory--durable-notes) |
| Reach the world | [`web-access`](#web-access--search-and-fetch), [`serve`](#serve--the-sessions-page-server), [`codebase`](#codebase--the-trees-limits-and-the-diff-a-review-reads), [`file-read`](#file-read--document-and-spreadsheet-extraction), [`wechat`](#wechat--the-wechat-bridge) |
| Chrome and upkeep | [`price`](#price--cost-calculation), [`notify`](#notify--os-notifications), [`chrome`](#chrome--transcript-chrome) |

Every table is checked against the defaults its loader exports by
`test/gates/rules/config-docs.ts`, so a renamed key or a changed default fails the
suite. Each extension's own `README.md` remains the place for behaviour beyond
the keys.

## Section index

Each section is named for its owner or the concept it holds.

| Extension | Section | Covers |
|---|---|---|
| [`board`](extensions/team.md) | `board` | WIP limits for `plan` and `execute`. |
| [`board`](extensions/team.md) | `pen` | Who answers the pen: who signs, whether a spot-check may be waived, and the repository's own gate command. |
| [`board`](extensions/team.md) | `team` | The team a project names: the names a bare join draws from. |
| [`bytefly`](extensions/bytefly.md) | `price`, `notify`, `chrome` | Cost rates/currency/peak schedule, OS notifications, and the transcript rail glyph. |
| [`serve`](extensions/serve.md) | `serve` | The port every page of a session shares. |
| [`session-bus`](extensions/team.md) | `session-bus` | Mail retention: the message TTL, the grace after a record dies, and whether a read ends a note. |
| [`file-read`](extensions/file-read.md) | `file-read` | Read limits, enabled formats. |
| [`codebase`](extensions/codebase.md) | `codebase` | The tree's page limits and the diff a review reads (`browse` and `review` groups). |
| [`job`](extensions/job.md) | `job` | Log-tail size and other job limits. |
| [`watch`](extensions/job.md#settings) | `watch` | Watch limits, wake behaviour, and poll interval. |
| [`plan`](extensions/plan.md) | `plan` | The stored plans' bound, and whether the model's `enter` asks first. |
| [`memory`](extensions/memory.md) | `memory` | Note injection limits. |
| [`git`](extensions/git.md#settings) | `rewind` | Snapshot scope and retention. |
| [`subagent`](extensions/subagent.md) | `subagent` | Run deadline, transcript retention. |
| [`todo`](extensions/todo.md) | `todo` | Widget behaviour. |
| [`web-access`](extensions/web-access.md) | `web-access` | Search provider and fetch limits (`search` and `fetch` groups). |
| [`wechat`](extensions/wechat.md) | `wechat` | Bridge, media, and peer-feedback settings. |
| [`git`](extensions/git.md#settings) | `worktree` | Worktree directory name and behaviour. |

`context`, `file-open`, and `question` read no configuration.

## Document metadata

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `$schema` | string | | | Editor-schema pointer; ignored by the loaders. |
| `version` | integer | `1` | `1` or newer | Document schema version; `migrate:config` stamps it and no loader reads it. |

## `board` — the shared feature board

The board's section holds one fact: how many cards a lane holds. `/bytefly settings` edits the three
limits under `Board`, beside who answers the pen. The section is read at the call that spends it,
through a stamp of the two documents: a change lands on the board's next call, without a restart.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `wip.perOwner` | integer | `1` | `1`–`20` | Cards one session may hold in flight at once, counting `plan`, `execute` and `blocked`; a claim or an assignment past it names the card the session already holds and the way out. |
| `wip.plan` | integer | `3` | `1`–`20` | Cards a repository may hold in `plan` at once; a claim that would exceed it is refused with the count, the limit, and the ways out. |
| `wip.execute` | integer | `5` | `1`–`20` | Cards a repository may hold in `execute` at once, on the same terms. |

The project document's section is normalized over the global one key by key, so a repository
can raise its own numbers and keep everything else.

## `pen` — the board's pen

The pen's own section: who answers it, whether it may excuse a spot-check, and the command a red
check is diagnosed against. `board` and `pen` are one subject each — the lanes a card is pulled
into, and the judgement that closes it — which is why the pen's three keys sit together rather than
beside the limits whose name they used to borrow. `/bytefly settings` edits `who` and `waiver` under
`Team`; `gate` is a `bytefly.json` edit. The section is read at the call that spends it, through the
same stamp as `board`, so `migrate:config` carries a file written before it existed.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `who` | string | `"person"` | `person`, `lead` | Who answers the pen: `person` refuses every sign, land and decision the lead takes on its own authority, `lead` lets a lead that holds the seat run unattended — it signs with `card sign`, lands, stops and decides, and each act records `authority: lead`. An unknown word is `person`, so an older build reads a newer setting as the default rather than as autonomy. |
| `waiver` | string | `"off"` | `off`, `lead` | Whether that pen may close a card with no spot-check: `off` needs one, and `lead` lets it waive the check per card, naming a reason the card keeps (`review.byInstruction`, plus `authority: lead`). A waiver is not a signature and does not widen `who` — it says nobody looked, so the merge proof is what vouches for the tree — and a person's real review replaces one afterwards. With `waiver: lead` every card still costs one recorded reason, which a board that says nothing does not pay. |
| `gate` | string | absent | one line, ≤ 200 chars | The command this repository's own merge gate runs — `bun run check` here. A review runs the card's check once and never this; a *failed* check runs it once to say whose failure it is, so the refusal reads "the repository's gates are red" when the tree is at fault and the card's own sentence when it is not. Absent means a failure is always the card's, which is true and cheaper; a value that is not one line is no gate at all. |

The project document's section is normalized over the global one key by key, so a repository may
state only the pen's answer it changes and keep the global one for the rest.

## `team` — the project's own team

Who the footer names, and who a bare join draws from. The section has a default — five names — so a
repository that says nothing has a name to draw; a file states the team it wants instead, whole, and
one that states nobody draws no chip. Who signs is the pen, not a name: a session holding the board's seat presents a card, and the signature
is the keyboard's — or that seat's, where [`pen.who`](#pen--the-boards-pen) is `lead`.
`/bytefly settings` edits the pen's `who` and `waiver` and the list under `Team`. The section is read at the call that needs it,
through the same stamp, so a new name is drawn by the next turn.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `teammates` | string[] | `["gavin","tom","jack","mike","sam"]` | names, each at most 40 characters, at most 20 of them | Who is on the team. The footer draws a session's name only when it is one of these, so a stated empty list draws no chip. A name is kept as written, once, and a file that states more than the ceiling keeps the first twenty. A typed `/team join <label>` takes just that name and never writes the file; a bare `/team join` takes the first name here that no session wears, and when every name is worn it takes none — the session is drawn by the tail of its id until somebody names it. The name itself lives on the session's own bus record. |

The project document's section is normalized over the global one key by key, so a file may state
only the key it changes. `migrate:config` retires the `team.lead` and `board.lead` spellings a file
written before this section existed may still carry, and moves `board.teammates` into it.

## `price` — cost calculation

The footer's cost total. Read once per footer install, so a change needs a
reload. `/bytefly settings` edits `currency.code` in your personal file; choosing a
currency also writes its default `currency.decimals`, which is a `bytefly.json` edit
after that.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `currency.code` | string | `"CNY"` | `CNY`, `USD` | Pricing algorithm, and which built-in table `rates` starts from. Both apply `peak`; only `USD` falls back to Pi's recorded dollars for an unmatched model. |
| `currency.decimals` | integer | `2` | `0`–`4` | Digits after the decimal point. |
| `rates` | object | DeepSeek's published rates in the selected currency | One entry per `provider/model`, up to 200 keys | Per-million-token prices; merged key by key across the global and project documents, and a key past the 200th is ignored. |
| `peak.timezone` | string | `"Asia/Shanghai"` | An IANA zone | Zone the peak windows are stated in; an unknown zone drops the whole schedule. |
| `peak.windows` | array | DeepSeek's weekday windows | Up to 16 entries | The peak windows. |

`rates` are stated in the currency `currency.code` selects: `CNY` starts from
DeepSeek's published yuan table and `USD` from its published dollar table, and a
hand-written entry is read in that same unit. Switching the code therefore
starts from the other built-in table instead of reinterpreting your numbers, and
a `rates` stated in the same section as the code merges over it. Choosing a
currency also writes its default precision; that can be overridden afterwards. The symbol follows the code and is not configurable. A `rates` entry takes `input`, `output`, `cacheRead`, and `cacheWrite` (number,
`0`–`1000000`, default `0`) and `offPeakMultiplier` (number, `0`–`1`, default
`1`). A key present in both documents replaces the other. An entry stating none
of the five numbers is ignored, and so is a key added once the merged table holds
200.

A `peak.windows` entry takes `from` and `to` (`HH:MM`, both required) and `days`
(ISO weekdays `1`–`7`, `1` = Monday; omitted means every day). `from` is
inclusive, `to` exclusive, and a `to` at or before `from` wraps past midnight.

## `notify` — OS notifications

Read at `session_start`; `/bytefly settings` edits `enabled` and the four
triggers. `method` and `title` are `bytefly.json` edits.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `enabled` | boolean | `false` | | Raise a notification at all. |
| `turnFinished` | boolean | `true` | | Announce a run that settled. |
| `needsInput` | boolean | `true` | | Announce a prompt raised during a run. |
| `jobFinished` | boolean | `true` | | Announce a finished background job. |
| `matchFound` | boolean | `true` | | Announce a `watch` wake match: a watcher with `wake` on matched, raised as soon as the agent is idle. |
| `method` | string | `"auto"` | `auto`, `osc777`, `osc99`, `toast`, `osascript`, `notify-send` | Delivery route; `auto` picks from the terminal, then the platform. |
| `title` | string | `"Pi"` | Up to 40 characters | Notification title. |

An explicit `method` this host cannot deliver — a platform notifier on another
platform, or an OSC method with no terminal — is dropped at send time; `auto`
never is, because it picks from the environment.

## `chrome` — transcript chrome

The part of bytefly's look that a config file controls. It has no row on the
settings screen; `rail` and `thinking` are `bytefly.json` edits.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `rail` | string | `"╎"` | Exactly one visible column | Glyph that leads a tool result and a notice body. |
| `thinking` | string | `""` | At most 32 characters | Label a hidden thinking run draws in place of its content. **Empty draws nothing at all** — not even the blank row the run would have owned — which is the default, because a turn draws one marker per model round-trip and only one of those carries the answer. `Ctrl+T` shows the content whatever this says. |

The palette beside that rail is Pi's, not this document's. The pack ships two —
`bytefly-dark` and `bytefly-light` — and installing it changes nothing until you
pick one: the **Theme** row in `/bytefly settings` writes Pi's own `settings.json`,
and `"theme": "bytefly-light/bytefly-dark"` there follows the system's light/dark
preference. [bytefly](extensions/bytefly.md) covers the screen.

## `file-read` — document and spreadsheet extraction

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `maxFileBytes` | integer | `20971520` | `1024`–`536870912` | Reject files larger than this many bytes. |
| `maxChars` | integer | `40000` | `200`–`100000` | Default character budget for the returned slice. |
| `extractTimeoutMs` | integer | `30000` | `1000`–`300000` | Per-call extraction deadline; a parser that outlasts it is abandoned and the read fails with this limit named. |
| `formats.pdf` | boolean | `true` | | Enable PDF extraction. |
| `formats.docx` | boolean | `true` | | Enable DOCX extraction. |
| `formats.doc` | boolean | `true` | | Enable DOC extraction. |
| `formats.odt` | boolean | `true` | | Enable ODT extraction. |
| `formats.rtf` | boolean | `true` | | Enable RTF extraction. |
| `formats.xlsx` | boolean | `true` | | Enable XLSX extraction. |

`formats` accepts only the six ids above; an unknown id or a non-boolean value is
ignored, and an absent id keeps its registry default.

## `codebase` — the tree's limits and the diff a review reads

Two blocks, one section. `browse` holds the tree's caps and its live cadence; `review` holds
what a review compares and the diff's caps. A document that still names the old `file-browse`
or `code-review` section keeps working: `codebase.browse` wins over `file-browse` and
`codebase.review` over `code-review`, key by key, and a block the `codebase` section omits is
read from its old section, then from the defaults.

`base` is the left end a review opens on when it names none: `change`, `branch`, and
any pair that gives only a right side. The repository's default branch is detected, so
a project whose default has no `origin/HEAD` and is not `main` or `master` names it
once here.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `browse.maxFileBytes` | integer | `1048576` | `0`–`1073741824` | Files larger than this are not rendered inline. |
| `browse.maxThumbBytes` | integer | `5242880` | `0`–`1073741824` | Images larger than this get an icon instead of a thumbnail. |
| `browse.maxTextLines` | integer | `5000` | `1`–`1000000` | Lines rendered before a text file is truncated. |
| `browse.maxDirEntries` | integer | `2000` | `1`–`1000000` | Directory entries listed before the listing is truncated. |
| `browse.thumbnails` | boolean | `true` | | Render inline image thumbnails in listings. |
| `browse.markdown` | boolean | `true` | | Render Markdown files as formatted HTML instead of plain text. |
| `browse.markdownHtml` | boolean | `true` | | Re-emit sanitized raw HTML inside rendered Markdown; `false` escapes it as text. |
| `browse.maxIndexEntries` | integer | `20000` | `1`–`1000000` | Files collected for the quick-open index before it is truncated. |
| `browse.gitDiff` | boolean | `true` | | Offer the uncommitted-change tags: the changes tag and the row markers. |
| `browse.live` | boolean | `true` | | Push live status to open pages over `/events`. |
| `browse.liveIntervalMs` | integer | `5000` | `250`–`60000` | How often a connected page is sent a status frame. |
| `review.base` | string | `""` | a ref, or `""` to detect | The ref a review's left end defaults to: `""` detects the default branch (`origin/HEAD`'s, else a local `main` or `master`) and reads it through its `origin/` ref. A ref that does not resolve, or one longer than 200 characters, is refused by name. |
| `review.diffContext` | integer | `3` | `0`–`100` | Unified context lines around each hunk. |
| `review.maxDiffLines` | integer | `4000` | `1`–`1000000` | Diff lines per file before a page truncates and says so. The whole-file view reads the same cap and names the total it showed when the file was read whole. |
| `review.maxFiles` | integer | `200` | `1`–`10000` | Changed files the page lists; the rest are counted, not drawn. |

## `job` — background jobs

`/bytefly settings` edits `wakeOnFinish`; `detachedByDefault` is a `bytefly.json`
edit.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `enabled` | boolean | `true` | | Track jobs at all. |
| `showStatus` | boolean | `true` | | Show the `▸ N` / `✗ N` chips while jobs run or a failure is unreported. |
| `wakeOnFinish` | boolean | `false` | | Default `wake` for a new job: trigger one agent turn when it finishes. |
| `detachedByDefault` | boolean | `false` | | Leave jobs running when the session ends unless a job opts out; the store's daemon holds them. |
| `maxJobs` | integer | `20` | `1`–`500` | Finished jobs kept in the registry before the oldest are pruned. |
| `maxLogLines` | integer | `100` | `1`–`5000` | Log lines returned to the model by `logs`. |
| `maxLogBytes` | integer | `8388608` | `0`–`1073741824` | Bytes a log segment may reach before it rotates to `<id>.log.1`; `0` keeps logs unbounded. |
| `killGraceMs` | integer | `5000` | `0`–`60000` | Grace period before a SIGTERM escalates to SIGKILL. |
| `maxRunning` | integer | `8` | `1`–`32` | Live jobs at which a `start` is refused; the store's daemon enforces it. |
| `daemonIdleMs` | integer | `60000` | `5000`–`600000` | Quiet time with no job and no live session, after which the store's daemon exits. |
| `repaintMs` | integer | `1000` | `100`–`10000` | Chip refresh interval while jobs run. |
| `registryDir` | string | | | Override for the registry and log directory; the default sits under the agent directory. |

## `watch` — file and command watchers

The settings screen has no row for it; `wakeOnMatch` is a `bytefly.json` edit.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `enabled` | boolean | `true` | | Allow `add`; `false` refuses to start a watcher. |
| `showStatus` | boolean | `true` | | Show the chips while watchers run or a match is unreported. |
| `wakeOnMatch` | boolean | `false` | | Default `wake` for a new watcher: trigger one agent turn on a match. |
| `maxWatchers` | integer | `20` | `1`–`200` | Live watchers kept before `add` is refused. |
| `maxRecords` | integer | `50` | `1`–`1000` | Records kept in the table, running and finished together; past it `add` drops the oldest finished watcher. |
| `maxMatches` | integer | `200` | `1`–`5000` | Matches kept per watcher before the oldest are dropped. |
| `maxLogLines` | integer | `500` | `1`–`5000` | Raw lines kept per watcher for `logs`. |
| `maxLogBytes` | integer | `1048576` | `1024`–`8388608` | Bytes kept per watcher for `logs`, counted in UTF-8. The tail holds whole lines under this, except that the newest line is kept even when it alone is over — a tail that emptied itself would read as a broken watcher. `maxLogLines` is a count and a line reaches 1 MiB, so this is the size bound that one leaves open. |
| `matchLines` | integer | `50` | `1`–`2000` | Lines returned by `matches` and `logs` when the call omits a count. |
| `matchChars` | integer | `4096` | `1024`–`262144` | Longest prefix of a line a pattern or exclude is run against — the bound on what one line can cost, because the work grows with the square of the prefix: one unselective line measured ~150 ms at 16 KiB and ~9 ms at this default, while every surface prints at most 200 characters of a line. A pattern `add` accepts is bounded by this number per line: that is the other half of the budget, and not a proof the pattern is safe. |
| `pollMs` | integer | `500` | `100`–`60000` | File poll interval; watchers do not use `fs.watch`. |

## `plan` — the store's bound and the entry door

The settings screen has no row for it; each key is a `bytefly.json` edit.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `enter` | string | `"manual"` | `auto`, `manual` | Whether the model's `enter` takes write access away silently. `auto` opens no dialog, and is the only value that lets a session with no interactive UI — a headless run, a subagent — plan at all; `manual` asks once per entry. Read at each `enter`, so an edit lands at the next one. Set it in your personal `bytefly.json` when a project's other sessions should keep asking. |
| `enabled` | boolean | `true` | | Sweep the stored plans after a write and at session start. `false` makes both no-ops and leaves the `/plans` screen's `s`/`S` the only door. |
| `keep` | integer | `100` | `1`–`5000` | Newest plans kept per repository, whatever their age. |
| `maxAgeDays` | integer | `180` | `0`–`3650` | Age past which a plan is removed even inside the count bound — a second deletion trigger, not a protection; `0` makes every plan older than today old enough, a large value makes the trigger inert. |

A plan is removed when it is outside the newest `keep` of its repository **or** older than
`maxAgeDays` — either trigger alone, so a busy store loses its oldest and a small one still loses a
stale plan. Those two bounds are the whole protection a plan has. A card records the plan it
executes by name, so the plan store keeps no board fact and reads none: the board is what refuses a
card whose plan has gone, and re-planning is the repair. A revision goes only with its plan.

## `memory` — durable notes

The settings screen has no row for it; `inject` is a `bytefly.json` edit.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `inject` | boolean | `true` | | Inject stored notes before each run. |
| `maxInjectBytes` | integer | `8192` | `512`–`32768` | Largest injected body, in UTF-8 bytes. The policy block is never dropped to fit it. |
| `statusTtlDays` | integer | `30` | `1`–`365` | How long a `status` note is recalled without a fresh assertion. |

## `rewind` — snapshots

`/bytefly settings` edits `autoSnapshots`; `max` and `safetySnapshot` are
`bytefly.json` edits.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `autoSnapshots` | boolean | `true` | | Take one automatic snapshot per user prompt. |
| `max` | integer | `20` | `0`–`1000` | Snapshot refs kept per root; automatic and pre-restore safety snapshots both count. |
| `includeUntracked` | boolean | `true` | | Include untracked, non-ignored files in a snapshot. |
| `safetySnapshot` | boolean | `true` | | Snapshot the current state before a restore, so a rewind can itself be undone. |
| `autoPrune` | boolean | `true` | | Prune refs beyond `max` after an automatic snapshot. |
| `showStatus` | boolean | `true` | | Show the `↺ N` chip. |
| `watch` | string[] | `[]` | | Extra tool names treated as mutating, so a call triggers a snapshot. |
| `ignore` | string[] | `[]` | | Tool names never to snapshot; the extension's own tools are always excluded. |
| `refNamespace` | string | `"refs/pi/rewind"` | | Git ref namespace for stored snapshots; trailing slashes are stripped. |

Pruning runs after an automatic snapshot, not after a restore, so a safety
snapshot and the snapshot it restored from remain available for a follow-up
restore. Both count toward `max`, so a restore-heavy session keeps fewer prompt
snapshots than the number alone implies.

## `subagent` — delegated runs

Read once per session, on the frame; a call that arrives first reads it lazily.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `timeoutMs` | integer | `300000` | `0`–`3600000` | Wall-clock limit for one child run; `0` disables it. A run past it is killed and fails with `Timed out after …`. |

## `serve` — the session's page server

`/bytefly settings` has no row for this; it is a `bytefly.json` edit. `/board`, `/browse`,
and a browser plan review all answer on this one port, so it is the address to bookmark.
Without this key the port is the project's own — its repository key hashed into
`4780`–`5779` — so two repositories do not compete and a restart lands where it was. Pin
it in the project document when a repository needs a number of its own: a global value is
one port for every session.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `port` | integer | `0` | `0`–`65535` | TCP port on `127.0.0.1` for every page of the session; `0` takes the project's own port in `4780`–`5779`, falling back to an OS-chosen one when it is taken, and a positive value pins it. A pinned port that is already in use is reported with a message naming this key instead of moving the pages to another port. |
| `autoOpen` | boolean | `true` | | Whether `/browse` and `/board` open their page in the default browser. `false` prints the URL and runs no launcher, so a headless project stays headless; a turn answered from outside the terminal never opens a tab. `/plan`'s browser step is not gated. |

## `todo` — the todo widget

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `hideWhenComplete` | boolean | `true` | | Hide the one-line widget once every item is completed; an empty list always hides. |

## `web-access` — search and fetch

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `search.provider` | string | `"auto"` | `auto`, `duckduckgo`, `searxng`, `brave` | `auto` picks the first configured backend; a named id forces it, even when it is not configured. |
| `search.endpoint` | string | `""` | `""` or an `http(s)://` URL | SearXNG base URL; empty means SearXNG cannot run. |
| `search.language` | string | `"auto"` | `auto` or a language code | SearXNG language; `auto` picks `zh-CN` for CJK input and `en` otherwise. |
| `search.safeSearch` | integer | `0` | `0`–`2` | SearXNG safesearch level: 0 off, 1 moderate, 2 strict. |
| `search.categories` | string | `"general"` | | SearXNG `categories` parameter. |
| `search.apiKeyEnv` | string | `""` | | Environment variable holding an API key; preferred over `apiKey`. |
| `search.apiKey` | string | `""` | | Literal API key fallback for keyed backends and auth proxies. |
| `search.maxResults` | integer | `8` | `1`–`20` | Default number of results. |
| `search.timeoutMs` | integer | `15000` | `1000`–`120000` | Whole-call budget in milliseconds: the throttle wait and the provider request are its stages, and a failure names the stage it lost to. |
| `search.maxBytes` | integer | `5000000` | `1024`–`50000000` | Maximum response size in bytes. |
| `search.minIntervalMs` | integer | `500` | `0`–`60000` | Minimum spacing between requests. |
| `search.maxOutputChars` | integer | `12000` | `1000`–`100000` | Character budget for the model-facing text. |
| `search.userAgent` | string | `"my-pi-agent/0.1 (+https://github.com/gavin-hu/my-pi-agent)"` | | User-Agent sent with search requests. |
| `fetch.timeoutMs` | integer | `20000` | `1000`–`120000` | Whole-call budget in milliseconds: the lookup, every redirect hop, the body read, and a PDF parse are its stages, and a failure names the stage it lost to. |
| `fetch.maxBytes` | integer | `5000000` | `1024`–`50000000` | Maximum response size in bytes. |
| `fetch.maxOutputChars` | integer | `20000` | `500`–`100000` | Default and ceiling for the returned text slice. |
| `fetch.userAgent` | string | `"my-pi-agent/0.1 (+https://github.com/gavin-hu/my-pi-agent)"` | | User-Agent sent with fetch requests. |
| `fetch.acceptLanguage` | string | `"zh-CN,zh;q=0.9,en;q=0.8"` | | `Accept-Language` header. |
| `fetch.allowPrivateHosts` | boolean | `false` | | Allow loopback, private, and internal targets, disabling the SSRF guard. |
| `fetch.maxRedirects` | integer | `5` | `0`–`10` | Redirect hops to follow, each one re-validated. |
| `fetch.maxBodyChars` | integer | `100000` | `1000`–`1000000` | Maximum request body length in characters. |
| `fetch.pdfEnabled` | boolean | `true` | | Extract text from PDF responses with the optional `unpdf` package. |
| `fetch.cacheEnabled` | boolean | `true` | | Cache extracted pages for the registration. |
| `fetch.cacheTtlMs` | integer | `300000` | `0`–`3600000` | Cache entry lifetime; `0` never expires. |
| `fetch.cacheMaxEntries` | integer | `8` | `1`–`50` | Maximum cached pages. |
| `fetch.cacheMaxBytes` | integer | `8000000` | `1024`–`50000000` | Maximum total cached text bytes. |

## `wechat` — the WeChat bridge

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `maxTurnsPerHour` | integer | `0` | `0`–`500` | Turns allowed in a rolling hour; `0` disables the cap. |
| `maxReplyChars` | integer | `4000` | `1`–`20000` | Longest message a reply is split into; a split part's `[i/n] ` marker counts against it. A limit too small for the marker its part count needs keeps one code point per part, marker and all. |
| `botAgent` | string | `"pi-wechat"` | Up to 256 characters | Identifier sent as `base_info.bot_agent`. |
| `channelVersion` | string | `"0.1.0"` | | Plugin version sent as `base_info.channel_version`. |
| `cdnBaseUrl` | string | `"https://novac2c.cdn.weixin.qq.com/c2c"` | | Base URL for CDN media downloads and uploads; trailing slashes are stripped. |
| `maxMediaBytes` | integer | `20971520` | `1024`–`104857600` | Inbound media larger than this is skipped. |
| `mediaRetentionDays` | integer | `7` | `0`–`3650` | Inbound files older than this many days are pruned at each bridge start and every six hours; `0` keeps every one. |
| `maxInboundChars` | integer | `8000` | `1000`–`100000` | Inbound text longer than this is truncated before it reaches the model. |
| `typingIndicator` | boolean | `true` | | Send a typing indicator while an inbound turn is generated. |
| `pollHoldMs` | integer | | `1000`–`120000`; below `1000` clears the setting | Long-poll hold to request from the server, in milliseconds. |

## `worktree` — isolated worktrees

The settings screen has no rows for it; every key below is a `bytefly.json` edit.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `dir` | string | `".pi/worktrees"` | | Directory under the repository root that holds managed worktrees. |
| `baseRef` | string | `"fresh"` | `fresh`, `head` | Branch a new worktree starts from: `fresh` fetches the remote default branch, `head` uses local HEAD. |
| `branchPrefix` | string | `"worktree-"` | | Prefix of the branch a managed worktree creates. |
| `fetchRemote` | boolean | `true` | | Fetch the remote before branching from the default branch. |
| `fetchTimeoutMs` | integer | `5000` | `0`–`600000` | Timeout for that fetch, in milliseconds. |
| `onExit` | string | `"ask"` | `ask`, `keep`, `remove` | What `worktree` action `exit` does by default: ask, always keep, or always remove. `remove` is the one route that discards uncommitted files without being asked again. |
| `pruneAfterDays` | integer | `7` | `0`–`3650` | Age in days after which `/worktree prune` may remove a clean, unused worktree. |
| `include` | string[] | `[]` | | Gitignored files copied into a new worktree; the fallback when `.worktreeinclude` is absent. |
| `skipOverrides` | string[] | `[]` | | Built-in tool names not to re-register, so another extension can own them. |
| `guard.blockFileEscapes` | boolean | `true` | | Block `write`/`edit` whose resolved path leaves the active worktree. |
| `guard.blockReadEscapes` | boolean | `false` | | Also confine the readers (`read`, `grep`, `find`, `ls`, `read_doc`) and input redirection to the active worktree. |
| `guard.blockGitRedirects` | boolean | `true` | | Block git commands aimed at the main checkout. |
| `guard.blockSymlinkEscapes` | boolean | `true` | | Block writes whose real path leaves the worktree through a symlink. |
| `guard.blockUnparsableCommands` | boolean | `false` | | Block shell commands whose git behaviour cannot be verified. |
| `guard.blockPowershell` | boolean | `true` | | Refuse the `powershell` tool while isolated; it is not re-rooted or guarded, so its relative paths would resolve at the main checkout. `false` allows it and is reported as a gap by `/worktree`. |

## `session-bus` — mail retention

The bus keeps mail rather than consuming it: a `read` marks it told and the files stay, unless
`clearOnRead` says otherwise. This section says how long they stay, and whether a read may end them.
`/bytefly settings` has no row for it; each key is a `bytefly.json` edit, read once at the start of a
session, so a change takes effect on the next session or from `/reload`.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `messageTtlMinutes` | integer | `1440` | `1`–`10080` | Age past which a message ends, in the inbox it was sent to and in those no record holds. |
| `unheldGraceMinutes` | integer | `60` | `0`–`10080` | Grace after the record that could read an inbox dies: its `message` and `event` mail ends when this lapses, while an `ask`, a `handoff` and a file this build cannot parse wait for `messageTtlMinutes`. `0` ends that mail on the first tick after the death. |
| `clearOnRead` | boolean | `false` | | A `session read` ends the notes it marked told — a `message` and an `event` — in the reader's own inbox, so the page it printed is gone. An `ask` is a debt and a `handoff` is work, so both outlive the read either way. |
## Migrating from older versions

Before the shared document, each extension read its own `<name>.json`
(`document.json`, `jobs.json`, `web-access.json`, …). The migration ships with the
repository rather than with the published package — `scripts/` is not in the tarball
`pi install npm:` unpacks — so run it from a checkout, once per machine and per
repository:

```bash
git clone https://github.com/gavin-hu/my-pi-agent && cd my-pi-agent && bun install
bun run migrate:config --project <repo-root>   # --dry-run previews, --keep keeps the old files
```

It moves each legacy file into its section, renames an already-migrated
`document` section to `file-read`, moves bytefly's former top-level
`currency`/`rates`/`peak` under `price`, moves the pen's `board.authority`,
`board.waiver` and `board.gate` into `pen` — `authority` becoming `who` — and
retires the `board.lead` and `team.lead` keys no loader reads any more, stamps
`version`, and deletes the legacy files. It skips an existing section and refuses to touch a malformed document,
so it is safe to re-run. It reads the same agent directory an installed `pi`
writes, so the checkout migrates what the package left behind.
## Environment variables

Three variables change how the package runs; the `PI_WORKTREE_*` ones are set by
the extension and need no attention.

**You set these.**

| Variable | Meaning |
|---|---|
| `PI_DISABLED_EXTENSIONS` | Comma- or whitespace-separated extension names to load without; case-insensitive, unknown names ignored. |
| `PI_OFFLINE` | Turns off Pi's automatic network activity; `bytefly`'s update check reads it too, so an offline session makes no package-update or version request. |
| `PI_CODING_AGENT_DIR` | The agent directory the global document resolves against. |

**The package sets these.**

| Variable | Meaning |
|---|---|
| `PI_WORKTREE_ROOT` | The effective working directory while a worktree is active. |
| `PI_WORKTREE_BRANCH` | The worktree's branch name. |
| `PI_WORKTREE_MAIN` | The main checkout path: `exit` and `prune` return to it, and a settings read resolves the repository's document there. |

Do not set those by hand: they describe the session to its child processes.
## State

A per-repository store under the agent directory is filed by the repository's identity, which
two machines can compute alike from the remote URL or, failing that, the history's first commit; a
repository with neither is filed by its path, and that key means this machine only. Nothing reads
across the two yet: which stores are shared is a decision each one makes.

### The agent directory

The names below are reserved by this package. A store is state, so it is created `0700` with `0600`
files; a directory in this table with mode `—` is not this package's to narrow. There is no
migration: an older `0755` store narrows on its next write.

| Path | Holds | Written by | Mode |
|---|---|---|---|
| `bytefly.json` | the global document, one section per extension | `bytefly`'s settings screen | `—` |
| `memory.md` | global notes, injected into every run | [`memory`](./extensions/memory.md) | `0600` |
| `agents/` | agent definitions a subagent may run | you | `—` |
| `presence/` | this machine's own state, which a sync client must not replicate: the round's write lock per repository identity, and the host identity its member records name | [`team`](./extensions/team.md) | `0700` |
| `repos/` | one directory per repository: its round, plans, jobs, memory store and worktree registry | [`team`](./extensions/team.md), [`plan`](./extensions/plan.md), [`job`](./extensions/job.md), [`memory`](./extensions/memory.md), [`git`](./extensions/git.md) | `0700` |
| `wechat/` | the bridge's credentials, cursor and media | [`wechat`](./extensions/wechat.md) | `0700` |
| `bytefly/` | the update check's cached answer | [`bytefly`](./extensions/bytefly.md) | `—` |

The `wechat` extension keeps runtime state under `<agent-dir>/wechat/`:
`credentials.json` (mode `0600`, the one stored account this bridge runs),
`state.json` (the poll cursor, the one conversation's reply token and last
inbound time, and the recent message ids used to ignore a replay), `media/`
(downloaded inbound files, pruned once they pass `mediaRetentionDays`), and
`poller.lock` (one runtime owns the account at a time). This is login and runtime
state, not configuration; [each extension's page](./extensions/README.md) names
the files it writes.

### The project `.pi` directory

Pi reads a fixed set of names from a project's `.pi` — `settings.json`, `mcp.json`,
`SYSTEM.md`, `APPEND_SYSTEM.md`, `extensions/`, `skills/`, `prompts/`, `themes/` — and this
package adds one document and one directory per concept beside them. Every path either side
writes, and whether it can be deleted:

| Path | Holds | Written by | Safe to delete |
|---|---|---|---|
| `settings.json` | Pi's project settings, resource paths, and package declarations | `pi install --local`, or the settings screen's **Startup screen** and **Theme** rows | no — the project's packages go with it |
| `bytefly.json` | this project's overrides, one section per extension | `bytefly`'s settings screen (**Project** scope), or a hand edit | no |
| `worktrees/` | managed checkouts, each on its own branch | [`git`](./extensions/git.md) | not while one is live; it prunes its own |
| `agents/` | project agents, read-only | you | no |
| `cache/` | the typecheck's build info and the gate's lock | `bun run check` | yes — the next run rewrites it |
| `tmp/` | scratch a one-off probe or script writes | you | yes — it is scratch |

An extension that needs state adds a directory named for its concept and creates it on first
use, so a listing of `.pi` is a manifest of who wrote what; `bytefly.json` is the only root-level
file this package adds, and it does not grow. A project decides for itself which of these it
shares, in its own `.pi/.gitignore` — the documents above are the ones to keep out of a commit.
Nothing hand-authored belongs in it: a one-off probe script belongs in `tmp/`, which
`.pi/.gitignore` ignores; one that imports nothing from this checkout belongs in a system
temporary directory.
## Learn more

| Topic | Document |
|---|---|
| Changing settings on screen, for a user | [`bytefly`](./extensions/bytefly.md) |
| Trust boundaries around state and credentials | [Security](./security.md) |
| One extension's own configuration section | [each extension's page](./extensions/README.md) |
