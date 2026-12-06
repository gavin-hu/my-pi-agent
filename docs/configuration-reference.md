# Configuration reference

Every key, section by section, with its type, default, and bounds. Where a value
resolves, and how to change one, is in [Configuration](./configuration.md).

## Contents

- [Look up a key](#look-up-a-key)
- [Section index](#section-index)
- [Document metadata](#document-metadata)
- [`board` — the shared feature board](#board--the-shared-feature-board)
- [`team` — the project's own team](#team--the-projects-own-team)
- [`serve` — the session's page server](#serve--the-sessions-page-server)
- [`price` — cost calculation](#price--cost-calculation)
- [`notify` — OS notifications](#notify--os-notifications)
- [`chrome` — transcript chrome](#chrome--transcript-chrome)
- [`file-read` — document and spreadsheet extraction](#file-read--document-and-spreadsheet-extraction)
- [`file-browse` — the local file server](#file-browse--the-local-file-server)
- [`code-review` — what a review compares](#code-review--what-a-review-compares)
- [`job` — background jobs](#job--background-jobs)
- [`watch` — file and command watchers](#watch--file-and-command-watchers)
- [`plan` — the store's bound and the entry door](#plan--the-stores-bound-and-the-entry-door)
- [`memory` — durable notes](#memory--durable-notes)
- [`rewind` — snapshots](#rewind--snapshots)
- [`subagent` — delegated runs](#subagent--delegated-runs)
- [`todo` — the todo widget](#todo--the-todo-widget)
- [`web-access` — search and fetch](#web-access--search-and-fetch)
- [`wechat` — the WeChat bridge](#wechat--the-wechat-bridge)
- [`session-bus` — mail retention](#session-bus--mail-retention)
- [`worktree` — isolated worktrees](#worktree--isolated-worktrees)

## Look up a key

Every key is listed below, section by section, with its type, default, and
bounds. The key column is the dotted path inside the section, so
`currency.decimals` under `price` is the document's `price.currency.decimals`. A
key whose value is a free-form map or an array of objects gets one row, with its
child shape described under the table.

The sections, by what they are for:

| Group | Sections |
|---|---|
| Plan and delegate | [`board`](#board--the-shared-feature-board), [`todo`](#todo--the-todo-widget), [`job`](#job--background-jobs), [`watch`](#watch--file-and-command-watchers), [`subagent`](#subagent--delegated-runs) |
| Keep your work safe | [`worktree`](#worktree--isolated-worktrees), [`rewind`](#rewind--snapshots), [`memory`](#memory--durable-notes) |
| Reach the world | [`web-access`](#web-access--search-and-fetch), [`serve`](#serve--the-sessions-page-server), [`file-browse`](#file-browse--the-local-file-server), [`code-review`](#code-review--what-a-review-compares), [`file-read`](#file-read--document-and-spreadsheet-extraction), [`wechat`](#wechat--the-wechat-bridge) |
| Chrome and upkeep | [`price`](#price--cost-calculation), [`notify`](#notify--os-notifications), [`chrome`](#chrome--transcript-chrome) |

Every table is checked against the defaults its loader exports by
`test/config-docs.test.ts`, so a renamed key or a changed default fails the
suite. Each extension's own `README.md` remains the place for behaviour beyond
the keys.

## Section index

Each section is named for its owner or the concept it holds.
`worktree` reads its project document from the repository root rather than the
active working directory.

| Extension | Section | Covers |
|---|---|---|
| [`board`](extensions/board.md) | `board` | WIP limits for `plan` and `execute`. |
| [`board`](extensions/board.md) | `team` | The team a project names: the names a bare join draws from. |
| [`bytefly`](extensions/bytefly.md) | `price`, `notify`, `chrome` | Cost rates/currency/peak schedule, OS notifications, and the transcript rail glyph. |
| [`serve`](extensions/serve.md) | `serve` | The port every page of a session shares. |
| [`session-bus`](extensions/session-bus.md) | `session-bus` | Mail retention: the message TTL and the grace after a record dies. |
| [`file-read`](extensions/file-read.md) | `file-read` | Read limits, enabled formats. |
| [`file-browse`](extensions/file-browse.md) | `file-browse` | Page limits. |
| [`code-review`](extensions/code-review.md) | `code-review` | The diff a review reads and the page's limits. |
| [`job`](extensions/job.md) | `job` | Log-tail size and other job limits. |
| [`watch`](extensions/job.md#settings) | `watch` | Watch limits, wake behaviour, and poll interval. |
| [`plan`](extensions/plan.md) | `plan` | The stored plans' bound, and whether the model's `enter` asks first. |
| [`memory`](extensions/memory.md) | `memory` | Note injection limits. |
| [`rewind`](extensions/rewind.md) | `rewind` | Snapshot scope and retention. |
| [`subagent`](extensions/subagent.md) | `subagent` | Run deadline, transcript retention. |
| [`todo`](extensions/todo.md) | `todo` | Widget behaviour. |
| [`web-access`](extensions/web-access.md) | `web-access` | Search provider and fetch limits (`search` and `fetch` groups). |
| [`wechat`](extensions/wechat.md) | `wechat` | Bridge, media, and peer-feedback settings. |
| [`worktree`](extensions/worktree.md) | `worktree` | Worktree directory name and behaviour. |

`context`, `file-open`, and `question` read no configuration.

## Document metadata

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `$schema` | string | | | Editor-schema pointer; ignored by the loaders. |
| `version` | integer | `1` | `1` or newer | Document schema version; `migrate:config` stamps it and no loader reads it. |

## `board` — the shared feature board

The board's own section: how many cards a lane holds, who answers its pen, and whether that pen may
excuse a spot-check. `/bytefly settings` edits the three limits under `Board`, and the pen's two
answers — `authority` and `waiver` — under `Team`, beside the names it draws them from. The section
is read at the call that spends it, through a stamp of the two documents: a change lands on the
board's next call, without a restart.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `wip.perOwner` | integer | `1` | `1`–`20` | Cards one session may hold in flight at once, counting `plan`, `execute` and `blocked`; a claim or an assignment past it names the card the session already holds and the way out. |
| `wip.plan` | integer | `3` | `1`–`20` | Cards a repository may hold in `plan` at once; a claim that would exceed it is refused with the count, the limit, and the ways out. |
| `wip.execute` | integer | `5` | `1`–`20` | Cards a repository may hold in `execute` at once, on the same terms. |
| `authority` | string | `"person"` | `person`, `lead` | Who answers the pen: `person` refuses every sign, land and decision the lead takes on its own authority, `lead` lets a lead that holds the seat run unattended — it signs with `card sign`, lands, stops and decides, and each act records `authority: lead`. An unknown word is `person`, so an older build reads a newer setting as the default rather than as autonomy. |
| `waiver` | string | `"off"` | `off`, `lead` | Whether that pen may close a card with no spot-check: `off` needs one, and `lead` lets it waive the check per card, naming a reason the card keeps (`review.byInstruction`, plus `authority: lead`). A waiver is not a signature and does not widen `authority` — it says nobody looked, so the merge proof is what vouches for the tree — and a person's real review replaces one afterwards. With `waiver: lead` every card still costs one recorded reason, which a board that says nothing does not pay. |

The project document's section is normalized over the global one key by key, so a repository
can raise its own numbers and keep everything else.

## `team` — the project's own team

Who the footer names, and who a bare join draws from. The section has a default — five names — so a
repository that says nothing has a name to draw; a file states the team it wants instead, whole, and
one that states nobody draws no chip. Who signs is the pen, not a name: a session holding the board's seat presents a card, and the signature
is the keyboard's — or that seat's, where `board.authority` is `lead`.
`/bytefly settings` edits `authority`, `waiver` and the list under `Team`. The section is read at the call that needs it,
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

## `file-browse` — the local file server

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `maxFileBytes` | integer | `1048576` | `0`–`1073741824` | Files larger than this are not rendered inline. |
| `maxThumbBytes` | integer | `5242880` | `0`–`1073741824` | Images larger than this get an icon instead of a thumbnail. |
| `maxTextLines` | integer | `5000` | `1`–`1000000` | Lines rendered before a text file is truncated. |
| `maxDirEntries` | integer | `2000` | `1`–`1000000` | Directory entries listed before the listing is truncated. |
| `thumbnails` | boolean | `true` | | Render inline image thumbnails in listings. |
| `markdown` | boolean | `true` | | Render Markdown files as formatted HTML instead of plain text. |
| `markdownHtml` | boolean | `true` | | Re-emit sanitized raw HTML inside rendered Markdown; `false` escapes it as text. |
| `maxIndexEntries` | integer | `20000` | `1`–`1000000` | Files collected for the quick-open index before it is truncated. |
| `gitDiff` | boolean | `true` | | Offer the uncommitted-change tags: the changes tag, the row markers, and the links onto the review page. |
| `live` | boolean | `true` | | Push live status to open pages over `/events`. |
| `liveIntervalMs` | integer | `5000` | `250`–`60000` | How often a connected page is sent a status frame. |

## `code-review` — what a review compares

`base` is the left end a review opens on when it names none: `change`, `branch`, and
any pair that gives only a right side. The repository's default branch is detected, so
a project whose default has no `origin/HEAD` and is not `main` or `master` names it
once here. `diffContext` and `maxDiffLines` live here too: `file-browse` set them while
it drew a diff of its own, and a project that moved them here keeps what it had.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `base` | string | `""` | a ref, or `""` to detect | The ref a review's left end defaults to: `""` detects the default branch (`origin/HEAD`'s, else a local `main` or `master`) and reads it through its `origin/` ref. A ref that does not resolve, or one longer than 200 characters, is refused by name. |
| `diffContext` | integer | `3` | `0`–`100` | Unified context lines around each hunk. |
| `maxDiffLines` | integer | `4000` | `1`–`1000000` | Diff lines per file before a page truncates and says so. The whole-file view reads the same cap and names the total it showed when the file was read whole. |
| `maxFiles` | integer | `200` | `1`–`10000` | Changed files the page lists; the rest are counted, not drawn. |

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

`worktree` reads the project document from the repository root rather than the
active working directory. The settings screen has no rows for it; every key below
is a `bytefly.json` edit.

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

The bus keeps mail rather than consuming it: a `read` marks it told and the files stay. This
section says how long they stay. `/bytefly settings` has no row for it; both keys are a
`bytefly.json` edit, read once at the start of a session, so a change takes effect on the next
session or from `/reload`.

| Key | Type | Default | Values | What it does |
|---|---|---|---|---|
| `messageTtlMinutes` | integer | `1440` | `1`–`10080` | Age past which a message ends, in the inbox it was sent to and in those no record holds. |
| `unheldGraceMinutes` | integer | `60` | `0`–`10080` | Grace after the record that could read an inbox dies: its `message` and `event` mail ends when this lapses, while an `ask`, a `handoff` and a file this build cannot parse wait for `messageTtlMinutes`. `0` ends that mail on the first tick after the death. |
