# Changelog

All notable changes to this package are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `serve`: workspace-scoped page mounts keep repository pages alive across `/new`, `/reload`, `/resume` and `/fork` on a workspace server whose remembered port survives session replacement and rebinds after the old mount releases, while session-scoped pages still close with their session; one process-wide port claim table covers workspace and session servers, so a later same-process session falls back instead of failing on a pinned port.

- `team`: the board page is a repository workspace page shared across Pi sessions — its descriptor, token and note live in the workspace registry and a replacement session hands off the old runtime and resumes the same port with current code — and each browser tab carries a `viewer` id resolved against the live roster so two sessions see their own title and an ended viewer falls back to the shared Waiting title.

- `codebase`: `/browse` and `/review` are separate pages at `/code` — a root-keyed workspace tree page on a shared server with no review routes and one root-owned close path, and a session-scoped review page with its own fixed seam — so concurrent sessions cannot hijack each other's review routes, `/browse stop` and `/review stop` close only their own page, and a worktree switch opens or adopts the next root's page without re-rooting another page.

### Changed

- `host`: a typed workspace-page registry owns page descriptors, module-epoch runtimes that hand off and resume, generation guards, one close path and revocable session clients, replacing the bare process-wide maps the board and code workspaces used.

- `job`: the daemon runs on Node >= 22.7 through `--experimental-transform-types` (preferring the running interpreter and falling back to `bun` on PATH), shares one limits table with the config section so envelope limits outside its bounds are ignored instead of passed through, reads store and log files asynchronously, and trims the protocol v3 wire record to fields surfaces read.

- `job`: the session client splits the row cache, announce-once delivery and subscribe/unsubscribe from the runtime, and the legacy importer loads only when a registry is present.

- `memory`: record and schema boundaries separate so the parameter schema no longer imports the crypto-bearing record module, ids come from Web Crypto, recall planning splits from text output with budget accounting, and the store's append and rewrite pipelines share one write path.

- `file-read`: format ids, limits, partial config overrides and the schema enum derive from one formats table.

- `git`: one runner core backs Pi and process execution, normalizing timeout precedence, abort signals, output caps, environment overlays and killed/truncated mapping, and codebase's local git readers use the same factory.

- `serve`: page themes are served by each page router instead of the transport reading Pi's theme setting and rewriting `/theme.js`, with the shared palette helper in `lib/surface/page`.

- `docs`: both entry READMEs and the pack READMEs document repository pages keeping their port across `/new` and `/reload`, each board tab's own viewer id, disabled-serve refusals and the split workspace and session page lifetimes; the lib README lists the workspace-page registry and the shared git runner.

- `test`: tui-e2e board cases join the team before running, the web visual baselines refresh for the changed edges and lane marks, and serve, workspace-page, job, memory, file-read and team lifecycle suites cover the new seams.

### Fixed

- `serve`: the plan, codebase and team page doors refuse before creating page state when `serve` is disabled, the browse door loads that check lazily to keep its entry closure at baseline, and the port chip is published for every attached session including one adopting a workspace page without a new mount.

- `team`: the holder presenting a run can run `card verify` for its own card through the presentation gate while a peer still goes through the independent reviewer gate.

- `team`: status and stale-note dropping read the board's pointer file on demand so a replacement session sees or clears a page served elsewhere, and quit or member withdrawal close the repository's shared page through the latest session context.

- `job`: a reply timeout rejects only the overdue request instead of settling the socket and failing every multiplexed call; a session's non-detached jobs survive the overlapping connection of a reload while another connection still leases them; `send` refuses a job addressed to another session; and `kill` reports when no signal actually went out.

- `memory`: an update that only changes kind or ttl applies it instead of answering Already set, a ttl on a non-status note is refused, and merging two selectors that resolve to the same note refuses instead of deleting it.

- `memory`: a failed store-path resolution becomes a load warning instead of leaving every later tool call, `/memory` and before-agent hooks throwing, `entries()` is a pure cache read with an explicit refresh at turn, tool and command boundaries, an unattributed peer belief change reports, recall names the oldest omitted notes and orders changed beliefs newest first, and the picker keeps its cursor on the written note.

- `codebase`: a tree page nobody opens arms a first idle grace instead of staying bound forever, a replacement extension epoch hands off the old runtime and resumes every shared tree descriptor with current code on the same port, and session subscriptions drop on replacement instead of accumulating.

- `file-read`: extraction runs in a killable worker that ends the parser on deadline or abort instead of racing a blocked event loop, paged reads reuse a bounded stamp-keyed cache, an aborted turn propagates its abort, and paging treats the model text and transcript summary alike.

- `file-read`: relative-path call rows no longer point OSC-8 links at the session checkout, and XLSX number and date format codes without digit placeholders return the raw number instead of their literal text.

## [0.40.0] - 2026-12-30

### Added

- `rewind`: `/rewind <id>` restores any stored snapshot and `/rewind --undo` restores the newest pre-restore safety snapshot, both code-only through the shared plan, subset, confirm and safety-snapshot flow; a cancelled conversation rewind names the undo when code already moved.

- `code`: a deferred, read-only `code` tool wraps the local CodeGraph CLI (`explore`, `node`, `search`, `files`, `callers`, `callees`, `impact`, `implementations`, `affected`, `cycles`, `status`) with typed argv, structured output, capped progress and refusals; index init and sync are lazy and opt-in through `code.autoIndex` (`ask`/`on`/`off`) and `code.autoSync`, follow the active worktree, and are skipped in plan mode and read-only children, and the tool joins tool-guide routing, the read-only subagent roster and the pack manifests.

- `git`: the tool gains a `merge` action and safe local branch deletion (`branch` with `delete: true`), `status` lists every untracked file, and actionable failures carry a structured `hint` naming the next step.

- `team`: dispatch closes its loop — candidates respect `wip.perOwner`, a lost or quiet target is re-targeted from durable ledger state, parked role asks are re-filed from a dead target's inbox, and exhausted chains escalate — and an independent reviewer must be a team member whose review records its own fresh verification run instead of reusing the presented one.

- `tool-guide`: a new advisory extension replaces the capability gate — it injects deferred-tool routing rules while their host guideline cannot render, carries a session rule against inline interpreter code in `bash` (preferring `codemode` while active), reminds once per session when an inline interpreter runs, and appends one reminder per offered route tool per session to a bash result whose command a tool owns, with no call blocked.

- `team`: `card` and `team` expose typed schemas with stable error codes and clean action labels; `card` splits verification, approval and review into `verify`, `approve` and `review`, mail reads are pure with `ack` marking shown ids, and `/team rename` renames a joined session.

- `todo`: the tool accepts `action` `add` and `update` over `replace`, appending rows or replacing those matched by content and validating the merged list without touching the stored list on refusal; `planStep` leaves the model input while results keep the full list.

- `codebase`: the review handoff — sent comments, pending notices and settles — survives `/resume` and `/tree` through one branch-persisted ledger, and `code_review` is classified as session state.

- `bytefly`: a one-time transcript notice warns when bytefly's host update or release patch falls back to inert.

### Changed

- `package`: the toolchain moves to Bun 1.5.0 with aligned `@types/bun`, and the type check uses Bun's incremental checker.

- `ci`: the check workflow reads the Bun version from `package.json` and caches Bun dependency downloads.

- `tools`: `job`, `project`, `open_path` and `code_review` register behind `tool_search` instead of directly, keeping their schemas out of every turn until loaded, while `subagent` and `worktree` stay direct.

- `git`: `commit` commits the staged index when `paths` is omitted and stages named paths (including new files) when given with a 512-path bound; `amend` names its HEAD precondition `expectedHead`, and `push` defaults `ref` to the current branch and names its remote lease `expectedRemote`.

- `worktree`: a worktree switch is one session-scoped workspace — the active binding restores on `/tree` as on start, project, capability, job and subagent read the active workspace root, relative cwd values resolve there and escapes are refused.

- `site`: the landing page maps "Why" to the four packs with a Claude Code alternative lede, adds a Questions FAQ, section anchors and a one-row mobile nav, turns Quick start into a first planned task, gives copy buttons distinct accessible names and a polite live region, drops unreferenced screenshots and serves the WeChat phone shot as WebP.

- `team`: the team package is regrouped by subject with its oversized factories and modules split, its browser client loaded from JS source modules, its static entry graph and line budgets ratcheted, and its mail, entry, notice and Mails surfaces covered by beside-path suites without behavior change.

- `team`: `/team join` is the only entry to team mode and `/team leave` the only exit — both `card` and `team`, `/board`, `/next` and `/mails` activate on join and withdraw on leave, a single session can join alone, solo uses base's plan, todo, goal and worktree loop, and a second session gets one hint instead of an automatic join offer.

- `bytefly`: the package's shared seams are consolidated (one shell grammar, one process-env overlay around exec, injected per-registration worktree runtime, one atomic write path), the job daemon and plan/git leaf modules are split, and the served plan client shares one canonical DOM contract.

- `bytefly`: host platform access routes through one descriptor — openers, notifier, job PATH, WSL and shell flavour share it, Windows child processes hide consoles and use a start token and named-pipe daemon address, file modes follow the profile's inherited ACLs with a shared rename retry, and Windows-gated real-process checks run in CI.

- `bytefly`: tool blocks use a policy table and typed row state, host tool outcomes parse through one helper, host capability probes live in the one extension that reads them, worktree bindings are scoped per session, and one shell lexical walk backs every grammar helper.

- `plan`: landing, gating and tool ticks move out of the extension entry, tool actions load statically, checkbox rewrites and inline text read through shared parsers, storage splits from ledger writes, and the review store is read lazily at registration.

- `packages`: typed event-bus channels, a static deferred-import gate, a page-source hole-token gate and an internal layer gate extended to team and codebase replace ad-hoc checks, while base, record and host share one path spelling, markdown block, store move and flat-store layout rule.

- `web`: the kit hardens states, edges and targets, route paths and breakpoints leave the look modules, team lane dots and fold marks move to the small text step, plan page edges and codebase diff threads and toast rule under their items, and browse tables stay fixed.

- `tui`: DockListScreen splits into a list core and detail layer with snapshotted rows and aligned detail keys, RenderCache tags lines and keyed memos by mode, Field releases editor ownership on Esc, LinePane copies lines for in-place updates, framing converges on placeScreen, and process slots share one typed host helper.

- `docs`: both entry READMEs state that board and mail belong to team mode, list the twenty extensions, and note that Windows file modes follow inherited ACLs, while the base README documents `tool-guide` in place of capability.

- `codebase`: review routing and client code are de-duplicated, config and legacy sections are read in one pass, and browse and review clients are served from source files with one DOM contract and one request envelope.

- `wechat`: the extension is reorganized into one lifecycle controller, one state store, one owner-identity accessor, a per-connection graph and a unified outbound delivery surface with no wire-protocol or config change.

- `packages`: import-cycle and renamed-helper-copy gates widen to every pack, the base lib inventory and subpath targets are enforced, and shared numeric, result and text helpers are deduplicated.

- `docs`: the base README documents rewind scopes, snapshot undo and config, and both entry READMEs name the `codegraph` PATH prerequisite for the `code` tool.

### Removed

- `capability`: the extension, its effect gate and shell policy, `/capability` command, settings row and configuration keys are removed, with advisory routing, inline-code guidance and route nudges moved to `tool-guide`.

- `bytefly`: the footer drops its unpriced chip and the once-per-session unpriced notice; CNY leaves unmatched records out of the total and USD keeps Pi's recorded cost.

### Fixed

- `rewind`: snapshots are classified per tool call (git write verbs snapshot while session and remote calls do not), wake runs record a null conversation anchor, NUL, quoted and Unicode paths parse with `-z`, busy state is rechecked before apply, and the path picker draws per-file checkboxes with k/n directory counts and the timeline focus wraps its focused prompt.

- `site`: the macOS title bar height and terminal window padding match the hero shot, the WeChat phone screenshot sizes itself in WebKit, and the hero shots and 1200x630 Open Graph card are refreshed for the page and Pi 1.12.0.

- `plan`: `write` returns every section shape fault the review reports in one refusal, plan mode refuses `todo` and `goal` calls while planning, and spliced client bodies stay free of runtime imports.

- `goal`: a successful `done` exposes `openTodos` in details and structured content, and a refused call names the action it attempted instead of reporting `clear`.

- `question`: question text, option labels and descriptions are bounded, and the header clips to 12 display columns instead of code points.

- `code`: index layout honors `CODEGRAPH_DIR` and WSL2 `.codegraph-wsl`, init from a subdirectory targets the checkout root, a failed sync keeps the root dirty for retry, skipped maintenance warns when a dirty index is stale, unknown plan mode fails closed, successful calls surface bounded stderr warnings, and expanded output renders every capped row.

- `subagent`: workflow rollups count only settled steps and report failed, skipped and not-reached separately; rejected `steps` calls report workflow mode; fan-out items dropped by the run budget emit a note per affected step; pre-spawn validation refuses references the graph cannot resolve; unknown-agent results carry `finishedAt`, and the output schema parity and budget docs are guarded.

- `codebase`: a stale worktree re-root is ignored after a newer one, and review loads fail honestly instead of reusing an empty part without a session context.

- `bytefly`: the repository-identity memo drops stale negative probes after `project` activates git, a stale dock unregister no longer clears a replacement chrome panel, and the footer keeps the repository checkout's path and tracking branch while a worktree is active.

- `git`: `branch` delete refusals name the accepted fields clearly.

- `plan`: every open review page is protected from delete and sweep, the refine dialog stays on screen, presentation-only shapes stay out of the write gate, and plan entry consent is outcome-named with an explicit no and fail-closed answers.

- `bytefly`: tool rows count hidden entries from the rendered body and fit terminal columns, call lines rewrite without mutating host text, unexpected renderer failures are reported, and running-call timers and render caches clean up.

- `tool-guide`: a route reminder appends to the last text block in place, preserving image and other content parts, printed text and `structuredContent`, and emits no patch when the reminder is already present.

- `lib`: prototype-safe lookup tables, one scan signature, hex validation, one path spelling, a discriminated markdown block, and hardened splice, markup and script boundaries; `resolveGoal` is the whole goal write gate, plan note bounds and body parsing align with aliases, unreadable stores surface, hardlink publishes fall back, and marks serialize.

- `host`: bus requests settle and cancel their timer when payload or emit throws, pinned refusals keep their mode's hatch and prefix, and ask answers stay scoped to their turn epoch.

- `git`: malformed tracking is rejected and binary merge rewrites detected, baseline commits stay empty and existing repositories are refused, and linked worktree checkouts resolve from subdirectories.

- `code`: the WSL index path resolves with POSIX rules, and the codebase review client stays served under transpiling hosts.

### Security

- `rewind`: `refNamespace` is clamped under `refs/pi/`, unmarked refs are never swept, and `max` clamps to at least one snapshot, so a malformed config cannot list or delete branches.

- `bytefly`: the worktree guard and tool-guide share one shell grammar and wrapper table that unwraps `doas`, `builtin`, `stdbuf` and `caffeinate`, and lexical heredoc parsing ignores quoted and commented markers while keeping unquoted substitutions visible.

- `code`: `init` suppresses the CLI's noninteractive watch fallback so it cannot install git hooks outside the index directory.

## [0.39.0] - 2026-12-27

### Added

- `bytefly`: project readiness arrives without a setup command — a TUI notice names up to three unmet rows, the session context lists them, and the model-facing `project` tool initializes a plain directory on `main` (with a baseline commit and a private `.pi/` exclude) or records the detected or user-named check in `project.check` after one confirmation.

- `bytefly`: a fresh install applies the bytefly palette and header as defaults without writing Pi's settings, and a first-run notice points at the Startup screen and theme when neither is set.

- `team`: a second session on the same repository receives one join offer when the bus is loaded and a live peer exists, and staying solo writes nothing.

- `team`: the board's write-lock wait is configurable as `team.lock.waitMs` — 750 ms by default, clamped 50..10000, with retries backing off from 2 to 25 ms.

- `team`: the board page footer shows a view-aware key hint, and the live chip's tooltip names the stream state and the last frame age.

- `team`: the team pack contributes its settings rows to `/bytefly` and its own project readiness row through base's contribution contracts.

- `skills`: `delegate` in the base pack orchestrates subagents and background jobs, and `review` in the code pack reviews a branch, diff or working tree read-only before landing.

- `plan`: `/plans S` reports orphan machine-local repository stores separately, asks before removing them alongside stale plans, and removes each orphan whole only on the confirmed pass.

- `goal`: an active goal carries the completion protocol and the current todo summary, and a `done` write that would silently rename the tracked objective is refused.

- `git`: the tool's seventeenth verb, a constrained `add`, stages explicit paths after `--` under the same policy table as the other write verbs, and `fetch` and `push` accept a validated `remote` defaulting to `origin`.

- `codebase`: folder listings render root and ancestor breadcrumbs above the heading, so a reader can walk home at any width.

- `capability`: routing rules the host cannot render are injected into the prompt, and a bash call whose command a tool owns receives one advisory reminder per route tool per session without being blocked.

- `site`: the landing page adds canonical/Open Graph/Twitter metadata, JSON-LD, `robots.txt`, `sitemap.xml`, a 1200x630 Open Graph card, an Apple touch icon and the WeChat phone screenshot, and serves its shots as WebP (5.2 MB to 2.1 MB).

### Changed

- `package`: the supported Pi host floor is 1.12.0, stated in the base README and the policy.

- `bytefly`: `/bytefly` is a bare settings command opening a settings center that shows the Global and Project layers side by side, with `s` choosing the layer writes go to and Enter showing each layer's origin and file.

- `bytefly`: a new session prices in USD from Pi's recorded cost by default (CNY is an opt-in), and the capability gate offers one first-refusal selector in the TUI — use the tool, allow once, allow this session, or turn the gate off.

- `bytefly`: base owns neutral contracts for facet policy, settings rows, readiness rows, artifact providers and footer cells; the team, code and wechat packs contribute over the extension event bus, base no longer imports or names a facet (the boundary allowlist is empty), and the five-pack release table and cross-pack tests live in root `scripts/`.

- `team`: `card` is active in every git repository for solo boards while `team` is reconciled with membership and offered only after joining or `/lead take`; the board and session records belong to the team pack, and the plan ledger no longer writes its `card` key (a legacy reader migrates it on the next save).

- `team`: card-held plan names survive a plan sweep with no team extension loaded through a neutral held-artifacts dotfile.

- `plan`: `Contracts` and `Risks` are optional sections, and the plan readers share the base heading and fence scanner.

- `tools`: `job`, `subagent` and `worktree` register directly instead of behind `tool_search`, while `read_doc`, `web_search`, `web_fetch` and `send_wechat` stay deferred.

- `wechat`: the stored `botAgent` field is dropped from `credentials.json` (legacy files parse with the key ignored), and the pack README states the single-conversation bridge, its control screen keys and the chat's commands.

- `job`: `wakeOnFinish`, `detachedByDefault` and `maxLogLines` reach the daemon; the unused `repaintMs` is gone, and `enabled: false` stops the load from dialling or spawning.

- `worktree`: a session started inside a linked worktree adopts it at session start, and `enter` from a linked worktree roots at the main checkout.

- `codebase`: the browse tree draws folder glyphs in muted ink, the review rail keeps its count and progress on one row with a tick on reviewed rows, the comment rail owns its state edge without opacity, and the page's narrow header follows the 900 px fold.

- `site`: the landing copy lists all sixteen base-pack extensions and stops claiming the base install brings every browser surface; the code pack screens are re-shot for the new rail and tree.

- `docs`: both entry READMEs link the landing page and state the pack contribution contracts and solo guarantees, and `CONTRIBUTING.md` defines the public contract and the 1.x stability policy.

- `capability`: the shell gate is documented as a best-effort guardrail with a temporary-output exemption, PowerShell commands are not judged (only their results are repaired), and install hints check only the refused fragment.

- `git`: `commit` and `push` state that they may run repository hooks, and the per-tool annotations stay conservative.

- `ci`: the check runs against the raised Pi floor, with portable Windows fixtures and refreshed web visual baselines.

### Removed

- `skills`: the `refactor` skill and its references and inventory script are removed; `next` gains a read-only structural audit section.

- `bytefly`: the control center's extension and skill toggles and the `/bytefly` arguments — `settings`, `skills`, `update`, `upgrade`, `prices` and any other word — are removed, along with the on-demand verbs and price report; `/bytefly` only opens the settings center, and `pi config` manages extensions and skills.

- `team`: the legacy `team.land.gate` config leaf is ignored and left untouched; base's `project.check` is the only check command, and `contract.deps`, `contract.tests` and `contract.paths` are recorded and shown, never executed.

### Fixed

- `bytefly`: a rejected lazy load of the panel kit, roster reader, tracking module or inbox reader is forgotten and retried instead of disabling that surface for the rest of the process.

- `lib`: a `y/N` confirmation accepts only `y`/`Y` and leaves Enter pending, truncated hint rows end in the drop marker, footer notices clear on any key in either mode, and failed screen actions, mail verbs, note saves and worktree prunes paint in error ink.

- `context`: `/context` scrolls the report with the mouse wheel and clears its footer notice on the next key.

- `codebase`: the browse shortcut sheet derives from one key map (dropping the dead raw toggle), the problem page's theme toggle is wired, the review toast respects reduced motion, the send dialog's actions read Send feedback and Keep editing, and spliced review clients bind their helper names locally under the host transpiler.

- `wechat`: a queued message writes its seen id and reply token only at hand-off, a refused start forgets the stale bridge handle, quiet timers flush stalled buffers and only accepted parts count as delivered, server error text is sanitized, the lock refresh temp file is owner-only and removed on a failed rename, typing addresses the bridge's peer, and an all-malformed legacy credential map is left untouched instead of rewritten empty.

- `team`: unreadable claim files and unreadable dispatch ledgers are preserved instead of overwritten, landing sweeps remove only temp names writers own or directories carrying a read `.pi-landing-token`, and arena sweep paths are normalized to POSIX on Windows.

- `git`: `push` accepts any branch the caller names instead of refusing the default branch for `card land`, an unborn repository offers its baseline commit on the first write, and missing-git doors in the tools name the install instead of offering actions that cannot run.

- `git`: the repository probe recognizes bare repositories, `restore` without a ref builds git's default index-to-worktree form, a dash-led revision is refused separately from a missing one, `amend` resolves abbreviated commit ids and refuses a mutable ref such as `HEAD`, write paths refuse `.`, escape paths, pathspec magic and wildcards, and the call line shows every typed operand including `expected`, `limit`, `print`, `always` and `short`.

- `git`: per-call environment overlays live only across the synchronous spawn, so concurrent git calls, sibling shells and extension hooks can no longer observe another call's `GIT_INDEX_FILE` or `GIT_TERMINAL_PROMPT`.

- `job`: `clear all` describes other sessions' settled jobs, `start` refuses `stdin` with `detached`, `kill` on a settled job is a no-op, `wait` stops repeating the last line, `logs` names trim loss only when a segment was lost, adopted deadlines survive a daemon restart, and clearing another session's job by id is refused until claimed.

- `subagent`: a workflow reserves only its widest wave from the session child pool, a prose parent reports no JSON contract, delegated children are refused before agent lookup, and finished run records are cached across streamed updates.

- `plan`: the schema refusal derives from the ledger schema (schema 5), refinement notes dropped with a removed section are counted and named, and shared heading and fence patterns come from base scan.

- `memory`: a non-fact note shows its kind and a keyed note shows `key:` in recalled context like `/memory`, and the session label resolves through base's neutral session-label contract instead of the round's store.

- `tools`: model-facing copy aligns with behavior across git, job, worktree, plan, team and capability, the `todo`, `plan`, `subagent` and `memory` schemas describe their fields (including published step-id bounds), and refusal hints name only tools the session offers.

### Security

- `capability`: shell-shape bypasses are closed — leading syntax, nested substitutions and wrappers resolve to the command they run, attached code flags and `awk` in-place edits are caught, unpinned packages require a concrete version, and runnable scripts are bounded to the resolved checkout (symlink escapes and temp roots refused) while redirects into temp count as output.

- `lib`: JSON reads report stat permission/loop and oversize errors instead of calling the file absent, and async store writers narrow an existing parent directory and remove their temp file on every failure path.

- `team`: card ids are normalized and non-digit ids refused, a card's plan digest uses a contained lookup with a size cap, `card present` refuses a root outside this repository's git common dir, and debris sweeps stay within names the writers own.

- `codebase`: untracked and tree review reads reject a symlink out of the checkout, `/raw` answers 413 over `maxFileBytes` and streams no more than its announced size, the index digest hashes in 64 KiB chunks under a 64 MiB cap, per-file diffs carry a derived `maxBuffer` cap, browse file reads take at most the cap from one handle, and browse git reads use `--no-optional-locks` with a status timeout.

- `wechat`: credential and state writes create or narrow the directory to 0700, media names are sanitized to one segment and checked again on save, the repeat read is size-capped and skips symlinks, and the lock refresh uses the shared temp name with stale-temp cleanup.

## [0.38.0] - 2026-12-25

### Added

- `bytefly`: four seasonal themes — `bytefly-spring`, `bytefly-summer`, `bytefly-autumn` and `bytefly-winter` — ship beside `bytefly-cool` and `bytefly-warm`, each with its terminal palette and both web canvases.

- `site`: a landing page under `site/` shows the four packs with captured screenshots, defaults to the warm-light palette, counts pageviews with GoatCounter and deploys to GitHub Pages.

- `docs`: each pack README is rewritten around its real doors and previews — the base pack's terminal, the code pack's code page and the team pack's board.

- `tools`: rarely used tools — `job`, `web_search`, `web_fetch`, `read_doc`, `subagent`, `worktree` and `send_wechat` — register deferred behind `tool_search` to cut the fixed per-turn cost; each owning extension activates `tool_search` at session start with a direct-activation fallback when the host has none.

### Changed

- `bytefly`: theme vars are named by role with dead vars dropped, the two panel runtimes share one settings write protocol and one pending store, and the header ends on a blank row below the help block.

- `web-access`: search converges on keyless DuckDuckGo.

- `ci`: workflow actions move to Node 24 releases.

- `web`: served pages converge on native ES module clients — the fragment bundler and the `pageSource` namespace rewrite are removed, and plan and review notes share one note kit.

- `web`: page stylesheets are served as cacheable same-origin assets, revalidated by weak ETag with 304 replies and gzip.

- `team`: the board client loads as a module and paints from an initial snapshot island, and the Mails desk module loads lazily.

- `codebase`: the browse and review clients load as native ES modules.

- `team`: card and team call lines carry the paths, ids and cursors their verbs act on, non-list actions draw their details behind expand, and expanded round listings pass the old eight-row cap.

- `plan`: the `write` gate drops presentation-only shape refusals and keeps required headings, a non-empty Goal and at least one Step, accepting tolerant dash and attribute parsing and Chinese Alternatives connectives while keeping hand-written Files when no marks name files.

- `test`: the transcript surface is held to a ten-point rubric — expand hints, streaming markers and width building — and shipped themes are held to Pi's transcript roles with `customMessageBg` transparent.

### Removed

- `job`: the watch subfeature is removed.

- `file-read`: legacy DOC, RTF and ODT formats are no longer read.

- `docs`: the `docs/` tree and `articles/` directory are removed, and the root README links each pack and drops its graph claim.

### Fixed

- `bytefly`: `bytefly-warm` and `bytefly-cool` are retuned — inks, separation, hairlines and thinking ramps — to clear the pack's contrast, separation and colour-vision floors.

- `bytefly`: built-in command and file blocks put their outcome on the call line, while `grep`, `find` and `ls` keep the host's truncation warning and carry the settled hit or entry count on the call line.

- `team`: the `landed` transcript record renders under bytefly's rail — keeping its sentence and `/reload` clause — instead of Pi's default purple markdown box, and resumed transcripts draw it before any landing is typed.

- `team`: a partial call shows a working row with the elapsed suffix rather than a rejection, incomplete team calls keep their streaming marker, and error lines build at the drawn width.

- `team` and `plan`: spliced client bodies bind their helper names locally, so the Works and plan pages paint under the host's transpiler instead of throwing on first paint.

- `codebase`: `code_review` result rows build at the drawn width — long URLs clip in the middle, a comment's path ref stays whole while its body clips with a priced ellipsis, and narrow status rows drop whole count cells.

- `wechat`: media calls are named by their display path, a successful send carries the sent shape and path in its details, and the renderer builds at the drawn width with error and rejection detail behind expand.

- `tui`: memory, question, goal, `open_path`, `read_doc`, `todo`, `web_search`, `web_fetch` and `job` results build at the drawn width, collapsed question/todo/memory blocks name `ctrl+o`, incomplete calls end in `…` with their escapes intact, a partial `job` result shows a working row rather than a rejection, and `todo` labels are sanitized with the rail counting omitted rows.

- `tools`: expanding `read_doc` or `web_fetch` shows the full returned body rather than a line-capped preview, and duplicate `memory` adds no longer echo the stored note.

- `web-access`: `web_fetch` draws a width-built meta row whose whole cells drop at narrow widths and passes `expanded` into its error branch, while `web_search` wraps the Answer row and keeps the blank-plus-via structure when the provider has no results.

- `git`: result blocks and model-facing text drop the repeated typed command line, carrying only moved-ref badges, stdout, failure detail or `(no output)`, with a one-row collapsed height.

- `goal`: the done result keeps the full objective in scrollback as `Goal · done · <objective>`.

- `worktree`: the `list` block draws the active isolation and inactive overrides before its managed rows, sanitizes their fields, and builds the cancelled warn line at the drawn width.

- `plan`: the present verdict and plan body are built at the drawn width with explicit clip and wrap folds, and an incomplete call shows its streamed path instead of basenaming a partial one.

- `subagent`: workflow graph rows fit the drawn width instead of a fixed 45-column budget, expanded containers keep their children across unchanged repaints, expanded text and error rows wear the collapsed view's roles, and cwd and log paths are sanitized.

- `web`: served pages stay alive through view switches — lifetime follows in-flight requests and open streams with a 10s navigation grace for interactive pages, and every registered door cleanup runs on stop, abandonment, release and shutdown.

### Security

- `web`: every served page, asset and JSON reply carries a strict Content-Security-Policy with `default-src 'none'`, frame denial, nosniff, a no-referrer policy and a Permissions-Policy refusing camera, microphone, geolocation, payment, USB, serial, HID and Bluetooth.

## [0.37.1] - 2026-12-24

### Added

- `bytefly`: two shipped themes replace the dark/light pair — `bytefly-cool`, a GitHub-inspired dark palette with a snow-storm light companion stated in the same file, and `bytefly-warm`, a warm Claude Code-inspired palette with its own cream light companion.

- `bytefly`: each theme states its web tokens per canvas as `web-dark-*`/`web-light-*` entries in `vars`; a single theme carrying both canvases follows the system like a light/dark pair, adding a theme file needs no web code or test edit, and warm's web logo and tab mark follow its palette.

- `serve`: web pages follow the session's Pi theme setting — a successful `/theme.js` reply carries the session's palette slots while each router keeps its own method and Host guards.

- `plan`: `/plans` asks terminal or browser the first time a plan is read and remembers the choice per plan for the session (`v` asks again), and `present` remembers its review surface until plan mode ends.

### Changed

- `bytefly`: the extension is organized by screen zone and capability — `transcript/`, `composer/`, `settings/` and `resources/` — with no screen change.

- `plan`: the terminal review screen drops notes, note keys, the NOTES block and drafts, leaving them to the browser page; terminal refine is a plain multi-line direction in an inline editor (`Enter` submits, `Shift+Enter` or `Ctrl+J` inserts a newline, a multi-line paste keeps its lines).

- `docs`: both entry READMEs lead with the four packs' positioning and embed the hero screenshot, and the theme and doctor pages state the shipped palettes and the Pi host floor.

### Fixed

- `plan`: a browser save with an unchanged note list says `Nothing to save.` and does not park a round.

- `plan`: a multi-line refine direction draws on its own rows in the terminal screen.

- `plan`: `enter` teaches the `— surface:` sketch and its `wireframe`/`text` fence beside the skeleton, and the attribute scanner accepts a fullwidth `：` separator, `because:`/`because：` alternatives and `over` on ASCII word edges.

- `plan`: a parked page whose stream drops shows the connection's own state word over the working chip and stops the spinner, and the review page carries an `h1` naming the plan.

- `web`: primary buttons, the filled thinking level and gauge cells paint on `--accent`/`--on-accent` rather than the mark violet, and inputs keep the shared focus ring.

- `codebase`: the live change dot mounts in the tree row's text cell instead of wrapping onto a second grid line.

- `codebase`: the review page's document assets resolve at the page root — `/theme.js` reaches the serve wrapper and `/landing.js` loads — while view links and API routes stay under `/code/review`, and the page lockup names the product lowercase.

- `bytefly`: shipped palettes are held to the pack's contrast, separation and colour-vision floors, and `bytefly-warm`/`bytefly-cool` are retuned to clear them.

- `doctor`: the skill states the `Pi >= 1.11.0` host floor and checks against it, mirrored in install and the doctor page.

- `team`: both dialogs give the close button its own head column, and the roster sheet draws its Agents head as the dialog section heading with an inline count (`agents · N`) instead of the page's lane caption.

## [0.37.0] - 2026-12-23

### Added

- `tools`: `git`, `worktree`, `plan`, `job`, `watch`, `subagent`, `card`, `team` and `question` publish an output schema and mirror their details in `structuredContent`, with a refusal's reason carried as `error` on every tool's mirror.

- `git`: the `git` tool draws its own call and result renderers — the verb and its operands, then the command, moved-ref badges and capped sanitized stdout, with failures on the shared error row.

- `team`: `team.worktree.required` gates the tree — when on, `card take` and an owned card's `resume` refuse in the main checkout or an unborn repository naming `worktree enter`, and the write gate refuses judged work while a card is held in `execute` outside a linked worktree, while reads, exempt tools and a read-only subagent still run.

- `subagent`: every built-in agent gains `git`, and a read-only child gets its ten reading verbs with the six writing verbs refused by `PI_GIT_READ_ONLY=1`.

- `capability`: the capability block ends with an `env` line naming non-git, unborn, main checkout or linked worktree; `/capability` prints the same line and the page carries the environment matrix.

- `tools`: long-running `card present`/`land`, `git fetch`/`push` and `code_review` calls draw a working row with an elapsed timer before the final render.

- `plan`: approval names the judged checks — the confirm line counts them, the result lists them in their own words, and the todo seed appends one closing verification row after the steps (`Accept the plan's judged checks: …`, or the commands that prove the rest).

- `plan`: a UI plan draws its expected look under Context as a `— surface: <name> · <width> · <state>` line above one `wireframe` or `text` fence, validated on write and signed by approval; both review surfaces show a `SURFACES` row with change/stand counts, the terminal keeps wireframe columns, and a review gap names a sketch that marks nothing or a surface no claim names.

- `plan`: the close notice and `/plans` Closed row resolve the ledger's unproven claim digests to the plan's own words and say `every check proven` when none remain.

### Changed

- `bytefly`: the reasoning scale takes accent from medium through max in both themes and the design page, while off, minimal and low keep their inks.

- `team`: a git repository is the round's ground — outside one the `card` and `team` tools stay out of the model's list, every round door refuses with one sentence naming `git init`, and no store, page or mail starts, while `plan`, `todo` and `goal` keep working.

- `packages`: outside git the project root is the nearest ancestor naming a project marker, and a store filed under a pre-git `local-<pathKey>` root is carried into the git identity entry by entry without overwriting state already there.

- `git`: every verb checks for a `.git` ancestor first and refuses outside a repository before git starts, with one sentence naming `read`, `grep`, `find` and `ls`.

- `card`: `card take` reads the shared repository state and names the tree precondition up front — `git commit` in an unborn repository, `worktree enter` in the main checkout.

- `plan`: entering plan mode in an unborn repository or on a detached HEAD appends the shared tree note naming `git commit` or a branch to check out.

- `team`: joining the round in an unborn repository or on a detached HEAD appends the same tree note.

- `plan`: a direct call to a tool plan mode removed answers with the mode's refusal instead of `Tool <name> not found`, through Pi 1.11's `directCallError`.

- `tools`: prompt channels carry one job — fields and defaults in parameter descriptions, limits and contracts in descriptions, when-to-use in guidelines — with duplicated sentences trimmed and tool names shared from one table.

- `tools`: annotations and execution modes match each tool's claims — `goal` and `todo` declare `destructiveHint`, `web_search` is sequential while `web_fetch` stays parallel, and `subagent` declares `idempotentHint: false`.

- `team`: the `team` tool's action enum publishes the shared verb table's list in its order.

- `plan`: read-only policy allows `memory list` and asks before a `web_search` or `web_fetch` call leaves the machine, while dropping card-only prompt references.

- `plan`: the planning prompt tells the turn to leave `goal` and `todo` alone, since approval sets the goal and seeds the todo list.

- `packages`: the dev host ranges and `tui-e2e` manifest resolve Pi 1.11 and its `directCallError`.

- `test`: the first-party tool surface is gated across the packs — prompt metadata, annotations, sequential mode, renderers, action fields, stray-field refusals, root overrides and declared exposures — with the write-gate and effect tables held to the tools and verbs that exist.

- `test`: every failure suite and successful call validates `structuredContent` against the tool's declared output schema, covering `todo`, `goal`, `memory`, `job`, `watch`, `open_path`, `plan`, `web_search`, `web_fetch`, `card` and `team`.

- `doctor`: the skill is accurate and portable — the session half checks every loaded manifest and skips (naming) rows whose owning extension is absent or switched off, the repo half runs only in this package's own checkout, owner links are absolute, and the Host range reads the root manifest.

- `init`: the skill follows Pi's real context-file precedence (including `AGENTS.MD` and `CLAUDE.md` shadowing and ancestor/agent files), walks question sets specific to broad, classifies from the sheet, reads plan mode without a shell, records `explorer`/`reviewer` fallbacks, adds `D21` for the project's primary language, and cites its `D` rules under `## Rules`.

- `next`: the handoff defers planning, isolation and commits to the project's own instructions instead of assuming plan mode and a never-on-main rule.

- `docs`: README, its mirror, install and CONTRIBUTING align with the tree — the git-repository requirement, the `bytefly.json` and Pi-settings split, the docs page cap, `codebase` scope, docs.json step and skill catalog summaries.

- `test`: packaged skill docs are gated — each `SKILL.md`'s frontmatter, page template, 120-line cap, pages README, `docs.json` row and both entry README rows — along with init's headers, option counts, default sets, modifiers and D-rule citations, with the skills tree typechecked.

### Fixed

- `bytefly`: `/new` keeps the composer in bytefly ink — the mode editor re-seats after host teardown, and both border rows paint from the editor's own role ink.

- `team`: a sweep given both a card and a bound returns an error envelope instead of a successful no-op, with the reason mirrored in `details.error`.

- `codebase`: `code_review` runs sequentially and mirrors its refusals and closed status in `structuredContent`, with an `error` field on its output schema.

- `plan`: the web review note composer, editor and refine dialog treat Enter as a newline and Ctrl+Enter (Cmd+Enter on a Mac) as submit, keep IME composition from submitting, and preserve newlines in notes and the model brief.

- `todo`: a whole-list update preserves each stored row's `planStep` marker by content identity when the same row is resent without it.

- `file-open`: `open_path` awaits the launcher start and reports a failed spawn as a tool error, and keeps a leading `@` as part of the path while `/open` unwraps the editor mention.

- `worktree`: an action outside the published enum refuses with the four verbs, enter/exit failures mirror a structured error, and renderers sanitize control characters in names, paths, branches and refs.

- `capability`: background job and watcher logs get the missing-program paragraph when the job or watcher reports a non-zero exit on `logs` or `matches`, while status and wait results stay untouched.

- `tools`: malformed calls and refusals return `isError` envelopes instead of throwing across `file-read`, `file-open`, `web_search` and `question`; `web_fetch` wraps setup errors and declares `error` only on failure, `goal` refuses a missing objective instead of clearing the stored goal, and `subagent` refuses malformed workflow steps.

- `subagent`: a call refused whole — bad mode, graph cycle, unapproved project agent, live-child cap — returns a failed result with its reason mirrored in `structuredContent`, and the read-only prompt says git only reads.

- `subagent`: workflow steps get a bare JSON contract appended last in the system prompt so a built-in prompt's Markdown format cannot outrank it, and the explorer prompt is compacted to pointers.

- `git`: `push` refuses `main` in its fully qualified spellings (`refs/heads/main`, `heads/main`) and refuses a refspec.

- `tools`: every action-shaped tool rejects a stray action field with a structured refusal naming it.

- `job`: `/jobs` completes its `claim` subcommand and known job ids like the other subcommand commands.

## [0.36.1] - 2026-12-19

### Added

- `team`: `team.land.mode` chooses `auto`, `remote` or `local`, so a repository without an `origin` remote lands from local `main` with a compare-and-swap `update-ref` or a clean fast-forward, while a dirty or moved trunk is refused.

### Changed

- `card`: `contract` requires an approved plan and refuses an unsigned, closed or unreadable plan, naming `plan` action `present` as the next step.

- `plan`: a session start with no plan store skips both start sweeps and spawns no git, and an existing store shares one resolved directory across the sweep, landing catch-up and post-write sweep.

- `codebase`: the review snapshot and base ref are cached across actions and page requests until a ref, the index or a worktree file moves.

- `packages`: repository identity is resolved once, memoized and threaded through the board, plan and codebase openers, so a non-repository or a path under a known ancestor skips spawning git.

- `init`: the skill and its page teach the current plan sections, question limits and repo link layout, with question headers within the 12-character bound.

- `docs`: the changelog follows Keep a Changelog 1.1.0 — short one-change bullets, **Breaking:** on each Removed entry, and compare links throughout.

- `test`: `web-e2e` runs on Playwright Test with worker-scoped fixtures and pinned Chromium, with web-first assertions, a fake clock and shared worker slots for deterministic time and state.

- `test`: browser coverage is rebalanced into journey suites with one smoke case each and a fixed visual matrix, while pure markup and CSS claims move into Bun suites beside the views.

- `test`: `tui-e2e` runs real Pi terminal sessions on `@microsoft/tui-test` under `node --test` with a scripted faux model and semantic locators, split into a fast invocation and one serial real-git file.

- `ci`: the paired e2e suites get root scripts, type checks and ubuntu CI jobs; the web suite shards across four jobs; the visual matrix runs in its own job in the pinned Playwright container with one platform-neutral baseline set; and CONTRIBUTING documents the Playwright commands.

### Fixed

- `team`: a session that has not joined the round gets no `card` or `team` tools, no `[BOARD]` line and no turn-start board side effects, while a solo board keeps `card` and plan mode stays authoritative.

## [0.36.0] - 2026-12-17

### Added

- `team`: mail addresses resolve roles — `lead`, `reviewer` and `person` — at send time, with explicit hit or vacancy lines; person mail lands in the shared human queue.

- `team`: sessions can leave the round, and join takes a name `team.names` states; a held card or seat refuses the leave.

- `team`: the seat is stateless — its holder holds no card and the seat survives `/new`.

- `team`: an independent reviewer can sign the review gate as `authority: reviewer`, apart from the seat's pen.

- `team`: debt dispatch wakes one idle qualified session per ready card, unanswered ask or owed review; unservable debt waits in the person's Needs You queue.

- `team`: escalations record a fixed reason code and why the prior level could not decide; team state counts structural human gates separately from agent escalations.

- `team`: the round reads one `team` section of `bytefly.json` (names, wip, pen, contract, land, mail), and contracts record delegation under a conservative authority ceiling.

- `plan`: an optional `## Alternatives` section records the chosen option over rejected ones and why, with prompts, skeleton and write refusals derived from one section contract table.

- `plan`: plan review draws Verification claims as task checkboxes and mutes the proof column.

- `packages`: landing and `present` show a live phase line and honest moved-trunk advice, and a worktree-held branch names its cleanup commands.

- `packages`: `/board sign` reports an outcome — title, gate, passed gate, who was told and the next step — and `ranClause` prints the same way everywhere.

- `packages`: the Markdown view reads flat — no card frame, border, background or path-row rule — with hierarchy from ink, weight, space and rules under captions.

- `packages`: paired `web-e2e` and `tui-e2e` workspaces carry the browser and terminal end-to-end suites.

- `ci`: the GitHub publish workflow returns, waiting on the `npm` environment review, running `bun run check` and publishing the five names with provenance.

### Changed

- **Breaking:** `team`: standby seat election is removed; the seat is taken only by hand, and the vacancy line states the board's real pen authority.

- `plan`: one `## Context` `— files:` line is the authored file list, `## Files` is composed from it, and the template refuses guardless risks, gateless steps, unstructured rules and malformed Context marks.

- `card`: `paths: []` now clears, matching `dependsOn`.

- `file-read`: XLSX extraction moves from `exceljs` to `tabularjs`, dropping the deprecated transitive tree.

- `lib`: shared lib shrinks to its seams — team-only record code, the serve HTTP runtime and gate-owed single-owner modules move into the extensions that reach them.

- `packages`: browse, review, plan and board menus share `bf-menu`; the review composer and comments use `bf-composer` and `bf-comment`; plan review uses `bf-outline`; one `bf-notice`, one `bf-option` and one live badge replace the older recipes across served pages.

### Removed

- **Breaking:** `team`: `team.pen.waiver`, contract waiver delegation and the sign `waive` path are removed; a spot-check is always required to close a card.

- **Breaking:** `test`: the root `test/` tree, shared test helpers, root browser infrastructure and slot leases are removed; package-only fixtures move beside their packs.

- **Breaking:** `scripts`: the root `scripts/` dev-tooling tree and its package commands are deleted; the gate runs Biome, `tsc` and `bun test` directly.

- **Breaking:** `assets`: the screenshot directories and capture tooling are removed, leaving the committed posters.

### Fixed

- `card`: an approved released pool card claims into `execute` against its WIP limit and gates, and `take` and `offer` read the lane the card will actually enter.

- `card`: every card verb accepts every documented id spelling — `#4`, `0004`, `' 4 '` — by canonicalizing the id once at the tool boundary.

- `card`: every lane-changing write drives bus path claims and releases from the cards before and after the move.

- `card`: the review-sign notice tells the holder not to land and names the pen's two doors — `/board land <id>` or the seat's `card` action `land`.

- `team`: every turn start runs the stale check, claim reconciliation and dead-owner sweep, including the seat; moving calls refresh the gate's membership cache with the held-cards cache.

- `team`: the seat chip, seat context and model `join`/`name` resolve from the served roster row, so `/new`, stand-down, failed renewal, a refused drop and rename keep the seat, mail and watch state correct.

- `team`: `/lead hand` refuses a stopped target, and a person's hold survives session release or reclaim and lifts only via `/board lift`.

- `team`: user-facing hints name `card list`, `card add` and `team send`; a repeated review of an untold spot-check resends its notice.

- `team`: resolved dispatch escalations leave the Needs You band while manual person mail stays; the Mails desk names unheld mail even when no held threads exist and repaints when that changes.

- `serve`: one socket owner per mount generation, so closing a page or racing mounts cannot stop the shared loopback port.

- `bytefly`: the mode editor is preloaded at extension load, so the footer and editor swap in one frame.

- `codebase`: every file view is flat — no record card, border or raised plane — with Markdown's pane head and control-row actions.

- `plan`: plan review dialogs are native modals with visible focus kept inside and returned safely.

## [0.35.1] - 2026-12-14

### Added

- `packages`: `type` is the one withdrawable word

- `land`: a live phase line for `/board land`, not a four-noun toast

### Changed

- `test`: a suite is declared by its path, not the manifest

- `packages`: a retired verb cannot survive on the card surface

- `ci`: a publish dispatch names the packages it runs, and a name already at that version is skipped so a half-published release can finish

- `packages`: split `advance` into `resume` and `close`

- `docs`: the catalog's four Base sections become one, with the purpose as a column

- `docs(root)`: the front door becomes a router with one catalog, and the hero proves the pack

- `codebase`: the review island ports to pageSource(), so both pages share a kit

### Fixed

- `codebase`: the rail prints one number and announces one count (+4 −0, and no aria-live per keystroke)

- `packages`: land door tolerates a merge that deletes the suite manifest

- `codebase`: the review page measures from the kit's levers (dead --rv-head-h, literal 132px)

- `codebase`: fold the review's rail band below the fold, as the tree does

- `codebase`: give the wrap control one policy on both drawings

- `footer`: resolve teammate name against bytefly.json team defaults with a fresh roster read

- `packages`: name what a write retired from inside the write

- `packages`: every published pack ships its own README.md

- `test`: a checkout install registers every pack's skills, not only the base pack's

## [0.35.0] - 2026-12-14

### Added

- `plan`: **the plan review page** — three columns, anchored comments, margin notes and published revisions, served from one round so the tab a reader has open is the surface a present reuses

- `plan`: plan review: the body, the promise and the threads share one measure above a 1660px window, and the notes column follows the plan's scroll and its wheel

- `plan`: plan review: the header chip names one condition, and a save confirms on the Save button

- `plan`: plan review: the count keeps its two homes, and rev joins the plan's path in the footer

- `plan`: a refinement parks the page so the live tab follows the revision, and a settlement is pending until the server answers

- `plan`: a note is filed under a section, and the note list has one home in the ledger

- `plan`: a tool policy of three tiers — allow, confirm, deny — and a read-only MCP reader is admitted when its schema names a project root

- `plan`: `## Done` is one grammar — a required opener, checkbox claims and one scanner

- `plan`: one round id, so a parked page always unparks

- `plan`: an action module that will not load is a refusal, not a thrown error

- `team`: the pack absorbs session-bus and the board into one extension, one entry and one page

- `team`: the desk becomes Cards · Mails · Messages, filling the window

- `mails`: two columns, one row a message, a list that never outgrows the reading pane

- `team`: a card spins while the session holding it is inside a turn

- `team`: a landing has a keyboard door, and land's refusal names it

- `team`: the pool says its split, done says what may be swept, and a lane's foot says what is wrong with it

- `team`: the window opens the tab its address names, and a needs-you row names its lane

- `team`: one field table, finished clauses, and a join a person answers

- `subagent`: a workflow runs — guards, field hand-off, fan-out and a budget — with `steps[]` subsuming chain and tasks

- `codebase`: `/codebase` is the one address, with two 302 aliases, one stream, one lifetime and one guard

- `codebase`: the whole file is a pane mode — one page, one selection, one mode — and the crossings carry the place

- `codebase`: the rooms — one subject each, and the view table

- `git`: worktree and rewind become one extension, one entry and one page, with six write verbs behind two admission modes

- `packages`: the pack splits into four published packages from one workspace, and both npm names publish

- `packages`: the five tarballs are installed into a scratch tree and their own entries loaded, so a publish is proved beyond what a tarball carries

- `capability`: the model is kept on declared tools and commands, and a gap is answered with an install instead of a script written around it

- `capability`: refuse a whole-disk walk (`find /`)

- `board`: the page draws the ink a reader decides on — lane age, path holders and the sign queue

- `board`: the tool list is static — every tool registered, the round rule in the prompt

- `design`: apply page v4 — signature and sand, the raised plane, borderless insets — and a brand lockup settled from a preview

- `screens`: capture the pack's capabilities rather than its components, and shoot the session frames in a 16:9 window so a post shows the whole window

- `theme`: the palettes take the design page's spectrum and its shape, and bytefly-dark lifts the brightness ladder

- `web`: the header's expand state is honest, a phone row holds the quick open, and a sheet opened from a row reports its own open state

- `kit`: the tab switch decides the hairline between its items

### Changed

- `card`: `override` becomes `waive` and `instruction`, one word per grant

- `card`: resume becomes advance, archive becomes sweep, and hand becomes `release --to`

- `settings`: `board.authority`/`waiver`/`gate` become `pen.who`/`waiver`/`gate`

- `team`: the land door gates the merge it makes, or refuses a behind branch

- `team`: the desk keeps the reader's place, and the Cards column filters from the chrome's card filter

- `team`: the page publishes a frame count, so a withheld frame reds in two seconds

- `bytefly`: resolve the project document at the checkout root, and name the file that wins when a Project leaf shadows Global

- `bytefly`: footer row 1 holds the cwd path, a mark-only teammate and a quiet palette, and the mode takes row 2

- `bytefly`: one count-badge shape, so `✗ 1`, `↺ 8` and `✉1` cannot all be right on one line

- `bytefly`: the footer paragraph prints `⋈ team <name>`, and a session on no team draws no teammate cell and no mail badge

- `docs`: the pack is presented by package — a Packages section, package-prefixed shelves, one catalog

- `docs`: the worktree page says the exit's cases are slow-gated, and names `PI_SLOW_TESTS=1` as their door

- `docs`: CONTRIBUTING runs the gate once before trusting its number, at the `bun install` step

- `docs`: the sample plan and the poster teach the contract that landed

- `packages`: the project root is curated — scratch, audit, front door — and `package.json` names one order for scripts

- `packages`: a landing reports itself: the answer prints, and the start notice names only the steps the door runs

- `packages`: a signed card in execute is the seat's landing work, and a worker's refusal routes it there

- `packages`: a lease lapse cannot lose a signature — the seat's own lapsed lease may land, and renews at the door

- `packages`: the update check knows all four packs, so a facet install gets its arrow and marker

- `packages`: a settings group whose pack is not installed says so in its heading

- `packages`: the control center names the pack, not the registry spec: Code · Team · WeChat · Base

- `packages`: keep the compat name, give each pack its own page, and move board-triage to team

- `packages`: plan review and team: one turn mark in the kit, and the page's verbs return with the revision

- `plan`: scanDone classifies a line once, so a slot is one fault and the claim list and the fault list cannot disagree

- `plan`: one line earns one fault, and a `- keeps:` bullet is named as a kind line with a list marker

- `plan`: the rail and the notes column share one axis, one head and one rhythm

- `plan`: the counts say what they count, once, and the rail's head says its own number

- `plan`: the review's chrome takes one pass, and the comment doors and the chrome reach touch size

- `plan`: a spliced function's source cannot call a module-private helper

- `plan`: teach `— keeps: now → after` where it is written

- `codebase`: the kit's due — six re-implementations move into `lib/`

- `git`: the three "did it work" shapes fold into one

- `theme`: every committed dark picture follows the new palette, and the screens' capture set is re-shot after it

- `scripts`: the browser sweep and the slot root reclaim Playwright's artifact directories, and the machine's slot root is kept rather than re-derived inside a launch

- `test`: verify splits by capability, and a browser suite reaps its headless Chrome and profile dir when it aborts

### Removed

- **Breaking:** `board`: `next` leaves the board, so four words remain

- **Breaking:** `capability`: the printed tool roster goes, and the refusal hints stay

### Fixed

- `bytefly`: draw a chip written tight as glyph, one space, label — and never eat its word

- `codebase`: say a file's change kind to assistive tech (A/M/D is aria-hidden)

- `codebase`: both views are mounted by whichever door opens the page, and the page's stream is judged per view, so a view switch no longer releases the mount

- `team`: the mails caption says `threads`, and its served-page case still asserts `rows`

- `team`: the desk's row hook is `data-thread`, and `named-owners` still waits on `data-mail`

- `team`: a land that removes a lib module does not break the live sessions that report it

- `team`: a claim from a worktree is refused for a path the write gate accepts

- `team`: the done meter fills in the done lane's colour, not the page cyan

- `plan`: the Proof fact reads the Verification rows, not the Steps' gates

- `plan`: the notes column is measured after the view is applied, so a note card stays on its block

- `plan`: the phone's band is 2px past its own docTop budget at 390

- `plan`: a write refusal names the line it read, one fault per fix, and the plan named once

- `board`: a present must refuse a run whose sha and tree disagree

- `board`: a path hint says who holds it now, after the staleness question

- `capability`: the refusal names the tools the live set holds, so `grep` is named, and the Windows spellings are judged without naming brew off macOS

- `kit`: the icon button is a 44px target on a finger

- `screens`: the third screenshot is the whole-file mode, not the retired file page

- `docs`: the plan review picture fits the size a feed takes

- `test`: the packages smoke case holds its own budget, so a loaded box is not a red

- `test`: a localised suite run is bounded and visible, so it cannot wedge the box a gate needs

- `test`: `waitFor`'s ceiling ignores the case's remaining budget, so two waits in one case could spend 110 s of a 60 s case

## [0.34.0] - 2026-12-08

### Added

- `skills`: **the design pass answers with a document, not a message** — `design` returns one self-contained HTML document built from `references/doc.html`, ten sections over one `<style>` and no script, so a feature's states, options and money are read in the format they ship in; the sign-off matrix is a row per discipline, a name or why it is not required, and `references/example.html` is a body fragment with no style of its own

- `code-review`: the file view keeps the reader's place

- `session-bus`: opt-in clear-on-read — end a message once a read marks it told

- `file-browse`: three looks for the Markdown walk, decided by preview (and the fence's label, fade and note-table floor)

- `tool-renderings`: the gallery splits into per-group images sized for an X post

- `web`: the document has no width of its own

- `plan`: plan review: the outline says how long a section is and where the reader is

- `plan`: live plan review: catch up on reconnect, carry a frame's state, keep the draft, survive a round

- `plan`: /plans Enter reads a plan on the terminal reader; the browser page becomes `w`

- `lib`: one MarkdownView: the review's block walk as a kit module, the board's note as second entrant

- `plan`: plan review: File changes reads as an index into the change

- `plan`: plan review: the Changed view shows a diff, not a mark

- `web`: the document's fences and tables are inset from the card, not edge to edge

- `file-browse`: the file card's four copy/download actions fold into one ⋯ menu

- `file-browse`: the pane drops its filter row, outline and header; fold-all joins the root

- `web`: rendered Markdown reads at one width, and its fences never wrap

- `serve`: a warning below the shell's 860px width

- `code-review`: the file body comes from the kit, unwrapped

- `preview`: a skill that renders real UI options and returns one pick

- `file-browse`: a file rail and a review-first column in the three-pane file page

- `web`: the Markdown prose is redesigned from the browse page's treatment, so a plan reads like a README

- `scripts`: end the run with the plan it ran, so a truncated transcript still says which gate ran

- `plan`: enter asks once — plan.enter (auto|manual) plus a session-scoped grant

- `plan`: draw each section's typed lines as a matrix, with no parser change

- `file-browse`: the browse page says a file changed under it, not only a folder

- `plan`: a plan's step progress survives the session, because the file's boxes are written from the todo list

- `docs`: a page's share card can be its own picture

- `session-bus`: a sender can withdraw an ask nobody can answer, and cannot take a live peer's mail

### Changed

- `repo`: 24 stale worktree-* branches outlived their lands

- `file-browse`: no max-width token survives in the document's family

- `file-browse`: browse+review: a document reads at 87 characters, prose centred, data blocks full width

- `serve`: re-shoot the plan review and the code review after the frame

- `board`: ship gavin's rewrite of the team article

- `assets`: ground the team article in my-pi-agent rather than generic Pi

- `board`: add an articles/ collection, starting with "How to manage your agent team"

- `docs`: first-board tutorial — join, the page, both presents, and the landing

- `docs`: curate the site — fewer pages, one job each, no internal notes

- `file-browse`: a rendered browser suite pins the three-pane breakpoints

- `check`: a hard-coded elapsed in the closing line would pass every duration case

- `plan`: name the manual-only no-UI refusal in the case that pins it

- `file-browse`: the page head matches the board's, and the chrome's hairline runs unbroken

- `serve`: one rail-and-pane frame across the three served pages

- `docs`: publish the agent-team article page

- `plan`: one rule table teaches and reports every shape a plan owes

- `file-browse`: split the code tokenizer into one module per language

- `plan`: fold the tool surface to the three fields it actually reads

- `board`: board/view: the frame template splits into chrome, lanes and frame chunks

- `board`: drop isReadCall from the host/policy.ts exports row

- `plan`: remove the review share feature entirely

- `test`: test/README.md still says a serial run is the default, which #1444 made false

- `scripts`: bun run check pays for its own structure: a serial chain, one worker, and a case budget with no ceiling

- `code-review`: one `getJson` beside `postJson`, adopted by both GET sites

- `board`: three exports #1441 orphaned — writeRefusal, readActionsText, isReadCall

- `bytefly`: the Shift+Tab editor survives a session switch, and the suite proves the switch and the race

- `docs`: board-domain.md names six dead exports and a moved module in its actions.ts paragraph

- `browse`: a gate reclaims the browser profiles it leaves behind, with one quiet line

- `file-browse`: the pane's gutter holds one statement of the facts, and an empty foot is not drawn

- `check`: a declaration change plans the layer it declares, not the tree

- `plan`: a claim's `— run:` names a file, and a case that moves leaves the claim stale

- `tui`: `isDismissKey` names the close keys, and `/todos` adopts it

- `plan`: the page says a card's verify is one of its plan's claims, read at the present

- `board`: the card's required fields say so, funded by deleting two restatements

- `board`: the board's prompt names only verbs the table publishes, and pays its verb list once

- `doctor`: every check row's condition is one its named probe can decide

- `plan`: a `## Changes` surface is drawn in its medium, or says why a list is enough

- `plan`: the step list is named `Steps` in the contract, and `Approach` reads as a stored plan's own spelling

- `plan`: a write renaming `Steps` back to `Approach` would leave every suite green

- `docs`: an article's header is its own surface, drawn for X

- `docs`: the plan review capture fits the size a feed takes

- `skills`: a design document's sketch is Mermaid in a `<pre class="mermaid">` captioned with its medium, and the shape reference carries the dialect column a reader checks it against

### Removed

- **Breaking:** `skills`: `design`'s `references/doc.md` and `example.md` are gone — the HTML template and its body fragment answer both questions now, and a Markdown reference would be a second copy of the shape the pass returns

### Fixed

- `web`: a numbered code panel wraps under its code column

- `session-bus`: mail ages without a live heartbeat — a standing sweep

- `rows`: a call line that does not fit at 40 columns wraps to a second row with no rail

- `board`: a narrow row keeps its label, and the trailing cell yields whole parts instead of half a word

- `file-browse`: browse sidebar opens on the file being read: reveal the aria-current tree row on load

- `file-open`: `/open @path` completes and resolves in the worktree, not the main checkout

- `file-browse`: a fence's ink starts 18px inside the paragraph edge the page promises

- `file-browse`: the ≤860 band draws no Files row, though the collapse asks for one

- `file-browse`: a README's lists, setext headings and HTML comments render as written

- `web`: the width floor is three numbers — rule 859.98, copy 720, pre-wrap 720 on a pane

- `file-browse`: the breakpoint suite pins 776 where #1482 shipped 1012

- `board`: the Team tab's Waiting pane draws only mail an inbox holds

- `code-review`: the rail follows the cursor, ? opens the sheet, and a stale mark can be cleared

- `serve`: a rail-less page is one column

- `code-review`: the page's address names its comparison

- `code-review`: the capture photographs a diff, not the scope refusal

- `test`: two bare gate runs oversubscribe one box, and the reds are starvation

- `test`: kill a reclaimed slot's orphaned browser before sweeping its profile

- `plan`: admit by capability, name only open doors, and refuse a table where a reader parses items

- `bytefly`: one role on the composer's top rule

- `board`: board page: a frame repaints the card that moved, not the lane it sits in

- `session-bus`: a beat landing after a peer's prune re-creates the row without its claims

- `todo`: `/todos` settles its window against the room the walk gave it

- `plan`: a `## File changes` line reads a bare path as well as a backticked one

- `session-bus`: a served row's claims are dropped intermittently in the full sweep (macOS)

- `tui`: a status chip adds a row under Pi's footer, so a bytefly-off board still loses its closing rule

- `doctor`: a half's mark is the worst of its rows, and every report row names a table check

- `plan`: a landed plan's close says every declared file was untouched, so its File changes deviation is false

- `session-bus`: on Windows every start reports "no start token" as a degraded step

- `plan`: an empty `## Outcome` is accepted, so the session goal silently becomes the plan's title

- `session-bus`: unheld mail ends an hour after its record dies, and session discard ends the ones a session names

- `memory`: read a note's trailer from the last field-led comment, so `<!--` in the text keeps its fields

- `board`: the footer's lead chip lapses with its lease, and one standing rule serves the chip, the page and `/lead`

- `ci`: windows is the only red job — 32 cases, from a path joined to itself to a stamp blind to a same-length rewrite

- `test`: a `settle(n)` after an async write bets the machine is fast enough, and two panes make that bet wrong

- `scripts`: the gate's cases measure the box they declare, so a four-core runner plans three workers and the case still reads four

- `test`: the slot root and the temp-directory window are read as the platform builds them, so Windows stops failing on `/base`

## [0.33.0] - 2026-12-05

### Added

- `board`: **the seat is a lease, and the pen is its office** — `/lead` takes and drops the seat and reports it on a bare word, so the lead is read from the store and not from a configured name; a seat may hold one card under an explicit work grant; the pool says which cards are ready to execute; the Waiting pane lists what is owed and the Agents column who is here; the Team tab names the slot that holds a session, and says when nobody holds the seat; an unanswered ask reaches the lead's round line after a bound; the turn line is a four-line contract with counted clipping; one tool per noun is left — `board`, `card`, `session`

- `session-bus`: **`/sessions` is a board, not a mailbox** — Mail, Here and Unheld are scopes on its summary row, so one screen answers who is busy, who owes me and what nobody holds; a session registers under a generic details block, and a refused block names what to drop; the bus opens and clears what nobody holds without a membership; `/team join` takes a standing with liveness, never a config name; a message's kind owns the reference it names; a teammate's name lives in its slot, and a join writes no title

- `plan`: **the promise is a file, and its sections are what a person signs** — schema 2 puts markdown sections over a bottom ledger and signs each one; eight ordered sections, a composed title, and a close that compares the tree; the store gets its own `/plans` door and `/plan` takes only tasks; `/plans` takes no words and keeps no board fact; an item remembers the step it came from; the review page serves its model as a module, and a field comment can be written from it; `/plans` draws the store as a lane strip — unsigned, approved, closed, unrecorded

- `bytefly`: **the panel is a place, not a prompt** — the control centre is a tabbed board whose title names it, one list, a two-line fact block and six keys; `Enter` shows a row's facts — writes, doc, JSON — under one growth; pending changes are a list and the confirm names them; one pointer map routes tab, scope and checkbox clicks through one hit test; settings gain a waiver row under the row ceiling's one owner; the transcript stops drawing a Thinking row per assistant message

- `memory`: **the store says which of its scopes it is writing** — `/memory` draws them as a tab strip on the summary row; a note refused for its shape is refused before the call, and the rule that refused it is named; the command surface names a store or a target, never a note

- `goal`: one displayed objective, two states and three verbs

- `job`: one verdict builder, each part keeping its own ink, every summary count naming a row, and the list drawn through one screen value; `/jobs` acts on the focused row with one drop key, scopes by lifecycle and states each row's outcome

- `subagent`: one row per task, and the verdict first

- `notices`: one session-wide pending drain — counts to the model, bodies to the tool

- `skills`: two that decide before anything is written — `design`, which picks a change's shape before it is planned, and `doctor`, one read-only checkup of the live session and this package

### Changed

- `board`: **the board is a record over the branch, and every door is judged** — the card's record is `lib/board` and the lifecycle is what stays above it; the domain comes home to `extensions/board` behind `api.ts`; the round moves in beside the cards; one effect-class table decides what any role may call, and every registered tool is judged by the lane or exempt with a reason; one tab strip carries three semantics in one paint; the bare word is a screen, clipped and lane-grouped; print mode's absent rail and its notice belong to the funnel; a card's lane is derived from its facts, one park, and a sign bound to its evidence; an empty changelog is refused, and the race that emptied it is named; the landing is a fenced push-CAS transaction in a scratch arena, and it keeps no changelog — the release derives the section instead

- `session-bus`: **a name is derived at read** — only a join makes a session addressable, and `/team join` is the only word that opens the bus; a name is the record's id, resolved from the live record, so a standing's outlived holder cannot answer; the bus and the team are two directories over one identity shape; the session API answers over one typed transport; `/sessions` is one list with five keys, not four tabs with eight; a claim names a card, and only the board makes one; the leave is one body, shared by `/team exit` and `/lead`; the round lists the team, and `/team` keeps two words

- `plan`: **one parser, and the promise is a projection of it** — one dialect migrated on read, and a ledger the body cannot spoof; progress leaves the signed plan, so the signature needs no exceptions; approve and close are two facts, and the card owns the second; one review model, so the screen and the remote digest draw facts instead of deriving them; the 29 `web-*` modules and their 31 suites move under `extensions/plan/web/`; `tools.test.ts` splits into a suite per tool

- `bytefly`: **one vocabulary, for every screen that docks** — one tab strip for the five boards, places only, the title rule carrying the judgement; one walk, one strip and one place vocabulary for every docked board; the frame owns its height, so no screen keeps chrome arithmetic; the tool-block accent is rebuilt from the call line's plain text, not from the theme's escapes; five suites of a thousand lines split into suites that ask one question each

- `job`: **each tool owns its record** — the todo list is a domain and its rules live in `lib/todo`; the goal record is one entry and the phase has one owner; `/watchers` lists and manages them, and `watch` moves in as a second line source beside them; a per-store daemon owns every job and a session is its lease; a subagent run keeps a bounded record in the details and its full stream in a log, and the live-child pool owns every child

- `test`: **the ring is the path, and a count may only fall** — `lib/` splits into `core/` and `host/`, both rungs gated, and `core` splits into value, files, text and copy; `lib/web` splits into web, page, stream and markdown; a module's home is derived from who imports it; `AT_THE_BAR` is deleted, so no trim lands on 599; `FAN_OUT` names a directory at its module count and a named height records its setups; every module an entry defers twice goes through one memoised loader; the cap table covers every published bound; the fixture directory is curated, one harness each

- `docs`: the black-box programming article is published under `docs/articles/`, and the doors it quotes are the ones that exist — the landing clause states what the door accepts now, `card.md` states park and resume once, the first-board tutorial teaches the card verbs that replaced `contract`, `move` and `shelve`, and the front page's hero is a lead's turn — the round, one card, and the chip that says who holds the seat — where it used to show a plan-mode diff

- `skills`: `init` gives each artifact one owner — a tables-only bank, an interview derived from the sheet, and draft rules with their examples; `next` keeps its process page behind a cap gate; `refactor`'s findings are falsifiable, with a confirm column, an outlier ledger and a surface check; `board-triage` hands off with the real verbs and bounds its report by class

### Removed

- **Breaking:** `bytefly`: the doctor, entirely — its tool, its command, its notice, its panel verdicts, its prerequisites table, and the per-extension doctor commands

- **Breaking:** `subagent`: background runs and `/agents` are removed, and the live-child pool owns every child

- **Breaking:** `board`: the `team` tool is gone, and membership is the `session` tool's

### Fixed

- `board`: **a signature covers a commit, and the tree its gate ran on** — a present records that tree, so a dirty one refuses instead of attesting an edit; an approval covers the plan's text, so one rule decides a stale sign; a re-sign is an operation, so parked means waiting on a person; a moved base says whether the sign's tree merges clean; a card released to the pool keeps its present, and a landed card's path claims end with it

- `board`: **a landing names the merge it made, and a close runs the code on disk** — a hand merge older than execute can still name the close, and a landed card closes by override when the chain names its merge; a landing that names two surfaces refuses by name, not by path order; a card with two `test/` paths lands `merge(test)` over the extension it names; a `.pi/worktrees/…` path no longer votes in the merge scope, and a directory hint no longer under-counts; a landing that dies before the card write leaves a card only an instruction can close

- `board`: **a refusal names the door that frees it** — a claim's refusal lists the doors that actually free it; a word another door owns is answered with that door; the pen's refusal names the seat that holds it, and the action the tool really has; the offer and contract notices name board actions that exist; `/lead` names `/team join` on every word but `drop`, and a teamless refusal names its cause — absent, gone, elsewhere, unknown; a batch session's refusal names the card it is about; a state refusal carries the error it swallowed, and a state line with a row and no record prints instead of throwing

- `board`: **a card with no paths spends nobody's boundary, and says so** — an execute card with no paths stops spending a sibling's boundary silently; a card with no paths stops exempting every write silently; the write gate guards the shell and the files, so a plan-lane session can still move the memory store; an execute holder gets no shell, a reload restores the narrow set, and a narrowed session is told its set and the move that widens it; plan mode and the envelope share one tool set; a card take refuses a card that both `show` and `release` call unowned

- `board`: **the page prints the record, not the note** — one word for a session's state, on the card and on the ask row that names it; the owner dot compares an address with a name, a listing names a card's owner by the team's name, and the owner hover survives the label being resolved twice; the pill's spoken age no longer freezes at build, and no longer reads "working for 18m ago"; a working agent is boxed by the page's activity ring; an ask to a peer that has left is withdrawn instead of overdue for ever; a presented ask row prints its sentence, not an object

- `session-bus`: **a read pages from the oldest, and a name never yields** — every join keys on the id, and a name that resolves to nothing is not live; a dead local holder is not live in the round or in a join decision; membership finds the row this process owns, so a resumed pane keeps its tools and a checkout-loaded pane survives a landing; a `/reload` no longer leaves the pane off the bus until `/team join` is typed again; a read reaches past the first page of a busy inbox, an unusable cursor continues the page, and `remaining` counts unread files; a rejected mail-store load is not cached for the process

- `plan`: **the review draws the promise it approves** — the gauge names its section at the top when a schema-2 plan draws gap rows; a page `serve` refuses names the reason it refused; the store's bound never takes a plan a live card waits on; a landing cannot close the plan it was landed for when the seam arrived with it, and the catch-up reads the archive too; the rule's footprint is the store's, so every tab reports the same 1.1 MB; a body that spells the ledger frame is saved, and no build can read the file

- `bytefly`: **a renderer that never returns no longer wedges the agent** — page rendering stops running synchronously on the only event loop; the YAML tokenizer stops spinning on a sign before a digit in `pnpm-lock.yaml`; a docked detail pane draws the row count the terminal holds, and the control centre keeps its bottom rule above Pi's footer; the questionnaire is docked and stops reprinting options its call line drew; `file-open` and `code-review` draw their own block instead of the model's sentence; nine commands print bare because a terminal line carries no markdown, and a captured fold hint names its key

- `job`: **a call settles, and an outcome is addressed** — a call settles within one budget and names the stage it lost to; extraction is one bounded pass, so a quote flood cannot freeze the pane; a link that ends settles its calls, so a socket closed mid-handshake cannot hang a pane for good; a job's outcome is addressed to the owning session and an orphan is claimed, not broadcast; one body per source in `pending`, and a source that failed reports itself; one deferred config load per entry, so `/jobs` cannot read a half-built module; rewind sweeps a snapshot it cannot read; the pen's setting is read when the pen is spent; a belief that appeared is reported as a reassertion, not a peer's edit; a refused ref names the shape it must have, not its regular expression

- `test`: **main's gate runs, on the tip that lands** — the two suites still asserting the old tab ids are green again; `render.ts` and `index.ts` are off the 600-line bar after two landings each trimmed to it; `page.test.ts` is formatted; main's CI is green on Windows and against the newest published Pi; a shutdown or start that never settles no longer freezes the box, and `worktree exit` renders its handoff; the site hero prints the pack version and one command writes both copies of it; the plan review shot draws a schema-2 plan; the `init` skill no longer drafts a plan the plan tool refuses; `/plans` is captured at last

## [0.32.0] - 2026-11-28

### Added

- `session-bus`: `/sessions` speaks three words — clean, drop, forget — completes them, and confirms each

- `scripts`: `bun run check --parallel=<n>` runs the whole gate at n workers — the flag is forwarded into
  both test commands and never chosen by the gate, so a bare run builds exactly the chain it always built,
  and a test step that took 30 s or more prints one line naming the flag, timed from the step rather than
  predicted from the change under test. It needed the lock fixed first: `--parallel`'s workers are spawned
  by Bun itself, so they never inherited the holder's `PI_LOCKED` marker and queued on each other for the
  whole ten-minute wait — a parked sweep against 8.8 s serial, and 4.7 s at four workers with the lock
  skipped. The record now carries the invocation's parent pid, `root`, and a worker whose parent holds the
  lock shares it. `test/README.md` and `scripts/README.md` also state the counts they had drifted from: 38
  files under `test/`, and a 42-suite browser layer with four smoke.

- `session-bus`: `/sessions forget <label|id>…` frees a stopped session's name at once — its record
  and claims go, its unread mail becomes unaccounted for `drop`, and a live or quiet record is refused
  naming its holder. A killed process used to hold its label for the whole `SESSION_TTL_MS` window, and
  the lead's name is what `team.lead` compares, so nothing could sign until it freed; `/team exit` was a
  session's door and a crash had none. The door acts on the same `stateOf` `gone` the row shows, removes
  with `releaseAll` then `removeSession`, and refuses two records under one label by naming their ids
  rather than guessing, because a replicated store can hold two machines' sessions under one name. The
  two sentences that describe a gone holder and the gone row name it, through one `forgetCommand`
  spelling in `protocol.ts`. A shorter TTL, release-on-crash and `join --force` were rejected: the name
  is the signature, so only a person may hand it on.

- `board`: a `round` read puts the ids that need a signature above the board — `awaiting approval · #6` —
  where it used to draw the same card once per group it belonged to (six cards became ten rows) with no
  heading counted. The collapsed line carries that tally instead of the owner count, every body section
  counts what it holds and names the rest by id past eight rows, and a row says why a card is parked and
  whether its sign was never told, one rule that `signs.ts` now owns.

- `board`: a pool card that named `dependsOn` says so on its face once the last dependency is `done` —
  `ready — waited on #4` — where before it drew nothing and read exactly like a card that never waited.
  Every id it waited on is named, a shelf or an offer on the card keeps its own sentence because both
  outrank being takeable, and a card that recorded no dependency stays silent: it was always takeable,
  so there is no transition to announce. The word is a fact about the card's graph, not a promise that a
  claim will be let through, and the page's line is muted because it asks nobody for anything.

- `board`: a `backlog` card can be set aside with a one-line reason — `shelve` writes it, `unshelve` puts
  it back, and a claim or an assignment does the same — so a card waiting on the world stops counting as
  unassigned work and stops being offered, while staying in the pool with its reason on the row and in the
  round. It is a fact on the card rather than a sixth lane, which is what lets the lead's seat use it: the
  seat cannot claim, so a shelf that needed a holder would be closed to the one session that says "not
  now". `until 30d` records the moment it comes due; nothing wakes a card, because nothing here runs on a
  clock, and a date that passed is a sentence on its line.

- `session-bus`: a `/new` keeps the record the process serves, so clearing a transcript at a card
  boundary costs the context and nothing else — the name a peer addresses, the inbox with the cursor
  that counts it, the watch mode a join settled on, the claims on the paths being edited, and the card
  the board owns by that id. The reset is the transcript's because a record belongs to the process:
  a start whose reason is `new` serves the row the one before it left, and every other reason — a
  quit, a reload, a `/resume`, a fork — ends the membership as it did.

- `board`: `/board next` starts the next session at a card boundary, so finishing a card and starting the
  next is one word rather than a `/new` plus a read of what is still yours. It asks first: a card of this
  session's in `plan` or `execute` refuses and is named, while a `blocked` one — parked on somebody else's
  decision — goes through and is listed on the next transcript's own line. A board that cannot be read
  refuses too, naming `/new` as the door that skips the check, and a cancelled replacement is said. The
  page and the seat end with the session it replaces; the record does not, because the teardown carries
  the reason #915 keeps it by.

- `docs`: the design system has one home. `docs/design-system.md` states what a mark means when you
  read a screen and the rules a surface keeps when you write one, and `lib/tui/README.md` is now the
  map — which primitive, which screen member, which sanitizer, which gate — with its sections retitled
  so no name is shared and every pointer an `#anchor`, so `test/doc-links.test.ts` fails on a rename at
  either end. The page ships with the package, its glyph table is held to `GLYPHS` by
  `lib/tui/glyphs.test.ts`, and both entry READMEs' Documentation tables list it.

- `team`: `/team exit` takes this session off the team — the bus record, the claims it holds and its inbox
  watch all go, and the name leaves the bar — and refuses while a card is still yours (`board release 935`)
  or while the session holds the page's seat (`/board stop`), because a card whose owner the bus has no
  record of waits for a person. The next send, claim, or card write puts the session back on the bus under
  the id a card names, and mail already delivered stays until `/sessions drop` clears it.

- `board`: a landing now tells the card's holder. The seat's `board land` merged and pushed, and the
  holder — the one session whose next move the merge opens — heard nothing: the last message was the
  spot-check, which promises a step that did not notify, so the close was found by polling
  `origin/main`. The door sends one event to the card's owner after the proof: the merge sha, and that
  `done` is theirs and records it. It is best effort in the one direction that matters — the merge is
  pushed first, so a bus that refuses costs a clause on the seat's line (`told` / `was not told (…)`)
  and never an undo — and it is the seventh notice in the table, sent once like an offer rather than
  owed twice, keyed on the review the landing carried out.

- `session-bus`: a claim that lapses is reported. Ten minutes past its owner's last heartbeat the prune
  takes the path, and the session that ran the prune now leaves that owner one notice in its own inbox
  naming what it lost — so a session that slept through the window reads the paths instead of editing
  one a peer may already hold. The row and the mail come back on their own, which is why neither was the
  loss to fix; the notice skips a claim another machine wrote, because mail reaches only the sessions
  here, and it is one message per owner, six paths named and the rest counted.

### Changed

- `lib`: the landing runs the verb from its own process, so the card that changes the verb has to bootstrap its own entry

- `board`: the landing writes the changelog bullet from the merge subject, so nobody appends at the head

- `test`: the boundary gate and the layer gate read their edges from one AST reader, so a comment or a
  string that spells `from "./http/index.ts"` is no longer an import — the layer rule used to redden on
  one — and a deferred `import()` now counts, where only a `from "…"` was seen before. A type-only edge
  and a deferred one count for both gates and not for the registration budget, which is the reader's
  `loadsValue` flag; `staticSpecifiers` answers exactly what it did.

- `lib`: the direction inside `lib/` is a gate — `test/layering.test.ts` fails an import between the
  workflow domain and a surface (`http/`, `web/`, `tui/`, `diff/`, `browser.ts`) in either order,
  and `test/module-sizes.test.ts` fails a module sitting at exactly 600 that `AT_THE_BAR` does not
  name, naming the three that do and why each stays whole. `MAX_MODULE_LINES` and the `LONG_MODULES`
  heights are unchanged: a module at the bar is a reviewed choice, not a trim nobody saw.

- `lib`: the shared index is a map again. Every row keeps its link and every export name it names,
  while the reasoning it repeated from the module header is gone; `drift.test.ts` holds each row's
  prose to 40 words — counting the sentence and not the names — with the table's prose total as a
  ratchet that only falls, and `lib/workflow/README.md` stays the why for its modules.

- `session-bus`: one record, one parser. `sessions/<id>.json` was parsed by three modules under two
  policies — the bus's `isSession`, the roster's `isSessionPayload`, and `session-label.ts`'s own copy —
  so a record whose optional `watch` was the wrong shape was refused by the bus while the page still drew
  its row, and that row owned no claim and no name. The shape (`SessionRecord`, `ClaimRecord`) and the
  parser now live beside the file layer in `lib/session-files.ts`, one `readDocuments` walks a directory
  for all three readers, and an optional field of the wrong shape costs the field rather than the record.
  **A record missing a required field (`pid`, `cwd`, `repoRoot`, `startedAt`) stops drawing a row on the
  Team tab**: the roster now agrees with the bus about which files are sessions, which is the answer the
  change exists for and the one a reader of the old page will notice. A record the parser refuses is
  named by `pruneRecords` and left on disk — named, not deleted, because an older build must not destroy
  a newer build's record.

- `board`: an owner's line in the round counts the cards it holds — `mike (0 cards, 55 done)` where it said
  `0 live`. The word collided inside one message: two lines below, the tail counts `N of M sessions live`, so
  `0 live` read as "this session is dead" when it meant "this owner holds no cards", and a seat reclaimed a
  live peer's card on exactly that reading. Both shapes of the line moved with it (`billing-core (2)` is now
  `2 cards`, `1` is `1 card`), the prose above the loop says "open cards" rather than "live cards", and the
  tail is untouched: liveness now has one spelling in the round.

- `board`: **`/board stop` stops working** — the word is `/board exit`, and a line typed with the old one
  is refused by the command's own "not a word this command knows — try" list, which now names `exit` among
  the words. Nothing is aliased: a second spelling is how a vocabulary grows a dialect, and the refusal is
  the migration message a person reads once. What the word *does* is unchanged, and that is what keeps
  #866's merge in place — the page and the seat end together, so `exit` here means both, exactly what
  `/team exit` means for a membership. That is also the reason for the rename: the team side already has
  the door that ends a standing, and a person who has typed it should not learn a second word for the same
  ending on the board. The page's own verbs keep their names (`page.stop()`, `board: stopped`), and the
  release notes below keep the word they shipped, and the `team` bullet above names the old spelling
  because that line is another card's record: the door it means is this one.

- `board`: `/board`'s words are one table, one flag parser and one line. Every word the command accepts
  is a row — its spelling, its sign, its flags and its run — so the description, the mistyped-word line, the
  completer and the parser read that one table, where four spellings of the same vocabulary used to drift
  apart. The scan is one left-to-right pass, and it changes the thing a person notices: a flag the row does
  not declare is refused by name instead of being read as a card's tail and dropped — `/board review 4
  --rote x` used to sign the card, and now answers `review takes no --rote — try --root <tree>, --override
  <why>`. The two bespoke "approve takes no `--root` / `--override`" branches retire with the second flag
  grammar, and the flag cases move to `extensions/board/words.test.ts` so no suite grows past its bar.

- `todo`: the tool's description stopped stating what the model already reads elsewhere. Its whole-list
  rule was on the `todos` field and in the snippet, and its status list was the enum inside the schema, so
  the copy cost 170 characters on every request to say nothing new — the cut pays it back to 1,211, and the
  row that now holds that number is `CEILINGS`' second single-verb exception beside `web_fetch`, because a
  surface nothing measures drifts. No behaviour changes: the sentence the description keeps is the one with
  no other home, at most one item in progress, drawn with its `activeForm` when it has one.

- `todo`: a list whose items are all completed is kept current too. The gate stopped at a list with nothing
  open, so a run that finished every item and then kept working asked for no update — the shape where the
  rail reads as synced and is stale. It now judges the list's state rather than its length, so the same
  three writes that ask for a list ask for the next item once the list is closed. The threshold, the
  one-per-turn cap and the exemption for a list the model wrote this turn are unchanged.

- `test`: the `any` ban reaches the suites. `test/conventions.test.ts` scanned every suite but banned
  `any` only in source, so 118 casts stood in the suites over shipped code — the one place a fake keeps
  answering a member that moved while `check:types` stays green. Each now names its type: `test/helpers/`
  owns the TUI double and the mouse-event builder (one cast each, naming what it guarantees), and a new
  `as any`, `: any`, or `<any>` in an extension or `lib/` suite fails the gate. Eight suites that
  grew a type import moved their doubles into `test/helpers/` instead, which took 124 lines off the
  suite ledger rather than adding them. `@biomejs/biome` is also pinned to `2.5.15` and `biome.json`
  sets `files.ignoreUnknown`, so a formatter upgrade is a decision rather than a lockfile refresh and
  `--verbose` names the 1369 files checked instead of the 118 it has no handler for.

- `board`: the tool arrives with the team. A session the bus holds no live record of is offered no
  `board` tool at all — it registers inactive, and a turn start offers it once the record lands, so a
  join reaches the model on the next turn and a leave takes it away — while a run with no bus keeps
  it, because a solo board is still a work list. `claim` stops joining on the way: it refuses a session
  with no record, naming `/team join` or `/board` as the door, so a card's owner is always a name a
  peer resolves. Breaking: a session that used to claim cold must join first.

- `team`: the tool arrives with the team, the way `board`'s does. A session the bus holds no live record of is
  offered no `team` tool — it registers inactive and a turn start offers it once the record lands, and with no
  bus loaded it is never offered at all — and that turn carries one line instead, naming `/team join <label>`
  or `/board`, so a missing tool reads as "not yet" rather than "this Pi has no team". `assign`, `offer` and
  `ask` ask the same record before they read a card or send anything, and the join they used to make on the
  way is now only the watch upgrade it still is.

- `board`: `/board`'s help is rendered from one table — the word, whether it takes a card, its flags — so
  the command's description, the line a mistyped word gets and the completer cannot spell the vocabulary
  differently. The only text that changes is the usage line, whose words now come in the table's order: the
  two signs before `status`, `stop` and `team`.

- `code-review`: a scope is two ends now — `from → to`, each a revision, the index, or the
  working tree — and six presets name the pairs a reader asks for: `change` (the default: the
  branch and everything uncommitted as one change), `branch`, `last`, `uncommitted`, `staged`,
  `worktree`. The words `base` and `head` go — `/review base` is `/review branch` now, and
  `head` was already shown as uncommitted — and `code_review`'s `base` parameter is replaced by
  `from`/`to`, which also open a comparison no preset names: `{ "to": "index" }` is the change
  as staged so far, `origin/feature` against `origin/main` a branch nobody checked out. Two
  commits compare from the line they share, so a merged-in base no longer shows as the
  branch's own work, and untracked files join exactly when the right side is the working tree.

- `docs`: `CONTRIBUTING.md`'s `#conventions` points at the two homes instead of keeping a third copy —
  `docs/design-system.md` for what a screen must do, `lib/README.md`'s `tui/` row for every module in
  the kit — so a roster that had fallen seven modules behind `lib/tui/` cannot drift again. The heading,
  and the anchor `AGENTS.md` links, stay as they were.

- `board`: `review` refuses a tree that carries no work of its own. A seat could sign a spot-check from
  the checkout at `main`, where the contract's command passes by construction and the signature attested
  nothing; the door asks the landing line for the base and `merge-base --is-ancestor`, and refuses
  before either size gate starts — naming the tree, `root` for the card's worktree, and `done` with an
  `override` for work already in the base. The sign keeps recording the tree it ran in, not the question.

- `docs`: a contract's `verify` is the card's own suites and then the repository's gate. `docs/extensions/board.md`'s
  Limits now says why — the spot-check runs the command and nothing else, so format, `tsc`, the size gates and the
  sweeps are otherwise a claim the holder ran by hand — and the two places that taught the reverse are corrected in
  the same card: the Reference sentence calling `verify` "the card's own check, not the repository's gate", and the
  walkthrough's example contract, which wrote the webhook suite and nothing else. It also states the rule a card's
  test claims are held by: a green run that reddened nothing is not coverage, so a case on a sibling sentence is no
  case at all. No code moves — no `contract` field, no gate that scans a card — and `AGENTS.md` and `CONTRIBUTING.md`
  are untouched, because each is an exact word ceiling that may only fall.

- `skills`: `next` and `refactor` now say where a commit goes — the branch the work is on, never `main` — where both
  told a holder not to commit until asked, a prohibition that stopped two cards one step short of the review that
  records a sha. `AGENTS.md` carries the same rule in one clause, a card's branch taking its commit as each step
  finishes: the sentence still measures twelve words, so the file's ceiling holds at 979.

- `subagent`: a read-only child cannot reach the network at all. Its allowlist kept `web_search` while
  dropping `web_fetch`, and the sentence beside it gave the reason for both — a query string is the same
  outbound channel a request body is, so a child working from a document it read could send it either way.
  The set is now the shared workspace readers and nothing else, `extensions/subagent/gates.test.ts` holds it
  there by asking `lib/tool-names.ts` for every name that leaves the machine, and a read-only run is told to
  ask its caller for a page instead. Plan mode keeps its own interactive search: this narrows what a child
  may do, and still sandboxes nothing.

- `subagent`: a child cannot delegate further. Every child's environment now carries
  `PI_SUBAGENT_CHILD`, so a delegation started from inside one is refused with a sentence that
  names the rule instead of spawning a grandchild, and `subagent` is dropped from a child's
  `--tools` even when its file declares it. The refusal is the load-bearing half: an agent that
  declares no tools inherits the whole default set, which no allowlist there can narrow — the hole
  that let a user or project agent recurse without a cap.

- `watch`: a line's pattern budget is a time budget, and its default falls fourfold. `matchChars`
  bounded only the input a model-authored pattern is shown, while the work grows with the square of
  that prefix: one unselective line measured ~2.4 ms at 2 KiB, ~9 ms at 4, ~36 ms at 8 and ~145 ms
  at the shipped 16 — for `\w+$`, `.*ERROR` and `a+$` alike, with the poll clock frozen through every
  one of them. The default is now 4 096, ~9 ms a line, and still twenty times the 200 characters any
  surface prints; the clamp keeps its ceiling, so a deliberate override still buys 16 KiB and pays
  what it costs. This is the bound, not the check: a pattern that gets past the gate now sits on a
  line whose worst case is milliseconds, which is the point — not that the line is safe.

- `board`: a landing refuses to run a verb its process imported before board code moved. `/new`, `/board next`
  and `/reload` keep a `lib/` module another extension already loaded, so a seat that took new board code
  landed under the rule the merge had replaced — #1004's subject came out `merge(lib)` on a board card, and
  a merge subject cannot be repaired. The verb now hashes its own judgement at import — `lib/workflow/land.ts`
  and the reader `lib/workflow/suite-declarations.ts`, one digest over both — and recomputes it before the
  merge, after every refusal a holder can already act on. A file that changed and a file that could not be
  read both refuse, each naming the pair, because one digest cannot say which of the two it was; a process
  whose files are unchanged lands exactly as it did, and the sentence names the restart that fixes it.

### Removed

- **Breaking:** `board`: the re-seat-by-label path is gone — `reseat` and the turn-start sweep's branch that reached
  it. Its premise was a `/resume` that mints a new id under the same name, which no longer happens: a
  resume keeps the id it carries, and a `/new` keeps the record. A card whose owner's record reads `gone`
  is pooled instead, whether the card names that owner by id or by a label alone, so nothing here is
  re-owned by a name; the session that wants the card claims it again from the pool.

### Fixed

- `board`: the bullet's scope and section come from the wrong place — a lib/ card lands `lib`, no section named

- `session-bus`: the /sessions board says who can be reached

- `lib`: a branch merely behind main's changelog reads as one that edited it, so a sync is a landing precondition

- `worktree`: a worktree lock can outlive the state that names it, and exit has no door to it

- `worktree`: a lock whose reason names a process's pid but a session id that process no longer runs is
  stale, so `enter` takes back a tree the same process locked before a `/new` instead of refusing it as
  "locked by a live session", and says which replaced session it reclaimed. The id in the reason is
  what separates that case from a peer's lock: another live pid still refuses, and a dead one still
  clears. `prune` decides the same way, and the list's `staleLock` keeps the pid-only answer until a
  card gives it a session to compare against.

- `session-bus`: a record write that fails says so — one line on stderr when a streak of failures
  starts and one when a whole clean tick ends it, never one per tick. The swallow was two layers
  down: the record's `flush()` resolved on a failed `writeSession`, so the heartbeat's own catch
  never saw the commonest failure and every peer read the session as merely quiet. The writer owns
  the report for that reason, and a tick that carried a failed write is not clean: recovery is the
  next whole tick, so a healthy write behind a failing inbox sweep cannot flap the two lines.

- `session-bus`: a start after a `/reload` keeps the record its session already has, so a renamed row no
  longer comes back as Pi's transcript name at a fresh start time. Pi's `/reload` is one process and one
  session id — a `session_shutdown` and a `session_start` milliseconds apart — so the shutdown keeps the
  row as a `/new` does, writing no heartbeat it did not earn, and any start whose session id already has a
  row adopts that row's `label`, `startedAt` and watch pair, writing only this process's `pid`, `host`, start
  token and context over them. `startRecord` now hands back `{ record, served }`, so `served` is a fact
  rather than an inference from the ids, and it stays true only for a `/new`, the one start that joins. The
  `/new` bullet under Added still lists a reload among the reasons that end the membership; the reload is
  now the second reason that keeps it, and only a quit, a resume or a fork removes the row.

- `session-bus`: a claim is drawn under the label its owner's record holds now, so a rename moves its
  roster row, the `session status` listing and every conflict sentence together instead of leaving two
  surfaces on the name captured at claim time. The claim file still keeps that captured label, which is
  the fallback for a reader the owner's record has left — an offline roster still names the session its
  row was written for.


- `board`: a landing keeps a card's extension when the change is code and the `test/` ledgers only
  ride beside it. The count that decides whether the extension is where the work is treated every
  `test/` path as somewhere else, so `session-bus`'s record with the manifest and the dependency
  ledger landed `merge(lib)`; a ledger now counts only on a card that changes no code of its own,
  which is the same distinction that already lets `package.json` and `CHANGELOG.md` name no area.

- `board`: the landing proof reads `test/suite-manifest.ts`'s line and block comments as comments
  before it scans the declarations, so a note holding an unmatched bracket can no longer end a
  group's list early — the read that came back short allowed the deletion the guard refuses, and
  silently, because no declaration looked removed.

- `board`: a landing no longer refuses a suite renamed under a name another extension also uses. The
  proof read a removed declaration by its stem across the whole tree, so `session-bus`'s
  `presence.test.ts` becoming `record.test.ts` matched `wechat`'s `conversation/presence.test.ts` and
  the merge was undone; each declaration now keeps the group it sat in, and only the file that
  group's own shape spells can refuse it — so a shared stem is judged against its own suite, while a
  declaration dropped under a surviving file still refuses and names it.
- `session-bus`: a session's record is written through one serialized writer, so a change made while
  another write was in flight — a turn starting under a heartbeat, a cursor trimmed under the turn —
  can no longer be overwritten by the older snapshot that write took, and a `leave` or a quit can no
  longer be undone by a write still queued behind it. The record's two field-owners, the cursor that
  counts the mail and the turn that says the session is busy, become one module: the document has one
  hand, and both doors that end a membership drain it before the row goes. A `leave` that cannot finish
  the removal hands the session back as it was, watch included: the watch stops only once the row is
  gone, because a disarm before it leaves a session on the bus whose mail nothing polls.

- `watch`: a bare `clear` reported a tidy table while watchers were still running — it skipped them
  and answered `Nothing to clear.`, and with some cleared it answered a satisfied `Cleared 2
  watchers.` with a third still going — so the reply now names what it left and the `all:true` that
  stops it. `add` took a `cwd` or an `id` of any length, neither bounded at the schema nor in
  `normalizeCall`, where a caller that bypasses the schema meets the check.

- `watch`: the raw output a watcher keeps was bounded by line count alone, and a line reaches 1 MiB,
  so `maxLogLines` 500 across twenty watchers was about ten gigabytes of retained strings. The same
  tail is bounded in UTF-8 bytes now — `maxLogBytes`, 1 MiB by default, whole lines under it and the
  newest line kept even when it alone is over — and the buffer moved into `logs.ts`, so `runtime.ts`
  hands the job over instead of growing into it.

- `code-review`, `rewind`: one file's diff no longer flips git's pathspec handling for the whole
  process, and a path is matched literally even where the environment says otherwise. The review read
  each file with `GIT_LITERAL_PATHSPECS` set, and the runner applies an `env` to `process.env` for the
  length of a call, so a rewind snapshot taken in the same session inherited it and `git restore` then
  refused with `pathspec ':(literal)README.md' did not match any file(s) known to git`. Both now pass
  `--literal-pathspecs` on the call and set no environment — which also holds under a shell that
  already exports the variable, as a Pi tool shell does.

- `watch`: `add` answered `Watching w1` for a command that never started — the spawn threw, a record
  went in with `status: "error"`, and the model read success and then read an empty match list as a
  clean log. The failure is the reply now: `the command did not start, so nothing is watching:
  <error>`, with nothing registered and the id still burned, while a child that did start and then
  failed keeps its record and the lines it read.

- `watch`: a pattern copied out of `status` and back into `add` meant something else — `api/v1`
  printed `/api/v1/i`, which read back as that literal expression with the delimiters glued on, so
  the watcher matched nothing and the log looked clean. A `/` in the body is printed escaped and the
  reader accepts the escape, so the printed form is the form it parses; the `wake` badge left the
  pattern for a line of its own, because a copied pattern that silently wakes a turn costs more than
  a badge missing from the line being copied. The check itself moved to `pattern.ts`, since
  `format.ts` was 36 lines from the module bar, which prices as one static module on the entry.

- `watch`: a pattern that repeats a group whose iteration can end more than one place froze the
  session rather than being refused, and every one of those shapes was accepted: `(\w+\s?)+` cost
  525 ms on a 27-character line, `(a+a)+` 47 ms at 32, `(a{1,3})+` 376 ms, and the gate only looked
  for a trailing repeat. It now also refuses a body whose last element is optional or can match what
  the run before it matches, and an alternation whose branches can match one text more than one way
  (`(a|aa)+`, `(ab|ab)+`, `(a|b|ab)+`), while `(\w+\s)+`, `(a|ab)+`, `(GET|POST)+` and `(ab|cd)+`
  keep compiling. A refusal is a behaviour change at `add` and there is no setting that turns it off.

- `todo`: the lag reminder counted a memory note, a team message, a WeChat send, an app launch and a
  served review page as work on the checkout. Each declares `readOnlyHint: false` — they write the
  agent directory or reach outside the tree — so the hint fall-through spent a whole model request on
  a list that had not fallen behind, and three of them with no list asked for one. The set of calls
  that cannot change a checkout now names them beside the session trackers, so the reminder fires
  only for a call that can; `job`, `watch` and `worktree` stay work, because they start a command in
  the tree or move it, and `board land` is named as the work it already was.

- `board`: a card parked in `blocked` without a recorded block no longer wears the block's label over
  somebody's last note — the line reads `blocked — last note: …`, so a reader knows the sentence is
  history rather than the reason somebody parked it. The kind and the tone do not move: the card is
  still blocked, and the face still gives it the one visible line the lane needs, which is why the
  fallback does not become a note, whose prose that face hides.

- `board`: a `contract` naming a plan file another card records is refused, naming that card — a plan is one card's, and a
  second record would let a re-plan rewrite the bytes whose wording a peer approved, which neither the existence check nor
  the artifact gate can see. The card's own path still records, because that is the re-plan, and the refusal sits after the
  parse and before a field is built, so a refused contract leaves nothing half-applied.

- `board`: `paths` are prefixes, said where they are met — the refusal past the twelve-entry cap now names the
  route (`A path is a prefix, so name the directory its files share`), the `paths` field says `(prefixes)` in the
  words it already spent, and the guide explains the number instead of only the door. The cap stays twelve: a
  prefix set of twelve covers what a file list could not, and past that the work is spread wider than one card
  describes. The sentence is the bus's too, because `claimsConflict` nests a directory claim and a file claim, so
  the same advice holds for a claim list.

- `todo`: the lag reminder is no longer offered into a boundary the host cannot continue. The host
  commits what a boundary proposes before it reads the preview, so a reminder offered with no runnable
  context left landed on the branch as a message nothing would read and reported the continuation as an
  error; the handler now reads `context.canContinue` and asks for nothing when it says no. Where the
  context can carry it, the reminder is what it was.

- `board`: the write gate judges `job` and `watch` by the action a call names, so `job start`/`send` and
  `watch add` need the card in `execute` while their reads do not — the two tools that run a command were
  falling through a table that named tools for a lane. `kill`, `stop` and `clear` stay allowed: they clean up
  a process and write no tree. The completeness case sits under `test/` because an extension's tests may not
  import another extension's modules, and it walks both tools' own verb tables, so an action added later has
  to be classified rather than defaulting to a read.

- `board`: a `done` move handed no landing verdict is refused as unchecked, the way a missing plan proof already
  was, so a caller that forgot to resolve the branch cannot close a card on an omission. The verdict grew the third
  shape it always needed — `none`, for a spot-check that named no commit or a branch with nothing to land — which is a
  fact rather than the absence of one, and `instructionFor` says so instead of calling it a landing. The tool's own
  resolution of the chain is unchanged. The three plan refusals the `artifact` requirement shared a module with moved
  to `artifact.ts`, where the fact belongs, and that is what kept `steps.ts` under its bar.

- `board`: plan mode is a card's own step, so the model's `plan` `enter` is refused while this session
  holds no card — naming `claim` (`board add` opens one) so the plan has a card to record it against,
  and `/team exit` where a bus makes leaving a door. It gates the model's door only: `/plan` and
  Shift+Tab raise no tool call and stay the person's, `goal`'s plan route plans an objective rather
  than a card, and a session whose board tool is withheld is not gated at all. The held set it reads
  is the lane gate's own `heldCards`, so a card still in the pool — ownerless by construction — is
  precisely the state it refuses, and the state the five-tool table could never see.

- `code-review`: reading a file no longer ends the review. **view file** now holds the page open by
  attaching the same stream the diff page has — it is that page in the same tab — so the closed-tab
  grace does not run out while a file is on screen, and the way back lands on the page the reader
  left, drafts included, instead of a mount released and a fresh review minted over it. The
  view-file link carries the page's token for that; an address without one still reads the file and
  simply holds nothing. The file client splices the shared `liveStream` rather than a second
  `EventSource`, so the one stream state machine stays one body.

- `docs`: the design page's colour table is the mapping now. One row for each of the eighteen roles,
  with the token it paints, so the six that alias another's colour are visible instead of hidden —
  and a case in `lib/tui/design-page.test.ts` holds the table to `TUI_TOKENS` role for role, which
  is what fails a hand-typed token rather than describing the code beside it. The `↺` row splits into
  the rewind and the recorded state it used to merge, the page's opening claim covers the terminal
  surfaces it governs (a browser page is drawn by `lib/web`), and the `bad` key rule names the hint
  that ships it, `/wechat`'s logout. Both page cases move out of `glyphs.test.ts` into a suite of
  their own, where a page is the subject and the glyphs are not.

- `code-review`: the page that shows one file's whole text now works the controls it draws. Its
  header's key button is gone, because the page serves no key sheet, and the theme toggle flips the
  theme; the text wraps at every width with the diff's own **wrap** button; a whole file's numbers
  are one column rather than the diff's two, with a cursor that no longer offers a pick this page
  cannot take; and its footer names the comparison it came from. A file past the line cap says how
  many of how many lines it showed — naming no total for a read the byte cap cut — and an empty file
  says it is empty. The shared pieces the page needed landed with it: one wrap button, one diff
  `<pre>` builder, one document envelope for the file view and a refusal, and one shape for the
  page's script routes. Its wrap script and theme splice stay two bodies apiece, which is a
  follow-up rather than a second copy of the fold rule.

- `docs`: the design page and the terminal kit's README name the ceiling that actually holds a
  block's height. `COLLAPSED_ROWS` lives in `test/helpers/tool-block.ts` and `test/tool-rows.test.ts`
  enforces it — not `tool-render.test.ts`, which reads one entry to justify a call-line-only draw —
  and raising an entry is a review ratchet rather than a gate, which the page now says where it
  defines the two words. The block budget's numbers are corrected (41 blocks, `subagent` the tallest
  at 10; the average nobody acted on is gone) and a case holds them to the ledger, so they cannot
  drift again. The four glyph rules no longer claim to be gates each: `lib/tui/glyphs.test.ts` gates
  two, and one ink per family is a rule a reviewer holds because no table records a family.

- `code-review`: where a jump lands is one measured line now. A deep link, a hunk jump and a reload
  put the picked row a third of the way down the band under the pinned file head, so the lines above
  it are read with it instead of the row pinning to the top edge; the page reserves a tail below the
  last file, which is what lets the review's final line reach that line at all. `]` and `[` move the
  place to the next hunk's first changed line — crossing files, landing on a change rather than a
  context row — and `n` and `p` keep to the cursor's own file, so both keys answer instead of going
  quiet at either end. A hash-only navigation restores the line it names, and a restored draft no
  longer pushes the restored line down.

- `code-review`: the selection bar no longer takes the diff's last rows with it. The bar floats over
  the bottom of the page and nothing reserved its height, so at the end of the scroll the last rows sat
  inside its box with no scrolling left to lift them out. The file's last section now carries the bar's
  measured reach — re-measured on every selection and on a resize, because a long ref wraps the bar
  taller — and the room goes back when the bar closes. The toast reads that same measurement now
  instead of keeping its own copy of it.

- `code-review`: a conflicted file no longer draws an unexplained empty panel. `worktree` gets
  git's combined `diff --cc` — three columns, a hunk header the two-sided parser never matches —
  and `staged` gets `* Unmerged path` and nothing else; the reader now recognises both and the
  page says the file is unmerged and to resolve it in the tree. A rev-based comparison still
  draws its real two-way diff, conflict markers and all, because that is a diff it can draw.

- `session-bus`: a `/new` no longer takes a session's name off the bar. The reset kept the bus record
  but the footer's chip went blank, because the label channel published the record's id while its only
  reader compares its own transcript's, and Pi's title — an entry in the transcript's file a reset
  begins — was never written again, so a `/resume` of that id started from the repository's name. The
  channel names the transcript now, a served start writes the row's name back onto it, and a footer
  that re-installs after a reset drops the listener it replaces rather than adding one.

- `board`: a `/compact` re-injects the line naming the cards a session holds. The reset that covers a
  replaced transcript handled `/new` and `/tree` but not compaction, so a session that compacted kept its
  reading and worked a card the summary no longer named — the next turn reads again, through the path the
  jump already uses, and the seat's own per-turn line is untouched.

- `code-review`: four things the page said that were not true now say what the state is. A focused page's
  Commented view blamed a filter nobody typed — `No files match ""` — where the file simply has no comments, so it
  names that and the control that shows the file again; an unmark told a file it was back to "commented" when it
  never had a comment, and uses the page's own word instead; the problem page wore an empty-state family no sheet
  draws, and wears the kit's `bf-empty*` as the empty scope always did; and the orphan list joined `rel` and line
  by hand, so a comment on a deleted line lost its `(old)` — it now goes through the one `pathRef` the terminal
  prints.

- `code-review`: the page's toast clears the selection bar it used to cover, the send dialog hands focus back on every exit, and a live frame refreshes the list it is about to send — an emptied list stays open saying there is nothing left to send.

- `code-review`: a `?file=` page counts and measures the whole scope it was opened on — `1 of 2 files`, `0 of 2 reviewed` — instead of the one file it draws, a shift-click writes the place a reload restores, and `]`/`[` land the next or previous hunk below the pinned head rather than on the hunk they just reached.

- `code-review`: a scope change is one reversible rule. The page's tabs, `/review <scope>` and `code_review` all refuse it on the drafts and marks a replacement would destroy — never on sent comments, which the session keeps — with one sentence built in `review/scope-work.ts`, and a refusal from the command or the tool now names the address the page is still open at.

- `code-review`: a `base` review that cannot use its base says which fault it hit. A configured `code-review.base` that does not resolve is named with the key to check, one longer than 200 characters names its length and the bound instead of being cut to a different ref, and only a repository with no default branch at all gets the "set `base`" advice — in the `/review` notice, in `code_review`'s new `problem` field, and on the page. The default-branch chain is `lib/git`'s `defaultBranch` now, read through its `origin/` ref, rather than a second copy that had drifted from it; a stored page also stops treating an unresolved base as one it knows.

- `team`: `/team who` and `/team join` offer no labels when the board store cannot open, instead of throwing out of the completer — the editor awaits that promise with no catch, so the one rejection used to cost every later Tab in the process, which the host's share of is filed as `earendil-works/pi#12566`.

- `team`: a label completion writes the whole argument back, so Tab keeps the word it was typed after — `/team who <TAB>` used to leave `/team gavin`, a bare name the command then refused — and the list now completes a name with a space in it and a word typed in any case.

- `board`: a file write is refused unless the session holds its card in `execute`. The rule lived as
  prose and as plan mode, which ends at approval — so between that approval and `board move <id>
  execute`, and in every session that never entered plan mode, a `plan` or `blocked` card could
  write. The board's `tool_call` guard now reads the lane the session actually holds: `write`,
  `edit`, and every shell but a read-only git command are refused outside `execute`; an `execute`
  card's `paths` bound the two file tools, a card naming none being unscoped; a delegated child is
  pinned read-only; and each refusal names the card, the lane, and the one line that ends it. A
  session holding no card writes exactly as it did, and plan mode's own gate answers first while it
  is on.

- `board`: a landing's merge scope is derived from where the card's work is, not from one path it happened
  to touch. `landScope` gave the scope to any extension the paths named, so #931 — a design system page,
  three `docs/` paths, and one corrected docstring in another extension's suite — landed `merge(wechat)`,
  and a landed sha cannot be repaired. The extension now holds only while the paths in it are not
  outnumbered by the paths that name another surface; `lib/`, the extension's own page, and a root file
  never count against it, and a tie stays with the extension, so a behaviour card that also edits its guide
  and the changelog is unchanged. The rung also normalises through `posixPath` rather than a hand-written
  `replace`, and `areaOf` shares one reader for a path's top level.

- `board`: a card whose subject is a documented root file lands `merge(docs)`, not the area of the one
  directory path beside it. #932 — `CONTRIBUTING.md`'s roster, trimmed and repointed — listed the
  changelog, that file, and `test/drift.test.ts`, where the word ceiling is measured, so the area rung
  took `test`: the first path with a directory to name. `areaOf` now answers `docs` for the four
  documentation files at the root — `AGENTS.md`, `CONTRIBUTING.md`, `README.md`, `README.zh-CN.md` —
  and keeps answering nothing for `package.json` and `CHANGELOG.md`, which ride another card's work and
  would otherwise let a rider outvote it.

- `lib`: `g`/`G` reaches the ends of every docked list. The shared matcher `navIntent` binds
  the pair once, so `/jobs`, `/watch`, `/agents`, `/worktree` and the session-bus list answer
  it where only `Home`/`End` worked — and the five screens that had each bound it by hand
  (todos, the plan index, the memory picker, the context report, a log pane) inherit it
  instead of keeping a copy. The bytefly panel and the plan review keep their own pair,
  because the panel's first row is not index 0 and the review's keys are a table rather
  than the matcher's.

- `goal`: the page no longer promises a check the extension does not have. `/goal done` does name the todo items still
  open — `openTodoNote` appends them to the result (`extensions/goal/format.ts:66`) — but the goal closes anyway, and
  nothing re-checks when those items later close, because `extensions/goal` registers no settle hook and `achieved`
  deliberately skips `goalPhase`. So `docs/extensions/goal.md`'s "so the goal cannot claim more than the work shows"
  becomes what happens: the list is in front of you at the moment the goal closes. Limits says the count is a notice
  beside the decision rather than a refusal in front of it, which is the design the tool already had. No code moves; a
  settle hook on a closed list is its own card.

- `docs`: the workflow README stops documenting exports that are gone, and board's round row counts what the rollup
  prints. `lib/workflow/README.md` still presented `DECISION_BAND`, `DECISION_BANDS`, `DECISION_BAND_LABEL` and
  `DECISION_BAND_JS` as live — its section even opened by saying the file decided "which band a Team queue row is filed
  under" — while no band survives in `tone.ts` or `round.ts`, so four sentences now say what the module exports.
  `docs/extensions/board.md`'s row listed nine of the eleven counts `formatRound` prints, and now names the feature total
  and `N unwritten` and marks `, N archivable` as the tail that appears only when a sweep has something to take. No
  module moves; the row's list is a second owner of `round-text.ts`'s vocabulary, and splicing a shared constant is the
  follow-up rather than a gate that does not exist.

- `plan`: a plan saved or presented without a `## Steps` heading now says which list was counted — the whole document's
  shallowest list, a Context or Risks bullet included — instead of seeding those bullets as todo steps in silence. The
  over-cap refusal names the missing heading as its likely cause too, and the dead `preview` helper goes with it. The
  fallback itself is unchanged: a plan with no such heading is still executable, because the heading is a convention
  rather than a gate.

- `plan`, `board`: a read-only git command refused for a parenthesis, brace or backtick now names the character it
  read and the argument that needs none. `git log --grep='fix(api)'` — this repository's own commit-subject shape —
  answered "shell substitution and redirection are not allowed" for an injection nobody attempted and offered no
  way to write the pattern; it now says that a `(` is refused even inside quotes, because the guard reads no
  quoting, and tells the caller to write the argument without it. The grammar is unchanged and stays the safe
  half: a quoted grouping character is still refused.

- `subagent`: a session can no longer fan out past its own bound. Each call capped only its own concurrency, and
  sibling calls are deliberately parallel, so a turn's worth of `tasks` batches multiplied the pool — six calls of
  eight could mean twenty-four child processes, each a full `pi`. A call now reserves what it plans to start against
  a session-wide eight, is refused whole when that would exceed it rather than half-running a batch, and releases
  what it reserved when it settles. The background board keeps its own count, `backgroundMax`, and the two are
  counted apart rather than pretending to be one pool.

- `plan`, `subagent`: `/agents` stays open while planning, so a child started before the plan was entered can be
  stopped. The command refused the whole board in one sentence, which left a writing run with no screen that
  reached it; it now lists the runs and cancels one, and withholds `c` — a collect writes that result into a
  session meant to be read-only — while a start stays refused where it was. The board takes the policy as one
  predicate, so the key and both hints cannot disagree about what is on offer.

- `board`: a spot-check now says when the base branch has moved past the tree it signed. `review` recorded the run
  and the tree, and nothing about whether that tree still contained `origin/main`, so the landing discovered it as a
  delta proof and a second sign — #982 paid that twice in one afternoon, once per card that landed while it waited.
  The sign's own record grows one fact (`behind`: the ref git named and its tip) and the clause every surface already
  prints names it: `origin/main moved to 20fdf9c7: sync before the merge, or the sign names a tree the landing will
  not reproduce`. Nothing is refused and nothing is merged — a lead may still sign and land in one pass while the
  base is steady, which is the clean form this makes visible rather than conditional.

- `team`: `/team` is bounded in both of its growing parts now, not one. Its rollup was capped at ten
  lines, and the reclaim verbs it appends — one per stopped owner, each naming every card that owner
  holds — were not capped at all, so a board where six owners went quiet pushed the session up the
  screen the docstring says it cannot. They stop at five, the number the page's own queue folds at,
  with the rest counted in one elision that names `/board` for them. Both numbers stay separate
  because they bound different things: ten lines of summary a lead scans, five verbs a lead may type.

## [0.31.0] - 2026-11-25

### Added

- `file-browse`: `/browse` takes the path the editor's `@` completion writes — the `@` and any surrounding
  quotes are unwrapped — and takes a file as well as a folder: a file opens on its own `/files/view/<rel>` page
  with the working directory still the tree beside it, so the path a person has in hand works at the command
  that shows it. The unwrapping is `file-open`'s rule, moved to `lib/path.ts` so there is one of it.

- `board`: `land` is the seat's own verb — fetch, the checkout's equality with the remote, the signed commit's ancestry,
  a `--no-ff` merge under the card's own derived subject, the numstat proof and a named-ref push, all as fixed argv. A
  failed proof or a refused push undoes the merge with `reset --keep`, never `--hard`, so a bad landing costs a local
  merge and never a pushed sha; a session that is not serving the page is refused, naming `/board`. It writes no
  `landed` — the close stays `done` — and it exists because finishing a signed card used to need leaving the seat and
  a human keystroke.

- `session-bus`: `session release` takes `holder`, a live peer's label, and the seat moves that peer's claims to
  itself in one store call — so a stalled wave is re-dispatchable without a restart, and the peer's next claim meets a
  conflict naming the seat rather than a path nobody holds. A caller with no seat is refused, naming the door.

- `code-review`: the page is live. Its mount serves an event stream on `/events` with the page's own
  token, so a write in one tab repaints the others without a reload, and a write refused because the
  tree moved warns **every** tab through the header's reload chip rather than only the one that
  wrote. The header carries the kit's live chip, a frame that lands under an open comment box waits
  for the box instead of closing it, and the review ends a second and a half after its last tab
  leaves — through the same close `/review stop` runs, ending the streams with a `closed` frame
  before the prefix is released. A moved tree is still discovered by a write: nothing polls the diff.

- `board`: `move` to `done` takes `landed`, the merge a card's work shipped in — a folded card, whose merge is older than
  its own `execute` and so cannot be named by the chain. The argument is checked on the branch (a prefix, resolved, and
  never one matching two commits), at or below the card's spot-check, and refused when the chain can name a landing of its
  own, so only the shape that resolves to nothing is answered by a declaration. The lead's review is what says the merge
  carried the work; an `override` still answers no bad declaration.

- `code-review`: a file's head now has **view file**, which serves that file's whole text at
  `/review/file?scope=<s>&path=<rel>` — only a path the current comparison lists, read under the
  reviewed checkout so a symlink out of it is refused, drawn on the diff's own gutter with a way
  back to the comparison, and saying so when the file is binary or past the byte cap. The read is
  the reader's existing capped one, so "how much of a file is too much" still has a single owner.

- `memory`: the `[MEMORY]` block's last line now names the notes recall left out instead of only counting them — the
  oldest ones, by their opening words, with the count for the rest, because the notes a cap hides first are a
  project's founding rules, the ones a session is likeliest to contradict. It is still one line inside the same byte
  ceiling, spending only the reserve the count-only sentence already held, so which notes fit does not change; below
  that reserve the documented sentence is what a body still ends in. A name is a person's text, so each is sanitised
  to one line with its quotes stripped, and clipping counts the ellipsis inside its 28 columns.

- `memory`: a note past the 500-character cap the tool enforces is named — by store, line and length — where it used
  to read, inject and update exactly as if the tool had written it. The session's load warning names the first three
  and counts the rest; `/memory doctor` gains a `problems` row naming each one beside its file and its opening words,
  and points at `/memory edit` or `/memory forget`. Nothing is refused, truncated or rewritten: the page already
  promises that a hand-written long note still reads and can be forgotten, and a validator that dropped it would hide
  what you wrote and break `forget` on the note most needing removal. A missing `by:` trailer is deliberately not one
  of these — the tool mints none when no session label resolves — so that count stays in the authors row, which now
  also says whether this pane could have minted one.

### Changed

- `board`, `team`: the Team tab's middle column files only what the seat itself can finish — a contract to
  approve, a notice that never landed, a card whose owner is gone, and a card nobody has written to while its
  holder is idle — so its count no longer totals other people's work, and every open card is drawn once: the
  bands, their head rows and the printed rank numbers are gone. `backlog` joins the column as the fourth
  swimlane, its cards drawn while the pool is small and one line and a door past twelve, which is also what
  lets the tab's filter find a pool card. The terminal's rollup keeps `unassigned` / `unplanned` / `unwritten`,
  because it answers what the board holds rather than what the seat owes.

- `board`: the page's two clocks are spliced numbers rather than template literals — the 1500 ms mark a moved card
  wears and the 1000 ms age tick — so a case drives a short pair instead of waiting the product's period out. The
  shipped page keeps its own values and asserts them, and only the suites that measure a ticker ask for the short
  ones: the four mark cases in `repaint.test.ts` went 1.7–4.1 s to 0.6–1.3 s on the same
  machine. The page also counts its ticks, which is what turned the last fixed sleep in the layer — a case asserting
  the agents column does not repaint as time passes — into a wait on the tick itself, so
  `test/wait-budget.test.ts`'s exception list is empty.

- `team`: `/team` closes with a count and a door, `2 of 4 sessions live — /team who lists them`, and its `… N more`
  names the surface that draws the rest. The presence sentence is gone: it rendered the one `whoIsHere` grouping a
  second time, naming a session under its state and again under `not listening`, and wrapped into a wall on a narrow
  terminal. The rows are the surface, so **`/team list` is now `/team who`** — a reader who types the old word gets
  the usage that names the new one — and it takes a label, `/team who billing-core`, to answer about one session,
  an owner the bus has no record of included. `who` and `join` complete the project's `team.teammates`, and both
  `/team help` and an unknown word print the words the command takes, where the warning used to be a sentence that
  could not name both of the others.

- test: the browser layer runs on one Chrome instead of forty, and a page waits on its own first paint rather than on
  Playwright's idle floor. A review suite keeps one tab per file and navigates it, so a case costs a document instead of a
  context; `reloadReview` waits on `load` plus that first paint, measured at 184–196 ms against 682–745 ms for
  `networkidle`. `test/browser-budget.test.ts` bans `networkidle` in every suite and helper with one recorded exception —
  `extensions/code-review/view/interaction.test.ts`'s five waits, which #885 converts and whose entry fails as stale the
  moment they go. In one `bun test` over its 40 files the layer runs 57–60 s across three runs of the same tree, down from
  108.65 s, and `bun run bench:browser` times each file alone: 87.6 s of its 100 s ceiling at this tip. The forty suites are
  declared once, in `test/helpers/browser-suites.ts`, which the hook-budget rule now reads — it had pinned seven of them and
  called the list every browser suite.

- `bytefly`, `board`: the mode slot's third silhouette is a planted flag, `⚑`, in the chip's `⚑ lead` — asymmetric against `▶ auto`'s
  triangle and `≡ plan`'s bars, where the seat's hexagon read as one more polygon. The `⬢ lead` bullet below stays as written; the ink and
  the measured width class are still the `lead` record's, so `lib/tui/glyphs.test.ts` holds the literal to one column.

- `code-review`: a moved diff says so before the reviewer types. Pressing **comment** asks the session
  for the revision the page would render now — `GET /review/rev`, behind the page's own token, answering the one
  value a write compares — and a page whose diff moved opens no box: the header's reload chip appears and nothing
  is typed, where before the tab accepted line picks and refused every Save with `SNAPSHOT_MOVED` after the typing.
  The check runs on the press alone, so nothing polls the diff; a refused or unreachable answer opens the box as
  it always did, because the write's 409 stays the guarantee and this is the courtesy in front of it. The reveal
  has one owner now (`revealReload()`), so the pushed frame, a refused write and the pre-check cannot drift; the
  drafts a reload restores still come back without a request, since text that returned is not a press.

- `bytefly`, `board`: the seat's chip is `⬢ lead`, a solid hexagon rather than the second right-pointing triangle it
  shared with `▶ auto`. Two triangles in one slot differed by weight alone, and the slot draws one mode at a time, so a
  reader had no comparison to make: the shape now differs and the colour still carries the verdict. It supersedes the
  `⏵ lead` bullet below, which stays as written; the glyph is `lib/tui/glyphs.ts`'s `lead` record, so both surfaces that
  draw the chip follow one literal.

- `lib`: the glyph vocabulary records what a test can hold. `GLYPHS` keeps each literal and `GLYPH_SPECS` carries the
  facts beside it — the `ink` class, the measured East-Asian `width`, and the one thing the glyph `says` — with a mapped
  type making the two tables total, so a glyph without a record does not compile. `⏵` and `▶` were the case that prose
  missed: two distinct characters saying the same thing, which a distinctness test on the literals cannot see and a
  unique `says` refuses. A shape that carries two jobs declares the second with `also` (`▸` is a running job and a
  closed fold; `◉` a served port and a live page), and the marks the package re-typed by hand have records of their own
  now: the rule fill, the spinner's frames as one sequence, the fold, reload, edit, and the up/down hint pair.
  `test/conventions.test.ts` holds the claim the module's docstring always made: a vocabulary glyph re-typed in
  shipped source fails, with `allow:glyph` for a line that must spell one (a body serialized for the page, a
  fixture quoting a process's output), and the browser surfaces out of reach because a mark in `content:"▸"` is a
  font glyph with no column to spend.

- `board`: the seat's tool set is one closed statement. The allow-list was the rule in prose and half the rule in
  behaviour, because the policy it built also passed any tool whose registration declared `readOnlyHint: true` — a hint
  the tool's own author writes about itself. A held seat now refuses that stranger, and admits `run_doctor` by name from
  `lib/tool-names.ts`, which the doctor's registration reads too; plan mode keeps the annotation door, being a read-only
  *tool* gate rather than a role admission. This withdraws a capability: an MCP reader the session could reach outside the
  seat is refused while it holds the seat, and names `/board stop`.

- `board`: a spot-check runs the repository's size gates — `test/module-sizes.test.ts` and `test/suite-sizes.test.ts` — before
  the card's own `verify`, serially and in the same tree, and refuses the sign when either is red, naming the gate and what it
  printed. A card's `verify` can only fail what it names, and two cards in one night were signed green while a module sat at 638
  lines and a suite at 449; the sign still records the card's own command, so a changed line cannot ride an old result.

- `board`: the seat's per-turn `[LEAD MODE]` line is the round rather than half of it. It names the mail waiting in the
  seat's own inbox, `untold` for a sign or a handoff the bus never took — the one a second signature can still deliver —
  and a `Blocked:` line carrying the decision each parked card waits on, in the card face's own words. The pool rides at
  the end of `Yours:` in its own budget, three ids and a count of the rest, so a busy board can no longer spend the
  clause and clip the two signatures only the seat can make. The line costs 140 characters more: its ceiling is 620, and
  the test that holds it says so as a decision rather than reading it back from the constant.

- `lib`: the served pages' streams have one owner. `createStreams` moved into the kit, at `lib/web/streams.ts`, and
  records a `key` with an optional `token` rather than a review's role, with the closed-tab grace **optional** — so a
  page that wants a plain fan-out (a board's cards, a browse page's tree) shares one owner instead of writing a third
  set of sinks; plan converts its roles at the call site and its page still ends when its owner's tab leaves. The
  registry gained the two calls the adoption proved missing: `size()`, every open stream where `pageOpen()` counts only
  the lifetime's pages, and an `end` that may carry no frame, which is a teardown rather than a page being told why it
  is over. A server-sent event frame is spelled once beside it — `eventFrame(payload, event?)` — so `broadcast`/`end`,
  a board page's attach frame and a browse page's two named frames cannot disagree about the bytes; every frame on the
  wire is unchanged, the payload is one line by contract, and a newline inside it is a caller's bug rather than
  something the helper splits.

- `code-review`: an unsent comment belongs to its line rather than to the page — one record per anchor in this
  tab, so a second composer no longer overwrites the first, a reload brings back every draft whose line is
  drawn (one whose line moved opens on a drawn row saying `was a.ts:3`, and one whose file is gone is listed
  above the diff to discard), and **Send feedback** writes the comment still being typed before it sends,
  counting it in the button. A flush that stops halfway leaves the dialog shut with the unsent text in place.

- `board`: the page's frame fan-out is the kit's stream registry, and its own set of sinks is gone. Every
  attached tab is a stream in `createStreams({})` with no lifetime, so the page keeps no second counter beside
  the map — `watchers` and the three "is anyone reading" guards ask the registry — and its close ends those
  streams and clears them in one place before giving the prefix back.

- `code-review`: the review page's facts have one home each. The footer keeps only the comparison — the
  counts, the totals and the progress it also carried are gone from it — while the rail's head states the
  file count, the scope's totals and how far the review has got, and the draft count on the page is the
  Send button's alone (the tab title keeps its own). The served footer and the live one can no longer
  disagree about the totals, which is what the two copies had already started to do.

- `board`: `reclaim` says what it leaves behind. The verb returns the card and keeps the holder's path claims, and the
  action's own line now reads that way instead of only "returns it to `backlog`"; the clause a lead sees names the one
  door that frees them (`session release` in that session). The page also records the third face — a release on a path
  whose card is still in `execute` lasts until the next turn, when the card claims it back — so the exits that last are
  `paths: []` on a card that writes no code, or the card leaving the lane. No behaviour changed: the gate was already
  honest, only its description was quiet.

- `code-review`: the changed-file rail is the kit's collapsible sidebar, and a row spends its lines on the path. The
  state word — `no comment`, `marked reviewed` — leaves the visible line for the row's `title`, where it costs no
  height, and the comment count keeps the name's line; two rows more fit the rail at 1280px, one at 900 and one at
  420, on a rail that is capped and scrolls there. The left rule leaves the row and the file head with it: the paper
  and the status badge already say the state, so one fact wears one mark rather than three. The rail folds into a band
  above the diff below 900px, so the page wears the same shell as the plan review and browse; the file search is the
  kit's plain field (flush in the panel — the control row's variant carried a `margin-left:auto` that indented it),
  **All** / **Commented** replace the "only commented" checkbox, and the header's actions sit at the control row's
  right end. The header's chips are gone — the comparison, the counts and the progress were already the footer's one
  line — so the facts zone keeps only the reload hint, and the empty states are the kit's `.bf-empty` and `.bf-note`.

- `bytefly`: the footer's `▶ auto` mode chip is muted, so a colour on that slot now means the mode holds something —
  `⏵ lead` keeps accent, because the seat is a place the session chose rather than a warning, and `≡ plan` keeps
  warning. The composer's border is unchanged: it stays accent at rest, because that is the composer's own highlight
  and not a third mode read.

### Removed

- **Breaking:** `bytefly`: the session spend guardrail leaves whole — the `price.budget` key, its **Session budget** row, the footer's
  `spent/limit` form, and the one warning and OS notification a crossing raised. A file that still states `price.budget`
  is ignored, and a project that stated one now gets no warning at all: there is no ceiling left to cross, and nothing
  replaces it. **Currency** is the third **Setup** row — read when the session starts, applied on reload — and a Global
  setting now, so Project lists it to read and refuses the write; the **Price** heading goes with the row that named it.

- **Breaking:** `board`: `/board exit`, the second word that let a seated session drop the seat and keep the page. `stop` is the one
  word now: it ends the page and the seat together, so leaving the seat costs the live round, and `/board` takes both
  back in one keystroke; a session whose branch restored the seat stops it with no page left to close.

- **Breaking:** `file-browse`: the **changes** tag's link, a changed file's **changes** action, and `/files/diff`
  with its `?mode=`. The tag stays — a dot, the count and the `+`/`−` totals — as a plain chip, so
  the page is whole with `code-review` switched off.

- **Breaking:** `code-review`: **download** from a file's head, and every inbound link to `?file=<path>`. A page
  now names only its own prefix — `/files` nowhere in the review, `/review` nowhere in the browse
  page — which is what stops a cross-link from 404ing on a route the other page never mounted.
  `lib/http/prefixes.ts` (`FILES_BASE`, `REVIEW_BASE`, `reviewHref`) is gone with them: each prefix
  is a constant in the extension that claims it, and `test/layering.test.ts` holds the rule.

### Fixed

- `board`: `land` carries a release prep. Every release rewrites the changelog's `[Unreleased]` foot reference and
  adds the new version's line below it, and the proof read that pointer as an appended record — so 0.31.0's own prep
  could not land. A `CHANGELOG.md` line the landing deletes is now legitimate when **every** deleted line there is a
  reference and the landing adds one; a bullet, a heading, a lone reference and a bullet beside a rewritten reference
  are refused exactly as before, with the sentence they always printed.

- `watch`, `plan`: a field an action never reads is refused rather than dropped in silence — a `logs` call carrying
  `path` now answers that `add` takes it, and `enter` with a `title` points at `write`. Each table lives beside its
  tool's action list, `lib/stray-fields.ts` words the refusal, and a test holds every published field to an action
  that reads it. Both guards load where they are used, so no entry pays a module at start. `plan` also refuses an
  action it does not know, where it used to fall off the end of its switch and answer nothing.

- `test`: `browser-handle`'s exit case owns the browser it kills, and the suite now makes the state that used to
  break it. A handle joined to the run's pooled browser carries no child process, so `exited()` could only answer
  `{ code: null, signal: null }` — which is why `signal: "SIGKILL"` was observable alone and read `null` on a machine
  with another session's browser live, reddening a sweep every card pays for. The file gives the pool a record of its
  own (`PI_BROWSER_POOL_FILE`), boots one browser through it before the cases and kills it after, and pins the joined
  handle's blindness in a case of its own, so the reason is executable rather than remembered. The second kill case
  owns its browser too: a warm kill used to take down the browser a concurrent suite was using.

- `session-bus`, `memory`, `code-review`, `job`: a field an action never reads is refused instead of dropped in
  silence — a `status` call that also names `to` now answers that `send` is the action that takes it, and a `list`
  with a `command` says `start` owns it. The table of what each action reads lives beside that tool's action list,
  `lib/stray-fields.ts` words the refusal, and a test holds every published field to an action that reads it. A field
  the caller left out is not a stray, so a codemod caller's `key: undefined` is not refused for a field it never
  sent. Two descriptions that denied their own dispatch now say what they do: `memory`'s `scope` is read by `list` as
  well as the four writes (the sentence shrank, so its surface ceiling fell 1,889 → 1,857), and `session`'s `paths`
  names `send` as well as `claim`/`release`, paid for by `to` giving up the broadcast rule the description already
  states. `code_review` also stops treating an action it does not know as `close`.

- `board`: `land` carries a card that deletes a suite again. The proof refused any line removed from
  `test/suite-manifest.ts`, and removing a suite requires removing its declaration, so a card that deletes one
  could never land. A suite the merge no longer has may leave the manifest, while one it still carries is refused
  — naming the stem and the file it found — because that is a rewrite; `CHANGELOG.md` stays absolute, since a
  bullet has no legitimate deletion.

- `web-access`: `web_fetch`'s schema states the two header caps narrow enough to be constants — 20 headers, 4 096
  characters each — so Pi refuses an over-long call before `execute` rather than the tool doing it after a round trip,
  and the body's published ceiling is the constant the clamp reads. The enforced body cap stays a project's
  `fetch.maxBodyChars`, which no schema can know at registration: the schema publishes the widest body it accepts and
  the description now names the default and the installable range, so a 200 KB POST is refused with the limit that
  actually applied instead of one the schema never mentioned. The header count counts the entries a call sends.

- `tools`: three caps that only a tool's own normalizer held are now in its parameter schema — `todo`'s item
  `content` and `activeForm`, `goal`'s `objective`, and `session`'s `paths` list — each a read of the constant the
  refusal already uses, so no number is written twice. A tool call past the limit now answers with Pi's schema
  sentence instead of the tool's own `overLimit` line, while a codemode caller and a direct normalizer caller keep
  the model-readable one, because no normalizer changed. `session`'s `paths` gains the `minItems` it was missing, so
  an empty list is refused by the schema where `normalizePaths` used to be the first to say so, and the description's
  `wake` clause paid the keyword's cost: `wake`'s own field states it, per burst and when it arrives.

- `code-review`: an unsent draft is deleted by the id it carries, not by the line it was typed on. The record was
  keyed by `[path, line, side]` while a reload could relocate the composer to another line, so a save forgot an
  anchor nothing was stored under: the text came back after every save, and Send counted it, so pressing Send posted
  the comment twice. Each record now carries a client-minted id — unique against the store it is written into rather
  than against the clock — the composer wears it as `data-draft-id`, and the anchor, side, quote and reply became
  fields a relocated draft carries to its new place. A record written before this change is migrated on first load,
  so a reviewer mid-review keeps what they typed.

- `code-review`: a row that survives anchors to its new number, so the page marks the number its bar names instead of
  renaming the line under the pointer — the old column stays the old file's numbering, and its title spells both out. A
  ref now names the side it anchors: `path:17`, or `path:5 (old)` for a deleted line, in the bar, the send dialog, a
  thread label, the notice and `code_review comments`, which read one body (`PATH_REF_JS`) rather than a copy.

- `board`: the size gates a spot-check runs are judged by the tree it runs in. They are this repository's shape — two
  suites under `test/`, run with `bun` — so a sign in a repository that keeps neither file now skips them instead of
  refusing every card: `bun test` answers a filter that matches nothing with exit 1, which read as "red". The skip is
  recorded on the sign (`sizeGates: { skipped }`) and printed by the run clause on all three surfaces, so a green sign
  says whether the gates held or were not there; a repository that keeps them is signed exactly as before, and a red gate
  still refuses. Read from the files, never from the command's exit — the gate's own repository must keep its veto.

- `team`: `/team join` asks the bus for `wake`. The command reached the bus through the bare join, which arms `on` when no
  `wake` is asked for and keeps an armed record's mode otherwise, so the door a person types could neither arm `wake` nor
  upgrade an `on` — while `assign`, `ask`, `offer` and a claim already asked through `joinTeam`, and the pages already said
  a team join does. A record the bus held disarmed is still re-armed by this door, as before; only the mode it lands on moved
  from `on` to `wake`.

- `board`: a landing's merge subject and its scope are both derived from the card rather than from the door that lands
  it. `landScope` read only `extensions/<name>/` from the card's paths and fell back to `board`, so a card whose work
  lives in `lib/` landed under the landing tool's own name — #868 shipped as `merge(board)` over a `session-bus:` title,
  and a bare `extensions/<name>` path named nothing at all. The scope is now the one extension the paths name, else the
  title's own prefix (`session-bus:`, `docs(board):`), else the first path's area (`lib`, `docs`, `test`), with `board`
  only for a card that names neither. A title that opens `type(scope):` has that prefix stripped as a bare `scope:`
  already was, so the subject names the surface once instead of twice — the fix is the pattern rather than a parameter,
  since a caller who could pass a subject could write one nobody reviewed. The shas already landed are history and are
  not rewritten.

- `team`: `/team join` can no longer answer "on the team, listening" over a watch it never checked. With the roster unreadable
  the door kept its standing and returned before the re-ask, so a session armed without wake stayed unreachable; under the name
  being asked for it now spends the join, asking for wake, or repeats a disarmed join as disarmed. A standing under another name,
  and a host that reports no session id, are still kept — the first is the one a guess could rename. The roster answer also
  settles whose record it is, by machine, pid and start token, so another machine's pid and a reused one are never read as this
  process's own.

- `session-bus`: the watch a session asked for now lives in its record, and a restart restores it. `watching: { armed, wake }`
  was written on every join and never read back, so a fresh runtime armed from its own silence and a session set to `wake`
  came back as `on` with nothing said — silent, because the seat's round and the team line read `armed` only. The record carries
  one mode (`off`, `on`, `wake`) that a start adopts beside the mail cursor; `off` stays off, an older `{ armed, wake }` record
  still reads, and the pair is derived on every write for the readers outside the bus.

- `board`: the seat's `bash` judge reads git's options by position, so a subcommand's own `-c` is no longer refused as the
  global one: `git grep -c TODO`, `git diff -c` and `git log -c` run while `git -c alias.x=!sh x`, `git --bare`,
  `git --git-dir=…` and `git grep -O<pager>` stay refused — the last three by the global-slot check and grep's own case,
  and a write shaped like `git branch -c a b` by that subcommand's flag allowlist. A `cd`, `-C`, `--git-dir` or
  `--work-tree` refusal now names the forms that read the same tree without retargeting the repository —
  `git show <sha>:<path>`, `git log <branch>`, `git diff <a> <b> -- <path>`, `git ls-tree <sha>` — as a mode-neutral hint
  the seat prints between the reason and its hatch, so plan mode's sentences are unchanged.

- `plan`: a refused entry now reads as a refusal at both doors that enter the mode. A branch holding the board's seat —
  with `board` not loaded to refuse the call before it arrives — used to get "You are now in plan mode" from the `plan`
  tool's `enter` and "Plan mode enabled" from `/plan <task>` over a mode that never came on, the task sent with writing
  still allowed. `runtime.enable` now answers with the gate's own sentence instead of a bare boolean, so neither caller
  derives a second copy of it: the tool returns that sentence as a `RefusedPlanDetails` refusal, and the command stops
  before `sendUserMessage`.

- `board`: the seat's two card doors answer from the branch's `lead` mode rather than from the session's label. A
  session serving the page under its own name used to be a peer at both: it could not take a live peer's card back or
  open `execute` through its own approval, and the refusal named the lead at the lead — while a seated session could
  claim a card, taking the session's one wip slot and, on `execute`, the card's path claims for work the seat
  structurally cannot do, since it refuses `edit`. `who()` now answers the seat from the branch's `lead` mode, and one
  predicate gates both halves from the state machine rather than the tool: a claim, or the `execute` it would open, is
  refused naming `/board stop`, while taking a live peer's card back and opening `execute` through the seat's own
  approval are allowed. A sign still reads the person and the lead's name, because a signature is the human judgement
  and the seat narrows the tool set rather than granting one.

- `board`: the lead's seat now ends when the page does, and the off-switch holds. `/board stop` ends it for the next
  call whatever the branch still records, an `attached` `/board` leaves the seat, a `/tree` or `/resume` reconciles the
  tool set and the chip instead of leaving a hidden `write` behind, and a resumed lead branch arms nothing until a page
  is served in that session.

- `board`: the sentence that names a card's holder prints the name the bus shows for that session id, falling back to the
  label the card's record kept and then to the id. A session renamed since it claimed a card left the record holding a
  name nobody answers to: a lead refused a `done` read "held by" a name the session had stopped using, for a holder that
  was alive, because the door compared the id the whole time. The record is not rewritten — the card keeps the label its
  claim captured, and a reader gets the live one.

- `code-review`: a comment can name a span, which is what the guide's **Comment on a range** promised and the page could not
  write. A selection's second gutter and the rows it covers become the comment's `endLine` and `quote`: the composer head,
  the send dialog, the notice and `code_review comments` all name `path:17-19`, the thread shows the rows it quotes, and a
  reloaded span draft still reads the span. The store refuses a span that ends where it starts and a reply that carries one;
  the route refuses an end the diff does not draw; and a rectangle across a removed and an added row opens no composer and
  says why, because the two ends name different anchors.

- `code-review`: a comment can answer another. **reply** keeps it under the comment it answers, one level deep — the
  store refuses a reply to a reply, and a reply row offers **delete** alone rather than a verb whose only outcome is
  that refusal — a row's threads read oldest first with each reply under its parent, a reply whose comment was deleted
  stands on its own, and both buttons name the line and the comment they act on instead of reading "reply"/"delete"
  four times. Pressing reply over an open composer answers with that text instead of ignoring the press, and the
  relationship rides the draft record, so a reload restores a reply as a reply.

- `code-review`: a send, a delete and a file marked reviewed land even when the diff moved under the page — only a
  comment names a line, so only a comment carries the snapshot it was written on, and only a comment on a line the
  comparison actually draws is stored. A comment a moved diff leaves without a row is listed above the diff with a
  delete, so the draft no longer keeps `code_review close` refusing, and a refused write repaints the controls it
  rolled back rather than leaving a reviewed box ticked against the server's state.

- `board`: the turn-start sweep pools a card only for an owner the card names by **id**, and keeps the spot-check it
  finds. A label is how a seat is handed over, so a card naming only a name could be pooled by a dead record under a
  live session's name — and the sweep that did it withdrew the lead's sign, a silent loss needing nobody to act. A
  label-only card waits for a person now, and the sweep says which record it declined to read.

- `check`: the format gate stops at `.pi`. `biome.json` now carries `!.pi/**` in `files.includes`, so
  `biome format .` no longer descends into `.pi/worktrees/`, where each managed checkout's own
  `biome.json` made biome refuse the tree with "Found a nested root configuration" — `bun run check`
  was red in the main checkout while every worktree stayed green. The negation lives in the
  formatter's config rather than back in the root `.gitignore`, so #823's one-owner rule stands, and
  it names the root's `.pi` rather than any `.pi` segment: a worktree's own root *is*
  `.pi/worktrees/<name>`, so the wider form would exclude the whole checkout and check nothing.

- `worktree`: **enter** no longer offers to add the managed directory to `.gitignore` when git declines
  to answer whether it is already ignored. A shell carrying `GIT_LITERAL_PATHSPECS` made `check-ignore`
  refuse the question before it read any rule, and that refusal was read as "not ignored" — so the offer
  fired every session and each accept appended the same line again. Only a definite "not ignored" offers
  now, and the question is asked with literal pathspecs off.

- `code-review`: the **wrap** button reports what the diff is doing at every width. Below 900px the
  page wrapped by its own rule while the button still flipped unattributed — pressing it twice
  turned wrapping "off" over text that stayed wrapped. The narrow rule now unwraps only under
  `[data-wrap="false"]`, and the button seeds its pressed state from the same breakpoint, so the
  switch is the one owner of the fact.

- `tools`: each cap a call must meet is stated in the schema, or in the field it constrains. `question` refuses a tab
  header past 12 characters — UTF-16 units, so an emoji costs two — where it used to be shortened silently, and the
  same schema names the rule that two headers in one batch, or two options in one question, cannot share a name;
  `send_wechat` refuses a call naming none of `text`, `image` and `file` — or more than one — before the bridge is
  touched, through `minProperties`/`maxProperties`, with the runtime refusal kept for a caller that bypasses the
  schema; each verb's required fields are stated in the field they constrain rather than only in the paragraph above
  it, and `session`'s `action` says which reader keeps the mail (`inbox` consumes, `read` keeps). `board`'s `root`
  names the tree a spot-check runs in — a card's worktree or a checkout at its commit, not a store path — so a call
  stops being shaped by a parenthesis, and three always-on surfaces hold a measured ceiling: `plan` at 5,575 characters
  (lower than yesterday, its description no longer repeating its own `plan_path`), with the bound a tool may cost on
  every request one table rather than one constant's copy.

- `board`: a `done` whose spot-check commit was committed before the card entered `execute` is now
  refused for that — the order — with both ways out named (move the card to `execute` before landing,
  or relocate a landing that already happened), where it used to fall through to the merge complaint a
  squashing repository never makes. An instruction does not fix an order.

- `code-review`: a comment's thread renders in the page's UI face, so prose reads as prose instead of
  as the code face it inherited from the `<code>` it sits in. The line a thread quotes and the path in
  the send dialog keep the code face — the mono stays on what is code.

- `code-review`: the review page counts its drafts — "1 draft", "2 drafts" — in the header chip, the tab
  title, and the footer, where every count but one read "2 draft" and the served chip disagreed with the
  page that repainted it a frame later.

## [0.30.0] - 2026-11-23

### Added

- `board`: lead mode. Serving the page is the seat — bare `/board` takes it, `/board exit` gives it back — and while
  it is held `write`, `edit`, `worktree`, `job`, `watch` and any shell that is not read-only git are refused by a
  sentence naming the hatch, `subagent` is pinned read-only, and `plan` keeps its `write` and `steps` verbs while
  `enter` refuses. Every turn carries one `[LEAD MODE]` line — what is yours to sign, what nobody has taken, who is
  listening — and the bar draws `⏵ lead`. The mode is one value shared with plan mode (`lib/mode-state.ts`), so the
  two cannot both be on; the page keeps serving as the lead's name, so landing is an exit, land, and `/board` again.

- `code-review`: a branch, the index, or the working tree served as a review page at `/review/`, with a
  `code_review` tool (`open`, `status`, `comments`, `close`) and a `/review` command. A comment anchors to
  a path, a side and a line; the page mints its review id on the first write and posts the snapshot it
  rendered with every write, so a tree that moved refuses the write instead of landing a note on a line
  nobody read. **Send feedback** marks the drafts sent and the session reads one `[CODE REVIEW]` notice at
  its next turn — nothing is written to the tree and nothing wakes a turn. The page is loopback-only with
  a 128-bit token, one page per session, and it reads the `code-review` section of `bytefly.json` (`base`,
  `diffContext`, `maxDiffLines`, `maxFiles`); `serve`'s prefix table names it. It is the page `/files/diff`
  redirects to, and the one that draws a diff in this release.

- `code-review`: a review can be read one file at a time — `?file=<path>` on the page's address, which is
  what the changes tag on a `file-browse` page opens — and the page compares five things rather than four.
  The new `head` scope (shown as *uncommitted*) is the tree against `HEAD`, the index and the working tree
  together with untracked files, so the three modes `file-browse` publishes map onto the review's scopes
  one to one. A focused page draws that one file with **view file** and **download** pairing it with the
  browse page's own routes, `n`/`p` stepping its hunks beside the review's `[`/`]`, and a copied line
  reference in `path:12-30`. The snapshot behind both pages is the whole scope, so a focused page and the
  full one accept each other's writes and a comment on a hidden file is still counted and still sent.

- `plan`: the store keeps a bound instead of growing forever. A plan is removed when it is outside the
  newest `plan.keep` (100 per repository) **or** older than `plan.maxAgeDays` (180) — two triggers, either
  one alone, so a busy store loses its oldest and a small store still loses a stale plan. A plan any card
  on the board records is never removed, and a board that cannot be read removes nothing; a revision goes
  only with its plan, and `plan.enabled: false` leaves the prune as the only door.
  `/plan prune [--dry-run]` sweeps every store the machine holds — which is what reclaims the 38k plans
  left by repositories that are no longer here — and its report names what a sweep can never remove: the
  files that are not plans, by kind with count and bytes, and a store the pass could not read, with its
  reason.

- `team`: `/team list` prints who is here as a listing rather than a paragraph — one row per session under
  `live (n)`, `quiet (n)`, `not on the bus (n)` and `gone (n)`, each with the card it holds, and nothing
  elided, where `/team`'s notify folds the same fact into one line and caps the round. Both build it from
  one grouping (`whoIsHere`), so the paragraph and the listing cannot disagree; an empty group is drawn as
  `- none`, a session on the bus that is not armed carries `· not listening` on its own row, and a
  repository with no `session-bus` directory says so in a sentence instead of printing an empty team.

- `session-bus`, `board`: a store a sync client replicates can hold two machines' sessions, so a record and
  a claim name the machine that wrote them: a record from elsewhere is judged by its heartbeat alone and
  reads `quiet` rather than `gone` once that ages, and its claim lapses when *that machine's* row in
  `session-bus/hosts/<host>.json` stops beating rather than on a local pid. Each machine's identity is
  `presence/host.json` — 16 hex characters made once, with the hostname it was made under, so a rename does
  not move it and two machines sharing a name cannot collide. The Team tab draws a row per machine with
  how long ago it was last here, and the machine's name on a session that is not on this one; mail still
  reaches only sessions on this machine.

- `plan`: the review keeps the comment a reader is writing, and the owner can settle a reviewer's. A draft
  survives a reload and every repaint, `Escape` closes the edit before the composer and the review, and
  Resolve, Edit, Delete and the view switch refuse while a draft is open instead of dropping its text;
  Save, Post and Back to Pi ask first while the tab holds comments the file does not, naming the
  consequence, and the `?` sheet's keyboard-shortcuts row can turn the single keys off for this browser.
  Resolve appears on a teammate's card and flips only that note's `resolved` flag — matched by author,
  anchor and text — so her words stay as written, while Edit and Delete remain the writer's, and a settled
  comment keeps its body, dimmed, where the card used to keep a quote the plan never stores.

### Changed

- `bytefly`: the `/bytefly` control center opens on **Project** scope in a trusted project — the layer the
  session runs and the file the repository keeps — so `Space` writes `<cwd>/.pi/` and the screen shows the
  merged view without a mode to set first; an untrusted project still opens on Global, the only scope it
  can write. Settings lists all seventeen rows in both scopes: the two app rows (Startup screen, Theme) are
  Pi's `settings.json`, so under Project they are drawn disabled with a `· Global` tag and `Space` answers
  `… is a Global setting.`, where before the scope hid them and a reader had to know the rows existed. The
  Settings hint names `s scope`, `x inherit` is offered only for a row that carries an override, the text
  listing names the scope it read, and a trusted repository with no `.pi/` still creates the file on the
  first write.

- `board`, `plan`, `session-bus`, `memory`, `worktree` and `job`: a repository's own state lives in one
  directory — `~/.pi/agent/repos/<repo-id>/`, keyed by the identity its remote gives it — so pointing a
  sync client at `~/.pi/agent/repos/` is enough for this machine and another one to read the same board,
  plans, mail, notes, job registry and worktree registry. A store an older build left at the flat spelling
  is taken across once, on the first read that misses it, and an older build keeps working for one
  release; a directory with no remote and no commit is filed as `local-<pathKey>`, which no other machine
  computes, and a session in a worktree shares its repository's store rather than keeping a
  per-checkout one. `job`'s registry and logs are `~/.pi/agent/repos/<repo-id>/jobs/`, beside the board,
  where the old `~/.pi/agent/jobs/<project>/` came across once on the first read, and `job.registryDir`
  still wins where a person sets it. A managed checkout stays where `worktree.dir` says, because
  relocating a live worktree is `git worktree move` and its own card. The
  follow-ons that reached the same directory are part of it: the board and the `plan` tool resolve the
  one plan store and the prune sweeps and protects that one, a session's footer reads its label from
  the new tree rather than the emptied flat one, and the board's store opens per root rather than per
  session — the key follows `PI_WORKTREE_ROOT` — so a close after `worktree exit remove:true` reads the
  checkout instead of throwing `spawn git ENOENT` for a directory that is gone.

- `board`: the store survives a folder a sync client replicates. A write is verified — the card is read
  back and compared byte for byte with what was written, a rival revision is replayed onto rather than
  overwritten, and one that keeps coming back is refused by number with both revisions named — so the
  board converges across two machines and is not linearizable. Ids come from `next-id.json` beside the
  cards, merged by `max`, so a stale copy cannot unspend one; the write lock lives in
  `~/.pi/agent/presence/<repo-key>/`, outside the store, and a `.lock-board` inside it is ignored; a
  client's `0042 (conflicted copy).json` is reported as a file this build cannot read, with the reason,
  instead of being parsed.

- **Breaking** `board`: the field that carries a note is `note` on every action, and `text` is gone —
  `note`, `approve` and `review` take `note: "…"`, and `add`'s first note is that same field rather than a
  second one with another name. It was one concept under two names, one of them the name of the action
  that appends it, so `{"action":"note","note":"…"}` was refused with "note does not act on note"; a
  caller still passing `text` is refused by the stray-field check rather than having it dropped in
  silence, and no alias is kept. The refusals name the parameter the rename left in place —
  `note is required.` and `note is 4,042 characters; the limit is 4,000 — trim 42.` — and the stored
  field is still `notes[].text`, while `memory` and `session-bus` publish `text` and rightly keep
  saying so.

- `board`: a note has room for what a note says again — `MAX_NOTE` is 4,000, and an `approve` or `review`
  account, which is recorded as a note, no longer arrives pre-trimmed to 1,200. The cap still bounds the
  card file and the rollup line a blocked card prints; 1,200 was the number a survey of 1,284 cards put
  under pressure, with 4,949 notes peaking at 1,198 and seven at 1,185 or above. `MAX_CONTRACT` stays 600:
  its four lines peaked at 583 and none was ever refused, and that first refusal is the signal to move it.

- `board`: the Needs you queue is one column of three bands — Your signature, Unclaimed and Stalled, a head
  with 0 included — and every ask is a title line with a 12px facts line under it carrying the pill, the
  kind, the row's own reason, the owner and the age. The six-column row spent 330 px of a 704 px row
  before the title had a pixel, so every desktop title was elided; the title reads whole now, the reason
  clamps to two lines with the whole sentence in the hover and in the description, the rank numbers the
  rows as drawn, and a row spans its band at every width, lifting the 1024 px measure #784 gave it. The
  pane loses its warn tone — the kit mutes a title inside a toned section, so colour is spent on the pill
  and a danger sentence instead — one head counts the asks and carries the filtered `0 of 6`, the fold
  reads `Show N more` / `Show fewer`, a phone keeps the id beside the title, an empty queue shows its
  three heads at 0, and the filter's `nothing matches` sentence survives Enter now that it is scoped to
  the root. Every row prints its own reason, which reverses #550's shared `2 say: …` sentence, and the
  Team page says what the page now draws.

- `tools`: every cap a tool enforces is in its parameter schema, and no tool publishes `anyOf`/`const`.
  `board`'s five union fields (`action`, `lane`, `blocker`, `priority`, `type`) and `team`'s `action`
  became `StringEnum`, the plain `{ type: "string", enum: [...] }` form `lib/tool-schema.ts` documents for
  a provider that supports neither keyword — which took the board surface from 6,999 to 6,378 characters
  against a ceiling that fell with it — and the caps only the runtime held are `maxLength` and `maxItems`
  read from the constants that own them — board `title`, `note`, `blockedBy`, `paths`, `dependsOn`; team
  `question` and `to`; session `text`; job `command`; watch `pattern`; memory `merged` — so Pi refuses an
  over-cap call before `execute` instead of after it. Every normalizer keeps its own check, so a codemode
  caller still gets the model-readable sentence;
  two caps stay in prose because one field cannot carry them (`memory.text` is a selector for `update` and
  `forget` as well as the note `add` writes, and `job.timeoutMs` is a floor for `start` and a ceiling for
  `wait`). `test/tool-caps.test.ts` walks the registered surface through the fake runtime: no
  `anyOf`/`const`, every carried bound equal to its constant, a description that does not restate one.

- `board`: a contract's `verify` line is the card's own check, not the repository's whole gate. `review`
  runs that line on the tree its owner already gated, so a line naming `bun run check` buys a second full
  run for a second reading of one sha; `docs/extensions/board.md` carries the rule now and points at the
  tutorial's single-test-file example rather than paraphrasing it a third time.

- `board-triage`: the triage reads a card's own fields before its prose — `priority` orders the rows
  inside a wave and `type: "refactor"` is what makes a card a refactor, where both were inferred from a
  title. A card already in flight (an owner in `plan` or `execute`, or one awaiting its review or its
  approval) is its own class, reported with the gate it waits on and proposed for no write, because the
  slot it holds is what the first wave fits behind. The read ban is the card store and the full check, and
  the tree read a duplicate's root cause owes is bounded per candidate to the two cards and the one
  symbol, error string or test they name. The limits are named where they live — `board.wip` in
  `bytefly.json` (`plan`, `execute`, `perOwner`, clamped 1..20, the project's file under `.pi/` over the
  global one) — and a board with every slot taken has a stop: the next move is a review or a landing,
  not a wave.

- `board`: a card records its plan by the name it holds in this repository's plan store
  (`2026-10-26-1008-the-query.md`) rather than the absolute path `plan write` returned, so a store two
  machines share resolves the same plan on either and a card contracted on one host executes on the other.
  A card written before this — an absolute path — still reads present and still executes, and the plan-gone
  badge resolves a name through the store rather than against the working directory. A build from before
  this reads a new card's name as a gone plan in the page until it reloads.

- `code-review`: the page's client is one closure assembled from three fragments — `view/client-comments.ts`,
  `view/client-place.ts` and `view/client-keys.ts` — rather than one 920-line module, and its interaction
  suite waits on the condition each case asserts instead of seven fixed sleeps, which is what reddened a
  gate under load. The place stays one fragment because the cursor, the file in view, the spy and the
  rail's filter share `cursor`, `currentFile` and the scroll the page made itself; the served script is the
  same script.

- `code-review`: the page's words name the facts it holds, and one refusal narrowed. The scope segment
  reads `last` like the URL, the command and the tool (its title says `HEAD~1...HEAD`); the draft and
  review-id chips stay hidden until there is something to say; the footer names the comparison and the
  commits the snapshot holds (`origin/main 3f9c21a → HEAD a5efbb9`), where it used to print a fingerprint
  a reader could not read — the fingerprint still keys every write. An untouched file says `no comment`
  instead of `not read yet`, and a repository with **no commits** renders `staged` and `worktree`, because
  an index and a working tree exist before a commit, while `base` and `last` keep refusing with the
  sentence that names the missing commit.

- **Breaking** `file-browse`: `/files/diff[/<rel>]` is a `308` onto the review page, and the two keys only
  its removed diff pages read are gone from its section. `mode=` becomes the review's `scope=` (`head`,
  `staged`, `worktree`), `<rel>` becomes `?file=`, an unknown mode still answers `400`, and a page with
  `gitDiff` off still answers `404`. A bookmark, the changes tag and a changed file's **changes** action
  all land on `/review/new?...`; `code-review`'s section already owns `diffContext` and `maxDiffLines`,
  with the same defaults, so a project that set them moves them there.

- **Breaking** `serve`: whether a page opens a tab is `serve.autoOpen`, and `file-browse.autoOpen` is gone.
  One switch governs `/browse` and `/board`, because the tab belongs to the session's page server rather
  than to one extension; move the key, or a project that set it to `false` starts getting tabs again.
  `/plan`'s browser step is not gated — the tab there is the step.

- `plan`: the review's rail reads state, filter, outline, then help. The facts lead — the step progress and
  the comment count share one geometry, a whole label and a value flush right — the view switch sits under
  a `Show in the plan` caption naming the document it redraws and takes its name from that caption, the
  finish sentence follows, and a `--border-strong` seam closes the head before the sections list. The list
  holds sections, not the plan's own title, which used to be drawn twice and left a title-only plan with a
  rail holding nothing else — a plan written in `# Part` sections keeps them — and eight 6px pips in
  `--dim` filled with the accent replace the progress's empty half. The rail's labels take pairings that
  clear 4.5: `--on-accent` on `--accent` pressed (5.19:1), `--text` on `--surface` hovered, `--text` in a
  section's count badge; Share and Back to Pi take the row's own 8px gap, which Chrome had landed beside
  a pair it folded into one anonymous flex item.

- `plan`: at a narrow width the review gives the document the screen. Below 1180 the fold owns the whole
  rail, so a shut band is one 44px row carrying Sections, the pressed view and both counts, and opening it
  gives one section per row, indented by level and 44px tall under a coarse pointer, scrolling inside the
  shell's existing 50vh band; the document starts at 200 of a 390×844 phone instead of 362. The counts are
  painted from the same `data.steps` and annotations the rail's own rows read, so it is a second format
  and never a second source, and a comment field is 16px, which stops iOS zooming on focus. At 640 and
  below Share and Back to Pi fold behind a **More** menu, leaving the row reading Approve & run, Save
  feedback, More. This reverses #729, which kept the switch outside the fold because a folded list took
  the filter with it: the row's chips carry the view and both counts, so the state stays visible while the
  switch costs a tap.

- `lib`: Pi 1.6.0's `Component.render()` returns `readonly string[]`, so the two declarations that still
  promised a mutable array say `readonly` too. `bodyLines` hands the inner component's own lines through
  rather than copying them — Pi may return an array it caches across frames, so a copy would cost a fresh
  array per frame for every tool block and defeat the identity comparison `RenderCache` relies on. The
  subagent render test names Pi's `Component` instead of re-declaring its `{ render(width): string[] }`,
  the duplicate that broke when the return widened; on the 1.6.0 peers `check:types` went from 19 errors
  to 0.

- `lib`: every served page, client bundle and `/api/*` reply is gzipped when the browser asks for it —
  `respond` settles the body once for all three mounts, so a file-browse directory page drops from 57,278
  bytes to 14,356 and the client bundle from 51,181 to 14,594. `Vary: Accept-Encoding` is written on the
  plain answer too, a `HEAD` names the body it would have sent, and `/raw` bytes and the event stream are
  untouched.

- `tui`: the transcript's densest blocks lose the rows that said nothing new, and the height they draw is
  measured rather than remembered. The worktree tool draws from its own details now, where bytefly's
  fallback printed the model's text — six rows for one worktree, eight for a listing — `plan exit` prints
  the step count and the path with the plan one expand away (13 rows to 3), `todo` stops redrawing a list
  the widget carries (5 to 2), a collapsed refusal draws its verdict instead of the route written for the
  model, and no block spends a row on a blank any more. `test/tool-render.test.ts` draws each fixture's
  call and its result at 80 columns and holds the total against `COLLAPSED_ROWS`: 39 entries, 100 rows,
  mean 2.6, a ratchet that may only fall.

- `tui`: the state-change arrow has one home. `→` was hand-typed in nine source files that build call
  subjects while `↑`, `↳` and `⊚` all came from the vocabulary; `ARROW` is exported from
  `lib/tui/glyphs.ts` and `SEPARATORS.arrow` is `${ARROW}` spaced for a join, so the literal has one
  owner, and the leading shape (`→ clear list`) keeps its own spacing, because it has no left-hand state
  to join. The refactor renders the same bytes; `lib/tui/glyphs.test.ts` holds U+2192's width and its
  East-Asian *ambiguous* class, and the vocabulary cases moved there out of `components.test.ts`, which was
  at the 400-line bar. One site stays hand-typed on purpose — the context report's
  `cut 40,000 → 2,000 summary` — because importing the vocabulary would add two static modules to that
  entry. `send_wechat`'s result line takes the capital its neighbours use (`Sent to WeChat owner`), and
  its two pictures that draw it are recaptured.

- `goal`, `todo`, `plan`, `memory`, `board`: one retention rule for injected context. `lib/notice.ts` owns
  `retainNewest` — its own pruner is the notice case — and the five `context` handlers reach it through
  the deferred import board already used, so no module is evaluated at registration that was not before
  and no message the host sees changes.

- `test`: the 400-line suite bar covers the package-level contracts under `test/`, not only the suites
  beside an extension. `test/suite-manifest.ts` declares `ROOT_SUITES` and `declaredRootSuites()` — the
  list `test/layout.test.ts` already compared the directory against, moved there so both readers share it
  — and the two halves ride the same four checks. Eight root contracts were already past the bar
  (`site-docs` 829, `release` 633, `shared-helpers` 628, `dependencies` 628, `theme` 560, `wait-budget`
  513, `tool-render` 503, `settings-coverage` 483); the one the widening would have named is split
  instead, so `tool-render.test.ts` keeps the render contract, `tool-rows.test.ts` takes `COLLAPSED_ROWS`,
  and `test/helpers/tool-block.ts` holds the frame harness both draw through.

- `check`: `bun run check` queues behind a lock, so two panes cannot gate at once. Three concurrent runs
  turned browser suites into 30-second timeouts that were not defects, and each one cost a second full run
  to show it was the machine; a second gate prints the holder and its time left before it waits, a lock a
  killed run left is reclaimed by the next, a wait that outlasts its cap refuses naming the file instead
  of hanging under a pid something else reused, and a run nested in the gate does not wait on itself.

- `ci`: `bun run check` is the landing gate and `bun run check:all` is the full sweep. A landing used to pay
  the whole 465-file suite — 116.7 s, plus format and typecheck — for a docs or leaf change, and paid it
  twice: once as the owner's gate and again when the lead's review ran the card's `verify` line. `check`
  runs format, types, `--changed=main` and the 33 files of `test/`, and widens to the full sweep by itself
  on `--all`, on a change to the runner (`package.json`, `tsconfig.json`, `bun.lock`, `bunfig.toml`,
  `test/helpers/preload.ts`), on a tree with no branch to narrow against, and on a `git` read that failed.
  The decision is `planFor` in `scripts/check.ts`, and `scripts/check.test.ts` fails if a plan drops
  format, types, the changed selection or the sweeps; CI's matrix, the `compat` job and `publish.yml` run
  `check:all`, so the full sweep is still proved on every OS.

- `dev`: `assets/cards/board-triage.html` is the set's eighth posting card, the one before
  `board-parallel.html`: a 1200×675 poster titled `Triage first, parallel after` whose three bands are the
  step that poster starts from — the lead reads the board once, sorts it into W0, W1 and W2 by the
  `board-triage` skill's rules, and runs wave 1 as the three rows crossing the same `approve` and `review`
  lines at once.

- `skills`: `triage-board` is renamed `board-triage`. The old name read as the verb and buried the surface
  it works on; `/skill:board-triage` is how it starts now, and the skill's instructions are unchanged.
  Nothing answers to `/skill:triage-board`, so a saved command has to be retyped.

### Removed

- **Breaking:** `file-browse`: the tree keeps its header — the branch, the change totals, and the marker on each row they
  name — and stops drawing a diff of its own. The two diff pages, the per-file git read behind them, and
  the client's hunk navigation (`n`/`p` are the review page's) leave with the route. A `gitDiff: false`
  page keeps the tags hidden, and one thing is new to state: the changes tag needs `code-review` serving,
  because its address is that page's.

### Fixed

- `lib`: a deferred module that is not in the tree now fails once at session start, naming the file that wrote the
  specifier and where it looked, instead of a tool call failing mid-turn with `Cannot find module` — `plan` and
  `worktree` check the deferrals their own files write when a session starts (a source read and a few stats, never
  an import, so registration pays nothing new). A specifier built from a variable is not checked, and a pane older
  than the move still needs `/reload`.

- `session-bus`: the status listing names what the next call acts on — `· gone` on a record whose process
  stopped, `· not listening` on one that reads its mail at its next turn — where both used to be drawn as
  an ordinary row while `send` refused the first with `no active session`. The refusal says
  `— its process is gone.` for a name only a stopped record holds, by id or by label, and a name no
  record holds keeps its sentence; `quiet` is deliberately unmarked, because it changes no outcome.

- `board`: a card moving into `execute` claims the paths nobody else holds and names the ones a peer has,
  where one held path used to void the whole batch — so a card ran in `execute` with every other file
  unprotected, and the only record was a "nothing claimed" line on that write. `edit` and the re-claim
  after a restart take what they can the same way; an edit whose added path is refused still releases
  nothing, because a half-applied edit would free a file the card names.

- `board`: an ask row's owner cell says how its owner is doing, in the words the Agents column prints —
  `billing-core, free` — as the cell's tooltip and its accessible name, while the dot stays a decoration
  that agrees with the word. It was the one fact on that row carried by colour alone (WCAG 1.4.1); the
  words are published once as `board.stateWord` and both columns read them, so one state cannot be said
  two ways.

- `board`: a landing is found by its subject when the branch was squashed, and a close no longer throws
  when the chain it was handed carries no commit subject. `resolveLanding` knew only a reviewed merge, so
  a repository that lands with `merge --squash` was refused once anything landed on top; the chain carries
  each commit's subject now, a commit whose subject ends with the card's id is its landing (the newest one
  at or below the review), and the marker may name several cards (`（#436、#440）`), the last being the
  one that landed. `LandingCommit.subject` is optional, and a tip whose marker names another card is that
  card's landing rather than this one's, which is the misattribution #439 fixed. A merge-landed close
  resolves exactly as it did; a squash landing keeps #442's refusal.

- `board`: a card row keeps its number and title on a narrow terminal. The row clipped its facts to the
  whole width and handed both cells to `splitRow`, whose anchor is the right one: at 44 columns the title
  was gone (`#2 Re…`), at 40 the number, and at a 38-column body the row was the facts alone. The number
  and title keep a 24-column floor and the facts move to their own line, so at 40 columns every row of
  `board-round` still names its card (24 lines become 32) and at 80 the row is the byte it was; session
  mail's fold is untouched, so the two folds are named for what they own.

- `browser`: a page that could not be opened now says why. `lib/browser.ts` launched the handler
  fire-and-forget, so a missing `xdg-open` arrived as an uncaught async `'error'` that could take the
  session with it, and a non-zero exit was dropped along with the launcher's own message.
  `openPageInBrowser` listens for both and reports once, reads `$BROWSER`, opens through `wslview` under
  WSL and `explorer` on Windows — so `/board team`'s `&view=team` is no longer split by `cmd` — and skips
  a turn answered from outside the terminal. `/browse` and `/board` print the URL either way, `/plan`'s
  browser step names a failed launch with the address to paste, and `file-open` shares that one detached
  launch, which took its registration graph from 5 modules to 3.

- `file-browse`: in a repository with no commit, the changes tag and a changed file's **changes** action
  open the comparison that holds what they counted — the **staged** index when something is added, the
  **worktree** when files are only written — instead of a page refusing the commit it compares. Those are
  the two comparisons `head` falls to before a commit exists, and the tag names the comparison its totals
  came from, so the first click after `git init` lands on the change.

- `file-browse`: a request under `/api/` that is refused answers JSON, whatever refused it — an unmatched
  path, a method that is not `GET`, a foreign `Host`. Only the catch after routing knew the namespace, so
  `/api/nope` was 59 KB of the page shell where `/api/tree` is JSON, and a client that asked for JSON
  parsed a page. One helper picks the shape for every refusal now, a 405 keeps `Allow` in both, and a page
  path still answers the error page, which is where a reader was going.

- `file-browse`: quick open says which folders it did not search. Its index skips `.git` and
  `node_modules` — indexing them would spend the 20,000-path cap on dependencies — so a file a reader
  could see in the tree answered `No matches` beside it. The empty state names them, a query that opens
  with one says it is not indexed and points at the tree, and a root with neither reads exactly as before.

- `lib/web`: a tag's tone is its word's colour again. The kit's `.bf-tag`, `.bf-live` and `.bf-reload`
  defaults set a colour at the same single-class specificity as the tone set and sat below it, so
  `bf-tone--warn` and `bf-tone--dim` both painted `--muted`; the set sits after the rules it must beat
  now, and `lib/web/tone.test.ts` reads the painted colours in both themes so a later rule cannot silently
  win again. The board's Needs you pills, the "N needs you" chip, the live state, code-review's pending
  count and the file-browse changes tag gain the colour their table names, and a dim tag is `--dim`,
  quieter than before, as the table intends.

- `web`: a label on the accent wash is the text colour, on every surface that paints one. `--accent-soft`
  is the accent at 6% in light and 8% in dark, so the accent's own ratio moved with the plane beneath —
  4.77 on the canvas, 4.48 on a surface and 4.27 on a raised panel, the last two under the 4.5 AA owes a
  13px label. Five rules painted the accent on it — `.bf-btn:hover`, `.bf-btn[aria-pressed="true"]`,
  `.bf-dialog__option[aria-selected="true"]`, the plan review's `.bf-block__count` and the board's
  `.board-agent__monogram` — and they take `--text` now, the pairing a current tree row has used all
  along, while the accent keeps the pressed button's border and the lead's monogram fill.
  `lib/web/palette.test.ts` composites the wash over all three planes in both themes and holds `--text` to
  4.5.

- `lib/web`: a page's subject keeps its leading `/`. The identity row's label sits in a right-to-left span
  so a long path keeps the folder it names, and an rtl paragraph moves a leading neutral character — the
  `/` an absolute path opens with — to the visual end, so a served root painted as
  `Users/…/my-pi-agent/` while the footer under it printed the path correctly. The label is isolated from
  the row's direction now, and a page that rewrites it writes into that isolate rather than over it.

- `tui`: a path or URL in a tool result stays one token. `plan write`'s saved path, `plan exit`'s plan row
  and `web_search`'s URL rows were strings handed to Pi's `Text`, which can only wrap: at 40 columns the
  saved path broke after `2026-10` and read as four lines, and a search result's URL split mid-word and
  lost its indent. They return a component now (`LinesAtWidth`, `lib/tui/tool.ts`), which builds its lines
  at the render width through the same middle clip the call line uses, memoized through `RenderCache` so a
  frame is one comparison; the fixed column counts in `web_search` go with them, since a width read at
  render time is the one the reader has.

- `memory`: a note is named, not written. `update`'s and `forget`'s `text`, and `merge`'s `first` and
  `second`, went through the write validator, so the 500-character cap applied to the string that has to
  equal a stored note exactly — and a note past the cap was refused by the one string that matched it,
  while `applyUpdate` would have honoured it and the picker already passed that text to `runtime.update`
  uncapped. `normalizeNoteSelector` owns the one-line rule both roles share and `normalizeEntryText` is
  that plus the cap; what is written (`add`, `to`, `merged`) keeps the cap, and matching stays exact.

- `team`: `assign` and `ask` refuse `to: "*"` in the argument layer. The wildcard is the bus's broadcast
  and `offer`'s alone — `ask` sends the `ask` kind and `assign` records one owner — so the refusal used to
  arrive from the transport, after `ask` had joined the team and after `assign` had written the owner,
  leaving a card owned by a label nothing answers to. The sentence names `offer`, the verb that does
  broadcast, and answers before the join, the write and the send.

- `todo`: a planning or goal-only turn no longer counts as work. The lag reminder judged every tool it did
  not list by `readOnlyHint: false`, a hint that claims writing *anything*, so entering plan mode or
  refining a plan three times forced a `[TODO SYNC]` continuation for work nobody had done. `todo`,
  `goal` and `plan` publish session state instead of changing the checkout, so they are one set checked
  before the hint; `session` joins it, and `board` splits instead of joining it, because `review` runs the
  card's verify command in the tree the card names while every other card verb writes
  `~/.pi/agent/board` — a new exhaustive `BOARD_ACTION_EFFECT` table says which. A `subagent` call is
  judged the same way, from its result's `readOnly`.

- `plan`: the review's current-section mark answers any movement of the pane, not only a stepped scroll.
  `observeSections` owned the mark through an `IntersectionObserver`, and an observer only ever marks what
  just intersected, so a jump to the end delivered no entry and End or a scrollbar dragged to the bottom
  left the mark on the section it started from. The owner is one scroll pass now — it reads the pane's
  box, takes the reading line at 40% of `clientHeight` and marks the last heading whose top is at or above
  it, which answers a step, a jump and a bare `scrollTop` write alike, and the pass is scheduled through
  `requestAnimationFrame`, so a drag costs a pass a frame rather than a pass an event. The rule is the
  pure `sectionAtLine`, and the vocabulary follows the mechanism: `observeSections` → `watchSections`,
  `SectionWatcher` → `SectionWatch`, `previousObserver` → `previousWatch`, the client's
  `sectionObserver` → `sectionWatch`, and the `IntersectionObserver` shim is gone. The plan page's scroll
  walk waits two paints per step rather than up to twelve animation frames, so 131 steps spend 262
  frames where they spent 1,407 to see 15 mark changes.

- `plan`: the browser review announces its own two moves. A section jump scrolled the pane and moved the
  outline's mark but left focus on the link, so a screen reader heard nothing arrive at the heading the
  reader asked for: the jumped block is a focus target now (`tabindex="-1"`, which is no tab stop) and
  takes focus with `preventScroll`, because a second scroll from focus would fight the pass rooted in the
  pane. Separately, the reason the **Changed** view is off lived in a `title` on its disabled button,
  which a keyboard reader never reached and a touch reader never saw: the sentence is the note line's
  second span, `#review-view` describes itself with that element only while the view is off, and both
  `title` writes are gone.

- `check`: a gate that may not signal the pane holding the lock waits for it instead of stealing it, and a
  browser that dies mid-file is reported as that, in milliseconds, instead of as the case's own 30-second
  budget. `alive()` read every refusal from `process.kill` as "gone", so a lock held by another user was
  reclaimed as dead — and so was a corrupt file naming pid 0; existence is the question and `EPERM` means
  the process is there, while a file that names no holder is only garbage once it is old enough to rule
  out a writer mid-take. The handle records its process's exit, so a suite's reload path throws a sentence
  naming the signal before it spends a case, and our own `close()` is not a death.

- `plan`: a comment control names its block. Each rail `+` is announced as *Comment on “…”*, the count
  carries its own name, a thread reads as a list, and the rail and card actions reach 24px; a write leaves
  focus on the card it changed, or on the block's `+` when the last comment goes.

### Security

- `board`, `session-bus`, `memory`, `wechat`, `job` and `plan`: every store this package creates is
  owner-only — `0700` with `0600` files — where `jobs/<key>/` and `plans/<key>/` were `0755` with `0644`
  files. A job's log can carry what a command printed, a token included, and a plan is the artifact a card
  is executed against. There is no migration: an older directory narrows on its next write. A config
  document's project `.pi` keeps the mode it has, because that directory is not a store. The names this
  package reserves are one table in `lib/storage.ts`, with the agent directory documented beside the
  project one and both held to it by `test/drift.test.ts` — which is also how the `.pi/agents` row stopped
  claiming `subagent` writes it.

## [0.29.0] - 2026-11-18

### Added

- `memory`: the tool can consolidate notes. `applyMerge` existed and the picker drove it, but the
  tool's actions stopped at `add`/`update`/`forget`/`list` — so a session that could see only part
  of a store could not fold the notes it could see, while the person could. `merge` takes `first`,
  `second` and `merged`; a pair with one name missing is refused naming both and carrying the notes
  unchanged, and naming one note twice is refused before the store is asked, because the transform
  answers "not there" for a note merged with itself and that message would be false.
- `team`: the page says where a durable lesson goes. A peer's mail is consumed when it is read and
  a card note is capped, so the project's `memory` store is the only channel that outlives the
  round — named beside the sentence about what is `board`'s.

- `memory`: a note says who wrote it and when. A note written from a session now lands as
  `- <text> <!-- by: <label> @ <iso> -->`, and every reader shows it as `[jack] <text>` — the
  injected block, the tool's `list`, the picker row and `/memory doctor`, which also counts a
  store by author so pruning can be "drop jack's notes" rather than "drop fifty unseen ones".
  The trailer is optional and outside the note's identity: `forget` and `update` still match the
  text a reader read, a hand-written note reads as unattributed, and a build from before this
  parses the file fine but shows the trailer as part of the note and matches only the whole line,
  so a note written here is maintained here. The label is the session's, resolved once at `session_start` from the bus
  roster and the session name — never a tool parameter, so the model cannot choose its own
  attribution — and a session nothing knows writes an unattributed note rather than inventing
  a name. An `update` or a `merge` refreshes it: whoever last wrote the note is the one asserting
  it now, so a merged pair carries the name of the session that combined it.

### Changed

- `board`: `lib/workflow/lead.ts` was 642 lines holding two jobs, so the sign rules moved to
  `lib/workflow/signs.ts` — who may write a sign, what it records, and which one still speaks:
  `Lead`, `normalizeLead`, `isLead`, `personActor`/`isPerson`, `signMark`/`signedAs`, `laneReview`/`signStale`/
  `currentReview` with the four bodies the page receives, and the announcement that closes it.
  `Lead` itself is declared in `contract.ts`, beside the words a sign says, which also removes the
  contract-to-lead type cycle that would have made `TELL_FIELDS` unindexable once the rules moved.
  `lead.ts` keeps the gate ladder and the refusals it builds, since `mayMove`, `reviewGate` and
  `reclaim` write their own sentences. No behaviour change: every function moved verbatim and no
  message was reworded, and the module leaves the named list — 642 lines to 414 — so
  `LONG_MODULE_TOTAL` falls from 3089 to 2447.

- Every refusal about a value being too long names the length it received and how much to trim,
  through the one sentence `lib/format.ts` already owned: nineteen sites across `memory`,
  `web-access` (url, body, query, header value), `job` (command, label, input), `watch` (pattern,
  path, command, label), `session-bus` (text), `goal` (objective), `bytefly`'s two settings
  refusals and `lib/todo-state.ts`, where `X is longer than N characters.`, `X must be at most N
  characters.`, `header "X" is too long.` and `Too long: N characters, the limit is M.` are now
  `X is 42 characters; the limit is 40 — trim 2.` A label the old sentence carried stays
  (`Todo 3: content`, `header "X"`, a teammate name, a settings row's own label), no cap or tool
  contract changed, and count refusals (`at most N headers`, `tooManyPaths`) keep their own
  sentence because they already name their limit.

- `memory`: the 500-character note cap has one home. The picker re-declared it as
  `MAX_NOTE_CHARS` beside the tool's `MAX_ENTRY_CHARS`, so the two agreed by hand; the picker
  imports the tool's constant now, and a case holds the screen's refusal sentence to that number
  so moving it moves both. The docs stop claiming two things the package does not do: the picker
  filters on `s`/Tab, not `/`, and the store is markdown you can read and edit rather than
  version — `.pi/` is gitignored, in the catalog and in the feature blurb, in both entry
  READMEs.

- `todo`: an `in_progress` item no longer has to carry an `activeForm`. The label was only ever
  drawn, and the row already fell back to its task text, so refusing the call spent the whole list
  — a rejected write is atomic — on a presentational field, and a pending row's label is never
  shown, so a list rebuilt from the transcript could not carry one forward. The label is asked for
  by the guideline rather than enforced: the rail, the widget, `/todos` and the tool result all
  fall back to the content, and `plan`'s merge no longer synthesises one to satisfy the tool.

- `board`: `/board approve`, `/board review` and `/board archive` are the lead's — a peer session can
  no longer sign or sweep, and a lead holding a card releases it before signing, which the command used
  to sign around. The gate reads the label of the session that typed the line, so the session serving
  the page passes it; a board naming no `team.lead` keeps the person's sign as its only door. The
  `board` tool's `archive` action is unchanged — it takes no actor, so any session still folds a
  finished card away — and `status`, `stop` and `team` stay open to every session.

- `board`, `team`: a call line names the card its result names — `card: "#0001"` reads `#1` in the
  transcript, where it read `##0001`, and a name that is no card draws no ref at all.

- `session-bus`: `about` takes what a sender has. The reference was held to `key`'s alphabet, which
  excludes the board's own `#673` — `normalizeCardId` reads that spelling back and `cardRef` prints
  it — so `session send about "#673"` was refused while the bare `673` passed, and the retry
  rendered as the same call: `about` is now the sender's own spelling, kept to one line of at most
  64 characters and drawn as `about: <value>` beside `re: <id>` in `messageMeta`, in the numbered
  line `session read` and `inbox` print, and on the call line, so the two attempts differ. A label
  or a reference holding the row's separator is neutralized where it is drawn, so neither — and a
  label is the value a session chooses most freely — reads as a field it is not.

- `session-bus`: a refused reference says which value it refused — `replyTo "two words" may hold
  letters, digits, ".", "_", "-" and ":"` — and a length refusal says how long the value was and
  how much to trim (`about is 65 characters; the limit is 64 — trim 1.`). The tool's schema now
  publishes the `key`/`replyTo` alphabet and both caps, so Pi refuses a bad reference before the
  call runs (`- key: expected to match ^[A-Za-z0-9._:-]+$`) instead of a session discovering it by
  failing.

- `board`: a contract line may run to 600 characters (was 400) and a note to 1200 (was 1000), so a
  promise of seven clauses and the evidence answering it fit. A contract line is also a read-time
  bound: an older build of this package, still at the same `v: 2`, skips a card whose `goal`,
  `acceptance`, `scopeOut` or `verify` passed 400 and reports it as a file it cannot read, so a board
  shared with a session on an older build is read once every session has moved. A note is held to its
  cap on write only — a longer one still reads on an older build — and the `text` a sign records
  shares the note's 1200.

- `docs`: the drift guard counts a path a document cites once, however often it cites it. It tallied
  spans, so `AGENTS.md` citing one file twenty-three times cleared the floor while losing every other
  citation; the floor is now the 20 distinct paths the doc cites, and a `CONTRIBUTING.md` word ceiling
  of 2357 sits beside `AGENTS.md`'s 981. Both ceilings hold the document's height today, so a growth
  trims the prose and a trim lowers the number in the same commit, and neither comment can go stale
  while the gate keeps headroom.

### Fixed

- `board`: the Team tab says when a message file exists that it cannot read. A claim that a row's
  count is "mail its owner can open" is right, but it left a file this build cannot parse invisible:
  `session status` names it for the reader's own inbox, and the page drew nothing — no chip, no
  line, no trace of a file that sits there until its TTL. The ledger's `unreadable` names now reach
  the wire, so a teammate's row carries `2 unreadable files` with the transcript's own sentence on
  its title, and the Waiting pane prints that sentence under its rows. No count moved: `mail`, the
  queue's rows and `untold` are the same numbers, which is the half #605 got right.

- `board`: the card dialog's title keeps its half of the head. The meta beside it is nowrap text
  with no floor of its own, so the font that drew it decided the title's width — the macOS family
  left the title most of the row, and the Linux and Windows families took it below half while the
  same box was 648px on every OS. The title has a floor of half the row now and the meta wraps
  beneath it, so the title is never the thing that gives.
- `session-bus`: a refused claim batch says nothing was claimed. A claim is all-or-nothing, so a
  conflict means no path moved — but the board's three doors opened with the clash (`2 paths
  already held by billing-core`) and left the outcome to be inferred, which a reader took as partial
  success, and the bus's own confirmation printed the holders with no line at all. One
  `nothingClaimed` clause now leads with `nothing claimed — …` for the claim, re-claim and edit
  doors (an edit's adds `or released`, replacing the standalone `— nothing released`), and
  `formatClaim` prints `Nothing claimed.` before the paths.

- `memory`: the picker reports what it did, not what it tried. `merge`, `update` and `forget`
  discarded the store's answer, so a merge whose pair had gone printed `Merged 2 project notes.`
  after a write that never happened — `applyMerge`, `applyUpdate` and `applyForget` all answer
  `false` for exactly that case. The sentence is one function on the store's `changed` now, and a
  refusal leaves the focus where it was rather than moving it to a note that does not exist: a
  merge or update that changed nothing keeps the cursor on the note it named, and a forget that
  matched nothing leaves it on the note still on screen.

- `memory`: an `add` appends one line instead of rewriting the store, so two sessions adding a
  note at the same instant both land. A rewrite publishes by writing a temp and renaming it over
  the store, so two readers of the same store published one of the two notes and the other was
  gone without a failure anywhere; an `O_APPEND` write publishes only what it wrote. The read
  that decides is still made — the duplicate, the cap on the bytes that would land, the header an
  empty store needs — so a race there is a duplicate note rather than a lost one, and the
  in-process queue is still taken against this session's own `forget`. What this does not close:
  `update`, `forget`, `merge` and `clear` still rewrite, and one racing an add can lose the other
  line — that window needs a cross-process lock the store does not have.

- `memory`: a store cannot be written past its ceiling, and one that is over it can be repaired.
  `MAX_MEMORY_BYTES` was doing two jobs at once — the write policy (a note store is small) and the
  read guard (do not load an absurd file) — so a paste through `/memory edit` could leave a store
  every path then refused: `edit` threw while reading it, and `clear`, `forget` and `update` threw
  in the transform's read, leaving a shell as the only repair. They are separate numbers now: a
  write may not grow a store past 256 KiB, and a write that shrinks one always lands, so pruning
  is the way back; a file is read up to 4 MiB, an out-of-memory guard Pi cannot reach itself. The
  refusal names the file and both sizes, and `/memory doctor` names a store past the write ceiling
  with the number, since the next decision is what to prune.

- `memory`: a note store is written through the one atomic write instead of a local copy of
  it. `writeAtomic` published through `${path}.tmp`, and `withFileMutationQueue` is the host's
  in-process queue, so two sessions on one checkout — the normal case since the store was
  anchored at the checkout — shared that name: one writer truncated the other's temp, the first
  rename published the other writer's content under its own decision, and the second answered
  `ENOENT` out of a call that had written nothing. `lib/json.ts` grows the primitive it already
  owned — `tempPathFor` and `writeTextAtomic`, with `writeJsonFile` as its JSON face — so text
  and JSON publish through one body, and a store write now leaves nothing beside it. `lib/session-files.ts`
  was spelling the same name and adopts it, which is what that guard demands once an owner exists;
  `plan-files.ts`'s variant is a different shape and stays for a card of its own. What this does not
  fix: two adds in the same instant can still read one store and each write its own, losing one,
  until the store has a cross-process lock. That is its own design and its own card.

- `memory`: the project store is the checkout's, not the worktree's. It resolved its root with
  `git rev-parse --show-toplevel`, which inside `.pi/worktrees/x` answers the worktree — so an
  isolated session started with no notes, wrote them into a `.pi/` that `exit_worktree
  remove:true` deletes, and the doc's "every worktree reads the same file" was the one thing
  that did not hold. It asks `settingsRootFor` now, the question `plan`, `board`, `team` and
  `bytefly` already ask: the checkout a repository states its settings in, from a subdirectory
  or a linked worktree alike. `/memory doctor` names the file each row read, which is what
  would have shown a session staring at an empty store, and the report moved to its own suite so
  that row and its cases have room. A worktree holding a `.pi/memory.md` from an older build
  keeps it on disk and it stops being read: copy one across if it holds notes.

- `memory`: recall keeps the newest notes. `injectionPlan` filled the `[MEMORY]` block in file
  order while `applyAdd` appends, so the byte cap dropped the notes learned most recently — 51
  of this repository's 75 — and the tail telling the model to "use the memory tool" led to
  `list`, which stops at 12 a scope for the model because `expanded` defaulted to false. The
  block is packed newest first now, so an overflow drops the oldest, and the tail names both the
  call and the store's size; the model's `list` text carries every note while the transcript
  keeps its 12-note collapsed row, and an `update` writes the corrected note at the end of the
  store, since position is what decides what survives. The trade is in the doc's Limits: a
  project's founding rules are its oldest notes, so they are the first the cap drops.

- `board`: a card the landing chain cannot name a merge for can be closed by instruction. The `done`
  refusal told a squashed branch to "close it by instruction with `override`", while `override` was
  refused unless the card was already `done` — so the only card that needed the door could not reach
  it. `move` to `done` now takes `override`: the lead's or the person's one line saying why, accepted
  for a reviewed commit the branch holds and no merge carried, and refused where the commit is not on
  the branch at all, because a reason cannot stand in for code. The close records no landing and says
  `closed by instruction: …` in the card's notes, and both refusals now name only doors that open.

- `board`: warn text clears WCAG AA on the raised plane in the light theme. `--warn` was mapped
  straight from the theme's yellow, which a terminal wears on a dark canvas; a page puts 13px warn
  text on `--raised` — the card face's priority word, a warn reason line, the dialog's approval —
  where it reached 4.34:1. The token is a step toward the text per appearance now: 0.1 for light
  (`#8e6004`, 4.89:1) and none for dark, whose yellow already reaches 6.03:1, so the terminal's own
  colour is untouched and the step is pinned to its inputs and its ratio. The light tab icon follows
  the same derived value; the dark one keeps the theme's amber. The board, Team and card-dialog
  screenshots are recaptured, and two stale height attributes with them.

- `board`: the card dialog's fields read the way the transcript's lines do. A paths row copies as
  `a, b, c` instead of running the hints together, and the plan row names the plan — its file name,
  with the whole path one hover away — because the row elided from the front and the name is the part
  that identifies it. A section heading is semibold in the text colour rather than a weight step above
  the labels it ranks, both record rows lead with the age, and the notes are an unordered list: they
  are drawn newest first, which an ordered one claimed as a chronology. The dialog's picture is
  recaptured with it.

- `board`: the card dialog's title takes the head's row. A spacer between the title and the card's
  type, owner and lane grew before the title could, so a long title wrapped in the column that was
  left — 271px of a 686px row, six lines for a CJK title, and the panel's height paid for it. The
  close now sits in the panel's corner rather than last in the line, so the meta can wrap beneath the
  title when the title needs the width, and a short title keeps its one-line head.

- `board`: a finished card's dialog names the merge the close recorded, in a `landed` row of its own
  and in the transcript's spelling (the first seven characters), and the spot-check's run above it is
  drawn whole. The `reviewed` row had been one nowrap line with no tooltip of its own, so a run taken
  in a long tree path cut off everything after it — including the `· landed …` clause the row carried,
  which is the one fact a `done` move exists to record.

- `plan`: the browser review's view switch counts what it hid under the control it pressed, and the
  count no longer outlives its view — it went to the header's status line and nothing cleared it, so
  returning to All read `Showing 62 of 79 blocks` above all 79 of them. A view that matched no
  prose (a plan unchanged since the last review, a plan with no comment) keeps the document whole
  and now says which nothing it found — nothing changed, or only headings did — instead of looking
  like a filter that selected everything; the pressed segment is filled rather than coloured text,
  and a section that shrank shows its removed count where it used to keep it in a tooltip.

- `plan`: a run of steps or risks in the review page is one block per item again, each drawing its
  own item, so the page no longer leaves an empty block under every item — a nine-step list put a
  band of blank rows between the list and the heading after it, and the comment control, badge,
  change mark and scroll anchor for steps 2–n sat on those rows instead of on the step. The kit's
  gap between two lists is shut for a run's items and kept at the item that ends it, and a numbered
  item carries its own number (`3.` and `1)`) because a split list restarts at 1. A run is now one
  single-item list per block to a screen reader, which is the price of the rail landing on its step.

- `plan`: a `steps` tick matches each entry's `expected` against the step's own line with its
  inline markdown, case, and spacing ignored, so the plan's text works as written — and the todo
  item seeded from that step is ticked instead of reported unmatched. A refused step names the
  plan file and the text it now reads, instead of quoting a stripped copy as the file's own.

- `plan`: a multi-step `steps` call names the steps it moves — `plan steps 1, 3, 5` — where it
  counted them as `plan steps 6 steps`; a single update still reads `plan steps 3`, and a call
  whose arguments are still arriving names the steps it has rather than a gap.

## [0.28.0] - 2026-11-16

### Added

- `board`: a card is found by its number — the page's filter box and `list`'s `query` answer `12`
  and `#12`, read the way a reference is (`#` and leading zeros aside) and matched exactly, so `1`
  does not name #12 among a hundred others, while a title, holder, kind, path, plan, or note holding
  those digits still matches.

- `skills`: add `triage-board`, a read-only pass that turns a board's open cards into a
  prioritized wave plan — duplicates folded by root cause, cards grouped by area, a refactor
  before the bugs it moves, decisions named, and the first wave with its evidence. It writes
  nothing; the chosen actions are applied with `board`.

- `session-bus`: a message can say what it answers and what it is about. `session send replyTo "<id>"`
  and `about "<card>"` write two opaque references on the envelope — a row prints the first as `re: <id>`
  — and `key`, `replyTo` and `about` all ride the one send a caller makes. The `session` tool pays for the
  two parameters by tightening its own prose, so its surface stays under its ceiling.

- `board`: a write that leaves a whole, unsigned contract tells `team.lead` in its inbox, so the first
  gate is a message rather than a board the lead has to poll. The card records nothing for a retry: the
  round is the durable truth and this is the wake-up, so a failed send is a line on the result and the
  next contract write asks again. A repeated write, a card already signed, and a board that names no
  lead send nothing, and the addressee is resolved the way a sign's is — the lead's live record, with
  "quiet" or "not listening" said when its watch will not report the message.

- `session-bus`: `session read` shows up to `limit` messages and keeps them, so a burst a notice only
  previews can be read whole without consuming it. `session send key "12-signed"` names a message: a
  resend of the same body folds into the copy still waiting instead of adding a second file, while a
  resend after the recipient consumed it is a message again.

### Changed

- `worktree`: the base branch is the remote's default; a repository with no `origin/HEAD` no longer falls
  back to a local `main`: `prune` keeps every worktree naming `(no default branch)`, `status` stops counting
  ahead/behind, and `exit` records the branch you are on.

- `session-bus`: a listening session starts every turn with one line while its inbox holds mail,
  after the preview that announced it, and the board/team join asks for `wake` — so a handoff, an
  ask, or a sign starts a turn in an idle teammate instead of waiting for a human prompt. The line
  counts files, so `read` leaves it and `inbox` clears it; `listen: false` remains the opt-out.

- `board`: the Team tab's bus facts reach an open tab in about a second instead of up to five. The page's
  one ticker now asks a cheap stamp — the bus directory's, `sessions/`'s, `inbox/`'s and each inbox's mtimes —
  and builds a frame only when it moved, so a message landing or a turn starting is news at the next tick
  while a board nobody is writing still costs a stat set rather than a walk of every record and inbox. A
  clock-decided fact (a peer going quiet) keeps its five-second sweep, and a build that threw leaves the old
  stamp so the next tick asks again rather than waiting for the sweep.

- `plan`: the outline above the review is a bounded band that scrolls itself below 1180px, not a stack that pushed
  the review down and left the review pane without a definite height. The review had restated two of the shell's
  collapse rules with different values (`max-height:none`, and no pinned grid rows); it now takes the shell's own
  collapse at its width, `collapsedShell(1180, …)`, so a page rule written there accepts the collapse as its
  condition and the two cannot drift again. The header keeps its single row: the shell's narrow-header answer is a
  second body, `narrowShell`, and a page taking the collapse early does not take that with it.

- `board`: a card written by a session loaded before `stateAt` existed no longer has its sign staled by a note. Where
  the newest write is a note, the fallback reads the last moment the record proves was not one — so a landing note
  filed by an older session stops refusing the close, and a current session's next write stores the stamp for good.
  The record cannot tell a note from a state write that carried one, so the fallback takes the last write at its word;
  the landing gate still proves the work, and the page now says to restart a session when board code lands.

- `board`: the lead can close a signed card whose holder's session ended. A review is the signature, so a move to
  `done` only records where a signed card went — and the lead may make it when the bus says the holder is gone, or
  holds no record of it, where before only the vanished holder could and the card had no door at all. The lead still
  signs only what it does not hold, and a live or quiet holder keeps its own close.

- `board`: a resumed session's first turn names the card the sweep just re-seated. The sweep runs before the held
  cards are read, so a card handed back to the session arrives as a card with its lane and next step instead of a
  note about a write it never saw — and that turn is the only one a session gets.

- `board`: editing an `execute` card's `paths` moves its bus claims with them. The added paths are claimed before
  the removed ones are released — one order, so a conflict on an add releases nothing — which stops a removed hint
  from blocking a peer on a file the card no longer names. `release`'s action doc says an `execute` card re-claims
  its hints, so editing the card is how a file is handed over.

- `board`: a reviewed merge is its own landing only while it is the branch's tip. Once something lands on top of it,
  `done` refuses with the older-tree sentence and the door is a re-sign — so a spot-check taken in the checkout, with
  another landing before the close, has to name the card's commit again (its worktree, or a checkout at that sha).

- `board`: a spot-check signs a tree, and `done` proves that tree landed. A note no longer outgrows a sign — only a
  write that changes the card does — so a landing note can be filed before the close; a merge committed before the
  card's work is refused as an older tree instead of being recorded as the landing; a branch merged and re-merged
  closes without a second sign; and a close whose ancestry cannot be read is refused rather than guessed. The
  no-`verify` refusal names the route a card's lane takes to record the line, which for `execute` is back to `plan`.

- `lib/web`: the app head has one author. `appHead` composes the identity row, the facts zone, the
  rule and the control row, and the three parts it composes are private now — `brandLockup`,
  `pageSubject` and `toolbarChrome` are no longer exported, so a page importing one of them stops
  compiling and passes its product, subject and controls to `appHead` instead. The served pages'
  markup is unchanged but for the rule a one-row head no longer writes.

- `session-bus`: a heartbeat ends expired mail in its own inbox and in the inboxes no record holds,
  instead of sweeping every peer's inbox on every tick; a stopped session's inbox is swept once its
  record ages out, and each file in it still ends at its own TTL.

- `session-bus`, `board`: the teammates' mail counts, the Team tab's queue and `session status` come from
  one read of the bus, so a chip, a row and the queue cannot count one inbox differently. A file the build
  cannot parse is now named and not counted — the number is the mail its reader can open — every such file
  is named rather than the first page of them, a queue row names the inbox's own session instead of a
  label the file carries, and a broadcast that reaches one more mailbox repaints the tab instead of
  leaving a stale row behind.

- `board`, `team`, `session-bus`: one notice table composes every workflow message, and every transition
  writes the card before it sends. `assign` records the owner first, so the handoff reports a state that
  already holds; a reclaim tells the session whose card it took; and a sign whose message never landed
  shows in the round — `board list --round`, `/team` and the Team tab — as `untold`, so the signer
  repeating the sign is the retry rather than a fact nobody can see. The bus's `notListening`/`quiet`
  wording, `SIGN_WORDS`'s notice half and the board's own two senders are gone with it.

- `board`: one session holds one card in flight by default (`board.wip.perOwner`, 1), counting `plan`,
  `execute` and `blocked`; a `claim` or an assignment past it names the card the session already
  holds. **Breaking**: a session that already holds a card is refused its next claim or assignment
  until it releases one — set `board.wip.perOwner` higher to keep the old behaviour. In the same
  change, a worktree session reads — and, joining the team, writes — its repository's `board` and
  `team` settings at the checkout rather than in the worktree: a `/team join` there lands in the
  checkout's file, `/bytefly settings` shows and writes that file, and the footer's team chip reads
  the same root, because `.pi/` is gitignored. The Settings screen also shows the `board.wip.*` rows
  a file states, where it answered the defaults before.

- `board`: a spot-check the card was written after reads as out of date everywhere, not only at the
  `done` gate. `currentReview` now asks `signStale`, so such a card joins `unreviewed` in the lead's
  queue and its reason line says "spot-checked by X, then written — review again" instead of
  "spot-checked by X"; the gate's whole spot-check rule moved into `lead.ts` as `spotCheckRefusal`,
  so the sentence a holder is refused with and the line a reader sees cannot drift. The reason body's
  new helpers are spliced beside it into the page's bundle, because the page has no import graph.

- `test`: one test run per machine again. The preload takes a machine-wide lock before any case runs,
  so a second `bun test` — or `bun run check` — prints who holds it and waits up to ten minutes
  instead of starving the first one's spawns, which is the 2026-11-09 failure that a settled copy of
  a git call and a shell spent 55 s and 27.5 s proving. `PI_NO_LOCK=1` skips it, and a `--parallel`
  run inherits `PI_LOCKED` so its workers never wait on their own parent. The record is left behind
  on purpose: bun's test process runs no `exit` handler, so the next run replaces a dead holder by
  pid, silently, and a record older than the heartbeat is stale however alive its pid looks.

- `check`: the gate is the three commands it runs, and the test side is Bun's. `bun run check` is
  now `check:format && check:types && bun test`; a slice is a directory (`bun test extensions/board/`,
  `bun test test/`), a change is `bun test --changed=main`, and the gated git suites are
  `PI_SLOW_TESTS=1 bun test`. `scripts/check.ts`, `junit.ts`, `check-lock.ts` and `test-selection.ts`
  are deleted with their suites, and with them `--ext`, `--lib`, `--root`, `--slow`, `--serial`,
  `--static`, `--watch`, `--dry-run`, `--no-lock` and the JUnit report. What stays ours is the case
  budget on the command (`bunfig.toml` has no key for it, and it is the only form that reaches a
  hook), the one list of paths whose change is a change to the runner — `package.json`,
  `tsconfig.json`, `bun.lock`, `test/suite-manifest.ts`, `test/helpers/preload.ts` — and the
  package-level contracts, which read the tree and so are added to a narrow run by hand.
  `test/scripts-surface.test.ts` still refuses a value that is a bare alias of another script, and
  allows the one `&&` chain whose segments each name a file or a command.

- `check`: the typecheck is incremental, so the gate spends its seconds on tests rather than on the
  compiler. `tsconfig.json` carries `incremental` with its build info at
  `.pi/cache/tsconfig.tsbuildinfo`: 12.7 s the first time and 3.2 s after that, which is what keeps
  `bun run check` at ~73 s warm. CI checks out fresh on every job, so it still proves the cold result
  and the cache can only ever speed a local second run; `rm -f .pi/cache/tsconfig.tsbuildinfo` is the
  escape, and `test/wait-budget.test.ts` holds the command's `--timeout` to `CASE_BUDGET_MS`.

- `session-bus`: a message's `sender · kind`, the paths it carries, and how long ago it was have one
  owner in the bus's `format.ts`, so the transcript rows, the notice and the board's screen print the
  same words and keep only their own frames. Three ages change with it, all coarser now that they
  come from `formatAge`: the screen reads `5m ago` rather than `5m00s ago`, the unaccounted listing
  reads `3h ago` rather than `3h`, and a heartbeat inside 45 seconds reads `just now` rather than
  `now`.

- `docs`: `test/drift.test.ts` gains a case that fails when a file the doc cites has been renamed,
  naming the line. `bench:render` moves from the Commands fence into Code quality, where the sentence
  about what it measures already is; three restatements of the guides it links paid for the words, so
  the doc's ceiling falls to 1276.

- `team`: `/team join` says `listening` where it said `listening for handoffs` — the word `/board`
  already used for the same watch, from one phrase in `lib/board/round-text.ts`. The three
  action-shaped tools also stopped carrying their own action normalizer and their own actor settle:
  `memberOf` in `lib/json.ts` and `attempt` in `lib/errors.ts` are `lib/`'s now, and both refusals go
  through `toolError`. Their command-word parse stays per command, because a third `lib/` module does
  not fit the registration budget.

- `lib`: `plural` and `clipText` are `lib/format.ts`'s now, so the bus's own `count` (three copies,
  none of them visible to the duplicate check) and team's `withinLimit` are gone, and every importer
  takes the one helper. A clipped body is at most the limit it was given, the ellipsis counted inside
  it: a bus preview loses a character it was never allowed to have, and an ask or handoff is still
  exactly `MAX_MESSAGE_TEXT`.

- `session-bus`: the `session` tool's parameters say what a reader cannot get elsewhere instead of
  restating the enum — `status` reads without joining, `*` needs `kind: "event"`, and a resend folds
  only under the same `key`, whose bounds are now stated. The description and three `join`/`send`
  parameters were trimmed to pay for it, and the surface has a ceiling in the prompt budget where it
  had none.

- `session-bus`: `N unread` is the mail a session has **not been told about**, on `session status`
  and on the Team tab, which now count from the same record. A notice marks its burst told and
  deletes nothing, so the number falls to zero while `session inbox` still returns the bodies. A
  notice previews five messages, so mail behind that line is told about unseen — `session read` is
  what shows it — and a file this build cannot parse counts until its TTL, named by `session status`
  rather than only counted.

- `board`: the Team tab's two mail numbers name the unit each counts. A card's chip hovers `2 unread
  files in its inbox` — the number `session status` prints — and the `WAITING` caption hovers the
  rule behind its own: one row per send, however many inboxes it reached, so the cards are not a sum
  of the queue. Neither count moved.

- `board`: the workflow guideline names both gates — `approve` before `execute`, `review` before
  `done` — so a checklist no longer stops at the first one, and the person's signature covers
  either. Its `approve` action doc drops the `team.lead` parenthetical, because `team` states the
  lead's duty once.

- `team`: each verb is described once. The `action` parameter repeated every sentence of the
  description, and the copy is what drifted, so it now names the fields each verb reads; a guideline
  states the lead's duty, and the surface has a ceiling in the prompt budget where it had none.

- `team`: `claim` and `reclaim` are gone. Each was one of `board`'s store operations offered a second
  time, with its own sentence in the description and its own result line, and adding nothing: same
  write, same join, same lane crossing. The round keeps the three verbs that reach another session —
  `assign`, `offer`, `ask` — and its description says a card's own state is `board`'s. `/team`'s
  stalled line names the door it means, `board reclaim 1, 2 — api-core is not running`, and its
  description and the lead guideline now splice the round's one line from `lib/board/round-text.ts`.
  A session calling `team claim` gets an unknown action; every card verb takes one door.

- `board`: `reclaim`'s action doc names the lead's authority it had dropped — the lead takes a card
  from anyone, a peer only from a stopped owner — which `team`'s copy had been stating alone. The two
  gate clauses `approve` and `review` still carried, already stated by the workflow guideline, paid
  for it, so the tool's prompt surface is smaller than before and its ceiling falls with it.

- `session-bus`: a status read and every tool call now cost the files they touch rather than the whole
  mail store. `unaccountedMail` names an inbox's owner by the directory the bus filed it in instead of
  reading every message to re-derive it, and the inbox sweep behind the message TTL moved from every
  action to the 10-second heartbeat. Measured on 8 sessions with 1,000 messages: a status read 70 ms →
  0.1 ms, an action's prune 28 ms → 0.4 ms, so the board's one-second poll no longer re-reads the bus.
  One case narrows: mail sitting in a live session's inbox is that session's, so a file whose `to` names
  a pruned record inside a held inbox is no longer reported as unaccounted. Mail past its TTL can now
  outlive it by up to one heartbeat.

- `team`: a handoff, offer, or ask addresses a peer by the rule a sign already used — one live
  record per name, from `lib/session-roster.ts`. Where two live sessions share a label the card
  keeps the label `unresolved` instead of recording whichever record the bus listed first, so a
  message is never credited to the session that did not get it. A named session id still means that
  session, stopped or not, and the send is what refuses it.

- `board`, `team`: quiet and not-listening are one rule with one sentence, so a sign's clause and
  the round's lines describe a peer the same way, and a team result's peer labels are sanitized
  where its other peer-supplied text already was.

- `docs`: `AGENTS.md` gives each rule one owner — its gate, a pointer into `CONTRIBUTING.md`, or the
  trap with no other home — and drops what restated the contributor guide: branch flow, checks, commit
  format, conventions, page template, tool fields and release are now one sentence and an anchor each,
  1276 words down to 1003, with `test/drift.test.ts`'s word ceiling and its cited-path floor lowered to
  match. A skill's checklist names its page at `docs/skills/<name>.md`, which the old one omitted
  while `test/skill-docs.test.ts` required it, and the stale `CONTRIBUTING.md#compatibility` pointer
  becomes the `compat` job's workflow file.

- `docs`: `CONTRIBUTING.md` keeps only the lists it owns — `## Conventions` no longer restates the
  invariants `AGENTS.md` holds and instead keeps the one kit list it does own, `## Setup` folds into
  `## Checks`, and the release section's six-chore step, its narration of `publish.yml`'s internals
  and the `ENEEDAUTH` forensics compress to their steps and traps: 2818 words down to 2319, with
  every anchor `AGENTS.md` links and every command unchanged.

- `lib/web`: a tag has one owner in both shapes. `chip` gained a page's class and code-authored attributes, so
  browse's hand-written git tag is one call, and `chipNode` joins the client runtime beside `el`, so the board's
  bundle stops rebuilding `bf-tag` itself: the modifier it built is the kit's, and `board.chip` is gone. Nothing
  looks different — the class order is pinned by two browse suites, and the tone the board used to pass without a
  rule (`bf-tone--outline`, which no sheet answered) is now the tag's own muted default.

### Removed

- **Breaking:** `check`: `bun run check` runs one test file at a time, and `--serial` is gone with it — the flag
  picked between two shapes and only one of them exists now, so every gate, every CI job and
  `publish.yml` run the same command. That includes the line `AGENTS.md` gained and the CI step that
  made it true, so a reader who learned `--serial` this week is the one this bullet is for. Measured
  on an 8-core laptop over 8014 cases in 411 files: the test phase goes 75.4 s → 80.4-84.1 s and the
  gate's wall time is unchanged within noise (125.3 s → 93-126 s), while the CPU the run burns falls
  from 182 s to 109 s, because four workers were competing with the format and typecheck phases for
  the same cores. `workersFor`, the worker count in the summary line, and `PARALLEL_HAZARD_HINT` go
  with the flag: a starved wait reports `CONTENTION_HINT`, which names the test instead of naming a
  second run shape to try.

### Fixed

- `session-bus`: a limit of zero reads nothing, in `read` and in the page, instead of falling back to the
  default and returning mail the caller asked not to see.

- `board`: the Team tab's poll sees a session join on Windows. The stamp it compares was three directory
  mtimes and each inbox's own clock, and Windows updates a directory's mtime lazily — two windows-latest
  runs printed the "sessions/" part identical either side of a join, so the tab kept the frame it had until
  something else moved. A directory's stamp part is now its mtime **and its entry names**, which is what a
  join, a leave, a message landing and a message being consumed all move. A record rewritten in place still
  moves neither: that stays the five-second sweep's.

- `bytefly`: the footer's name chip comes only from the label a join settled for this session. Pi's own
  session name is no longer a candidate, so a session that merely happens to be named as a teammate draws
  no chip until it joins: the bar names who the team took on, never a word that session shares with one.

- `board`: a card put back through the pool after its branch merged can name that merge as its landing. The
  proof's window was the card's *current* lane entry, so a reclaim/release/claim cycle re-entering `execute`
  pushed the merge before it and `done` answered that the run was taken on an older tree — a sentence no
  re-sign could satisfy, since every new sign is later still. The window now starts at the card's first
  `execute` entry (`workStartedAt`, in `lib/workflow/lanes.ts`), while `laneSince` keeps answering how long
  the card has been where it is, so the page's lane age and the round's queue are unchanged.

- `board`: a close whose landing cannot be resolved says which git read failed, in which repository, and
  in git's own words, instead of "the branch it landed on was not read". The chain has a strict door now
  (`firstParentChainOrThrow`) that throws with git's stderr, and `landedChain` throws a sentence naming the
  command for each of its three reads — the log, `merge-base --is-ancestor`, and the diff between the
  review and the merge — where it used to return nothing at all. A read that succeeds and comes back empty
  keeps the old refusal, because a repository with nothing to land is not a failed read.

- `board`, `team`: a join asks for the wake a bus record cannot promise. A record written before the
  watch field existed — every session's, because the boot write lands before any join sets it — was read
  as the user's `listen: false`, so the first `board claim` or `team assign` asked for nothing and the
  session listened without being woken: it needed a human turn, the delivery a team join exists to stop
  needing. A record that says nothing is now "no answer yet" and the door asks, while `armed: false`
  still keeps the opt-out and a disarmed standing is still repeated disarmed.

- `board`: the Team tab's Needs you bands take the width of the queue they sit in. A band was capped at
  40rem while the grid's track floor was 32rem, so a queue between the two left the asks short of the pane
  — 328px at a 1680 window — with the swimlanes under them running the column's whole width. The cap is
  gone and the floor is 26rem, so a wide pane carries two bands per line and every band fills its track,
  while a pane wide enough for only one band gives that band all of it. A new `queue-bands` suite reads
  both sides off the page and fails on the old rules.

- `job`: a `wait` whose `timeoutMs` the schema advertises now returns instead of being refused. One
  field carries `start`'s 24 h kill timeout and `wait`'s block, so the validator held a tighter bound
  than the surface it published: a schema-legal `timeoutMs: 900000` was answered "must be between 0
  and 600000". The block is capped at ten minutes in `waiters.ts`, which owns it, and a capped result
  names the block it asked for and the one it used, in the result text and the transcript line.

- `plan`, `file-browse`: a header with no control row closes with one hairline instead of two. The
  head's two rows have one author now — `appHead` writes the identity row and adds the rule and the
  control row only for a page that has controls — so the rule can no longer double the head's own
  border on a page whose only row is the identity row: the plan view page and browse.

- `team`: a handoff whose owner write lost the race names both outcomes it can meet — leave a rival's
  card alone, or claim a card the write left nobody's — instead of only the rival's. The second branch
  is the one a peer followed into a refused `contract`: the marker is the owner, the message is sent
  before it is written, and the card it read said "already assigned to you".

- `board`: a waiting row resolves its recipient by session id, so an inbox that outlived its record
  no longer wears the liveness of whoever later took that name. `WaitingMail.to` carries a
  `WaitingRecipient` (`id` and `label`) folded by id, and the Team tab hands the whole recipient to
  `presenceOf`, so a reused label reads `absent` — the row still prints the name the sender used.

- `session-bus`, `plan`: the listener half of the `pi.events` handshake has one owner in
  `lib/bus-request.ts`. Four listeners and plan's two now call `answerOn` instead of repeating the
  same guard, and one thing changes for a caller: a listener that throws before it answers used to
  leave the asker waiting out the ten-second bound for an answer nobody was still producing, and now
  arrives as that caller's own failure sentence.

- `board`: a field a sign or a contract cannot keep is refused before anything is spent on it. A
  review's note is asked before the command its contract names runs, so a note over `MAX_NOTE` no
  longer pays a gate run and records nothing; a contract's four lines are asked before its plan is
  proved. The note still answers after the lane, the holder and the signer, which is the sentence
  worth reading first.

- `board`: a length refusal names the length it received as well as the cap — `text is 1002
  characters; the limit is 1000 — trim 2.` — from one body shared by all seven (`title`, `a path`,
  `text`, `path`, `blockedBy`, and the contract's lines and its override). The model reads these
  refusals, so the retry is one trim rather than an iteration at a sentence that only named the cap.

- `session-bus`: two sessions that claim overlapping paths at the same moment — `src` and `src/api` —
  no longer both keep them. Each batch re-reads once it has published and settles: the claim written
  first keeps, the smaller session id decides a tie inside one tick, and the loser gives its whole
  batch back and is told who holds the path. The pre-check cannot decide this, because overlapping
  paths are two different files and only an identical name is exclusive by create.

- `session-bus`: a record that could not be published is no longer lost. The write renamed its temp
  over the target and, on a refusal, deleted the target before trying again — so a second refusal
  left no record, no reason and a stray temp. It now retries without touching what is there, removes
  its temp and reports the first refusal, which is the rule `lib/json.ts`'s `writeJsonFile` already
  states for the same write; both name their temp `<path>.<pid>.<random>.tmp`, so two writes in one
  process cannot share one.

- `board`: a review's `root` names the tree the check runs in, so a sign can name the card's own commit instead
  of the root checkout's head; the landing chain is read from the default branch, and a plain older commit is
  refused with the tree to review rather than recorded as a landing. The order is stated in both places: the
  lead merges and pushes, then the holder's `done` records the merge.

- `board`: the write lock removes only a file it proved. A takeover's stat and its removal are two
  instants, so two sessions recovering one abandoned lock could both remove and both create — the
  second removal took the first taker's fresh lock — and both writers then held the board; a slow
  release had the same shape against a takeover. Both removals now move the file aside and ask
  again about the copy that was really there (the age rule, the token), putting a fresh rival's
  lock back, and `lib/board/proven-remove.ts` is that window, shared with the page note's clear.

- `board`: an owner that carries a session id is resolved by that id alone, so a label a later
  session takes cannot answer for its card. A card whose owner the bus has pruned now reads
  `absent` to `reclaim` and is re-seated by the turn-start sweep when this session wears its name,
  instead of reading as a live peer and never moving. A card written before ids, or one whose
  handoff the bus could not name, keeps the label fallback.

- `session-bus`: a claim blocked by a peer that holds several of the paths is named once per
  requested path rather than once per file it holds, so a claim on a directory no longer prints
  the same sentence twice.

- `session-bus`: the board's one-second poll counts the mail no session holds instead of reading and
  parsing every orphan message to draw none of it, and its sessions summary shows that number beside
  the unread count. `session status` still names them, and `/sessions drop` still clears one by id.

- `bytefly`: `price.budget` holds the session's spend **and** the child runs it delegated, so a
  session that handed its work to subagents can no longer pass the ceiling silently: the notice
  names the share (`$5.310 of $5, $5.000 of it child runs`) and the bar draws that one total, with
  `↳` beside it as the share a reader subtracts. The warning also re-arms — a `/tree` that drops
  the spend below the ceiling lets the next crossing warn again, where it stayed silent for the
  rest of the session.

## [0.27.0] - 2026-11-14

### Added

- `session-bus`: mail whose recipient's record the bus no longer holds is named rather than counted.
  `session status` lists each message — id, sender, kind, age, first line — under `Unaccounted (N)`,
  and `/sessions drop <id>` clears one, with a bare `/sessions drop` printing the list and dropping
  nothing. The drop is a command and not a `session` action on purpose: a message is evidence, so the
  person clears it and no session's model can. The store refuses any id a record's inbox still holds
  and names the holder, so a mistaken id cannot destroy mail its session can still read.

- `board`: a session the bus has not recorded is named by the first `team.teammates` name nobody
  holds — not the `lead`'s — instead of always the id-derived `team-agent-<id>`, so the cards it
  writes and the join its claim makes share the word the project already chose; a list that can
  give none still falls back to the id. The draw has one owner now: a bare `/team join` reads
  `who`'s answer instead of repeating the rule.

- `team`: a bare `/team join` takes the first name the project's `team.teammates` lists that no
  session holds and that is not the `lead`'s, instead of the drawn `team-agent-<id>`. It writes
  nothing — the name is already the team's — and leaves Pi's own session name alone, and the drawn
  name stays the fallback when the list can give none.

- `team`: a typed `/team join <name>` puts that name on `board.teammates` in the project's
  `.pi/bytefly.json`, so the footer's chip names the session the join just renamed. The chip is
  drawn only for a name the team holds, so the one door meant to name the bar used to leave it
  empty and say nothing; the team is read where the write lands, so a second join keeps the first
  name. The join's line now says what the bar will draw: the write, a name the team already held,
  a custom label the chip cannot draw, or a file it could not update.

- `session-bus`: the record carries the turn. `agent_start` stamps `turnAt` and `agent_settled`
  drops it, each written at once rather than on the next heartbeat, so a peer can say a session
  is working instead of reading a fresh heartbeat as idle. A stamp is believed only beside a
  fresh heartbeat: a process that died mid-turn left it behind.

- `board`: a review records a verified result, and `done` refuses without a fresh one. A contract
  may name a fourth, optional line — `verify`, the command its acceptance is checked by — and a
  spot-check of a card that names one is that command's run: the `review` action and
  `/board review` execute it through one seam, a red or timed-out run refuses the sign, and the
  sign keeps `{ cmd, exit, at, root, branch, checkout, sha }` — the tree the run was taken in, its
  branch, and `checkout` when that tree is the repository's checkout rather than a worktree, which
  is where the work lands and not where most of it is made. The `done` move then refuses a sign
  with no result, or one older than the sign's last write, naming the command and both doors that
  would record it. The run is measured from the stamp *and* the announcement #398 writes after it,
  so the ordinary path still closes. The transcript, the person's `/board review` line, and the card
  dialog draw the command and the run from the same fields in one sentence, so the two doors that
  sign cannot word a run apart.

- `board`: `archive` takes an age bound, so a board full of finished work can be swept without losing
  what just shipped. `/board archive --older-than 30d` — or `archive` with `olderThan: "30d"` — moves only
  the cards that finished at least that long ago, measured from the transition into `done`, with the last
  write standing in for a file whose log was elided; the line it prints names how many the bound kept
  back, so a bounded sweep cannot read as "that was all of it". A spec it cannot read is refused before
  anything is swept, which matters most for `/board archive 30d` with the flag missing, whose shape is a
  card id. A sweep with no bound still takes every finished card, so no existing call changes meaning.

- `docs`: a project's `.pi` directory has a table saying who writes each path — `settings.json`,
  `bytefly.json`, `memory.md`, `worktrees/`, `agents/`, and `cache/` — with a fourth column saying
  which one is disposable, so the single generated path is told apart from the five that are not.
  It also states the rule: an extension adds a concept directory, created on first use, and
  `bytefly.json` and `memory.md` stay the only root-level files this package adds.

### Changed

- `session-bus`: the wait between an ask and its answer is named where the model reads it — the
  `session` tool's guideline and step 6 of `docs/multi-session.md` now give the reason a `wake` is
  the answer: a message waits in an inbox until its session runs, so the turn can end, while a
  `sleep` holds the very turn that would report the mail. Delivery is unchanged; what changed is
  that the only inferable procedure is no longer a poll.

- `board`: a page frame carries each card once. The rollup names its cards by id instead of
  repeating them, and the browser expands those names against the lanes it already has, so a
  274-card frame is 1.36 MB where it was 5.39 and `JSON.stringify` falls from 4.2 ms to 1.1 (parse
  from 5.2 to 1.2) on every push. `sig` is untouched, so a quiet frame still pushes nothing, and
  every fragment reads the same card objects it read before — the queue and the roster are drawn
  from the expanded view, which a browser case holds by drawing a row for a card the frame named
  only by id.

- `board`: a listing, a write, and a page frame read the pile on a bound — one round trip per card
  file, sixteen in flight — instead of one file at a time, and a card's dependents are indexed in
  the same pass that indexes the cards rather than scanned for each one. On a 270-card board a scan
  drops from 14 ms to 4.3, `board list` from 13.7 to 4.0, a write from 12.7 to 4.5, and a page frame
  from 16.7 to 5.1; a snapshot's dependents pass stops being the board squared (22.8 ms to 0.9 at
  1000 cards, 80.8 to 1.9 at 2000). The pile reader moves into `board/read.ts`, where a file's gate
  already lived, and the page's card order, its refusals, and every listing read exactly as before.

- `lib`: the four stream states' words and tones are one table (`paintLiveState`) spliced into
  every served page, so the board appends only the frame's age and the review its comment count.
  The board's `reconnecting…` chip is the warning tone the other two wear, not the danger they
  keep for a dead stream, and browse's retry and connecting words gain the ellipsis the other
  two already had.

- lib: the kit owns three controls a page used to draw for itself — `bf-btn--sm` for an
  action inside a line of text, `bf-field--button` for the prompt line a quick-open wears, and
  the review's quiet identity control moving onto `bf-btn--ghost`.

- `lib`: one scan of a Markdown document's blocks, in `lib/web/markdown-blocks.ts`. The review's
  comment anchors and browse's README rendering were classified by two scanners with their own
  heading, fence, table, list and quote rules; the kit now owns the scan (and the cell splitter and
  the column indent beside it), the plan's block model adapts it, and every stored plan was checked
  to scan to the same boundaries — so no saved review baseline reads as changed. The browse file view walks the same scan
  now and keeps its strictness at its own emitter — a delimiter row that does not match its
  header is a paragraph, a quote crosses one blank line — with its raw-HTML allowlist, URL
  policy and highlighter untouched. The two inline
  grammars stay separate by design: browse's decodes entities, reference links and sanitized raw
  HTML, and the review's is escape-only.

- `plan`: a run of list items draws one list again. `#552` rendered each item as its own `<ul>`,
  because the block model gives one block per item and the page drew a list per block: `.bf-md`'s
  `ul` margin then put a blank line between every two steps. The page groups a run now, so the
  steps of a plan read as the kit's list — one `<ul>`, or an `<ol>` where the markers are numbered.

- `board`: a pane head in the Team tab gives its rows the step a deck head gives. Recent, Waiting and
  Needs you sat 4px above their rows while the heads over them — Agents, Active work, Activity — gave
  8px, and the rows themselves are 8px apart, so a head read as the thing its first row was closest to.
  A pane's caption now owns the margin the pane's own gap adds up with, which states one step at both
  kinds of head, and the Needs you band heads pin at that same step rather than two pixels under it.

- `plan`: the browser review reads as the same page as `/board` and `/files`. Its action bar is the
  header's second row, closed by the same hairline, instead of a strip hanging under the head; its
  plan body is the kit's Markdown (one heading scale, one fence, ruled tables, the drawn task box)
  rather than a second, GitHub-shaped vocabulary; a comment is the kit's record; the outline's
  current row keeps the text colour the kit's tree uses; and the state chip says `live`. The
  sentence a screen reader hears moved to its own quiet node, so the header is painted and never
  announced. The reading-progress rules no markup drew are gone.

- `board`: the Team tab's Needs you queue folds each band at five rows instead of drawing every ask.
  Sixty unclaimed cards were a 3,000px wall with the three swimlanes under it three screens down; a
  band now draws five rows and one `+N more` control that says how many it left out, and its head pins
  under the pane's. A sentence every row in a band shares — `nobody holds it` for a pool nobody has
  taken — is printed once in that head, so the rows under it keep their kind, title, id and age on one
  line and a folded queue fits a screen. A row with no line of its own is described by the head that
  said it, and opening a band renumbers nothing above it.

- `board`: the lead opens the lane it just approved. A lead that holds no card may move it from `plan` to
  `execute`, because approving is what opened that lane and the holder may be gone — the requirement list
  runs unchanged, so an unapproved card, a missing plan and a full `execute` refuse the lead as they refuse
  anyone, and `note`, `edit`, `done` and every other lane change stay the holder's. The refusal a lead still
  hears names the door that is open rather than claiming the card is untouchable, which is how a gate
  teaches a session to work around it. The page also states the two round trips no code enforces: settle a
  card's title, paths and contract before asking for its sign, and merge `main` in before asking, since a
  branch is proved against the `main` it was cut from.

- `board`: a landing this build cannot read is read as absent, so the records a pre-rule build left no longer
  freeze their cards. The rule that made `landed` a shape (`#538`) sent every `{ commit, at }` record to the board's
  skipped list: 185 of them, and **50 live cards** stopped being listable, claimable or movable until this read. The
  map is read-time only — no file is rewritten — so a card closed before the rule, or by a session running a build
  from before it, reads as a card with no landing, and nothing invents one for it.

- `board`: a card records the merge that carried it. `done` resolves the landing **for the review** — the
  reviewed sha names itself when it is on the default branch's first-parent chain, else the earliest merge
  whose parents include it — so a card still closes after other work landed on top, and it refuses a merge
  that moved the card's paths, naming both commits and the `override`. A squash or a rebase has no landing
  to name, and the refusal says so. The transcript prints `landed: <sha>` under the signature, and a card
  closed by instruction carries none. A sign whose run named no commit — a board outside a repository — owes
  no landing, because there is no branch to resolve.

- `board`: a contract must name its `verify` command. The fourth line is required, so the split it
  used to leave — a card checked by a run beside one checked by a sentence, with nothing on the card
  saying which — is gone: `contract` refuses an empty command, no contract without one is approved,
  and a close refuses a sign that cannot answer for a command the card never named. Breaking for a
  card still in `plan` or `execute` when it lands: it reads, and it signs on a sentence, but it is
  refused an approval or a close naming the line, and recording one drops the approval the card
  had. A stored contract keeps its three keys and stays readable, because `isContract` asks shape
  rather than completeness; the gate is where "written yet" is asked, and the transcript says
  `verify: missing` on a card that still owes one.

- `board`: a head is one shape on both tabs. The Board tab's lane heads draw the lane's mark
  instead of reserving an empty span for it, and the Team tab's captions take the same 30px
  line, muted word, dim count and 8px gap under the rule — so switching tabs no longer moves
  the caption row 8px or darkens it.

- `board`: a card's owner is drawn and grouped by the name its session answers to now, so a session
  that renamed on the bus (`/team join`, `/session join`, a rename in Pi) is one row rather than a live
  one beside the label its claim wrote. The name is resolved once per read from the roster's record for
  the owner's id — in `board list`, `/team`'s rollup, and the page's Agents column — so a `query`
  matches the name that answers; no card file is rewritten, and a board with no bus shows the label the
  card kept.

- `board`: a card's gate is one rule, and the terminal says it. The transcript's row and
  `board list`'s line print the contract, approval or spot-check a card still owes — `no contract`,
  `needs approval`, `needs review`, in the words the Team tab's queue already used — and nothing at
  all for a card that owes no gate, where `planned` was printed whatever the card was waiting for.
  `gateOf` in `lib/board/round.ts` is that answer once — the words are `tone.ts`'s, aliases of the
  queue's labels — so the round's `unplanned`/`unapproved`/`unreviewed` groups and the row read it,
  and it asks `currentReview`: a spot-check carried back by a reclaim counts as the one still owed
  rather than as a sign. A plan card with a plan file and
  half a contract used to read `planned` in a row and `unplanned` in the rollup; it reads `no
  contract` in both. `missingContractFields` also survives a hand-edited contract with a line
  missing, which crashed the rule instead of naming the line.

- `board`: the Team tab's `NEEDS YOU` pane is three bands by whose move each ask is — `YOUR
  SIGNATURE` (an approval, a spot-check), `UNCLAIMED` (nobody holds it, or its owner is gone) and
  `STALLED` (blocked, unwritten, no contract) — and every ask is drawn. Each is one line with its
  reason printed under it instead of hidden on a hover, the `+N more` fold and its three-row cap
  are gone, and a row no longer wears a card paper of its own: the pane is one column of asks, so
  the pill and a danger row's sentence are the only colours on it. A wide window takes a column per
  band rather than one row a screen and a half wide, and a phone gives the title the row's whole
  line to wrap instead of eliding it to four letters. A kind's band is `DECISION_BAND` in
  `lib/board/tone.ts`, beside the rank, the label and the tone.

- `board`: the team is a project's own. `board.lead` and `board.teammates` are now `team.lead` and
  `team.teammates`, and the built-in 25-name vocabulary behind them is deleted with them — the
  default five names, `gavin` as the default lead, and the preset name a session with none of its
  own drew. A session with no name of its own is `team-agent-<id tail>`; a name outside the
  project's list draws no footer chip; a project that names no team draws no chip at all.
  Breaking: every project states its own team. With no `team.lead` a session cannot sign a
  contract or a spot-check, and `/board` refuses to serve a page it would have to seat as nobody —
  the person's `/board approve` and `/board review` still sign either gate. `bun run migrate:config`
  moves an existing `board.lead` and `board.teammates` into the `team` section.

- `board`: the contract's `verify` line is described on the parameter, as its three neighbours are:
  the acceptance command a spot-check runs, that a changed line drops the approval, and that an empty
  string takes it back off.

- `board`: the page reads the pile again when the cards directory moved, and after a run of frames in
  which it did not — so a stamp no write can move still catches up — and a frame costs one `stat`
  where it used to cost a readdir and a parse per card. A frame is asked for on every write, on the
  five-second sweep, and every second when no watch could be armed; the roster, the mail queue — one
  `stat` per message now, because `listArrivals` hands out the arrival `listMessages` already read
  for its order — a removed plan and the clock are still read each time, because those are the facts
  no card file announces.

- `board`: a card's face draws the state it owes somebody. The sentence the page already built for a
  card — `contract ready — needs approval`, `executing — no spot-check yet`, `offered 2h ago — nobody
  took it`, what it waits on, what it is blocked on, `✓ done by …` — was in the document and clipped
  to a pixel; it is now the note's one line above the footer, in the tone the reason table gives its
  kind, while the holder and the age stay the last line. It is the same one body (`reasonFor`), so
  the face, the hover, the title button's description and the dialog still cannot disagree.

- `board`: a card is as tall as it draws. The face's five boxes were pinned to one height, so a note
  with a one-line title kept a blank second title line and a card that owed nothing kept a blank
  status row; the row's height now follows its content, and the state row is the one line every card
  carries — drawn when the card owes somebody something, blank when it owes nothing, and the home of a
  note's prose for the description alone. The caps still hold a card to its face: the title clips at
  two lines, the hints and the meta at one, and the row clips, so nothing is taller than the card that
  draws it.

- `lib`: the served pages read flat. The border pair is derived from the canvas instead of copied
  from the theme's cell grid — `--canvas` toward `--text` at 16%/26% dark and 11%/20% light, so a
  hairline is 1.42:1 and 1.24:1 where the terminal's `borderMuted` was 3.06:1 and 3.01:1 — and
  the header sits on the page's own canvas, closed by that one rule, with no elevation under it. A
  record, a comment, a composer and a board note are a tint and a rule rather than a raised sheet:
  `--shadow-2` is the dialog's and `--shadow-1` is left as the docs site's own overlay step, a
  token no component here takes any more.
  `--border-strong` is a step above the hairline so a border that means something still reads. The
  kit, the board, the plan review, the file browser, the docs site and the posting cards move
  together; `palette.test.ts` pins the two steps and the ratio band, and the frames and posters are
  re-shot.

- `lib`: the documentation site, the posting cards, and the gallery montage draw the served pages'
  palette. The two static stylesheets are copies — Pages serves the one as written and a poster opens
  from `file://`, so neither can import `lib/web/tokens.ts` — and `test/theme.test.ts` and
  `scripts/cards.test.ts` hold every value to it; the montage imports the tokens directly. The site's
  favicon follows.

- `lib`: the header's identity row is 52px rather than 44, so the mark, the subject and the app's
  chrome sit in a bar with air around them, and the chrome's key-sheet and theme buttons close their
  box on hover. The quiet rule took the kit button's bottom edge to no width at all and the hover
  rule restored only the colour, so the box was drawn on three sides, the missing one being the edge
  the pointer was on.

- `bytefly`: the footer's name chip draws the name the team knows this session by — the bus
  label a join settled, which is the page's seat after `/board`, and Pi's own session name only
  when there is no label — and only while `board.teammates` holds it. A name outside the team
  draws no chip at all, so the bar is no longer the one surface naming a session with a word the
  team never chose. The team is `board.teammates` — five built-in names, `gavin`, `tom`, `jack`,
  `mike`, and `sam`, edited by the new **Teammates** row under Team. Breaking: `board.lead` now
  defaults to `gavin`, the team's first name; a session the team cannot name from its label — or,
  with no label, from Pi's own session name — draws no chip, where that word used to appear; and
  the settings screen carries sixteen rows.

- `dev`: a frame is captured once the page has settled rather than after a fixed wait, and the PNG is
  written only when a second shot agrees with it. Two captures of one tree used to come back with
  the same layout and a few different glyph edges, so a re-shoot could commit either variant.

- `board`: a card's title leads its own face. The title takes the largest, heaviest ink on a note
  and the priority word drops to the number's own weight, so a lane is read by what each card says
  rather than by how urgent it is; the one height the face is drawn at grows by the line the
  bigger title reserves, and every card in a lane still draws at that one height.

- `lib`: the web kit loses the two rules it drew along an edge. A tag drops its 2px left rail —
  every page's tags change, the board's paths and team labels and the browse header's branch and
  changes — and is now a glyph and a word, with its tone in the word's colour. A record drops the
  accent-and-warn stripe above it, so the one box a page reads whole is a lifted plane with a head
  and nothing drawn round it.

- `file-browse`: the labels the page is not reading as data take the UI face. The changes tag is its
  own class, so the changes table keeps the mono paths and stops setting the words "modified" and
  "untracked" in them, its totals and the record's diff summary are figures rather than code, and
  the quick-open trigger wears the kit's key cap instead of a bare `kbd`.

- `plan`: the review page leaves its terminal skin with the kit. Its labels — the share line, the
  fact values, the outline's title and count, a block's count, and a comment's label, moved and
  resolved words — are the UI face, mono is kept for the share URL and the code, and the uppercased,
  letterspaced section words read as the sentences they are. A comment is a lifted card now, the
  view switch wears the kit's tabs (it still wore the deleted segmented class), and the page's
  step meter is its own `review-steps` bar instead of the removed `bf-progress`, whose three
  undefined `--radius-pill` counts drew squares.

- `file-browse`: the file page and the per-file diff are drawn by the kit's own parts. Their head is
  the kit's record — title, meta, and one action group with a real gap — the rendered/raw and
  head/staged/worktree controls are the kit's tabs, so the current one is marked, and the header's
  branch and changes chips are the kit's tag. A browse case fails on any `bf-` class the pages write
  that the CSS they ship does not rule, so a page left on a class the kit has retired reddens instead
  of drawing with no rule behind it.

- `board`: the board page leaves its terminal skin — the labels a reader scans and sorts by (a
  card's head, its priority, the team's chips and rows, the decision strip, the dialog's facts and
  notes, a lane's head and fold) are the UI face, mono is kept for what is data (paths, card ids,
  the plan and the code), the uppercased and lowercased section labels read as the sentences they
  are, and a lane card and the card dialog now sit on the kit's two elevation steps.

- `board`: the Team tab is redrawn in the board's language. Its rows stop being ruled kit lists and
  become the board's card — a tinted block, no edge, the gap between two the only separator — with a
  paper for each family: a person's state, a decision's tone, the lane a mission is in, the accent a
  message owes an answer in. The middle column draws the board's own card rather than a second
  rendering of it, the six deck heads are the board's lane head at one weight, and the glyphs, the
  tag bars and the rules between rows are gone: what a 1440 frame drew in 37 borders it now draws
  in six.

- `board`: a card face on the page is an index of the work at one height. The lane no longer prints
  the card's last line — a note can be a thousand characters — so every card draws a two-line
  title, the facts beside it and its path hints, all the same height; what a card waits for is its
  hover, the title button's description for the keyboard, and the first thing its dialog prints. A
  card is a note: a tinted rectangle with no edge drawn round it, the gap between two of them the
  only separator, its paper the lane's own colour, and its lines ordered what it is, what it says,
  where it is and whose it is.

- `board`: the page pushes a frame when a card's file changes, instead of scanning the whole
  pile once a second. A directory watch on `cards/` reads the board on the write, one window
  folds a write's rename and unlink into one read, and a five-second sweep keeps the facts no
  file announces — a card gone unwritten, a peer quiet or gone, a plan file removed — while a
  pile that cannot be watched keeps the one-second scan. A frame that lands marks the card that
  moved, and only that one, with `data-changed` for a breath; a rebuilt lane returns focus to
  the card the reader was on, so `j` moves on rather than restarting; and a lane's width eases
  to the work it holds.

- `board`: the `team` section has a default — `lead: "gavin"`, `teammates`
  `["gavin","tom","jack","mike","sam"]` — so a repository that states no team draws a readable
  name instead of `team-agent-<id>`, and has a session that can sign. `lead` is a name and not a
  role: only a session called `gavin` signs the two gates where no file names a lead. A file still
  owns its team — a stated list replaces the five whole, `"teammates": []` and `"lead": ""` say
  nobody, and `team-agent-<id>` is still what a team holding every name leaves.

- `team`: a typed `/team join <name>` in a project that states no team writes the five beside it,
  because the write states the whole roster the join was decided against rather than only the name.

- `board`, `plan`, `file-browse`: the served pages drop the GitHub grammar for the kit's own. The
  shell is fixed — head and foot stay, one pane scrolls — the header is two rows split by a plain
  rule, and the tabs are words rather than a segmented box. Work is a lane's list of note-shaped
  rows: a lane is a head and its list, a row carries its tone in its mark, and the board's done meter
  is a ten-cell glyph gauge with the literal count beside it. `bf-chip` becomes `.bf-tag` with
  `.bf-tone--*`, `bf-segmented` becomes `.bf-tabs`, and `bf-progress` becomes `.bf-gauge` — a breaking
  rename for anyone styling a served page, and no colour moved: the palette is still the theme's own.

- `board`: the Team tab is a three-column agent mission control, read-only and drawn from one
  snapshot. **AGENTS** lists a card per session with the board's lead pinned first whatever its
  state, each carrying a monogram, `lead` and `you` chips, a needs-you count on the lead's card,
  a state pill that says `working` inside a turn or `quiet 42m` with the age a reclaim turns on,
  and one line per mission with its lane as a bar. **ACTIVE WORK** is the lead's queue as a strip
  over the `blocked`, `execute` and `plan` swimlanes, every reason one hover and one
  `aria-describedby` away. **ACTIVITY** shows the mail nobody has read — each row wearing its
  recipient's state, a broadcast drawn once — above a Recent rail derived from the cards' own
  records. Each column counts itself, the tab is one page scroll with sticky captions, and a frame
  lands without taking scroll or focus.

### Fixed

- `board`: a landing merge is read against its first parent and compared with the review's own
  change, line by line, so a neighbour's `CHANGELOG.md` bullet arriving through the merge no longer
  refuses a close while a hand-resolved conflict still does. The gate used to intersect the files
  the review changed with the files that differ between the reviewed commit and the merge, which
  named the shared file every card edits: two merged-tree signatures were lost to it in one day.
  The residual is stated where the rule lives — a resolution that reproduces the review's own
  lines exactly is the tree that was reviewed for those lines, and passes.

- `test`: two cases that reddened on a loaded box now wait on the condition they assert. The job
  EXIT-trap case takes one deadline per case and spends it on its two sequential waits — its spawn,
  then the trap's write — instead of halving the spawn watchdog into 42.5 s each, which the half the
  measurements starve (25.6 s and 55.11 s) overran; nothing is raised. The board browser suites'
  fifteen fixed sleeps become condition waits: `waitFor` takes an async predicate, a drawn page is
  two animation frames (`drawn`), and the one sleep left is the case whose assertion is that nothing
  repaints. A new scan in `test/wait-budget.test.ts` fails a fixed sleep, with that one exception
  named and checked for staleness.

- `lib`: a fenced block in a document wraps below a phone's width, as the code pane already did. The
  line was the one thing on a narrow page the reader had to scroll for, and the rule is the pane's
  own, so a document and a file body break a long command the same way; a tab inside a fence is
  four columns in both, which the prose rule had stopped stating.

- `team`: `assign` records the session its message reached. The verb read the bus once, before the
  send, and that read decided the owner id, the quiet line and the not-listening line — while the
  bus answers `send` with labels, and `peerFor` took the first label match with no state filter. Two
  records under one label, the stopped one first, therefore put a dead id on a card whose handoff
  reached the live session: held by nobody, and reclaimable only by the lead. The pre-send read now
  serves the dry run alone, and the owner and both lines come from a second read taken after the
  message, so the card names the session that has it; a read that cannot name the peer keeps the
  label-and-`unresolved` record it wrote before. `peerFor` also skips a record whose heartbeat
  stopped, because the bus writes no message for one.

- `board`: a session that resumes with a new id keeps the cards it was working. The turn-start sweep
  pooled every unfinished card whose owner had stopped, so a `/resume` lost the lane, the plan and the
  WIP slot on its first turn — the resumed session is not the holder, because a card records a session
  id and `holds` compares ids. The sweep now hands a card back when the starting session wears the
  owner's label: one `reseat`, the owner id re-pointed, and the lane, contract, approval and spot-check
  untouched. It says which fact let it act — a record that stopped, or one the bus had pruned — and a
  record that is still live or quiet is left alone, so no session is handed another's card.

- `board`: the write lock waits out the `EPERM` Windows answers while a rival's create and `rm`
  overlap, instead of throwing it out of a write nobody made. The refusal meant "somebody's file is
  in the way" all along — a delete-pending name is refused as access-denied there rather than as
  existing — so the six-notes race lands on `windows-latest` as it already did elsewhere. A refusal
  that outlives the window ends the acquisition the way a live holder's does, naming the other
  session instead of losing the write to an errno.

- `board`: the client bundle's `duplicateDefinitions` fails a helper name it defines twice and
  publishes twice — the shape that made the Team tab's ages depend on the order `client.ts`
  concatenates its fragments. The served page's `stamp` takes the age, the wording it belongs to,
  and whether the caller wants the row's edge, so a card's meta line draws its age inline.

- `board`: a spot-check's stamp may not be older than the card it signs. A card's `updatedAt` only
  moves forward, so a card written by a session whose clock ran ahead of the reviewer's could never
  reach `done`: `signStale` asked for a sign newer than the card could ever be, and the remedy the
  refusal prints — run it and review again — re-stamped at the same lagging clock. The stamp now
  takes the later of the two moments; the signer's note keeps the caller's own.

- `file-browse`: a phone's card head wraps its actions instead of scrolling them. Below 520px the
  row held one line and overflowed sideways with no hint that it moved, so the last control was cut
  mid-label at the card's edge — `download` at 480, the whole of it at 390 — and the only way to
  reach it was a scroll gesture on a row that looked complete.

- `board`: a card's `updatedAt` only ever moves forward, so the `done` gate cannot be fooled by a
  stamp that went back. A spot-check's command has a ten-minute bound and the tool read its clock
  before the run, so the sign, the record that its owner was told, and the card's own stamp all
  landed before the evidence they carry — and `signStale` asks whether the card was written since
  its sign. The one field the gate reads is now the later of the card's own and the caller's; a
  note's `at`, the transition log's, and a sign's stay what their caller read.

- `lib`: the web palette's `--dim` is a step off the theme's `muted` rather than the theme's own
  terminal grey, far enough that the faint tier clears 4.5:1 where it draws text — the canvas, the
  surface, the raised plane and the darkest lane tint — and `--muted` stays the theme's own, a step
  above it, so the two quiet colours still mean different things. `--accent-soft` is the accent at the
  alpha a selected row and a card's paper can share. The page frames, the seven cards and `demo.mp4`
  are re-shot.

- `lib`: an event stream whose socket stops reading is destroyed once its backlog passes
  `MAX_BUFFERED_BYTES` (1 MiB), instead of buffering every frame for the life of the session. An SSE
  response carries no timeout of its own, so a suspended board tab held a whole snapshot per push,
  forever. The drop is a `destroy` and not an `end`, because a paused socket keeps an ended backlog
  in memory and only a reset gives it back; a browser reports an error for either, so the page
  reconnects and the board re-snapshots on attach.

- `board`: the sweep at a turn start releases only other sessions' ended work, so a `/resume` keeps
  the cards it holds. A resume inherits the session id while the crashed process's bus record
  survives with a dead pid, so the sweep read its own card as `gone` and took it back — in the same
  turn start that had just re-claimed its paths, one message saying both "is yours" and "released
  from a session that ended".

- `board`: a spot-check asks its gate before it runs the contract's `verify` command, so a `review`
  the board would refuse — the wrong lane, the card's own holder, a session that is not the lead —
  starts no process. A card whose contract names a command can also carry an `override` again: the
  door ran the command and then refused the reason it had been told to record, so the one card a
  close by instruction exists for could never be closed.

- `board`: a card drawn twice in the Team tab's ACTIVE WORK is one colour. The queue row wore its
  reason's tone while the swimlane card under it wore its lane's, so one card read as two; both now
  take the lane's paper, and the tone moves to the pill, the mark at the row's edge, and a danger
  row's sentence.

- `board`: a contract line a card still owes stops printing as a blank. The transcript says
  `acceptance: missing` — the word a card's next step already uses — and the card dialog leaves the
  unwritten row out, because the reason line above the block already names it; an empty cell under a
  heading reads as a value that went missing.

- `board`: a held-card line inside a PEOPLE card says its lane in the word beside the number, not
  in a 2px bar before it — inside a card the paper is what carries the lane. The "no mission" line
  keeps the same text edge without reserving a bar's width.

- `board`: a card whose contract was written a field at a time is a card again. The writer records the
  line a call did not name as empty, and the reader refused any contract with an empty line — so the
  whole record was unreadable, its holder locked out, and the only repair was editing the JSON by
  hand. The reader now checks shape and leaves completeness to `approve`, which already names the
  blank line it refuses.

- `board`: a lane head rides the pane's edge while a long lane scrolls. The lanes row stretched no
  longer, so every lane was as tall as its own rows and a head pinned inside a two-card lane had
  283px of travel before it left the top of the screen — the four quiet lanes' names and counts
  with it. Every lane is now as tall as the board, so all five heads stay where the reader last
  saw them.

- `board`: a spot-check runs the contract's command in the tree the board is rooted at — the
  worktree when the reviewer entered one — and the sign records that tree beside the commit. Both
  doors used the session's cwd, which never follows `worktree enter`, so a branch reviewed from
  its worktree was signed with `main`'s commit and read as proof of a branch it never saw.

- `board`: a lead's second spot-check after the work moved refreshes the sign instead of leaving the
  old stamp standing. A repeat `review` by the same signer wrote only its note, so `done` kept
  refusing with "review again" — a remedy that signer could never perform, because the repeat's own
  note moved the card past the stamp. A repeat now re-stamps (and re-records the run) when the card
  has been written since its sign, and announces the sign again; a repeat with nothing new stays
  the no-op it was.

- `plan`, `file-browse`: a code panel wraps its lines below 720 px, so a long path or command
  is read instead of hidden behind a scrollbar that draws nothing until it is used. A wide
  window keeps the line whole, and file-browse's wrap button says which the page is doing.

- `board`: the Team tab's filter narrows cards and nothing else. A query used to empty two columns
  that had nothing to do with the card it named: AGENTS hid owners whose label or work it did not
  match, ACTIVITY hid mail whose text it did not. Both now stand still — the roster keeps its rows
  and its fold, the queue keeps its depth — and only the ACTIVE WORK lanes narrow, so the toolbar
  says `filter cards` rather than `filter cards, agents and mail`. A column caption is a count and
  not a share: a filtered column no longer prints `2/11` under its name.

- `board`: the Board and Team tabs stop disagreeing with themselves. A lane's share of the row is
  capped at three, so a deep pool no longer squeezes the lanes beside it: on a 61-card pool with
  three planned cards, 1440 went from 728/192 with six elided paths to 460/460 with none. The cap
  buys width rather than a guarantee — on a board where every lane holds work, Plan lands between
  224 and 267 and a 55-character path still elides to its content box. Below 1180px the board shows
  one lane at a time with the picker, which used to arrive at 860 — three lanes were buried under
  an 11,000px Backlog because a wrapped flex row is as tall as its tallest child. Any lane holding
  24 cards opens folded, its count left in the head. Inside ACTIVE WORK a decision row and a
  mission card are now one box and one title size, the strip is named `NEEDS YOU · N` instead of
  its rows being added to a caption that counted only the swimlanes, and the strip's `+N more` is
  the same underlined control a swimlane folds with rather than a paragraph saying where the
  board is. The ACTIVE WORK caption is a count alone: the tab strip is the way to the board. The
AGENTS column is wider, its state sits at the card's edge on the name's line instead of in the
wrapping chip row, and unread mail is drawn as a block — a fill, an accent edge, an accent count —
so the queue reads as the one thing somebody owes an answer to.

- `board`: the card dialog says a plan path the way the transcript does. A recorded path is
  absolute — `contract` writes the file the proof resolved — so the dialog printed
  `/home/you/.pi/agent/plans/<key>/…` while `board list` printed the same file as `~/…`; the row
  now shortens through the one `shortenPath` the listing uses, text and hover title alike, against
  the home the frame carries, so a reader who copies it gets a path the plan tools still take. A
  path outside the home is left exactly as recorded. The record is unchanged: this is the page's
  spelling, not the store's.

- `board`: a contract that names no `verify` command draws no `verify` label. The row was
  optional in a block whose headings were not, so a three-line promise showed a fourth heading
  over nothing; the heading now leaves with the value.

- `session-bus`: `session status` counts the unread mail no session record accounts for, on one
  `Unaccounted: N unread` line. The roster counts mail per record, so a message whose recipient's
  record has been pruned had no row to carry its number and nothing said the file was there — for
  up to the 24-hour message TTL, though a session resumed on that id can still read it. It is
  reported rather than deleted: the message's own `to` decides, and a file this build cannot parse
  stays out of the count the way it stays out of the page's queue.

- `lib`: the plan lane's paper clears AA for the text a card prints on it. `--search-soft` was the
  one soft colour the kit copied from the theme instead of deriving, and a theme states a search
  highlight for a terminal — a background behind the terminal's own foreground — so the board's
  12px `--muted` meta line read at 4.05:1 in dark and `--dim` at 3.80:1. The paper now takes a 40%
  step toward the canvas in dark (`#3d331a` → `#2a2519`, 4.97:1 and 4.64:1) and stays the theme's
  value in light, where both already cleared; it is still the amber lane's amber. `--search-soft`
  has one consumer in the repo — the warn lane's paper — so nothing else on a page moves, and the
  board's suite now holds both tiers against all five lane papers instead of the accent one alone.

- `board`: the page paints its Agents column again. A function's body is spliced into the page as
  source, and the host transpiles an extension before it runs it — which had rewritten the history
  rule's call to an imported helper into `(0, _sessionLabel.sameLabel)`, a module a page has none
  of. The board's own bundle threw `_sessionLabel is not defined` on the first frame while every
  suite was green, because `bun`'s transpiler leaves the call site alone. Every `*_JS` constant now
  crosses through `pageSource`, which writes the member back to the name the page holds, so the
  next helper to move between modules cannot break a page this way.

- `plan`: the review page renders and its block navigation works again, for the same reason —
  `renderPlanFrame` called `_webBlocks.setActive` in the page, and `blockElements` and
  `blockAtLine` with it, so the review threw on every frame.

- `board`: a card written by the four-lane board reads again. `readCard` mapped a v1 record's log
  entries through `LEGACY_LANES` but took the record's own `status` verbatim, so a file whose lane
  word was `todo` or `doing` was refused: the card vanished into the skip line, though its own
  history would have read `backlog` or `execute`. Both spellings now go through the one table, which
  is also how the archive's v1 files read — they say `status` and no `lane`, and none of them is
  rewritten. Latent rather than live on the boards this build has read so far, whose v1 records all
  say `done`, but one restored backup is enough to lose a card to it.

- `board`: a spot-check names its checkout on Windows. The comparison resolved `cwd` but not git's
  common directory, and git for Windows prints that with forward slashes while a cwd arrives native,
  so `checkout` was absent from every record there — the one word that tells the landing tree from a
  worktree. Both sides are resolved now, and a case drives `node:path.win32` so the mixed separator
  is held on a machine that is not Windows.

## [0.26.0] - 2026-11-11

### Added

- `team`: an ask names itself and the session to answer it. `ask` mints a short id before it
  composes, so the question reads `Ask a1b2c3d4: …` and the reply line carries the asker's session id
  — not the label it happened to hold — with the label as a fallback the sentence admits to. A lead
  with two questions out can tell the answers apart by their `re: <id>` opening, and a rename between
  the ask and the answer no longer loses the reply. The message text is the whole record: nothing
  persists an ask, and the result prints the same id for whoever keeps it.

- `team`: a handoff records whether the bus took its message. `assign` writes the owner with a
  `handoff` stamp and a `told` inside it when a message file was written, so a card handed to a peer
  whose inbox refused reads `owner: api-core · not told` in `board list` instead of looking exactly
  like one that heard. A claim's owner carries no handoff, and neither does a released card — the
  record lives on the owner, and clearing it is what keeps a pooled card from looking assigned. A
  malformed handoff is refused, on the same rule a sign's `told` follows.

- `board`: a card whose owner's session ended is released at the next session's first turn. The
  sweep reads the roster once and asks the same pid-checked `gone` rule the reclaim gate already
  trusts, then writes the ordinary `reclaim` — so the store decides, a raced refusal is skipped,
  and a `quiet` owner is left to a person. The first-turn line says what it freed, alone when the
  session holds no card of its own.

- `docs`: the site counts pageviews with GoatCounter — one `async` tag at the tail of the shared
  head, its URL built from the account named once in `_config.yml`, and one cookieless disclosure
  line in the footer. The pages the extensions serve carry none: their CSP is `script-src
  'self'`, so a copy there would be blocked and would count a local port.

- `board`: a card's lane is a claim, and a session's cards are visible. `move` into `execute`
  now claims the card's `paths` on the session bus and leaving the lane releases them — the
  session that claimed them, so a `reclaim` hands the card over and leaves the paths held until
  that session stops — so the files a card names are held by whoever is working it and a
  conflict is named on the result instead of discovered later. A session is also told once,
  before its first turn, which cards it holds and what each owes next — the resume case, where
  the work continued while the card sat in `plan` because nothing ever restated it — and takes
  its executing cards' paths back by asking the bus on `pi.events`, because a turn start has no
  nested tool call; a path it could not take is named on that same line. `AGENTS.md` carries the
  rule the two make visible: a feature is worked on its card, `execute` before editing.

- `docs`: the site's search field has a shortcut — `/` or Cmd/Ctrl+K focuses and selects it from
  anywhere on a page, with a `/` hint in the field that leaves once the reader is typing. It does
  nothing while focus is in a field or behind the open drawer's Tab ring, and a second modifier is
  left to the browser.

- `docs`: a surface that does not work has one page. `docs/troubleshooting.md` is a symptom,
  cause, fix and owning-page table over the five failures that were each a Limits bullet on a
  different page — no page at all, a pinned port another process holds, `✆ wechat expired`, a
  doctor row reading `env disabled`, and a card refusing the session that holds it — linked from
  the front door and from `serve`, `wechat`, `bytefly` and `board`.

- `docs`: a name you half remember is now one page — `docs/tools-and-commands.md` lists
  every tool and slash command the pack registers, each row linking the page that owns
  it, and `test/extension-docs.test.ts` holds both tables to the factories in both
  directions, so a rename fails there instead of vanishing from the list. The sidebar
  drops the one-row `Extensions` group, its index joining the other front doors under
  Get started, and walks the tutorials in the order the index prescribes —
  `test/site-docs.test.ts` holds that order, and the promise that every walkthrough is
  linked from an extension page.

- `docs`: the site declares the meta a crawler and a share need — `sitemap.xml` and
  `robots.txt` built from the navigation table, the screenshot shared as a PNG at the
  1678×1264 it states, `og:type` website on the home page and article elsewhere, a
  canonical the not-found page does not carry, and a `tagline` so the home `<title>` fits
  a search result instead of repeating the description.

- `test`: the gate takes a machine-wide lock — `scripts/check-lock.ts` — so a second
  `bun run check` on the same machine waits and names the holder instead of starving the
  first one's spawned shells and `git` calls; `--no-lock` runs beside it, and a lock a
  dead gate left behind is replaced by pid rather than by age.

- `docs`: the site gains a tutorials index — eleven walkthroughs in the order a new
  reader meets them, the first three named as the start and the rest grouped by the
  work they serve — linked from the home page's Start here list, with
  `test/site-docs.test.ts` failing an unlisted walkthrough.

- `docs`: the three packaged skills get pages of their own on the site — `init`, `next`, and
  `refactor`, on the extension page template, in a `Skills` group in the sidebar — the two
  themes are explained beside the `chrome` section of the configuration reference, and
  `test/skill-docs.test.ts` holds the page set.

- `board`: a card records what kind of work it is — `feature`, `bug`, `refactor`, `docs`,
  `test`, or `chore` — and whether it is a breaking change, set by `add` and `edit` with
  `type` and `breaking`; both draw as one quiet label on the card face, in its dialog, and in
  the lead's queue, `list`'s `query` and the page's filter match them, `breaking: false`
  clears the marker, and a card that recorded neither draws nothing.

- `docs`: the documentation is a Jekyll site built by GitHub Pages from `docs/`, with a
  home page, an install guide, a theme of its own, and a sidebar over every page.

- `docs`: four walkthroughs join the tutorial set — handing a task to a specialist agent,
  running long work in the background with a watcher on its log, rewinding to an earlier
  prompt, and giving the session a goal — each linked from the extension page that owns it.

- `docs`: two concepts that no single extension owns get a page each — `docs/multi-session.md` is
  the round that `board`, `team`, and `session-bus` make together (a card from claim to the second
  signature, what each session holds and for how long, and what none of the three promises), and
  `docs/minimal-install.md` is what each part costs while it is on, the shapes to pick from, and
  what switching one off takes away — with `install.md` sending the reasoning there instead of
  claiming `bytefly.json` switches an extension off.

### Changed

- `docs`: the board page states the gates the code has. `reclaim`'s three-way rule (holder, person and lead always; a peer only while that owner's record says quiet or gone), the plan re-read at `execute` and `done` with the face's `its plan is gone`, `· not told` on a live sign, and the lane cap that refuses `claim`, `move` and `assign` alike. Ownership reads as a session id on `board.md` and `multi-session.md`, as the code and the tutorial already had it. `troubleshooting.md` gains the reclaim, gone-plan and handed-to-yourself rows, and `session-bus.md` names the `live`/`quiet`/`gone` state `session status` reports.

- `docs`: the pages agree about waking. `session-bus.md` owns the rule — any mail, a handoff and
  an ask included, raises one turn for a session listening with `wake` — and `team.md` and
  `multi-session.md` defer to it instead of saying no message starts a turn. `team.md` also names
  the actions that join (claim, assign, ask; offer and reclaim join nothing), and `board.md` says
  an unreadable card file is skipped and named rather than "reported, not skipped".

- `board`: a reclaim names its actor. `reclaim` reads who holds the card and whether that session
  is still running, so a session that is not the lead takes one back only from an owner whose
  record says it stopped — quiet or gone — while the holder, the person, and the lead still take
  any card back; a label the bus holds no record of is refused to them too, because a live session
  that never joined writes no record either, and a board with no bus at all answers the same. The
  return keeps the spot-check it used to erase: a sign is evidence, and only the signer withdraws
  it, so the `done` gate now reads the sign made since the card entered `execute` rather than any
  sign the card carries — a reclaim, a fresh claim, and a second execution owe the lead a fresh
  look. `/team` names a quiet owner's cards as reclaimable and states one the bus has no record of
  as `not on the bus`, without offering the verb.

- `docs`: the board's page says what its two gates are not — the lead is a name any session may
  join, and a lead holding a card may release it, sign it and claim it again. The rule was in
  `lead.ts` and in the refusals a peer reads, but a reader of the page could take "the lead
  approves" for a permission system or for enforcement of a single signer.

- `board`: `approve` now covers the plan the card names, not only its wording. `contract` and
  `plan -> execute` both proved that file, so the board could approve a promise that was already
  unexecutable and only say so at the move; the approval asks the same question with the same
  sentence, after the signer and before the sign, and both doors (the tool and `/board approve`)
  prove it through one helper (`extensions/board/proof.ts`) that `move` uses too.

- `dev`: the board page's browser suites keep one tab between cases and reload its document
  instead of buying a tab each time. `newPage` is the expensive half of a boot — measured
  323–480 ms against 47–82 ms to reload a tab already open — and the reload is what a case needs
  anyway: a document that inherited no stream, no repaint in flight, no filter, fold, tab, mark,
  or focus. `BoardBrowser.open()` is gone, so a suite buys a tab once: `behaviour` falls from
  19.8 s to 12.0 s wall and 18.1 s to 4.7 s CPU, and `dialog-behaviour` (12 tabs), `kind` (4) and
  `repaint` (2) read the one tab too. Paired runs alternating old and new: 14.26 s / 20.88 s wall
  and 14.7 s / 15.7 s CPU before, 10.70 s / 16.85 s wall and 5.9 s / 6.7 s CPU after.

- `docs`: a frame is shown by a page or it is not captured. Four extension pages open with
  the picture their screen already had — `job`, `wechat`, `context`, and `subagent` — and
  `card-dialog.png` and `plan-review.png` join the walkthroughs that describe them, so
  `package.json` `files` publishes exactly the frames a packaged page shows. The five
  nothing showed — `bytefly-extensions`, `bytefly-settings`, `bytefly-skills`,
  `compaction`, and `transcript` — are deleted with their `SCREENS` entries, their
  fingerprints, and the fixtures only they read, rather than recaptured and render-checked
  for a reader who never sees them.

- `docs`: the tarball publishes every screenshot a packaged page shows. Twelve
  `docs/extensions/**` pages carry a raw `<img>` and `files` listed five, so eight pages opened
  with a broken image in an installed copy while `plan-review.png` shipped with no page naming it;
  `test/release.test.ts` now holds the set in both directions from the packaged pages themselves.

- `docs`: the once-a-session update check has one owner — `bytefly`'s page says what it
  does (the header marker on both versions, the one notice, the cache), and the README,
  the site home, and the install guide keep a summary and a link; the same for
  `PI_DISABLED_EXTENSIONS`, whose rules now live only in the configuration reference,
  with the README and the minimal install linking them.

- `dev`: the gate's one clock is 90 s. `CASE_BUDGET_MS` rose from 60 s after a spawned `git` in
  `extensions/plan/git-bash.test.ts` spent 55.11 s beside a second gate on one box — its watchdog
  to the millisecond — and a loopback page in `extensions/file-browse/transport/root-move.test.ts`
  reached the case deadline in another session; the spawn watchdog follows to 85 s, and every
  case, hook, and `--timeout` still reads the one number.

- `dev`: nothing waits on Chrome's own shutdown any more. Chrome asks four seconds once a page is
  open — measured, and no launch flag shortens it — and each of the eight suites that boots one
  paid that in `afterAll`, as did every frame a capture took. `scripts/capture/chrome.ts` now
  launches through `launchServer` and closes by killing the process, which drops the browser and
  its helper processes in ten milliseconds with the profile still removed; `test/helpers/browser.ts`
  is the suites' half of the same launch. The eight suites fall from 63.1 s to 40.3 s together,
  and `capture:cards` and `capture:tools` stop paying it per shot.

- `dev`: the page-pointer cases stop sleeping through the poll schedule. `settlePointer` takes
  its wait between two looks as a trailing `sleep` (`abortableSleep` in production), so
  `lib/board/page-pointer.test.ts` drives the same attempts, looks and probes with a wait that
  costs a tick: the file falls from 6.22 s to 0.12 s, and the shipped budget — three attempts,
  eight polls of 75 ms, twenty looks of 25 ms — is untouched.

- `dev`: the worktree page's "six `guard.*` switches" is a tested claim now —
  `test/doc-counts.test.ts` reads the word or digit the page states and compares it with
  `DEFAULT_CONFIG.guard`, so a guard added to or dropped from
  `extensions/worktree/config.ts` fails naming the page instead of leaving a count behind.
  The install pin stays `test/release.test.ts`'s job, and the file's header says so rather
  than claiming one fact twice.

- `docs`: the config migration recipe names the checkout it needs. `scripts/` is not in the
  tarball `pi install npm:` unpacks, so `migrate:config` never existed for the installed
  reader who still has legacy `<name>.json` files; the fence now clones and installs the
  repository first, and says the checkout migrates the same agent directory `pi` writes.

- `docs`: the configuration guides say what the loaders do — a newer `version` is not read
  and only `migrate:config` stamps it, `u` refuses for Pi's own **Startup screen** and
  **Theme** rows and for a Project row that only inherits Global, the wechat `state.json`
  holds one conversation's reply token rather than per-peer tokens, six extensions read
  no configuration rather than two, and a `price.rates` key past the 200th is ignored.

- `docs`: three pages stop saying that switching `session-bus` off takes the board with it.
  The cards, `board`, and `/board` keep working; what goes is the team — the round's verbs,
  the page's Team tab, and a sign's announcement to the card's owner — and the board's page
  needs `serve` for its port, not the bus.

- `docs`: five extension pages stop stating facts the code does not hold — the board's
  cards live under `cards/` with `ended/` and `page.json` beside them, `worktree` says
  the six `guard.*` switches it has, `subagent` says `reviewer` is granted the real
  `bash` and only its prompt keeps that to inspection, `plan` names the
  `<YYYY-MM-DD-HHmm>` stamp its files carry, and `session-bus` says every action
  except `status` joins a session instead of any call at all.

- `docs`: the `wechat` page and its tutorial now name all three shapes `send_wechat` takes —
  a text, an image as a picture, or a file as a document — and say that only a text send is
  refused while the owner's turn is in flight, so a reader can find the file send the tool
  has carried since 0.25.0.

- `docs`: the bytefly page stops calling `/bytefly upgrade` unreleased — its Limits no longer
  sends the reader to `pi update --extensions` for software that shipped in 0.19.0.

- `docs`: the front door says where its frames come from — `capture:tools` writes
  `assets/screens/tool-renderings.png` and `capture:tool-pngs` writes `assets/tools/`,
  no page carries a per-tool block, the catalog is grouped by the work it serves
  rather than by a promise list it does not follow, and the theme key names Pi's
  `settings.json`.

- `docs`: a search result is one listbox option — the link itself, named by the field's
  `aria-activedescendant` and kept out of the tab order with `tabindex="-1"` — instead
  of an option wrapping a focusable link, and the empty row is presentational so the
  listbox holds nothing but options.

- `docs`: the site's masthead and footer sit on the page's column — both rows repeat the
  shell's 78rem box, so the brand and the licence line line up with the sidebar instead of the
  window edge (96px off at 1440, 336px at 1920), the theme switch and the footer's links close
  the rail's right edge, a 320px phone drops the brand name so the search field keeps its
  placeholder, the footer takes the shell's 1rem gutter with a touch's height on each link, and a
  short page keeps the footer at the bottom instead of mid-screen. The search glyph is drawn from
  a role, with an opaque, prefixed fallback under the translucent bar;
  `test/site-docs.test.ts` holds both rows to the shell's box.

- `docs`: a link from `docs/` to an extension page names the page's `.md` target instead
  of the source directory — `extensions/serve/` was the code on GitHub and the page on
  the site — for 31 links across `security.md` and `configuration-reference.md`;
  `test/site-docs.test.ts` now refuses a relative target that resolves to a directory.

- `docs`: security.md names the agent directory as a trust boundary — memory, session
  bus mail, board cards, plans, agent definitions, and `bytefly.json` are read as
  instruction, `0600` separates users rather than processes, and the loopback page
  token is readable by any process running as you.

- `docs`: the confinement sentences say what the defaults give — an active worktree
  refuses a write or an output redirection that leaves the checkout, reads only with
  `guard.blockReadEscapes`, and plan mode confines writes rather than reads.

- `docs`: every extension page is rewritten for a reader who uses the pack — what you can
  do, one command to try, an optional walkthrough in `docs/tutorials/`, one reference
  half, and how to switch the extension off.

- `docs`: the two entry READMEs are a catalog a reader scans — each extension is a name, its
  commands, and one sentence, with the reference left to the page that owns it — and
  `test/drift.test.ts` holds the catalog's word budget so a table cell cannot grow back into
  a copy of that page.

- `docs`: the board's walkthrough and its page stop presenting the tool's actions as commands — a
  sentence and the call it makes, with the one list of `/board` words a reader types — and the
  walkthrough now names session ownership, the plan path a contract needs, the `blocked` lane,
  one-way archiving, and the claim refusal in its own words.

- `docs`: the walkthroughs stop describing screens the code does not draw — the rewind scopes and what a
  non-terminal run does, `/goal set` and `edit` running the restatement, `/agents` ordering, the `/jobs`
  row against its focus pane, the `/watch` row's match count alone, the todo rail hiding on completion,
  `plan exit` opening the review, the 12-character repo key, where approved steps land in an existing
  list, and the `+` in the browser review's margin — and `job`, `watch`, and `plan` say the same.

- `docs`: the site shows where the reader is — the sidebar scrolls to the open page, the drawer
  closes with an ✕, keeps Tab among its links, and closes when the window outgrows it, the
  on-this-page rail marks nothing above the first section, search results span a phone's width,
  and a long command wraps instead of running off the edge — and `test/site-docs.test.ts` fails a
  link the site cannot serve, after seven that climbed out of `docs/` or behind a wrapped label
  were repointed.

- `docs`: the site's home page carries the promises the README makes instead of a subset of them —
  the catalog counts with a link to the extension index, a table per packaged skill, both themes,
  and a "What runs on its own" beside the `PI_OFFLINE` and security notes — and
  `test/doc-counts.test.ts` and `test/docs-parity.test.ts` fail when a new extension, skill, or
  theme lands without it.

- `docs`: the configuration page is two pages with one job each — `docs/configuration.md` is the
  how-to (where a setting lives, how to change one, migration, environment, state) and
  `docs/configuration-reference.md` is the key list, twenty section tables behind their own nav row
  — with all twenty deep links repointed and `test/config-docs.test.ts` pinning the reference.

- `docs`: the loopback pages say which one carries no token — `board` and a plan review mint one per
  page, and `file-browse` mints none because it serves a directory its reader already owns, so its
  boundary is the served root and the OS permissions behind it; `serve.md`, `security.md`, and the
  file browser's own Limits stop implying the three are gated the same way.

- `docs`: the sidebar's extension links are grouped by the catalog's own promises — Plan and delegate,
  Keep your work safe, Reach the world, Chrome and upkeep — and `test/site-docs.test.ts` now derives
  that order and grouping from the README's catalog, so a page filed under another promise or a
  reordered sidebar fails instead of drifting; `docs/extensions/README.md` is held to the same order.

- `docs`: `security.md` stops claiming `web_fetch` "cannot" reach loopback or metadata endpoints and
  states the guard the code is — the host is resolved and every hop re-validated, DNS can change
  before the connection, and `fetch.allowPrivateHosts` turns it off — matching the extension page.

- `docs`: the site's home page links each of its three skill rows to the page that explains it, and
  its opening paragraph points at the skill index beside the extension index, now that the skill
  pages exist.

### Removed

- **Breaking:** `docs`: the contributor guides are retired; the conventions, the page template, and the
  release steps live in `CONTRIBUTING.md`, and the command table in `scripts/README.md`.

### Fixed

- `team`: a handoff the bus could not name no longer hands over a card. When `peers()` cannot
  answer, the owner is recorded with a label and `handoff.unresolved`, and `holds` refuses the label
  fallback for it — so a session that later draws that label cannot inherit the card's writes. The
  marker withdraws authority, not addressability: mail still goes to the label, the lead or the
  person reclaims the card, and the peer's claim then records the id it was owed. Cards already
  carrying a label-only handoff owner are flagged on read rather than rewritten, and `board list`
  says `· unresolved` on the owner line.

- `team` and `board`: a reclaim reports the paths it could not free. A lane crossing's rule moved
  from `extensions/board/claims.ts` to `lib/board/claims.ts`, and `BoardSession.cross` is the one
  crossing both doors report — the board's `move`, `release`, `reclaim` and `drop`, and the
  round's `reclaim`, which until now bypassed the rule entirely. `releasePaths` frees the caller's
  claims and nobody else's, so a card taken back from a peer keeps that peer's path claims until
  its session stops; the result now says so — `2 paths stay held by api-core until it stops` —
  instead of leaving the new owner's next claim refused with no word about why. A holder taking
  its own card back still prints nothing extra, and no bus capability was added.

- `lib`: a request over `pi.events` can no longer hang a turn. The handshake bounded only the case
  where nobody claimed it, so a listener that claimed and then never answered left a `board` or
  `team` call pending forever; a claim now settles on `ANSWER_BOUND_MS` with the caller's
  `timedOut` sentence, which `BusRequest` defaults to `unclaimed` and `session-tool` sets so a bus
  that is loaded and silent says it did not answer rather than naming an extension already on. The
  bound is armed before the emit, because a listener may answer synchronously, and cancelled on
  every settle, so a finished call leaves no timer behind.

- `team` and `board`: a handoff or an ask joins the bus first. `assign` and `ask` join **before**
  they send, because the message names this session as the way back — a lead the bus will not hold
  used to hand a peer a reply its own `session send` refused, and a send or write that failed never
  reached the join at all. A refused join now sends nothing and says what to do about it: with no
  bus loaded it names the extension to turn on, and with the label held by another record it says
  what frees the name — `/team join` is the wrong door in both cases, and for a lead it costs the
  signature. A claim still writes the card first and joins after it, and its result now carries
  `Not on the team: …` instead of discarding the answer.

- `board` and `team`: a sign the owner never heard is sent again. The card records when a sign's
  message was settled (`told` on the approval or the spot-check), so a failed send leaves the fact
  absent and a repeat `approve`/`review` — from the tool or the person's `/board` door — sends it
  again instead of stamping a second signature; a live card whose sign is untold reads
  `approved: … · not told`. A peer whose record has aged out is no longer counted among the ones
  told: the board's sign result says `(quiet: nothing says it is still there)`, and `team`'s
  handoff, offer, and ask carry a `Quiet:` line, with `not listening` left for a watch that is
  actually off.

- `board`: a card's plan is proved where the write lands. `move`, `approve`, and `contract` hand
  the gate a question rather than a stat taken at the door — the rules are checked inside the
  board's lock — so a plan deleted while the write waited is refused with the same sentence and
  the same untouched card instead of opening the lane. A card whose recorded plan is gone also
  says so before it gets there: the `plan` and `execute` cards are stat'ed once per frame, the
  card face reads `its plan is gone — move it back to plan, then record it again`, `board list
  card=<id>` prints `plan: … · gone`, and the vanished set enters the page's signature so an open
  tab redraws when a file goes.

- `board`: a sign says who heard it. The result read `told api-core` for a message written into a
  peer's inbox, so a session that was not listening — the one thing a lead could act on — read as
  told, and the line named the label the card kept rather than the peer the bus reached. The
  message is addressed through the bus's live records now (a card whose holder id has aged out
  still reaches the session holding its label), the clause says when that watch is off, and a
  repeated sign that only added a note no longer announces the signature again.

- `board`: a card's record ticks. The dialog is filled once per frame and a frame only arrives
  when a card moves, so every age inside it — how long the card has held its lane, the contract's
  signature, the last write, the review, and each note's stamp — was a string frozen where that
  frame caught it, while the face behind it counted up. They are the same `<span data-at>` the
  face uses, from the one builder, so the page's single ticker keeps them. The footer also calls
  a card file it could not read a file, as the tool and its own hover already did.

- `lib`: a dialog closed after a frame rebuilt its opener returns focus to it. The kit stored the
  element that opened the dialog and focused it on close, but the board rebuilds a lane whenever
  a card in it moves, which detaches that element — so Esc landed on the document. The kit now
  remembers the opener's id and looks it up again when the node is gone, and a card's title
  button carries one.

- `team`: a handoff whose write is refused stops calling itself a race. Both "recording the
  owner" sentences asserted that the card had changed, which a write can lose to without the
  card moving — another session holding the board is the other way, and since the board's one
  lock landed the more likely one. The sentences name the refusal and let the store's own words
  say why; the advice they carry (the peer claims, the lead reads the card) is right either way.

- `board`: the page hears about a card going quiet. A frame is pushed only when the snapshot's
  signature moves, and the one membership time alone decides — the rollup's `unwritten`, half an
  hour without a write — was not in it, so the lead's queue never gained the row while the board
  sat still. The signature now carries that set, and nothing else about the frame changed.

- `board`: a reason line with an age in it ticks. "offered 2h ago — nobody took it" is the one
  reason sentence that carries a time, and it was a plain text node while the lane age beside it
  was a stamp the ticker rewrote — so the line froze at the frame's clock, and read "offered now
  ago" for its first minute. It is a sentence stamp now, on the card face, in the dialog and in
  the Team queue, from one node builder and one sentence; `j` and `k` also stop escaping the keys
  sheet, which `/` and `t` never did.

- `board`: the sentence a write that never got the board's lock returns now says so —
  "another session's write got there first" — rather than claiming the card itself changed,
  which with one lock per board was the less likely of the two causes. The way out is the
  same: read it again.

- `board` and `team`: reading the session's own name is a refusal now, not a throw. A roster
  or store failure before the first write took the whole call down, so the transcript had no
  row to draw and no details to replay; both tools turn it into the same error result every
  other failure path produces, the board naming itself as the actor because the session
  could not.

- `board`: an archived card's record is closed — `note`, `edit` and `review --override` were
  applied to a card in the archive pile, changing a title or a note that neither `list`, the
  round, nor the page would ever show again, because the pile a write carried was never asked
  about. `store.mutate` now hands `applyOp` the place it read the card from, and `prepare`
  refuses every operation there but `drop` (the one way out of a card archived by mistake,
  since nothing un-archives) and the idempotent `archive`. A write that loses a race to a sweep
  is refused rather than landing in the cold pile.

- `board`: a write now locks the board instead of one card, because the rules it checks are the
  board's: two writers on two cards read two snapshots, so `#1 dependsOn [2]` beside
  `#2 dependsOn [1]` closed a loop `wouldCycle` refuses for one caller, and two claims each saw
  `plan: 2/3` and both entered. `lockBoard` keeps one name (`<board>/.lock-board`), the same wait
  and takeover, and `mutate` takes it once around its read-check-rename — so `create` still needs
  none and a read still takes none.

- `board`: a finished card an open card still waits on stays on the board whichever door is used.
  Naming it in `archive` was held to the lane rule alone, so the sweep kept such a card while the
  same call naming it moved it — leaving a `dependsOn` pointing at a card no board read opens and a
  `waitingOn` that read the vanished link as satisfied. `steps.archive` now takes the board and
  refuses with the dependent named, and the way out is one `edit`.

- `board`: a listing narrowed by `query` or `mine` whose only match is finished says
  `No open cards match.` rather than `No cards match.` above the count of hidden done cards, which
  contradicted it.

- `board`: the Team tab keys its label maps on a null prototype, so a session that joins as
  `constructor`, `toString`, or `__proto__` is listed instead of vanishing from the tab — a plain
  object read the un-written key as inherited and true — and the lead's queue no longer calls such
  an owner not running.

- `worktree`: `enter` reads a worktree's lock before it touches it, so a second session can no
  longer reopen — or `reset --hard` — a checkout a first session is working in. A live session's
  lock is a refusal naming its `pi:<pid>:<session>` reason and leaving the checkout where it was;
  a lock whose owner is gone is taken over, and the re-lock that follows names the reusing session.

- `memory`: a note store is written owner-only (`0600`), so `docs/security.md` stops
  promising a mode the writer did not set: the write sets it on the temp file it renames
  into place, and a store an older build left at the umask is tightened by its next
  mutation even when the note text is unchanged.

- `dev`: the two assertions that kept `check (windows-latest)` red. `scripts/check-lock.test.ts`
  expected the POSIX literal `/tmp/x/my-pi-agent-check.lock` from `lockPath`, which joins with
  the platform's separator; the `test/site-docs.test.ts` assets case compared `relative()`'s
  native spelling against the `/`-paths `siteImages` returns, so every asset read as one no page
  names. The first is joined, the second normalized through `posix` — the helper `walkFiles`
  already answers in — and the Windows job can go green.

- `wechat`: `state.json` and the inbound media are written `0600` like the credentials —
  the state carries the conversation's reply token — and the security page and the
  extension page name which files are owner-only.

- `subagent`: a read-only child no longer gets `web_fetch` — the set is the workspace
  readers, `read_doc`, and `web_search` — because a fetch is an outbound channel a
  prompt-injected child could carry a document out on; the parameter and the two pages now
  say what `readOnly` narrows and what it does not.

## [0.25.1] - 2026-11-07

- `plan`: `bun run capture:plan --as viewer` renders the read-only page `/plan list`'s Enter
  opens, so the view can be photographed by the shipped script instead of a one-off; `--post`,
  `--draft` and `--share` are refused for it, because a view has none of those controls.
- `plan`: a browser save is anchored to the revision its own page rendered. Every write names
  it, the store compares it inside its per-plan turn, and a page whose plan moved is refused
  `409` — so one tab's refetch can no longer place another tab's comments under text nobody
  read, and a body naming no revision is refused `400` instead of written.
- `plan`: a browser save is refused when the comments would push the plan past the store's
  256 kB limit — 413 with the reason, and the file untouched — instead of writing a plan the
  next `write` then refuses to refine.
- `plan`: **Stop sharing** holds its listener until it is really gone, so a link minted in that
  window binds one of its own rather than a page nobody can open.
- `plan`: an empty `/plan list` says `0 B`, not `oldest 56y ago`.
- `plan`: the approval question counts the steps the approval actually seeds, so a step the
  todo list already holds no longer makes it promise a merge that adds nothing.
- `plan`: a plan's revision chain is matched by its whole file name, so a plan whose slug ends
  `-r1` no longer shares its neighbour's chain or prunes that neighbour's history.
- `plan`: an owner's note that begins `@alice:` is stored escaped, so it reads back as the
  owner's; the reviewer it named could otherwise replace every marker of her own and take the
  owner's text with them.
- `plan`: a comment on a code fence that never closes is written above the block instead of
  after it, where the unclosed fence ran to the end of the file and the note became code the
  review could no longer read.
- `plan`: the terminal review marks only the sections that really changed — a plan holding a
  stored comment read as changed on every review, because the screen digested its rendered
  quotes while the baseline held the stripped text.
- `plan`: a `/plan list` reload keeps the cursor on the plan it was on, so `Enter` opens that
  plan rather than the row a newer plan above it shifted into.
- `plan`: a row in `/plan list` is named by the document's own `#` heading as the fence-aware
  parser finds it, so a `#` comment inside a code sample no longer names the plan.
- `plan`: a browser view whose page never loads ends itself after 30 s instead of holding its
  prefix and its plan poll for the rest of the session.
- `plan`: `/plan list`'s **Enter** opens the chosen plan in the browser as a read-only view —
  the same page a review renders, with no approve, no comment composer, no share, and no plan
  mode — and the terminal stays free while you read. It follows the file live and closes itself
  when its last tab does.
- `plan`: `/plan review [path]` is removed. The browser review is the `exit` screen's
  **browser** step, where the plan is already the artifact being decided on, so a review has no
  command of its own; `list` is the only reserved word, and every other line — `review the auth
  flow` and `review <path>.md` alike — is a planning task.
- `bytefly`: `/bytefly settings` groups its fifteen rows under six headings — **Lead** moves out
  of `Board` into its own `Team` group beside it, because the name the board's two gates take is
  the team's rather than a card's. `Board` keeps the two WIP limits (`Board (2)`), the cap stays
  at fifteen rows, and the screen wants a 29-row terminal to be seen whole.
- docs: the extension page's Settings table lists all fifteen rows, `Board`'s three among them,
  where it had listed twelve under a prose count of fifteen.

- `board`: the work list and `team`'s lead round load like every other extension, so a
  session that never works a card carries their tool and command anyway, and
  `PI_DISABLED_EXTENSIONS` is the way to refuse them. `PI_ENABLED_EXTENSIONS`, the
  opt-in set behind it, and the `opt-in` enablement state are gone with it, so the
  disable list is the only switch left.

- `test`: the dev floor is raised to Pi 1.5.0 (`bun.lock` follows), so the keybinding-hint
  seams the 1.4 floor needed in the render-context fixtures and in the gallery's context are
  gone — the host's `ToolRenderContext` carries `keyText` and `keyHint` itself.

## [0.25.0] - 2026-11-06

### Added

- `wechat`: the inbound `media/` directory is no longer a permanent store. A file an inbound message left
  under `<agent-dir>/wechat/media/` is deleted once it is older than `mediaRetentionDays` — 7 by default,
  `0` keeps every one — at each bridge start and on a six-hour tick for as long as the connection runs, and
  the terminal says how many went when a sweep takes anything. Age rather than a count, because a turn may
  still hold the path of the message it is answering: the file it was handed was written seconds ago.

- `wechat`: `send_wechat` sends one local file as a WeChat document, beside the text and the picture
  it already sends, and the shape is the argument's rather than the file's bytes — `file` is a
  document however the bytes would sniff, `image` is still a picture and still refuses a non-image,
  and the refusal names `text`, `image`, and `file`. It reuses the upload flow the plan review
  already uses, keeps the owner-only rule and the `maxMediaBytes` cap, and a file sent while the
  owner's own turn runs is allowed for the reason an image is: media cannot duplicate the streamed
  answer. The owner send moved out of `bridge.ts` into `owner-send.ts`, which holds the shape rule,
  so the composition root stays under the module bar.

- `wechat`: `/wechat cancel` withdraws the waiting prompt without stopping the turn — the one control
  action that had no verb, so a session without the control screen (rpc, json, print) could only let it
  time out. The screen's `c` key and the verb share one runner, and `c` is in the hint row, where it
  used to be the one action a reader had to already know. The chat answers to the same thing: `/cancel`,
  or the documented `/wechat cancel` typed into the chat, withdraws the waiting question with its
  `问题已撤回。` / “That question was withdrawn.” notice, where before both were read as the answer — an
  `input` prompt kept `/cancel` as its value and a `confirm` bounced it back as one it could not read.

- dev: `assets/cards/wechat.html` is the set's sixth posting card, drawn from the bridge as it is now
  that one session answers both windows: `capture:cards wechat` writes a 1200×675 poster titled
  `One session, two windows` — the English line, then the Chinese — with the terminal on the left, the
  phone on the right, and the session both of them write to between them. A message from the phone
  crosses a dashed `admit` line to become a turn in that session, the answer leaves as streamed parts,
  a terminal turn keeps its own dialogs, and each lane's floor carries what the drawing cannot show —
  one transcript and one queue with one turn at a time, no child session and no per-sender queue, a
  reply in parts, and the ~18 s long-poll floor. `cards.css` gains the session lane's `--accent-alt`
  role, the start-anchored node label a node of list lines needs, and the 344px box a two-line head
  and a lede pay for.

- dev: `assets/cards/ends.html` is the set's seventh posting card and its first product poster, and
  the only one that is not 16:9: `capture:cards ends` writes a 1200×1500 portrait, the tallest frame
  a timeline shows uncropped, titled `One session. Three screens.` above three windows — the browser
  on top, the terminal between them, WeChat below — joined to the session by two dashed threads,
  each through a `display` or an `input` gate. The browser widens what the terminal can show: a plan
  with its comments and an `Approve`, the files, the board. The phone widens where it takes input:
  text, a photo read as an image, a file saved and then read, and a voice note read in the server's
  transcript, each one a turn in that same transcript. A `strip` prints
  `pi install npm:@gavin-hu/my-pi-agent` with the re-run-it-to-upgrade hint, the set's first call to
  action, so the card serves a reader who has never run it and one who is a version behind.
  `cards.css` gains the portrait frame, the window frame and its dots, the success, diff and rail
  lines a window shows, the chat bubble, the claim beside a band, and the accent a title's leading
  phrase wears.

### Changed

- `file-read`: `read_doc` opens any supported file the process can read, not only one under the working
  directory. A relative path still resolves against the effective working root, and an absolute path — a
  WeChat attachment under `<agent-dir>/wechat/media/`, say — is now read instead of refused, so it no longer
  has to be copied into the checkout first. Symlinks are still resolved before the parser sees the path, the
  size cap and extraction deadline are unchanged, and the worktree guard still refuses a path that leaves an
  active worktree while `guard.blockReadEscapes` is on. The OS file permissions are now the boundary, and
  `docs/security.md` says so.

- `plan`: `Ctrl+C` on the review screen interrupts the turn instead of settling the review as “keep
  planning”, which spent a model turn telling it to ask what to change. It ends the turn from wherever
  the keyboard is — the screen, the `y/N` approval question, the inline refine editor — and leaves plan
  mode on, write access off, and the plan unapproved, recorded as `Plan review interrupted`. `Esc` keeps
  its layered meaning, so `isCloseKey` stays Esc-or-Ctrl+C for the screens where both close and the review
  asks `isInterruptKey` first.

- `wechat`: `/stop` is the chat's whole brake. It stops the running turn and drops the messages
  still queued behind it, because those turns would otherwise start the moment the stop settled and
  the queue is the one thing a phone cannot see to empty; the burst it took is reported as
  `已丢弃排队的 N 条消息。` / “Dropped N queued message(s).” after the turn's own
  `已停止。` / “Stopped.”, and `/help` names the drop on `/stop`'s line, so the contract is readable
  before it is relied on. The control screen's `s` key goes through the same outcome, so the
  terminal says what went with the stop as well. A message that arrives after the command,
  in the same poll batch, still runs: the batch is handled in order.

- `wechat`: `/status` names plan mode. The reply ends with `计划模式已开启，暂时不能写入。` / “Plan mode is on
  — writes are disabled.” while the session is planning, read off the branch's own flag through the
  bridge, so a phone can tell a read-only session from one that will act on its next instruction —
  the terminal's `≡ plan` chip is not something the chat can see. Nothing else is added: no notify
  reaches the chat, and a waiting question is still named alone, since a plan review's digest
  already carried the mode.

- `plan`: leaving plan mode without approving reports once. The `cancel` action and `x` on the review
  screen answer in their transcript block alone, where each also raised a toast naming the same mode
  change; `/plan` and `Shift+Tab` keep their notice, because they draw no block to carry it.

- `plan`: the footer chip names the plan the branch last wrote instead of forgetting it on `/resume`,
  as it did while the path lived only in memory — a `/tree` hop likewise shows the plan that branch is
  still holding, and a branch that wrote none stays a bare `≡ plan`. The name is replayed from the
  `write` action's own result, so a rejected write and a plan merely reviewed with `/plan review
  <path>` name nothing, and a bare `/plan review` reopens the plan it now remembers.

- `plan`: entering the mode says one line — `Plan mode enabled — read-only until you approve or leave.` — instead
  of carrying the read-only summary's 257 characters on every `/plan` and Shift+Tab, where leaving already said
  its piece in 42. The mode is on the composer border and the footer chip, and the
  guarantee itself stays where it is a decision: the `enter` consent question, the tool result, and the docs page.
  A test pins the notice to one line at 80 columns and keeps it free of the summary, so it cannot grow back.

- `wechat`: the chat commands say what they do in the space they have — `/status` names a waiting
  prompt by its first line instead of pasting a plan review's whole digest into one bubble,
  `/history` labels each line `你` / `我` for a Chinese peer instead of always `You` / `Me`, and
  `/help` spells `/history [n]` with its argument, where only the bare name was discoverable.

- `plan`: the review footer is ordered by what a reader cannot discover otherwise — the three ways the
  review ends (`Esc keep plan`, `a approve`, `x exit plan`), then `n/p section`, then `r refine` and
  `w browser`, then the scroll keys — because `screenHint` drops the tail. A sectioned plan at 60
  columns keeps its mode exit and its section jump, where before the exit went first and the jump
  needed about 112.

- `plan`: the approval question says what `y` does — plan mode off, the steps it seeds into `todo`, and
  `goal set` when the approval finalizes the session goal — where it asked `Approve and run the plan?
  y/N` and nothing else. A clause the approval will not carry out is left out, and the question and
  its `y/N` lead so a narrow footer cuts the consequences rather than the answer. A blank plan file is
  refused before the review rather than offering an approval that recorded a goal named after its
  slug.

- `plan`: a second review marks every section that changed in the body, not only the one at the top —
  a `·` in accent replaces the body's first padding column on each changed section's first line, so a
  reader finds a revised section without `n`-ing through a long plan and a long heading never loses
  text to the mark. The count row and the scroll row's `· changed` say what the dot means, and the
  mark is the kit's `GLYPHS.changed`, the dot the review page already paints beside a changed outline
  entry.

- `plan`: the transcript's approved-plan preview draws a task item with the review screen's `◼`/`◻`
  boxes instead of the file's `- [ ]`. Both surfaces build the line from `plan-text.ts`'s `taskMarker`,
  which keeps the two columns the narrower box frees as padding, so the item's text stays in the column
  the file put it in.

- `session-bus`: a session's automatic label names the repository it works in — the main checkout's
  directory, which `git worktree list` lists first — rather than the directory it sits in, and a Pi
  session name that merely repeats one of that repository's worktrees or its `worktree-<x>` branch is
  declined at the join. A session started in a worktree, or resumed after its worktree is gone, no
  longer joins under a name that leaves with the work it held, and one board no longer lists a preset
  teammate beside a worktree's name for the same role. The porcelain parse behind it is `worktrees`
  in `lib/git/read.ts`, which the worktree extension filters instead of parsing a second time.

- `wechat`: the chat is this Pi session. An inbound message starts a turn here (`sendUserMessage`), its
  deltas stream back through the reply pipeline, and the run's settle ends it, so the phone and the
  terminal share one transcript, one model, and one toolset; a message that arrives mid-run waits for
  that run. A chat turn takes the session's UI context over for its length — `select`, `confirm`,
  `input`, and `editor` are answered in the chat, so a question, a plan review, `plan` `enter`'s
  consent, or a worktree confirm reaches the phone without knowing about WeChat — while a terminal turn
  keeps its own dialogs, and the phone-chat contract is appended to the system prompt for chat turns
  only. Breaking: the session's mode, tools, and model apply to the
  chat; `wechat/sessions/<peer>/` transcripts are no longer read or written, and `state.json`'s `peers`
  map becomes one `owner` record, so an upgraded install keeps its cursor and seen ids but re-records
  the reply token on the next inbound message.

- `plan`: a review outside the TUI screen is a numbered question of four outcomes — approve, keep
  planning, exit, revise — asked after the plan file and a digest of its title, first steps, and mode
  status, with the editor opened only when the human picks revise. A reply the options do not name is
  re-asked instead of being handed to the model as a refinement, and the editor's prompt follows the
  chat's language rather than being English-only.


- `wechat`: the bridge is bound to one Pi session and started and stopped by hand — `/wechat start`
  writes a `wechat` branch entry and opens the poller; `/wechat stop` closes it, releases the poller
  lock, and records the stop; and a stored account alone opens nothing. The binding follows a resume
  and a tree jump, `/new` starts unbound, a start whose account differs replaces a running poller so a
  fresh login takes effect, and `credentials.json` holds one account (an older account map is read as
  the one it was polling, then rewritten down to that account). Breaking: a stored account no longer
  reconnects by itself, `/wechat login` only stores, and a live `poller.lock` from an older version
  has to be cleared by hand.

- `test`: the run states one case budget — `test/helpers/budget.ts`, handed to every case by the
  preload and to the hooks through `check`'s `--timeout` — and every spawn watchdog is that budget
  less its reporting margin. So a bare `bun test <path>` budgets a case the way `bun run check`
  does, a starved git call or shell names itself instead of failing the case, and the three
  numbers tuned one at a time are one knob. The reach index behind `--changed` reads each module
  once instead of once per suite that reaches it (a 16 s walk is 0.6 s), and the wait-budget
  guard fails a case that writes its budget as a literal. CI runs Linux serially beside macOS —
  ubuntu's parallel job parked 33 minutes — and every job states `timeout-minutes: 20`.

- `check`: a change under `assets/` reaches the suites that read those bytes. The selection named a
  region by path (`ext:`, `lib:`, `script:`) and then fell back to the import graph, so a file a suite
  opens by name with `readFileSync` — `assets/cards/cards.css` — reached nothing, and an edit there ran
  only the package-level tests. `ASSET_SUITES` beside the layout declares those readers, and a
  directory nothing declares widens the run to every suite rather than narrowing it to none.

- `dev`: `bun run check --changed` runs the script suites for a changed path under `scripts/` that no
  suite is named after — the frame record `scripts/screens/frames.json`, which
  `scripts/screens/frames.ts` opens by path, or `scripts/capture/crop-title-bar.js`, which `osascript`
  runs, so no import edge reaches either and `scripts/screenshots.test.ts`, the suite that reads the
  record, used to be left out. The width comes from `SCRIPT_SUITES` rather than a declared directory
  mapping, the run says `unclaimed script: <path> > 9 script suites`, and a top-level
  `scripts/<stem>.ts` still selects only its own suite.

- `job`: a finished job's `logs` still says how many bytes its log dropped. The count lived only on
  the write handle, which settling the job disposes, so the post-mortem read — the one a short segment
  above all needs — reported a truncated log as complete; it moves onto the job's record now, so it
  survives the exit, a reload, and a peer adopting the record. A rotation whose stream had already
  errored reopens from the call that found it closed instead of arming a `close` that never comes,
  which left the writer rotating for good and dropping every later chunk without a way back.

- `job`: a `job.registryDir` that cannot be written no longer fails `job start`. The directory create
  and the `O_EXCL` id reservation both degrade to the plain allocation the module already promised, so
  a read-only registry costs the lock and the registry file rather than the job, which keeps running
  in-process.

- `wechat`: an inbound file reaches the turn as `[WeChat file: notes.pdf, 240 kB, application/pdf,
  saved to <path>]`, so the turn knows what it was handed before it reads the path — previously a name
  and a path only, and the size and type cost a `read` that then discovered it needed `read_doc`. Both
  facts are the saved bytes' own (`sniffFileMime` over `sniffImageMime`, the document containers, and a
  UTF-8 text probe; `formatSize` for the size), so a `report.docx` holding a PDF is named a PDF and a
  `type: 4` image is named `image/png` instead of staying an unlabeled path. A legacy OLE2 document and
  anything else unrecognized keep the name-and-size line rather than a guessed extension, and nothing
  becomes model image content on this path that was not one before.

### Removed

- **Breaking:** `wechat`: `/new` is no longer a chat command. It was the one entry that only refused — the chat is
  the Pi session it would replace — so the registry now answers `/stop`, `/cancel`, `/status`,
  `/history`, and `/help` alone, and a `/new` typed into the chat is ordinary text that reaches the
  agent like any other unknown spelling instead of a bridge bubble. The terminal's `/wechat new` still
  starts a fresh session, and the `newHost` and `newBusy` notices, both of which named an inbound
  `/new`, go with the command.

- **Breaking:** `wechat`: the per-sender machinery is gone — a Pi session per sender, `PEER_CONCURRENCY` and its fair
  queue, the per-peer interaction-channel registry, `allowedPeers`, `peers[].tools`, and
  `remotePrompts`, plus the peer argument on every verb. Only the account's owner is answered;
  `/wechat allow` and `/wechat reset` are gone, `/wechat stop` stops the bridge, `/wechat history [n]`
  prints this session's own messages, and `/wechat new` starts a fresh session from the terminal. The
  control screen is one conversation: account, connection, queued, the running turn, refusals, and
  the waiting prompt.

- **Breaking:** `wechat`: `/wechat pause` and `/wechat resume` are gone, replaced by the hand start and stop on a
  bound session. The `paused` bridge state, its warning chip, and the control screen's `p` key go with
  them; the screen's `t` key starts or stops the bridge, `credentials.json`'s account map and
  `activeAccount` pointer become the one stored account, and `/wechat stop` stops the bridge.

- **Breaking:** `wechat`: the chat's command registry is commands only — the `snippet` kind, `expandSnippet`, and the
  branch that expanded a body into the turn are gone, since none had a registered user, and so is
  `ownerOnly`, which could never fire: admission answers the account's owner or nobody, before a
  command is parsed. `/help` lists the commands without an “(owner only)” marker as a result.

- **Breaking:** `rewind`: the `/review` command is gone — the latest-turn changed-file list, the per-file diff, the
  file/batch revert, and the hunk checklist — with the modules only it read (`commands/review.ts`,
  `view/review-tui.ts`, `view/hunk-picker.ts`, `text/patch.ts`, and the runtime's `patch`,
  `numStat`, and `revertHunks` operations). `/rewind` keeps the timeline, the scopes, the path
  checklist, and the subset restore, so a revert is still one `/rewind` selection; a hunk-level
  revert no longer exists. Breaking for anyone who scripted the command.
- **Breaking:** `check`: the extension is retired — `run_check`, `/check`, its live run and failure screens, and
  the `check` section of `bytefly.json`. Breaking: a project that relied on detection or on
  `check.command` runs its check with `bash` (`bun run check`, `make check`), and a long-lived
  process belongs to `job`, which already owns attachment and a bounded log. The detection,
  parsing, and screen modules go with it rather than staying as a stub, so no tool name, command,
  or config key is reserved.
- **Breaking:** `board`: a finished card no longer records a commit it "landed" as — the `landed` field, the
  search of `HEAD` for a message naming the card, the record's landing row, and `logGrep` in
  `lib/git/` all go. A message that cites a card is a citation, not proof: a later `review #266 nit`
  was recorded over the merge that closed it. `done` still reads `✓ done by <owner>`, or
  `· closed by instruction`, and a card file that still carries `landed` keeps reading.

- **Breaking:** `plan`: `/plan share` and `/plan cancel` are gone, leaving `list` and `review` as the only reserved
  words. Sharing is the review page's — **Share**, **New link**, **Revoke** — and leaving without
  approving is `plan` action `cancel`, bare `/plan`, or `Shift+Tab`; both commands restated a control
  that already existed, and `/plan share` needed a review open on the local machine. Breaking: a line
  beginning with either word is a planning task again, as it is with `share the tokens`.

### Fixed

- `wechat`: the chat is no longer told to resend a file it cannot re-open. A repeat the CDN stored once
  gets its own notice — "WeChat kept the first upload of 1 attachment(s), so the same file cannot be
  opened again — send a changed copy (a zip of it works) or describe it." — counted apart from the
  ordinary `Couldn't open 1 attachment(s) — please resend or describe it.`, which still fits a transient
  failure. A message carrying both says both, on two lines.

- `wechat`: a file the peer sends twice is read the second time. The CDN keeps one blob per content, so
  a repeat arrives with a key that never encrypted it, PKCS#7 refuses the last block, and the terminal
  showed a bare `bad decrypt`. A saved file's name now carries `file_item.md5`, which is the same for
  both sends, so a repeat resolves to the copy saved the first time instead of being dropped; when no
  copy was kept, the notice names the server's dedup rather than the OpenSSL error. Images were never
  affected: `image_item.aeskey` survives dedup.

- `wechat`: an inbound image or file sent by a real WeChat client is no longer dropped as
  `WeChat media key is not 16 bytes.` Senders put `media.aes_key` on the wire as base64 of the
  32-character hex key, not base64 of the 16 raw bytes, and `decodeMediaKey` read only the
  latter, so it decoded 32 bytes and refused them; the key is now read in any of the three
  shapes, and the fixtures carry the wire's own so the inbound image and file lines are proved
  against it.

- `bytefly`: the settings stores are re-read before a write, so a settings file that stops being readable
  while the picker or the Settings section is open is refused instead of reported after the write — Pi
  takes a setter's value in memory and then drops it on the way to a file it cannot parse, which left the
  document holding a value the file never took. `SettingsStore.reload()` now re-reads both files and says
  what could not be read, replacing the snapshot `loadErrors()` took at screen open, and both the picker's
  `land()` and the app rows check it before calling a setter and again after one fails.

- `bytefly`: a picker write that did not land no longer leaves the settings store holding a value
  the file never took. Pi's setters change the document in memory before the queued write can fail,
  so `x` on that row afterwards found a phantom project override and wrote the cleared list — on a
  project file with no `packages` key, `packages: []` — reporting a change nobody made. The write
  now re-reads the document through Pi's `SettingsManager.reload()` on both failure paths, so the
  next toggle or `x` starts from what the file holds, and the fake store models its file so the
  case is covered rather than invisible.

- `board`, `team`: every door that joins the team now records what it asked and asks the bus
  before trusting it. `/board` no longer re-arms a mail watch the user turned off — a page open
  goes through the same once-per-session join a claim does, and renames the bus record only while
  it still holds another name, which is how the page takes the seat — and `/team join` records its
  result, so `/board status` reports a team joined through it. The bus's record is the fact behind
  all of it: a door asks only while no live record holds the session under the name being asked
  for and in this process (a second pane opened on one session id writes its own record, and its
  watch is not the other pane's), a rename repeats the watch that record names, and a record
  under the name answers a standing that failed, so a session joined through `session join` is
  left alone. `/board status`
  reads the record first — a watch turned off with `join({listen: false})` or the `/sessions`
  board reads `not listening` — and prints no team once the bus no longer holds the session,
  rather than a name no peer resolves. `lib/board/join.ts` is one `joinTeam` behind all four
  doors, `BoardSession.roster` is the one read of the bus's records, and each entry builds its
  team join once instead of once per module.

- `board`: `/board approve` and `/board review` tell the card's owner its gate was signed, so the
  person's door reads `#4 reviewed by you · told api-core` exactly as the tool's does. A command
  context cannot call a tool, so the sign's message asks the bus over `pi.events` on a send request
  `session-bus` answers — the transport `join` already had — and `sendOutcome` in the bus's protocol
  decides what a send is worth for both doors, so neither claims a message the other would refuse.
  Before, a person's sign reached nobody and the line said so, and the holder asked a lead for a
  review that already existed.

- `watch`: a stopped watcher stops consuming. Its child keeps delivering through the SIGTERM → SIGKILL
  grace, and every line of it was still counted: `linesRead`/`matchCount` rose after `Stopped w1`,
  the lines landed in `matches` and `logs`, the unreported-burst alert fired, and a `wake` watcher
  could start a triggered turn the user had just stopped. `consume` now drops a chunk for a watcher
  that is not running — the seam both `onData` and the file poller enter — while the partial line
  `stop` flushes before it flips the status still belongs to the running watcher, which is why the
  check sits there and not in `emit`.

- `board`: two sessions writing one card take turns instead of one silently overwriting the other. A
  `mutate` re-read the card, checked its revision, and then renamed a new file over it with nothing
  held in between: a peer's write landing in that gap was replaced by the older copy, and both calls
  reported success at the same revision. The read, the check, and the rename now run under one lock
  per card — `cards/.lock-<id>`, taken exclusively, waited for, and taken over once it is old enough
  that its holder died inside the window — so a peer either writes before the pass reads or after it
  writes. `drop` can no longer remove a note written in the gap, and the archive move cannot be
  overwritten by a note that carried the pile it read. Six notes fired at one card from three
  sessions now all land, where before one did.
- `plan`: a plan edited on disk under an open browser review now repaints the section outline with
  the body, so the sidebar lists the headings the file holds and each section's comment count lands
  in a link the reader can see. `renderAll()` rebuilds the rail before the frame — the facts and the
  section watcher both read what it makes — and `renderOutline` carries the current-section mark over
  the rebuild, so a live frame, a view switch, or a name change no longer loses "you are here".

- `memory`: an `update` whose `text` and `to` are equal reads the stores before answering, so it
  reports `Already set in project memory: <text>` only for a note that scope really holds. Before, the
  equal-text shortcut returned before any read: a note that was absent, or that lived in `global`,
  came back as a success the model had no reason to retry. It is now the same `No project memory note
  matches: <text>` error as any other miss, naming the other scope when that is where the note is,
  and an untrusted project still gets its own refusal rather than a miss.

- `subagent`: aborting a run, or letting its deadline expire, stops what the child started. A child was
  spawned into Pi's process group and signalled by pid alone, so a `bun test` or `npm install` a worker
  had launched outlived the run and kept writing to the tree — and a descendant still holding the output
  pipe kept Node's `close` from firing, so the SIGTERM → 5 s SIGKILL escalation hit a pid that was
  already gone and the run could wait indefinitely. The child now leads its own group through
  `lib/spawn.ts`'s `spawnOptions`, and both signals go to the tree (`kill(-pid)` on POSIX, `taskkill /T`
  on Windows), with the child alone as the fallback when it never got a pid. In the same pass a chain
  step's `{previous}` is capped at 24 KiB with the usual omission notice: the task is a single argv
  element, and a first step that printed more made the next one die as `spawn E2BIG` on Linux — over
  Windows' 32,767-character command line — instead of delivering its prompt.

- `session-bus`: `session inbox` shows every body whole, so a read no longer consumes a tail it never
  printed. An inbox line clipped each body to 400 characters (800 for a handoff) while the read deleted
  exactly the messages it had shown, so anything past the ellipsis was lost for good — the store keeps
  one file per message, and nothing told the sender. The 4,000-character ceiling now bounds how many
  whole messages one read takes rather than how much of one it prints, so a full-length body costs one
  call and short mail still fills a page: what the text showed and what the store deleted are the same
  set.

- `board`: a zero-padded card id names the card its digits name. The id a record carries is
  unpadded — the *file name* is what pads to four digits — but `normalizeCardId` kept the padding a
  caller wrote, so `list` with `card: "0004"` missed the board's own listing, the store's read (which
  pads the name back up) found the card, and one call answered `#0004 is archived; pass archived:
  true to read it` while the archive's read of that same id answered `#0004 is not in the archive.`
  Two reads by id, two contradictory answers, nothing written, so nothing self-corrected. One
  `canonicalCardId` in `lib/board/card.ts` is now the spelling rule, and the tool, `/board`, the
  `team` tool and `dependsOn` links all read through it.

- `file-browse`: `/browse <subpath>` serves when the session's checkout is reached through a symlink.
  The command resolved the subpath against the raw working directory and the containment check
  compared it with the realpath'd candidate, so on macOS anything under `/tmp` or `/var` was refused
  as “outside the served folder” — the shell's `/tmp/repo` is `/private/tmp/repo` to `realpath`. The
  root is now canonicalized once, before a subpath is resolved or a page mounted. `HEAD` of the live
  status stream also answers its head: the mount rightly attached no sink for a `HEAD`, and the server
  read the missing sink as a 500, so the head is decided before that contract for every page's stream.

- `question`: a Chinese batch reply is parsed in the format the zh prompt prints. The prompt separates
  answers with `；` and the parser split on `;` alone, so a reply copied from the prompt was one chunk,
  the single retry reprinted the same unusable format, and the model was told “User cancelled the
  question.” with `answers: []`. A separator now breaks the reply only where the next numbered answer
  starts, so `;` and `；` both work and a `；` used as prose stays inside its answer — the English
  answer containing a `;` also survives — and a fullwidth `：` after the number and `，`/`、` inside a
  multi-select value are read as their ASCII forms are.

- `bytefly`: a `Space` in Project scope writes the project file's own package list, not the merged one.
  Pi's `getPackages()` reads both files merged, so on a project with no `packages` key the toggle copied
  every personal package entry into `.pi/settings.json` — a file people commit — and wrote the toggled
  package without `autoload: false`, which replaced the personal entry instead of filtering it. `x`
  likewise clears the override out of the project's own list, where before it could carry a personal
  entry across. A write is also taken only when it landed: `flush()` never rejects, so a save the store
  recorded, or a settings file it could not read, is reported in the hint row and leaves the checkbox as
  it was, where it used to flip and say nothing.

- `plan`: a reviewer's page comments as herself. The island every page echoes carried the session's
  owner token, so a shared link's page posted with the owner's credential — refused by the route
  that exists for a reviewer, `Only a shared reviewer posts comments.` — and its event stream
  registered as the owner's tab, which kept a `revoked` frame from ever reaching her. The island
  now carries the token the request arrived with: the owner's page keeps the owner's, and a
  reviewer's link its own.

- `board`: a sign records a person rather than the pronoun. `/board approve` and `/board review`
  write the lead's name with `person: true` on the sign — the one name a card file can give
  somebody who has no session — so no card stores `you`, and the event the owner is told names
  the signer too. The identity a repeated sign is compared against is that name *and* the mark,
  so the person signing twice writes nothing and a session wearing the lead's label is still
  somebody else. `you` is left to the person's own line, `#4 approved by you`.

- `wechat`: a dialog's own option beats its dismissal words, so a plan review's third choice — 退出, or
  “Exit plan mode” — exits plan mode when it is typed on the phone, where the reply was read as a
  dismissal and silently kept planning, leaving only the bare `3`. A dismissal word the waiting list does
  not carry still dismisses, so a `question` option labelled 取消 and `worktree`'s `Cancel` are now the
  answers they look like.

- `wechat`: a sender's id and an account label are sanitized before they reach the terminal. The
  refusal notice, the `connected as` line, and a turn or session failure that names the sender no
  longer carry an escape through, and the login screen cleans the status, the error, and the URL it
  shows — its QR is drawn here and stays untouched.
- `wechat`: `/history` and `/wechat history` count an elided line in code points, so a long emoji
  message is cut without a broken pair, and a count of zero prints nothing rather than every line.
- `wechat`: every notice that reports a missing bridge names the step that is actually missing. A
  `/wechat stop` or `/wechat cancel` with no bridge says `/wechat start`, and a `/wechat login`
  before it when no account is stored, instead of a login that only stores one; the
  expiry notice, the one-line status, and the control screen's expired line say login then start; and
  `/wechat new` says the session it starts carries no binding.
- `session-bus`: the `session` tool's block reads what the board reads — its collapsed line is the
  board's own summary, so a gone session and a reader that has not joined appear as `1 gone` and
  `not on the bus` instead of a sentence that wrapped the line at 80 columns. An inbox read names
  the mail this build cannot read (a count collapsed, `Unreadable mail` expanded) instead of calling
  it an empty inbox, `send` heads the peers it reached with `Delivered`, a handoff is drawn with the
  delegation glyph rather than a plain message's, and an expanded message body wraps under its
  sender instead of being clipped to one line. All six actions have a gallery fixture now, so
  `test/tool-render.test.ts`'s width contract and the tool PNGs draw them.
- `wechat`: a poller that is alive and polling never loses its lock to a second session — the
  record is re-stamped on a 30 s heartbeat for as long as the poll loop runs, and the 120 s stale
  bar is four beats, so a poll attempt that outlasts it (a long-poll hold, then a batch whose media
  is still downloading) no longer looks like an abandoned lock. A poller that stopped beating — a
  crash, or a wedged process — is still taken over, and a heartbeat that finds a takeover aborts the
  parked poll so its batch is not handed over twice.
- `wechat`: a send's failure is now recorded where it happened. An attachment the peer accepted ends the
  one-notice outage window the way a delivered text already did, so one failed image no longer silences
  that peer's later text failures. A close that aborts a proactive `send_wechat` keeps the owner's reply
  token and leaves the last-failure report alone — the abort was not a refusal, and the next inbound
  message still has a token to answer with.
- `wechat`: a media cap is decided before the bytes are held. An outbound file is refused from its
  `stat` size instead of after `readFileSync` allocated it, and a CDN download is read under
  `maxMediaBytes` — a declared `content-length` up front, a chunked body as it arrives, with the
  read abandoned at the first chunk past the cap. A multi-gigabyte file or media download is refused
  rather than buffered and refused.
- `wechat`: a malformed project `pollHoldMs` keeps the inherited global hold instead of clearing it;
  only a numeric value below a second, an explicit `0` included, turns the requested hold off.
- `wechat`: an inbound message survives a kill, a close, and a poller error — a batch's cursor is
  persisted only after its messages reach a peer's session, so a download still in flight is read
  again instead of acknowledged and lost; a close that interrupts one leaves it to the next start
  rather than dropping it, and says so; a poll loop that dies stops the connection instead of leaving
  an `open` status over no poller; and a transport error is reported once per episode, not per
  two-second retry.
- `wechat`: a stop never outlives the turn it stopped. A stopped turn withdraws the dialog it
  was waiting on, so `/status` stops advertising a question nobody can answer and the peer's
  next message — including one in the same poll batch as a `/stop` — starts a turn of its own
  instead of being consumed as that question's reply; the same drop happens whenever a turn
  ends with a prompt still waiting. A stop that lands while the answer is being delivered no
  longer leaks into the next turn, which used to answer “stopped” without ever prompting.
- `job`: `clear` removes a job's log only once the stream that held it has closed — Windows refused the
  unlink on a file a descriptor still held, and a stream whose open had not landed recreated the file
  just after it, so a cleared job could leave a log behind. The second attempt rides the stream's
  `close`, and the ended stream is remembered after its handle is disposed.
- `job`: bytes a failed reopen could not write are counted as dropped and reported by `logs`, instead of
  a short segment reading as a complete log; a detached job has no parent stream and stays uncounted.
- `lib`: a published-state replay ignores a branch entry whose tool-result `details` is not a record
  instead of throwing on it — `lastGoal` threw a `TypeError` on a tampered session file, so a `plan`
  command reading the goal crashed rather than reading no goal. `lib/tool-result.ts` now owns the one
  scan behind `lastGoal` and `lastTodos` (the entry shape, the tool-result match, and the rejected
  call that is not a write), so the two replays cannot grow an arm the other lacks.
- `lib`: a summary that could not keep every cell now says so — `fitCells` ends the line with a `…`,
  reserved before the kept prefix is fitted and separated from it only when that costs no cell. A
  narrow dock summary or bytefly panel counts line no longer reads as the whole summary when the
  lane, the count, or the state was the cell that did not fit.
- `lib`: `worktree`'s registry holds no copy of the temp-then-rename shape any more — it points at
  `writeJsonFile`, which also refuses a value JSON has no form for (`undefined`, a function) with a
  `TypeError` naming the path, rather than writing the text `undefined` that the next read loads as
  an empty document, and removes its temp when the write or the rename fails instead of leaving it
  for the next write to reuse.
- `board`: a `list` draws its rows only when the block is expanded, so a collapsed block is
  the one line that counts the cards — the picture `docs/extensions/board.md` describes and the
  gallery fixture's own label promised. Before, `renderResult` asked `resultInput` for rows
  whatever `options.expanded` said, so the same listing drew identically collapsed and expanded
  and `board-round`'s `expanded: true` was inert.
- `board`: an expanded `list --round` block no longer draws an owner heading with no rows under it —
  an owner whose only card is finished keeps its round group so the text line can count what it
  finished, and that group has nothing to draw. The owner is still named by that line, and the
  finished card still appears once under `Done`.
- `wechat`: `credentials.json` can no longer read back as “not logged in” after an interrupted
  write, so a cut-short login no longer costs a fresh QR scan: it is written `0600` through a
  sibling temp file renamed over the old one, the same shape `state.json` took.
- `wechat`: `/wechat doctor` renders from the status view instead of re-deriving its facts, so the
  report and the control screen can no longer word one thing two ways. A CJK peer label now lines
  up with an ASCII one — the label column is padded by display width, not UTF-16 length — and a
  control character or escape sequence in a peer id or a server error no longer reaches the
  terminal. The per-peer cell reads `running 42s`, the control screen's wording, and the media line
  reads `refused 1 (bob)`, the summary line's.
- `lib`: `writeJsonFile` is the one atomic JSON write now — the two `wechat` files above, and
  `writeConfigFile`, which still writes the same bytes. One body instead of a copy per caller.
- `lib`: a `TailResult` heading after the first opens with a blank line, so the rail carries it
  through a gap and one group ends before the next begins. `board`'s round and a `session` status
  block no longer draw a peer's rows and the next group as one run under a muted label.
- `board`, `file-browse`, `plan`: one live-stream client for the three served pages, out of
  `lib/web`'s browser runtime, so the states have one definition. A dropped stream reads
  `reconnecting…` on every page and only a stream that did not come back reads `offline` and
  offers its reload — the board no longer has a chip that said `reconnecting…` forever with a
  reload beside it (and flipped back to `live · 2m` on its own ticker), browse no longer calls
  the server stopped on the first blip, and the review's chip gains the retry word its settled
  states still outrank. The same call now carries the page's token, which the client appends
  rather than each page splicing `?token=` into its own URL, and closes the stream on
  `pagehide` — the teardown only two of the three pages remembered, and the board none of.
- dev: the tool-render contract draws every gallery fixture's result at 80/48/40, collapsed and
  expanded, so the block a real transcript takes is bounded by the gate instead of only by the
  macOS release capture. Wiring the fixtures in found a stale one: `session-name` pictured
  `session({action:"name"})`, which `1776e54b` folded into `join`, so its block drew nothing and
  its call was one the tool refuses; it pictures the join now. No image is recaptured here — the
  gallery PNG for that block is regenerated with the release.
- `job`: a cleared job's log can no longer reappear. A rotation opens its next segment inside the
  close callback instead of on a later tick, so nothing is pending once the rename is done, and
  removing a job's files disposes its writer before unlinking them — the deferred open that
  recreated an empty `<id>.log` after `clear` has no window left.
- `wechat`: five small defects from the bug review. A long reply's chunks are cut in code points, so
  a surrogate pair is never split across two messages, and an inbound truncation counts what it
  shows the same way. A numbered part now budgets for its `[i/n] ` marker, so no delivered message
  is `maxReplyChars + 6`. A dialog that was cancelled or went inactive no longer answers a later
  `input` from the free text stashed for a `select`, and a prompt whose send throws settles instead
  of leaving the peer's messages unanswered until the bound expires. A lowered `pollHoldMs` tightens
  the poll watchdog again: the last server hint is used only for the hold it answered.
- `wechat`: a `/stop` — the terminal's `/wechat stop`, the chat's own `/stop`, or the control screen's
  key — that lands while the session is still opening is taken instead of answered with “nothing
  is running”: the turn never starts, the peer hears one stopped line, and the intent is dropped if
  the open itself fails. `state.json` is now written through a sibling temp file and renamed into
  place, so a write cut short can no longer leave a file that reads as empty state and takes the
  cursor and the remembered message ids with it — which replayed and re-answered messages.
- `wechat`: the poller lock is taken with an exclusive create, so two `pi` sessions starting at the
  same moment can no longer both claim one account and answer every message twice from two
  histories. A lock left by a dead or stale holder is still taken over, and a refresh re-stamps only
  a record that is still this process's — after a takeover it no longer writes its own pid over the
  new holder's, nor deletes it on the way out. The restamp lands by rename, so the lock is never
  briefly empty for a rival to read as free.
- `wechat`: a poller whose `poller.lock` a takeover replaced stops instead of polling the account
  beside the new holder. The lock is re-stamped at the top of every attempt rather than after a
  delivered answer, so a session that lost the account sends no further request and applies no
  response under a second cursor: the bridge moves the connection to `stopped`, drops the peer
  worker, and says `WeChat polling stopped: another Pi session took over the poller lock.` The
  `acquireLock` comment now states the one-read window its clean-up really has, instead of claiming
  the delete is conditional on the record it judged.
- `lib`: every enumerated tool parameter is its union again under `bun run check:types` — `plan`'s
  `action` and step `status`, `job`'s `signal`, `goal`'s `status`, `subagent`'s `agentScope`, and
  the eight other schemas built from `StringEnum`. Pi 1.5.0 types pi-ai's `StringEnum` against its
  own `pi-schema`, so a parameter built from it inferred as `unknown`, while Pi's runtime kept
  handing extensions TypeBox's `TUnsafe`; [`lib/host/tool-schema.ts`](./lib/host/tool-schema.ts) owns that
  type now, so the check passes against the pinned 1.4.0 floor and the newest published peers
  alike. No tool's schema JSON, and no tool's behaviour, changes.
- `test`: the `pi.exec` and render-context doubles carry what Pi 1.5 added (`truncated`,
  `keyText`/`keyHint`) in a shape the 1.4 floor still accepts.
- `wechat`, `team`: the two calls that wait on something outside the process say so while they
  wait — `send_wechat` reads `Sending…`, `team` reads its own verb (`Handing over…`, `Offering…`,
  `Asking…`, `Claiming…`, `Reclaiming…`) — with the live elapsed count `startToolProgress` and
  `elapsedSuffix` give the six tools that already used them. A send that outlasts a second also
  carries its duration on the settled line, so a slow network or a slow bus reads as slow instead
  of as a hung call. The argument-only refusals still draw no live line, and no other tool changes.
- `lib`: an open event stream keeps itself alive. The sink writes a `: keepalive` comment every
  20s, which the shared client's `EventSource` skips, so a board left open overnight or a review
  borrowed over the LAN is no longer dropped as an idle connection while its chip still says live;
  and the head's `retry:` hint doubles per failed connect from 2s to a 60s cap instead of asking a
  server that stays down every two seconds per tab. A stream that delivered any frame — the
  keepalive included — starts the ladder again, and a second tab is not an attempt.
- dev: a running gallery fixture draws the elapsed number its label promises, so the picture
  matches the block a session shows. `elapsedMs` seeds the call's clock and `fixtures/state.ts`
  is the one owner that turns it into Pi's render state, shared by the gallery and the render
  contract, which now asserts the number. `read_doc-running`, `send_wechat-running`, and
  `team-assigning` were drawing their verb alone because a cold `state` started the clock at
  `0ms`. The frame benchmark leaves the running fixtures out of its session: a partial
  renderer may draw a live elapsed number, which the repeat-frame gate would fail. No
  image is recaptured here.
- `wechat`: the queue-full line is per flood, not per connection. A peer told once that the queue
  was full was never told again for the rest of the connection unless a turn settled after the
  queue emptied, and a burst whose media downloads all failed — or a `/stop`, which drains what
  was queued — emptied it without one. `intake` now re-arms the line on the first message that
  finds room, so the entry it suppresses on lives exactly as long as the queue stays full.
- `wechat`: a message carrying media is never read as an answer to a waiting prompt, and `/stop`
  reaches a message whose media is still downloading. Intake kept media out of the command path
  only, so a photo sent at an `editor` prompt was handed over as its empty caption — which an
  editor reads as cancel — and `resolveMedia` never ran, so the attachment was never fetched and
  the peer was told “That turn finished without any text to send”. A message with nothing to read
  (a video, or a voice note the server gave no transcript for) is answered with its own notice
  before the prompt is consulted. `admission` gives each message a liveness token and gains
  `drain()`, so a stop takes the reserved slots and the download in flight with the worker's
  queue and reports them in its dropped count, and the queue depth the control screen, `/status`,
  and `/wechat doctor` show counts those slots too — a chat fetching a photo no longer reads as
  idle.
- `worktree`: `exit` deletes a branch only when it has counted that branch's commits against the branch a
  merge would land on, and keeps it when git could not answer. The count came from the worktree's `HEAD`
  against the commit recorded at entry, while the branch deleted was the recorded one, so a detached
  `HEAD` — a bisect, or a second branch checked out here — made a branch holding commits look empty and
  `git branch -D` took them, with the handoff line right after still reporting them as ahead of `main`.
  A refused count read as zero for `exit` and `prune` alike, and a worktree rebased onto a newer base
  counted the base's own commits as its own and was kept forever. Both sides now read one count, taken
  before the delete: the handoff says a branch it could not count instead of printing none of them, and
  the status list no longer claims `merged` from a count that never came back.

- `web-access`: `web_fetch` keeps a table row's cells apart, one row per line (`Ada | 42`), where
  `<td>`/`<th>`/`<tr>` openers used to vanish and the cells ran together as `Ada42`. An image
  wrapped in a link keeps its caption (`[Chart of retries](url)`) rather than collapsing to nothing,
  since the anchor's text was read before the image's `alt` was. And a tag's attribute span skips a
  quoted `>`, so `<a title="a > b" href=…>` no longer ends at the `>` in the title and spills
  `b" href=…>` into the page as text — the shared `stripTagsAndDecode` reads it the same way.

- `plan`: a browser review asks `serve` for its prefix under the session that opened it, so the review
  answers on that session's one port instead of under an empty id. The id was declared and read but
  never assigned, so the mount was filed under no session: the footer's `◉ <port>` chip never appeared
  for a review, the port pin and the repository's own port were read from the process's working
  directory rather than the session's, and a second session in the same process could land on the same
  socket. `session_start` now records the id before anything can ask, as `board` and `file-browse`
  already did.

- `plan`: a re-approval replaces only the todo items its own approvals appended. The record it kept was
  every step the plan listed, the ones already in the list included, so an item the reader had written
  whose text merely matched a step was treated as the plan's own and deleted when a refinement renamed
  that step; the verification item was never recorded at all, so refining `## Verification` appended
  another `Verify:` item on every approval. The record is now what the merge appended plus what an
  earlier approval seeded and still owns, a step the list already held is never claimed, and an
  unchanged record writes no branch entry.

- `plan`: the review page's live refetch keeps its sentence. It called `renderFacts()` with no
  arguments beside a four-argument declaration, so the repaint threw on its first line, the refetch's
  own `.catch` swallowed it, and neither “The plan changed on disk; showing the new version.” nor
  “Updated with a new comment.” ever appeared — the body had already repainted, so the page read as
  one that simply said nothing. Two more calls in the same bundle dropped the plan element the same
  way: the refetch's draft guard never fired, so a frame arriving over a half-written comment
  repainted the composer away, and `typingOf()` never found the line the composer hangs under, so no
  keystroke reached the tab's draft and a reload lost the text. `test/helpers/bundle.ts` now scans a
  served bundle for a bare call to a helper that declares parameters, and three browser cases drive
  the plan frame, the draft refusal, and the reopened composer.

- `team`: a round whose message landed and whose card write then threw says both halves. `assign` and
  `offer` wrapped only the send, so a store write that threw (`EACCES` on a read-only board directory,
  a rename `EPERM`) fell through to the tool's own `catch` and became a bare `Error: <reason>` with no
  card in the details — while the peer already held `#4 is yours`, and the retry the bare error invited
  was refused as held by the peer that had been told the card was its. Both verbs now report that write
  as the one half-apply no rule refused: the error names the send, carries the card as the board reads
  it now plus the peers the message reached, and sends the lead to the card before acting again. One
  helper keeps the re-read, so a store that will not answer falls back to the card the message was
  written from.

## [0.24.0] - 2026-11-02

### Added

- `dev`: the `bun run` surface is one set. A name is a verb when the verb is the whole errand
  (`check`, `format`), or `<verb>:<target>` when it is one member of it, and no value calls
  another script: `screenshot:tools` and `screenshot:tool-pngs` used to run `tools:render`, so
  `package.json` could not say what they did. `test` → `check:tests`, `typecheck` →
  `check:types`, `format:check` → `check:format` — the three things `check` already ran, named
  as its members — `tools:render` → `render:tools`, `screenshots` → `capture:screens`, the
  five `screenshot:<page>` → `capture:<page>`, `screenshot:tools`/`-tool-pngs` →
  `capture:tools`/`-tool-pngs`, `compat:versions` → `report:versions`, `release:notes` →
  `report:notes`, and `config:migrate` → `migrate:config`. No aliases are kept, so every
  `bun run` in a note, a script, or a habit is one of the nineteen. Two entries are pruned
  rather than renamed, because neither earned a row: `probe:wechat` (a one-off long-poll
  diagnostic beside the extension's own doctor) and `bench:start` (an ungated pre-release
  reading that needed a model in the developer's settings; its `[Unreleased]` bullet and its
  `What a start costs` section go with it). `test/scripts-surface.test.ts` pins the verbs and
  the rule that a value names the file it runs, so the next command cannot be a ninth spelling.

- `dev`: a red `bun run check` names its failures. The test phase now also writes bun's JUnit
  report to `.pi/cache/test-report.xml` (`--reporter=junit --reporter-outfile`, a second
  artifact — the console output is unchanged), and on a failure `scripts/junit.ts` reads it into
  one line per case — `scripts/check.test.ts:288 — scratch > red on purpose (0.00s)` — under the
  run's counts and wall time. A gate that fails is the state a model reads most often, and it
  was prose plus an exit code; exit codes are unchanged, the report is removed before each run so
  it is never an older one, and a suite that could not be loaded (bun writes no report for it) is
  named as such instead of reading as a clean run.

- `team`: `assign` and `ask` join this session to the team once, under the label it already
  writes cards as. `session-bus` records a sender and arms no watch, so a lead that only ever
  ran the round was on the bus and not on the team: the peer's reply landed in an inbox
  nothing reported, and `/team` listed the lead as not listening. A refused call joins
  nobody, `claim` shares the same ask-once standing, and the prompt guideline that told a
  model to open the board first is gone with the gap.
- `board`: a card closed outside the gate can be signed after the fact. `review` takes
  `override` — one line saying why, which signs a card that is already `done` and carries no
  sign — and the sign keeps that line in `byInstruction`, so the card's reason line and its
  `reviewed` rung, the dialog, and the rollup's done count (`3 done, 1 by instruction, 2
  archivable`) all say `closed by instruction` instead of leaving a forced close
  indistinguishable from a signed one. The person's door is `/board review <id> --override
  <why>`, and the reason is kept as typed rather than lowercased with the word. It is
  refused with no reason, on any lane but `done`, and over a sign that is already there, and
  absent means signed through the gate — so nothing older needed migrating.
- `dev`: `bun run bench:load` reports what a load costs, per extension — the
  modules its entry statically evaluates at registration, how many of them are `lib/`, how
  many another entry pays again, and what that graph costs to import with the host packages
  warm. Pi imports each extension with its own module cache, so the package evaluated 737
  local modules over 392 distinct ones when this landed; the graph is gated per entry in
  `test/dependencies.test.ts` (the one total became one budget per extension, so an entry
  that grows can no longer be paid for by another's deferral), and the timings stay a
  pre-release reading.
- `team`: a fifth action, `ask`, sends one peer a question as the bus's `ask` kind and
  reports what happened to it — `Asked billing-core.`, or the peers that will read it at
  their next turn instead of being woken. It writes no card and waits on nothing: the reply
  is an ordinary `session send`, so a lead can ask how work is going without spending its
  turn, and `question` defaults to asking that. `card` is optional in the schema for the one
  verb that takes none; the four card verbs keep their own refusals.
- `file-browse`: an open page follows the session's worktree switch. `enter_worktree` and
  `exit_worktree` re-root the running page on what a fresh `/browse` would serve — the same
  URL and port, a `/browse <path>` subfolder kept under the new tree when it is there — and
  the page reloads onto it, instead of serving the checkout the session left until `/browse`
  runs again. The notice rides the page's own stream, so `live: false` serves the new root
  from the next navigation; the channel moved to `lib/events.ts` so both extensions compile
  against one name.

### Changed

- `subagent`: the background surface loads on first use. `background.ts`, `commands.ts`, `ui.ts` and
  the three `lib/` modules only they reach were imported at registration, so every session paid for
  the runtime, the chip and the `/agents` board even if it never delegated in the background. A new
  `surface.ts` keeps `/agents` in Pi's palette — a command registered later never reaches it — and
  imports the stack when the command or a `background: true` call first runs: the entry's graph falls
  37 → 31 modules, `ENTRY_BUDGET` drops to the measured count, and the three modules are named in
  `DEFERRED_FROM_REGISTRATION` so a static re-import fails the gate.

- `board`: the person's sign door matches the tool beside it. `/board`'s completion is
  case-insensitive, because the handler already lowercases what it parses — `/board St`
  offers `status` and `stop` instead of nothing. A `/board approve|review` whose board read or
  file write throws is a line in the error tone (`board: approve #4 failed — …`) rather than a
  raw command error. And a sign on somebody's card says on its own line what the guide
  documented and the transcript never showed: `#4 approved by you · api-core was not told (a
  command cannot reach a peer — it reads the sign on its next list)`. That second half is
  `notToldLine` in `lib/board/lead.ts`, which the tool's `announce` now builds too, so the two
  doors cannot drift.
- `plan`: the browser review wears the served pages' one chrome (`lib/web`) instead of its own
  header. The kit toolbar carries the plan's H1 as its subject with the plan file on the
  hover, the live chip painted by the shared `paintLive` (`connected · 3 comments`, in the
  words this page already used, lowercased like `board`'s `live · 3m`), the status line, and
  the shared keys and theme buttons; a `.bf-app__bar` under it holds Share, Approve & run,
  Save feedback, and Back to Pi; and the footer names the plan file, which rides the island
  as `ReviewPageData.path`. A stale page — a stream that has gone, or a save that met a plan
  changed on disk — reveals the kit's `⟳ reload` chip instead of a button the client built,
  and the page's own header rules and their two media queries are gone. The panel is now the
  reader's: an owner gets a finish block naming the two decisions, the step meter, and the
  comment count; a reviewer gets the name their comments are signed with and the count, and
  no approval facts; and both get the kit's segmented All/Changed/Comments switch. A clicked
  outline section is marked current at once, so a plan short enough not to scroll still
  answers the click.
- `board`: a page frame reads the board once. `store.scan()` answers the cards, the files it
  refused and the bytes they occupy — the size comes off the read that was already made — so
  `viewOf` no longer follows it with `bytes()`, which re-`readdir`ed `cards/` and `stat`ed every
  file whose contents the scan had just read. Measured here at 200 cards, one frame went from
  11.78 ms (`scan` 8.27 + `bytes` 3.86) to 8.4 ms, and it runs once a second for every open tab
  until the page stops. `bytes()` leaves `BoardStore`: `list` and `skipped` were already the
  scan's two halves.

- `dev`: `bun run check` and `bun run check:tests` are one command with a scope, and the check's three
  phases run at once through `scripts/check.ts` instead of in a chain — so the gate costs what its
  longest phase costs, 30.4 s on an 8-core machine measured while the box was busy against
  48.7–55.5 s for the old chain, and the test worker count still comes from the cores capped at
  the four `test/README.md` documents, because seven broke two wall-clock budgets on a loaded box
  (`job`'s shell-exit budget moved 10 s → 25 s for the same reason). The tests a run covers are a
  flag rather than another script name: `--static`, `--serial`, `--watch`, `--ext <name…>`,
  `--lib <area…>`, `--root`, `--slow`, or `--changed [--base <ref>]`, which runs every suite whose
  static imports touch a changed file, plus its region's, plus the package-level tests always, and
  everything when a shared path changed — printing why before it runs, so a narrowed run is
  auditable. One extension is 17 suites instead of 264 files, and `--slow` derives the gated git
  suites from the tree rather than naming them. `test:serial`, `test:watch`, `check:static`, and
  `check:serial` are **removed**: use `bun run check:tests --serial`, `bun run check:tests --watch`,
  `bun run check --static`, and `bun run check --serial`.

- `question`: the tool is renamed from `ask_user_question` to `question`, so the wire name
  matches the extension, its docs page, and the one-word domain names `todo`, `goal`, `job`,
  and `subagent`. Plan mode's read-only policy and rewind's never-snapshot policy carry the
  same constant, so both follow; a pinned `--tools ask_user_question`, a saved child allowlist,
  or a prompt that spells the old name must be updated. The parameter shape, the questionnaire,
  and the tool's "Other (type something)" row are unchanged.
- `board`: the tool's always-on text drops from 8,156 to 7,097 characters (~2,039 → ~1,774
  tokens), and the 1,059 that left were the four guidelines that restated the same tool. "A
  blocked card resumes in `plan` …" is the `blocker` parameter's sentence, `dependsOn`'s refusal
  is its own parameter's, "a card's steps belong in `todo`" closes the description, and "`paths`
  are hints … not claims" closes the `paths` parameter — each is still stated once, where the
  model reads it. The three surviving bullets keep what is said nowhere else (design in plan
  mode and the approval gate, note each phase and release what you stop holding, a `handoff` is
  your work now), the one uncovered review fact — the sign lands in the owner's inbox — moves
  into `review`'s action doc, and `test/prompt-budget.test.ts` sums the description, snippet,
  guidelines and schema into a ceiling so the next restatement fails instead of accumulating.
- `wechat`: the bridge start is deferred off the first frame and kept in one promise its
  readers join. Opening the bridge loads a module graph and logs in over the network, and Pi
  awaits every `session_start` handler; `/wechat` and `send_wechat` now wait for the start
  instead of finding no bridge, and `session_shutdown` awaits it before closing, so a bridge
  that lands after a shutdown is closed rather than left polling.

- `bytefly`: the `/bytefly` panel's listing, price report and theme names load when the
  command opens a surface, not on every start — `panel/kit.ts` is imported on demand, so the
  registration graph drops six modules (92 → 86, and the package 737 → 731 evaluations over
  387 distinct ones, gated by `ENTRY_BUDGET`). The win is deterministic and small in wall
  clock: a start here reads ~225 ms of import either way, because six modules are ~0.3 ms
  each and the reading's spread is larger than that.
- `plan`: the browser review's owner-only routes answer on the machine serving it. Approve,
  cancel, save feedback and the share controls were guarded by the token's role alone, so a
  reviewer holding a shared LAN link — and the owner token with it — was one `roleOnly` check
  from approving the plan. `lib/http` now carries the socket's peer address on the request
  (`LoopbackRequest.remoteAddress`) and `isLoopbackAddress` sits beside the other shared
  guards; the router refuses an owner route from anywhere but `127.0.0.1`, `::1`, or a
  v4-mapped `::ffff:127.0.0.1`, with `undefined` refused too. Reviewer routes, the page and
  its two constant scripts keep answering over the LAN, which is what sharing is for.
- `plan`: the guide's claims match the code, and two review-page gaps close. `docs/extensions/plan.md`
  now counts the thirty suites the manifest declares, names the exit control as each
  surface carries it (`x exit plan`, `3 exit`, **Back to Pi**), says the browser review needs
  `serve` loaded, splits the refusal-details row around the two refusals that carry state on
  purpose, and states in Security that `plan` action `cancel` is model-callable and restores
  write access with no approval. The review page compares its owner token with `tokenMatches`
  instead of a `Map.get`, walking the table without an early return; its two constant scripts
  stay answered before the token gate, now with the reason in the code and in
  `docs/security.md`. Two integration-point cleanups ride along — `CLIENT_JS_PATH` beside
  `THEME_JS_PATH`, and one `settleAnnotations` for the parse-then-save block three routes
  shared — with every refusal sentence unchanged.
- `watch`: the watcher table has a bound. Only running watchers were counted, so a session
  that watched one command after another grew the table for as long as it ran — each finished
  record still holding up to `maxMatches` matches and `maxLogLines` raw lines — until someone
  called `clear`. `maxRecords` (default `50`, clamped `1`–`1000`) is the table's own limit:
  past it, `add` drops the oldest finished watcher. A running watcher is never evicted;
  `maxWatchers` remains its bound.
- `test`: the board page's two idle-grace cases fire the grace instead of waiting for it. Both
  graces are wall-clock timers (a minute after the last tab, two minutes for a page no tab
  ever opened), and the cases awaited a notification under a two-second `waitFor` budget —
  an injected twenty milliseconds turned into a bet on machine load, which lost on a loaded
  box. The mount now takes the one-shot timer its grace is armed on (`MountSpec.timer`, the
  seam `idle` already had), the page hands it down, and the cases fire the arm the page took;
  the waits that remain are for the immediate aftermath — the tab's close, the notice — not
  for the grace. The two cases moved to `extensions/board/page-idle.test.ts` when the suite
  bar said the file could not grow.
- `board`: the rollup's `idle` group is `unwritten`, because that is what it measures — an
  `execute` card whose file nobody has written for 30 minutes — and next to `blocked` and
  `done` the old word read as "somebody is available", an invitation to reclaim work in
  progress. The headline and its group line say `unwritten`, `board list` with `round: true`
  heads the section `Unwritten`, and the page's queue row says `no writes for 2h` where it
  said `no touch for 2h`. `idle` is left with one meaning: a session holding nothing, in the
  roster rows. Card files, lanes, and the reclaim path are untouched.
- `board`: every surface that names a session says what it is holding. `/team`'s presence
  line prints `live: helen — #162 plan · gone: dan — #1 execute +1`, and the Team tab's
  teammate row says `#162 plan` (or `#162 plan +2` past the first, `idle` when it holds
  nothing) where it used to say `3 held` / `no cards`, so a session holding one card and one
  holding nothing are read apart instead of both reading as present. The phrase is
  `lib/board/round-text.ts`'s one body, which the page receives as text; the bus is
  untouched, because a session's liveness is its own diagnostic and not the board's store.
- `test`: `serve`'s two port cases ask the machine what is free instead of asserting a number
  they do not own. The project's number is a hash into a band shared with whatever else
  runs here — this machine's dev servers sit inside 4780–5779 — so the case that asserts
  it now picks a project whose number is free, and the registry's first-bind case takes
  its port from the kernel rather than the literal `53_410`, which Linux's ephemeral
  range covers. A band nobody can free fails naming the band and the tries, rather than
  as an expected/received mismatch.
- `dev`: a terminal capture starts on the theme's canvas. The crop took 28 of
  Terminal's 32-point title bar, so every terminal asset carried a light seam down
  its top row — six device pixels of white and two of a 230 hairline, four points
  of the bar — which read as a bright edge once a frame was scaled into a card. The
  crop now reaches the frame and refuses a capture whose top row is not the canvas,
  so a macOS that grows the bar fails the capture instead of shipping the band, and
  every terminal frame is recaptured. `shots/video.ts` drops its `TOP_TRIM = 8`
  workaround with them, and `assets/video/demo.mp4` is re-montaged — the three
  browser slides in the storyboard stop losing eight real pixels too.

- `rewind`, `memory`, `job`, `session-bus`: a reload no longer waits for scans nobody has read yet. `rewind`'s snapshot refresh and
  stale-index sweep, the bus roster, the job registry and `memory`'s store read are now
  started at `session_start` and awaited by the surface that reads them — the first turn, and
  the tool or command that can arrive before one — so the work runs beside the rest of the
  reload instead of blocking it. The report channel keeps its ordering: the trigger arms when
  a runtime's load lands, and a load that fails is armed anyway and reported at the first
  read rather than as an unhandled rejection.
- `session-bus`: an `inbox` read is bounded by what it can put in a context, and consumes
  only what it shows. Every body was rendered whole — the default 20-message read of
  4,000-character bodies was 80,430 characters, 200,000 at the maximum limit, and the notice
  for the same burst is 1,191 — so `inbox`, the surface the prompt tells a model to run, was
  the one with no ceiling. A body is now clipped (400 characters, 800 for a handoff, never
  less than the notice already showed) and the read stops at 4,000 characters; the mail past
  that point, or past `limit`, is named in one `… N more in the inbox` line. Because a read
  deletes, the tool peeks at the front of the inbox and then consumes exactly what it rendered,
  so the tail is true: the next `inbox` returns the rest, and a ceiling can never be mail
  deleted unseen. The clip rule moved to `format.ts` so the notice and the inbox cannot drift.

- `lib/web`: a served page's chrome is three rows deep and the kit draws all of them. The
  toolbar is the lockup, a subject that grows and truncates its head (`pageSubject`), the
  page's own facts as chips (`.bf-toolbar__facts`), and the app's chrome — the key sheet and
  the theme toggle, borderless and muted, so `?` stops reading as one of the page's buttons
  (`toolbarChrome`, `keysButton`). A page's own controls get their own row (`.bf-app__bar`),
  and the footer is one facts line (`pageFooter`) that wraps rather than cutting a sentence
  in half. The live state is one pill (`liveChip`, `reloadChip`) painted by one body
  (`paintLive`, spliced through `CLIENT_RUNTIME_JS`), because the board and file browse had
  each written the tone rule, the border, and the `?` button for themselves.
- `board`: the toolbar keeps identity, state, and chrome, and the Board|Team switch, the done
  meter, and the filter move to a bar under it — so the meter shows from three cards up at
  any width instead of vanishing below 1180px, where it had no room. `read-only` is stated
  once, in the header, as a chip; the footer names the store from the document, so a slow
  frame no longer leaves it blank. The live state is the kit's chip, its `live · 3m` age is
  the tooltip, and a stream that has dropped reveals `⟳ reload` (`run /board again if this
  does not clear`). The status line is no longer a live region: it repainted an age every
  minute, and the reload is the part a reader can act on.
- `file-browse`: the live chip is the kit's, and the server's `up 2m 14s · 37 requests`
  accounting moved from the footer line into its hover; `offline` now reveals the reload
  control, which used to appear only when the listed folder changed. The footer is the
  page's facts alone — `read-only` and the live line are gone from it, the first because the
  header chip owns it — and the served root is the toolbar's subject, truncated from the
  head so the folder being read survives.

### Removed

- **Breaking:** `subagent`: four built-in agents nothing in this repository's workflow reached for —
  `tester`, `debugger`, `documenter`, and `researcher` — leaving `explorer`, `planner`,
  `reviewer`, and `worker`. Each restated a surface the session already has: `tester` and
  `documenter` are `worker` with a sentence, `debugger` is `reviewer`'s read-plus-bash
  allowlist, and `researcher` is what a `readOnly: true` run already gives every agent
  (`web_search`/`web_fetch` are in the reader set). The always-on description names four
  agents instead of eight. Nothing is lost for a caller who wants one back: a user or project
  agent file of the same name merges over the built-ins (`agentScope`), which the External
  agents section of the extension's page describes.
- **Breaking:** `subagent`: the optional transcript store. `transcripts`, `retentionDays`, and `maxRuns`
  are gone with `transcripts.ts` and the session-start prune: a run's output already lives in
  the tool result and in the session's own record, nothing else read `<agent-dir>/subagents/`,
  and the store was off by default. The config keeps `timeoutMs` and `backgroundMax`.

### Fixed

- `subagent`: a deadline or abort really kills the child. The SIGKILL escalation asked
  `proc.killed`, which is set when a signal is *sent* — so a child that ignores SIGTERM stayed
  alive, `close` never fired, and the run hung past its deadline with no timer left. Liveness is
  now the close itself, and the escalation re-arms rather than stacking a second timer.
- `subagent`: a chain's `{previous}` is inserted verbatim. It went through `String.replace`'s
  replacement syntax, so a previous step that printed `$&`, `` $` ``, `$'`, `$1` or `$$` mangled
  the next step's task — a diff or a regex in a review chain did it routinely.
- `subagent`: child-authored text cannot drive the terminal. `stopReason` and `model` were
  interpolated raw into the result block while every sibling field was sanitized; both now pass
  through `sanitizeLine`.
- `subagent`: project agents are found only between the session cwd and its repository root. The
  walk ran to `/`, so a `.pi/agents` in a parent checkout was pooled as project agents — and the
  trust gate, which vets the session's own project, never saw it.
- `subagent`: a session reset aborts the runs it ends and tags each with a generation, so a
  child that settles after the switch cannot finish a run that reused its id or free its slot.
- `subagent`: the `/agents` detail pane follows a run that finishes under it. Its facts and
  subtitle were captured when the pane opened, so status stayed `running` and the duration grew
  without bound. The shared `dock-screen` re-derives both from the row, which `/jobs` and
  `/watch` panes get too.
- `subagent`: the background surface survives a second session in one process. A reset emptied
  the runtime's listeners while the surface kept its stale subscription, so the footer chip
  stopped painting; a failed build is retried instead of poisoning every later call, and a
  shutdown clears the session context even when nothing was built.
- `subagent`: an aborted run publishes its usage. The abort rejected the call before
  `subagent-finished` was emitted, so a child that had spent tokens vanished from the delegated
  roll-up; the partial result now travels on the error and is published before it is rethrown.
- `subagent`: a refused background call is an error. "Too many background runs" and "Unknown
  agent" returned a normal result, so a model planned on a run that never started.
- `subagent`: one very long output line no longer takes the collapsed block. Collapse cut by
  line count only, so a single 50 k line rendered whole and offered no expand hint; each
  collapsed line is clipped to a character budget and the hint appears.
- `subagent`: truncating a large output is linear and byte-safe. The old loop re-measured the
  whole string once per removed character and cut by code units, so a 50 KiB CJK result blocked
  the host for ~200 ms and could end mid-character; it now cuts the UTF-8 buffer once, on a
  character boundary.
- `subagent`: a string `offset`/`limit` in a printed `read` call is ignored instead of
  concatenated, which rendered `read a.ts:10-104` for `{offset: "10", limit: 5}`.
- `subagent`: markdown discovery is deterministic. Files load in name order, so two files
  claiming one agent name resolve the same way on every filesystem, and a blank `name` or
  `description` is skipped like a missing one.
- `board`: `/board stop` clears a watched note whose file is already gone, instead of keeping
  the reference and printing a line that cannot be true. A clean exit by the serving session
  takes its note with it while a viewer still holds it, and `dropStale` cleared the reference
  only when `clearPointer` said it had removed the file — so a note that was not there left the
  reference standing, `/board status` kept naming a page nothing answers, and `/board stop`
  answered "nothing to stop here — <seat> is answering on :<port>" about the page it had just
  proved dead. Dropping a note now answers what happened (`dropped`, `live`, or `gone`), the
  reference goes unless the page came back, and only a probe that answered is called answering —
  the gone note reads "… 's note for :<port> is already gone".
- `board`: a `/board` that fails after its port is bound gives the prefix back. `start()`
  mounted the page and then wrote the note beside the cards, and only then recorded what it had
  started — so a write that failed (a board directory that cannot take the note) left `/board`
  mounted on the session's server, the socket bound and the frame ticker running for the rest of
  the session, while `/board status`, `/board stop`, and shutdown all read nothing to close: every
  later `/board` was refused as already served. The page is recorded the moment it has a mount, so
  the one close all three doors use owns it and the catch that reports the failure runs it.
- `board`: a claim joins again when the bus no longer holds the session. The join was asked
  once per session off the standing alone, and a standing stays `ok` after `bus.stop()`, after
  the TTL ended the record, and after a `/resume` took the seat — so the next claim wrote a
  card under a name no peer resolved. Being on the team is now the roster's answer: a `live`
  record for this session id keeps the join it already made, anything else asks again under
  the label the card is written as (one rule, `lib/board/join.ts`, for both `board`'s claim and
  `team`'s), and a mail watch the user turned off with `/session listen off` stays off through
  that re-ask — the choice is repeated, not treated as a broken join.

- `session-bus`: an inbox is read in the order its mail arrived — the file's `mtime`, with the
  name settling a tie inside one filesystem tick — instead of by the id, which carries the
  sender's clock. A peer whose clock runs ahead no longer writes mail that sorts behind a backlog
  and waits there, and a read page is no longer re-sorted by the sender's `at` after the walk had
  already chosen it, so what `inbox` shows is the front it deleted.

- `board`: an `archive` result states its own outcome, so a two-line transcript is no longer a
  count. `collapsedLine` fell through to `0 cards` for the no-op (`archive card:"1"` twice) and
  for the empty sweep, and drew even a sweep that failed on `#3` as its moved count alone,
  because the details carried only `archived`/`failed` and neither was drawn. The details now
  hold an `archive` outcome — `moved`, `kept`, `failed`, and the `already` a repeated call found
  — and the collapsed line names each: `#1 archived`, `#1 already archived`, `2 cards kept:
  still waited on`, `#3 not archived`, or `no finished cards to archive`. A sign's
  `told`/`was not told` sentence, which only the text carried, is a details field too and is
  drawn after the card and the actor.

- `board`: an all-archived board says "No open cards." instead of "The board is empty.".
  `formatBoard` picked its empty sentence on the hidden done cards alone, so a board whose every
  card had been archived printed "The board is empty." directly above "1 card is set aside in
  the archive; pass archived: true to read it." A card file this build refused is accounted for
  the same way, which is the state its own note under the line already names.

- `team`: the `offer` verb's description and its `action` parameter say it *records the offer*
  instead of "writes nothing". The shipped path calls the store, which sets `offeredAt` and
  bumps the card's `rev` and `updatedAt` — only the lane and the owner stay put — so a model
  planning against "writes nothing" read an offer as a free probe and could not see the write
  it makes. Both surfaces now say the moment is recorded and why, and a case in
  `extensions/team/tools.test.ts` fails if either drifts back.

- `team`: `assign` refuses a card the peer already holds instead of sending a second
  handoff for it. The rules answered `{ changed: false }` for the session a card already
  belongs to — a no-op chosen so an id-named holder got the same answer as a label-named
  one — and `assignCard` sends before it writes, so the no-op still spent a message: two
  assigns to one peer sent two handoffs and both read `#1 handed off to billing-core`. The
  holder is now refused like a third party (`#1 is already billing-core's.`, beside
  `#1 is held by billing-web.`), so `mayOp` refuses before the send and both doors answer
  alike.
- `session-bus`: a message file this build cannot read is reported, not deleted. The
  consuming read used to delete a file it could not validate, so mail written by a newer
  build — a renamed field, a stricter `paths` guard — vanished on the next `inbox` or prune
  with no trace, while `peek` left it counting as unread mail forever: the tail said "… 1 more
  in the inbox" and `inbox` then answered `Inbox empty.` Both reads now leave it on disk, name
  it in the `inbox` result (`Mail this build cannot read: … — left on disk, cleared by the
  TTL`), and keep it out of the tail. The message TTL ends it through its mtime, the only age
  a file with no readable `at` has, so nothing unreadable accumulates. The names are what one
  page walk reached — a refusal behind a full page is named once the mail ahead of it is
  consumed — and `status`'s unread count is unchanged: it counts files, so a badge counts one
  this build cannot read until the TTL ends it. The board's store already worked this way for
  a card file.
- `session-bus`: a send that reached some peers and not others says so. `send` wrote one message
  file per recipient in a loop and threw on the first failure, so a partial fan-out was
  reported as a total failure while the peers written before it held the message — and
  `team`'s `offer` then refused a card whose event was already in some inboxes, leaving an
  offer with no record of it. The runtime now collects the recipients it could not write for
  and returns them beside `delivered`; something delivered is a success that prints
  `Not delivered to <label> (<reason>)`, nothing delivered stays an error, and `offer`
  records the offer and names the peer it missed. Pinned end to end in
  `extensions/session-bus/delivery.test.ts`, which stages the failure on disk.
- `session-bus`: the listening watch queues each message once, and never queues one that
  was read before it left the inbox. `pollOnce` had no single-flight guard, so the ticker, an
  explicit poll, and a poll slower than the 2 s interval could each compute the same `known`
  and append the same mail — the notice then read `2 new messages` with one line repeated. It
  now drops a second reader instead of queueing it, like the board's own reader, and it judges
  the page it read by the state it returned to: mail `inbox` consumed and marked during the
  read is filtered out at append, and a watch stopped mid-read queues nothing into the queue
  `stop` already cleared.
- `subagent`: a background run is given the task it was asked to run, and plan mode stops starting
  one. The 4 KiB cap is documented as "the task stored in an entry" but was slicing the string
  handed to the child too, so a 5,000-character task reached the child and the session entry as
  4,096 with no warning while the foreground path has no cap; the cap now bounds only the record,
  which ends in `…` when it was cut. And a plan-mode session could start a background run while
  `/agents`, the only door to it, refuses until the plan is approved — the call is refused by name
  now, in the same branch that forces `readOnly`. `MAX_TASK_CHARS` has its first cases.
- `board`: the record says what it costs and what it lost. `done` never drained — 24 finished
  cards on this repository's board, median 10.9 h, and `archive` called once in 946 calls —
  because nothing asked for it: the rollup printed a bare `24 done` and the page had no word
  for a sweep. The rollup now reads `24 done, 21 archivable`, `RoundSummary.archivable` is the
  finished cards no open card still waits on, and `/board archive` runs the same sweep the
  tool's bare `archive` does (`extensions/board/archive.ts`, one owner for both), so archiving
  — which is one way, with nothing to un-archive it — never strands a `waits on` link. The
  other half is the caps: a card read now says `2 earlier lane changes dropped` beside the note
  count, and the rollup names the cards that lost history in one line instead of leaving the
  count on the card where nobody looks.
- `subagent`: a failed `single` run no longer hands the model the child's whole `stderr`. Only
  parallel mode capped its reply, so one failing delegation — a broken build, a verbose stack
  trace — could return 3 MiB of child noise into the parent's context, against 51 KiB for the
  same failure in a batch. The cap is one helper over all three mode runners now: the error
  detail, its `stderr` fallback, a task's output and a chain step's all stop at 50 KiB
  (`MODEL_OUTPUT_CAP`, named for what it bounds rather than for parallel's tasks) with the
  omission notice, and the complete text stays in the tool details. A successful single reply is
  deliberately left whole; `extensions/subagent/failure-output.test.ts` pins both halves.
- `session-bus`: a session that joined with `listen: false` is named as one. `join` returned
  `{armed: false}` and wrote nothing to the record, and every reader marks a peer `not
  listening` from `armed === false` — so `team`'s `Not listening:` line, `/team`'s presence
  line, and the Team tab's chip were promises `docs/extensions/team.md` made and nothing
  printed. The record now carries the watch state on every join, disarmed included; absence
  is only a record written before the field existed. Found by an end-to-end case that joins
  without listening and reads the answer back from the store, the roster, and the status rows.
- `board`: a `list` with `round: true` keeps the filters it was given. `read()` printed the
  rollup over the whole board instead of the listing the filters chose, and returned the
  filtered rows in details that the expanded block then ignored — so `list mine: true round: true`
  printed another session's card and drew no row of your own, and `list query: "zzz" round: true`
  answered with two cards. The listing now comes first and the rollup follows it, one result
  answering both questions in the order they were asked; `details.cards` is that slice rather
  than the whole board (which also stops `done` cards reaching a `round` result's rows), the
  expanded block draws the slice above the rollup's groups and gives those groups the plain row
  line, since the accent means "this row is yours", and a filtered listing that matched nothing
  says `No cards match.` instead of calling the board empty.
- `dev`: a shot script runs only as its own entry point. `scripts/shots/video.ts` called
  `runCli` at top level, and `runCli` runs `main()` the moment it is called — so importing the
  module, which `scripts/video.test.ts` does for `parseArgs`, launched Chrome, recorded the
  H.264 montage and overwrote `assets/video/demo.mp4` on every `bun test`: a capture per run,
  and every tree dirty afterwards. The call is guarded with `import.meta.main` like its four
  siblings, and the video suite now fails any script under `scripts/shots/` that calls `runCli`
  at top level.
- `plan`: two writers can no longer lose to each other silently. A new plan's name is claimed
  by hard-linking the finished text onto it instead of being probed and then renamed over, so
  two sessions writing one title in the same minute land on `-2` rather than the second
  replacing the first — where the loser's text survived only as a revision and its result
  still named the path. The read-modify-write paths take a per-file turn from the host's
  `withFileMutationQueue` (`write`'s refinement, `setSteps`, and `saveFeedback`), so a
  browser save and a `steps` tick on one plan both land while different plans still proceed
  in parallel.
- `plan`: the step cap counts the items a plan lists, and a step longer than 200 characters
  can be ticked with the line the file holds. De-duplication ran before the cap was counted,
  so a 60-bullet `Steps` section with 11 repeats was accepted as 49 tracked steps and the
  repeats were silently untracked — the opposite of what the cap exists for. Extraction now
  returns the file's own text and its numbering is 1:1 with it; the shortening to 200
  characters happens only where a one-line surface is built (the todo list), and `steps`
  compares `expected` in full, so the guard no longer refuses the very line it asked for. The
  todo list still holds one item per distinct text, which the approval message reports as
  `skipped`.
- `watch`: a pattern runs against a bounded line, and the shape that would blow up on it is
  refused at `add`. Patterns are model-authored and matched per line on the poll clock, while
  a line could be 1 MiB and nothing printed keeps more than 200 characters — so one
  catastrophic expression froze the session, the watcher table and every other poll with it.
  `matchChars` (default `16384`, clamped `1024`–`262144`) caps the prefix a pattern or exclude
  sees, and an expression that repeats a group whose own end repeats without a bound —
  `(a+)+`, `(\w+)+` — is refused with its shape named. A `$` anchor on a line longer than the
  cap now sees the cut, which the Limitations say.
- `plan`: the read-only git shell can no longer be made to run a repository's own program.
  `--textconv` was refused by name, but `.gitattributes` can still name a
  `diff.<driver>.textconv` helper that plain `git diff`, `git show`, and `git log -p` run, so
  a cloned-then-untrusted repo executed a program inside plan mode. Every allowed command
  that runs a diff is now handed back with `--no-textconv --no-ext-diff` (which also closes
  `diff.external`), `git remote` is narrowed to `-v` so `remote show` cannot open a
  connection from a plan, and the module's "touches nothing on disk" sentence now says what
  it means: the guard writes nothing of its own, while `git status` and `git diff` can still
  refresh `.git/index`.
- `plan`: an unanswered review prompt keeps planning instead of leaving plan mode. The
  compact review prompt parsed an empty reply as `3` exit, so an Esc, an empty Enter, or the
  ten-minute expiry ended plan mode, restored write access, and recorded no approval —
  while the review screen's own no-answer default was keep. An empty reply is now `keep`,
  leaving still takes an answer, and the timeout is a Limitations row instead of an
  undocumented way out.
- `watch`: a file replaced by a rotation is read again from its start. The poller reset its
  offset only when the file shrank, so a `logrotate create` rotation — the old file renamed
  away and a longer one written at the same path — looked like growth: the watcher resumed
  from the old offset and silently skipped the new file's head, with no error and no status
  signal. The offset and the line splitter now reset when the path's inode or birth time
  moves. A `copytruncate` rotation — the same file truncated and rewritten — is still only
  noticed when a poll catches it shorter than what was read, and the new limitation row says
  so.
- `watch`: a pattern written the way the tool prints one now matches what it looks like.
  `/ERROR/` and `/ERROR/i` compiled into regexes whose ends were the literal slashes, so they
  matched nothing and an empty `matches` read as a clean log; both are now read as the
  expression plus the flags the printer shows — no `i` means case-sensitive — and a flag it
  cannot honour (`g`, `y`, which would carry `lastIndex` across per-line tests) is refused
  with a sentence instead of matched as text. An exclude follows the watcher's
  `caseSensitive`, so its own flag is refused too, and the transcript's call line shows the
  pattern as typed rather than inventing a literal. A pattern whose body holds a slash —
  `/api/v1/` — is still the expression itself.
- `team`: a result's own lines reach the transcript. The collapsed block is still the one
  summary line, but it drew that line at every width and no keystroke revealed more, so the
  sentences the tool writes for the model — the card's title, its `paths:`, a
  `Not listening: …` peer, a claim's `next:` step — were readable by nobody but the model;
  expanding now draws that text, sanitized and in the tool-output role, rather than a second
  copy of the wording. The `ask` call line names the peer it asks (`ask → billing-web`)
  instead of the bare verb: `ask` is the one verb with no card, so its peer is the whole
  subject. Two comments on the same surface now say what the code does — `goneLines` names
  every card a gone owner holds, because `reclaim` is neither a claim nor a move — and the
  gallery gained a `team-expanded` entry rendered by the shipped renderer.

## [0.23.0] - 2026-10-31

### Added

- `package`: the pi.dev gallery listing has a preview video. `pi.video` names
  `assets/video/demo.mp4` — six frames the package already ships, cross-faded with
  one caption each — and `bun run screenshot:video` regenerates it from a clean
  checkout, drawing on a canvas and encoding H.264 with the Chrome the screenshots
  already drive, so no video encoder has to be installed.
- `board`: the lead's round reports `unreviewed` — every card in `execute` that nobody has
  spot-checked — beside `unapproved`, so both signatures the flow waits on are queues the
  lead reads: `board list round: true`, `/team`'s headline and group line, the transcript's
  section, and the page's **Needs a decision** rows (a `review` kind, ranked under
  `approval`). Half the lead's work used to be guessed from the idle clock, so a peer that
  finished in ten minutes was invisible until half an hour had passed.

### Changed

- `board`: the card dialog stops saying one thing twice. Its reason line steps aside for the
  section that prints the same fact — the signature under a signed contract, and the record's
  `landed` rung — so a card the lead has read no longer reads `contract approved by …` a block
  above its own signature, while an unsigned contract and a finished card with no commit keep
  the line, because nothing below says either.
- `board`: the card dialog reads in the order a reader acts on it. Its head keeps what the
  card face led with — the owner as a chip, the priority as a word, and the lane with the age
  that says how long the card has held it — and the body is four named sections: the contract
  it is judged against, the plan and paths to start from, its links, and its record, with
  `updated` carrying the writer on the same rung. A section with nothing in it takes its
  heading with it, the notes read newest first, and a card with none says `no notes yet`
  instead of drawing an empty list.
- `board`: a card's face spends one row on its links. What a card holds up rides the reason
  line after a middot instead of a second clamped paragraph, so the two ends of one edge read
  as one edge and a busy card gives back the row; and the id now wears its lane's colour, so a
  card states its state on itself rather than only in the tray beside it.
- `board`: a card draws who holds it as a neutral pill and how urgent it is as a word, so the
  accent colour on a face means the lane or the card the reader is on and never a person's
  name. A hovered card keeps its border change and loses the pixel of lift — the page cannot
  move a card — and a title longer than its two-line clamp carries the whole of itself on a
  hover, the way the reason line and the path hints already did.
- `board`: a sign now tells the other side. `approve` and `review` record the card and then send
  its owner one event naming the signer and the lane the sign opened — the same channel a handoff
  uses, which waits in the inbox and starts no turn — so the session that can make the next move
  is told instead of polling for it. A repeated sign sends nothing, and a bus that cannot answer
  costs a line on the result, never the signature. Both refusals that ask for a signature now name
  the way to ask — ``ask <lead> with `session send` `` — from the one phrase in
  `lib/board/lead.ts` that `team`'s handoff already printed.
- `session-bus`: a label is held for as long as the bus keeps the record that took it, not only
  while its session can answer — so a crashed lead keeps `board.lead` for the ten minutes its
  record outlives its process, and a peer can no longer join first and sign for a peer. A
  record past the TTL holds nothing, because the next read prunes it; the refusal a rename
  meets now says which of the two it hit.
- `board`: the card dialog says why a card sits where it does, and what it promises. It opens
  with the sentence the card face prints, from the same rule and in its kind's tone — a block's
  own words, an offer nobody took, a contract nobody has approved — where a whole-card read used
  to show none of it. The contract's three lines read at body size and wrap, with the approval as
  a signature line under them instead of a rung that stayed hidden until somebody signed, and
  `landed` carries the moment beside the commit.
- `docs`: the front page carries one screenshot — the whole-window hero — instead of twelve, and
  a line under **Themes** sends a reader to the extension pages for the terminal frames, the
  browser pages, and the tool gallery. Nothing stopped being shown: every one of those frames is
  already embedded on its own page, so the README drops ~4.1 MB without losing a picture.

### Fixed

- `team`: a handoff and an offer name the moves a peer may make and the two it may not —
  `execute` waits on the lead's `approve` and `done` on the lead's `review` — with the
  configured lead's name and `session send` as the way to ask, instead of telling the peer to
  "move it to execute, blocked, or done" and sending its next call into a refusal. Both lines
  come before the paths, so a message clipped to the bus's limit keeps the step it was sent to
  give. The waking hint in `session-bus` points at the message for both gates rather than
  promising a start.
- `team`: **a handoff whose write lost the race says so where the peer reads it** — `assign`
  sends the message before it records the owner, so another session can take the card in
  between: the lead read `formatRacedAssignment`, while the peer's inbox kept "It is already
  assigned to you" for a card somebody else held. The peer was not the holder, so its own next
  call was refused naming the rival — it found out from a refusal the message never warned it
  about. The instruction block is closed by a condition instead — it says to leave the card
  alone and ask the lead (`session send`) if the board shows another owner, rather than work
  it — which is true on both sides of the race
  and cannot itself be lost, unlike a second message that an armed watch would raise a turn
  for. `offer` needs none: its only next step is a claim, and the store refuses that naming the
  holder. Both raced branches have cases now, staged on the bus seam the suite owns.

## [0.22.0] - 2026-10-31

### Added

- `board`: `approve` and `review` take a `text` note, recorded with the sign — the session that
  signs is exactly the one `note` refuses on a held card, so a caveat had nowhere to go, and a
  repeated sign records its note without re-signing the contract.
- dev: a `waitFor` that runs out now names what it was waiting for — the test it was
  called from (`describe > test`), its `path:line`, the predicate, and the elapsed time
  against the budget. Two `--parallel` failures in one day said only how long they waited,
  which left each one a re-run away from being unattributable; nothing documented a flake,
  so a red now diagnoses itself from its own log. `test/helpers/wait-site.ts` reads the call
  stack and the enclosing titles, loading `typescript` only on the failure path.
- dev: the control center is one picture per section — `assets/screens/bytefly-extensions.png`,
  `bytefly-skills.png`, and `bytefly-settings.png`. The Skills tab had none, so a section the doc
  describes at length was never shown; the Extensions asset takes the name that says which tab it
  is, and the panel fixtures now carry the three skills this package ships, so all three frames read
  `Skills 3`.
- `bytefly` + `board`: `/bytefly settings` carries the board's three settings — **Plan limit**,
  **Execute limit**, and **Lead** — under a `Board` group, so the WIP numbers and the name the
  two gates take are editable where the rest of a session's preferences are. Both numbers are
  clamped to `1`–`20` and the lead to a 40-character team name by the same rules the loader
  applies; the **Lead** row shows `lead` until a repository names its own. The list is fifteen rows under five headings now: it wants a 28-row terminal to be
  seen whole, and a 24-row one scrolls it and says `showing 1–11 of 15`.
- `board` + `team`: a session with no name of its own joins under a preset teammate name —
  `tom`, `lily`, `ben` — instead of `team-agent-<id>`, drawn from its id and walked past the
  names live teammates hold, falling back to `team-agent-<id>` when every one is taken.
  `/team join` with no name draws one and renames nothing; a session Pi already names keeps
  it, and a typed label still names the session.
- dev: `assets/cards/board-parallel.html` is the board's third posting card:
  `bun run screenshot:cards parallel`. It titles itself `Plan in parallel, execute in
  parallel` — the English line, then the Chinese — and gives the rest of the card to two
  lanes of three rows: three cards each carrying their contract through one `approve`
  line, then the same three executing at once under their owners, each row crossing one
  `review` line into `done`. It states the two rules a reader of the picture cannot see —
  approval is given by the lead, who does not hold the card, and a handoff is a message
  that never starts a peer's turn — in the shell's foot, and its lane floors carry the
  WIP counts and the lead's round. The stylesheet gains the plan lane's own `--warn`
  role and the 380px box the two-line head pays for.
- `test`: the 400-line suite bar `test/README.md` states is a gate now.
  `test/suite-sizes.test.ts` names every declared suite already past it — 74 of them, 60,933
  lines — at its exact height, with a total that may only fall: one added line in a named
  suite fails, a suite past the bar that is not named fails, and an entry that went back
  under the bar fails until it is deleted. The line count is what the guard reads, since a
  table-driven suite hides its case count, so the doc's "or 40 tests" half now says so.
- `test`: `test/structure.test.ts` — 613 lines holding seven unrelated guards, and the tree's
  most-changed file at 78 commits over 90 days — is split into one root test per gate:
  `layout.test.ts`, `conventions.test.ts`, `tui-conventions.test.ts`, `module-sizes.test.ts`,
  `boundaries.test.ts`, `prerequisites.test.ts`, and `doc-links.test.ts`, over a shared
  `test/helpers/scan.ts`. Every assertion and message moved verbatim; `ROOT_TEST_FILES`, the
  test README, and every comment that pointed at the old file now name the gate it meant.

### Changed

- `watch`: the `add` result's pattern reads the same for every flag combination — `formatPattern`
  builds `/<pattern>/<flags>` and then the badges, so a case-sensitive `wake` watcher renders
  `/pat/ · wake` where it showed a dangling `/pat/, wake`. The `status` line and the `/watch`
  pane use the helper too, and `status` names `wake` now that it can.
- `bytefly`: **the footer names the teammate this session is**, not just the name the
  terminal knows — the `[session]` segment draws the bus's roster label, which is what a
  card's owner, a handoff, and `/team` use, and falls back to Pi's own session name when the
  bus has no record for the session, so a session off the bus reads as it did. `session-bus`
  publishes the label on `session-label` whenever it settles, renames, or yields one, and the
  footer reads the record once at session start, so no frame touches the bus or git. A plain
  join now moves what the bar names the session without renaming it in Pi.
- `job`: `sessionTtlMs` names how old a heartbeat may be before its pid is re-checked for
  reuse, not how long it is trusted before a peer's jobs are reaped — a quiet session is an
  idle one, not a dead one.
- `plan` + `worktree`: **nine tools become two.** `plan` registers one tool with five
  actions — `enter`, `write`, `exit`, `steps`, `cancel` — and `worktree` one with four —
  `enter`, `exit`, `list`, `prune` — the way `board` and `todo` already carry their verbs, so
  the pack's tool surface drops from 27 to 20 and its prompt snippets from 26 to 19. The old
  names (`enter_plan_mode`, `write_plan`, `exit_plan_mode`, `cancel_plan_mode`,
  `set_plan_steps`, `enter_worktree`, `exit_worktree`, `list_worktrees`, `prune_worktrees`)
  are gone with no alias: **a prompt, skill, or `tools` setting that still spells one calls a
  tool that no longer exists.** Each block is the same block, drawn under the call line its
  action names (`plan write Add rate limiting`; `worktree` keeps bytefly's fallback,
  `worktree enter (name feat)`); Pi's per-tool filter is all-or-nothing on a folded tool, so
  disabling `plan` or `worktree` disables every verb, and `list` is no longer reachable while
  planning — `/worktree` still reads the inventory there.
- `board`: **a lane keeps the order the cards were added in** — a note, a claim, or a contract
  used to push a card to the end of its priority and reshuffle the listing a reader was working
  down. The lane still decides first and then the priority; past those two the id carries the
  order, so the same board reads in the same order twice.
- `test`: the board page's browser fixture is one helper — `test/helpers/board-browser.ts`
  boots a temp board, a headless Chrome, and a tab waited until its first frame — and its
  browser cases are two suites: `extensions/board/view/behaviour.test.ts` for what a reader
  can do on the page, and the new `view/repaint.test.ts` for what a frame repaints. The split
  is the suite-size gate's own answer to a case that needed room: the behaviour suite's entry
  falls from 1,140 lines to 1,127, and the ledger's total with it.
- `file-browse`: **every `/browse` opens the page**, including one that finds it already
  served for the same root — a second command reprints the URL and puts the page in front of
  you, where it used to only print it and leave you to paste it. The server does not restart
  for a second command, and `autoOpen: false` still keeps a headless project headless.
- `serve`: **the default port is the project's own number** — its repository key hashed into
  `4780`–`5779` — instead of a fresh random draw per session, so a bookmarked `/board` or
  `/browse` URL opens the same page after a restart without setting `serve.port`. Two
  repositories take two numbers without a setting, a worktree keeps the number its main
  checkout uses, and a port another process holds still falls back to an OS-chosen one;
  `serve.port` overrides the number and refuses by name when it is taken.
- `board`: **the page serves as the board's lead**, and the built-in `team-lead` seat is gone —
  a breaking change. `board.lead` (`lead` by default) is now the one name: `/board` serves the
  page under it, the session that serves takes that label, and the gate compares against it, so
  the session that opened the board can approve without any setup and a repository that sets
  `{"board": {"lead": "gavin"}}` gets a page served as `gavin`. A board that relied on the old
  constant sees the page, the note, and the status line named `lead` (or its configured lead)
  instead of `team-lead`; a card a browser claimed before the rename still names
  `board:team-lead` as its owner, and `reclaim` takes it back.
- `board`: `approve` and `review` take the lead's signature, and nobody else's. The lead is
  `board.lead` (`lead` by default), so it signs as a session that joined under it, and never
  while holding the card — a lead releases a card before signing it. Two peers can no longer
  sign each other's cards. `/board approve` and `/board review` remain the other way in,
  writing as the person `you`; the refusal names both the lead and that door. The board's
  `bytefly.json` section is read once, in `lib/board/config.ts`, and handed to
  the rules as one `BoardConfig` (the WIP limits and the lead), so no rule learns to read a file.

- `lib`: `TUI_TOKENS` names Pi's tool vocabulary too — `toolTitle` and `toolOutput` join the role
  map, so no kit module or renderer names a token and the documented carve-out is gone. Rendered
  output is unchanged.
- `context`: the composition table reads as a chart. Each row's bar and share percentage wear the
  hue of its category — blue for the system prompt, purple for the tool definitions, pink for user
  messages, green for the assistant, amber for tool results — and the largest-message list uses the
  same table, so a tool result is one colour in both places. Injected context, summaries, and shell
  output stay neutral. The share column, the notes, and the message previews are now painted at all:
  they used to fall through to the terminal's own foreground, so a `/theme` switch could not move
  them and a row read in three tones. `lib/tui` gains `hue1`…`hue5` for categories, kept apart from
  `ok`/`warn`/`bad`, which remain verdicts.
- `bytefly`: the live run line is drawn on the composer's top border, beside Pi's spinner,
  instead of in a row above it — the mode editor opts into Pi's embedded working indicator,
  as Pi's own editor does — and it reads `working · 12s`, then `working · 3 tools · 12s`:
  the word replaces the running tool's name, which the transcript already draws as its own
  block. The border's role colours the pair, so it is `accent` in auto and `warning` while
  planning.
- dev: `assets/screens/chrome.png`, `assets/screens/transcript.png` and
  `scripts/screens/frames.json` are regenerated. Both frames draw the footer, so the mode
  segment that moved to lead the resource line left the pictures behind their renderer.
- `bytefly` + `plan`: `Shift+Tab` at the main editor toggles plan mode. The footer's mode
  segment leads the resource line with `▶ auto` in accent or `≡ plan` in warning — the bar
  draws that word from its own label and only reads the plan flag, so the plan file name
  the chip carries never reaches it.
  Bytefly unsets the reserved `app.thinking.cycle` chord while it holds the key and restores
  it on shutdown, so `/hotkeys` tells the truth; `plan` no longer registers `Ctrl+Alt+P`,
  and `/plan` remains the toggle when bytefly is not loaded.
- `wechat`: the bridge loads when an account is stored, not at registration. `index.ts` defers
  `bridge.ts` and everything a live bridge composes — the peer worker, the dialog UI, the
  transport client, the lock, the slash table, the history reader and the state files — so a
  session with no account evaluates none of it, and `/wechat login` on a host that never emits
  `session_start` still awaits the load. `ensureBridge` and `createLoginClient` are async now;
  `isAllowedPeer` loads with its use. That step leaves registration at 760 modules and the
  summed static graph at 727.
- `lib`: every full-screen surface now lives under `view/` and loads on first use, and a rule
  keeps it there: `test/dependencies.test.ts` refuses a registration graph that reaches
  `extensions/*/view/` or any `lib/http/` module but `mount.ts`, so a new screen is lazy by
  where it is filed rather than by a row someone remembers. `/memory`, `/sessions`, `/watch`,
  `/check`, `/agents`, `/rewind`, `/review`, `/todos`, `/wechat login` and `/wechat status`,
  the question tool's questionnaire, and the rewind review gate are imported in the TUI branch
  that opens them; `web_fetch` loads its
  page reader and passage finder in `execute`, so a session that never fetches pays neither;
  `serve`, `board` and `plan` import the mount contract from `lib/http/mount.ts` and load the
  rest of that kit on the first bind. That step takes registration from 817 to 781 modules and
  the summed static graph from 857 to 747; `lib/tui/index.ts` (fifteen re-exports, no
  importers) is gone with the `tui.ts` files it sat beside. The split moves a renderer or a
  rail widget out of the way of its screen, never into it: `job`, `watch`, `todo` and `wechat`
  gain `render.ts`, `widget.ts` or `text/status.ts` beside their `view/`.
- `lib`: the whole effort leaves the package loading 185 fewer modules at startup (1,044 →
  859). The plan review server, the review gate behind it, the board page, the browse server,
  the worktree screen, the bytefly panel screen and its picker and settings surface, the
  `/jobs` screen, and the job runtime's process seam are imported on first use, so
  registration, plan mode's cancel path and tool schemas, `/board status`, `/browse status`,
  text-mode listings, and session shutdown no longer load them;
  `session-bus` reads its process start token when it starts instead of in its factory, so a
  session that never joins no longer spawns `ps` on every Pi start.
- `board`: a session's cards, notes, and joins are written as the label it already holds —
  the one `/team join billing-core` gave it — instead of the `team-agent-<id>` name derived
  past it, which the first claim's join then renamed the session back to. A session the bus
  has no record of draws a preset teammate name instead (see Added), and the seat still
  wins while it serves the page; ownership stays the session id, so nothing is stranded.

- `board`: the page's toolbar names the repository it is a board of — `my-pi-agent` as a
  quiet chip, with the root's whole path on its hover — instead of the seat the page is
  served as, which was `team-lead` to every reader who opened it. The name arrives in the
  document, so a slow frame no longer leaves the toolbar blank before the first snapshot.
  The footer stops repeating it and now carries only the store, the count, the size, and
  the files it could not read; the seat is still in the Team tab, whose roster marks the
  page's own row `you`.

- `board`: **every owner a bus has no record of is one line, in the round and on the Team
  tab** — `isHistoryOwner` and `historyLine` are `lib/board/round-text.ts`'s and each surface
  takes them as source, the way `plural` does, so the text and the tab cannot answer "who is
  only history" two ways. `board list round: true` and `/team` print
  `18 owners with no record · 76 done` instead of a row per finished owner (24 lines to 8 on
  this repository's board, where the cap had been swallowing the decisions), a board read with
  the bus unloaded prints what it printed before, and the rollup's details still carry every
  owner. The Team tab states the same row, unfolded by a click and ordered by what each
  finished, caps the roster with the queue's own rule, prints a teammate on one line, and
  folds the ids past the strip's sixth behind its count. An owner the bus knows still gets a
  row each, and one that holds a card keeps its own row even with no record, because the queue
  is reporting its work as free. Each panel is refilled only when what it prints has moved, so
  a peer's write no longer takes the reader's scroll offset or the focus they put on a fold.

- `board`: a card reads its plan as `~/…`, the form `plan` action `write` shows, instead of
  the absolute path the card stores — so the same plan reads the same way to whoever opens the
  card, and the stored path in the tool's details is unchanged.

- `board`: a card can no longer be executed against a path to nothing. `contract` requires
  the plan file `plan` action `write` returned, `lib/board/artifact.ts` checks that it is a
  markdown file inside this repository's plan store (`lib/plans/paths.ts`, shared with `plan`),
  and a
  move to `execute` or `done` re-checks that it is still there — so the plan a card promises
  is a file, not a string. A claim's result ends with the next step (plan mode, then
  `contract`), plan mode's board refusal names the same order, and a card planned before the
  rule must record its plan again before it can execute. Pointing the card at a different
  plan drops the approval, because the sign covers the file as well as the three lines, and
  a plan card with no plan recorded now counts as unplanned in the lead's round instead of
  disappearing from it.

- `board`: `/board approve <id>` and `/board review <id>` sign the two gates as `you`, so a
  repository worked by one session can move a card past `plan` and `execute`. The rule is
  unchanged — a sign still comes from somebody other than the holder — and the card records
  who signed, which reads differently from a peer's sign.

- dev: the render fixtures name a real plan in the store, which is what the shipped
  `contract` requires. The gallery's board call passed `plans/totals.md` and the page's seeded
  cards defaulted to `plans/<id>.md`, while the plan-side gallery pictured `plan`'s `write`
  and `exit` actions saving to `.pi/plans/add-rate-limiting.md`, the retired in-checkout
  directory the tool migrates away from — a nested directory no writer makes, and paths the
  new gate refuses. `fixturePlanPath` spells every one against the store,
  `test/helpers/board-flow.ts` seeds `<id>.md`, the seeding throws instead of inventing a
  path, and `board fixture plan paths` and `plan fixture plan paths` prove each is accepted
  and the old spelling is not. The two plan fixtures now show the absolute form of
  `~/.pi/agent/plans/<key>/2026-10-29-1015-add-rate-limiting.md` in their `details`, and the
  recapture picks up `assets/tools/board.png` and `board-round.png`, which lagged the board
  fixture's `planned` fact since the plan gate landed. No card image moves: the call line
  hides the argument, and a seeded plan decides the same `planned` fact before and after.

- `docs`: an agent-directory location is spelled one way everywhere — `<agent-dir>` —
  because 15 uses still wrote `<agentDir>` across three pages, the `plan-review` example,
  and eight module comments, each sweep having fixed only the page it was reading. The
  rule in `docs/development.md` now names the project form too (`<repo>/.pi/<place>/`) and
  subagent's `agents.ts` row shows both, and `test/extension-docs.test.ts` fails the other
  spelling in any page or comment, so a fourth sweep is a failing test rather than a review.

- `docs`: the tool gallery and its per-tool images are recaptured after the board's five
  lanes — three blocks the old frame could not show (`board-archived`, `board-contract`,
  `board-gated`), a taller `board`, and a `board-round` that lost a wrapped line — and the
  demo doctor line now derives its count from `pi.extensions` instead of naming 17, so it
  reads `across 22 extensions` and cannot rot again.

- `docs`: `ROADMAP.md` is gone, and with it the guard that pinned it. Planned work is a
  card on the board, so a second hand-maintained list of it was a plan of record nothing
  read; the three lists that were never plans move into `docs/architecture.md` — the
  documented limitations that have no card, each with the condition that would reopen
  it, the explicit non-goals, and the 1.0 gates. `test/roadmap.test.ts`, the roadmap
  claim in `test/doc-counts.test.ts`, the roadmap-id scan in
  `test/architecture-doc.test.ts`, and the ROADMAP rows in both entry READMEs go with
  the file, and every doc that pointed at it now points at the section that carries the
  fact.

- `docs`: the two facts the deleted user-guide guard held are back. Every module that reads
  `getAgentDir` is now either a declared store — its location named in the `Files` row for it,
  and the literal still in its source — or a declared reader with a reason, so a new store
  cannot ship without saying where it lives; seven extension pages now name their location — the
  other two declared stores are `lib/` modules, whose row is in `lib/README.md`.
  The pack's total tool count is deliberately never stated: the README's tool column is
  compared with the registered set, so a total could only rot, and the decision is recorded
  in `test/doc-counts.test.ts` and in the doc rules rather than left to memory.
- `docs`: the docs tree's first cleanup pass. `security.md`'s loopback bullet described a board
  page that writes and mints two tokens; the page has been a read view with one token since it
  stopped writing, and the bullet now says so. The 33-word status legend the extension pages
  each repeated now lives once, in `development.md`'s template, and the fourteen pages whose
  every row said `Shipped` dropped the column. `docs/README.md` lost the section that only
  pointed at the front door's own table, `docs/extensions/README.md`'s one-line-per-page table
  became the list of links it existed for, and `architecture.md` counts seven trust boundaries,
  which is how many `security.md` documents.
- `board`: a card's notes are read as the inline Markdown they were typed as — `code`, **bold**,
  *italic*, and an `http`/`https`/`mailto` link become atoms, and a target the kit's policy
  refuses stays text — through the same renderer the plan review page uses. The dialog's fill
  moved into `view/dialog.ts`, which now keeps an open record current across frames instead of
  the renderer filling it on every paint.
- `lib`: the served pages share one inline Markdown renderer. `safeHref`, `INLINE`, and
  `renderInline` moved out of the plan review's client into `lib/web/markdown.ts`, so the
  review page and the board's card notes read one grammar and refuse one list of targets
  instead of each keeping a copy; the body appends text nodes and `code`/`strong`/`em`/`a`
  only, and a link is made only for an `http`, `https`, or `mailto` target with no
  credentials. Nothing on the review page renders differently.
- `board`: a lane, a reason, and a lead's queue row take their colour from one table, in
  `lib/board/tone.ts`, which the page and the terminal transcript both read. Four colours were
  wrong because the same fact was decided in seven places: an owner whose process had stopped
  was the queue's second-strongest reason and drew its quietest edge; the transcript painted
  every lane the same accent where the page gave each its own; a card owing a spot-check, an
  approval, or a contract shared a rule named `--unplanned`; and a listing narrowed with
  `mine` came back looking like any other. `gone` now ranks and reads as the loss it is, a
  warning means a person has to act next, and a `mine` listing marks its own rows.
- `lib`: the board's roster directory is keyed by the store's own repository key. The page's
  Teammates list and the lead's round used to find the bus by the last segment of the board's
  directory, so regrouping the board's files would have sent them to a directory no bus writes,
  and every peer would have read as no record rather than the page failing where someone would
  notice.
- `lib`: the board's verbs and which of them only read it are one table in
  `lib/board/actions.ts`. Plan mode's read-only admission and the todo nudge's "is this
  work" test each used to compare a call against a bare `"list"` string they could not
  prove was a board action, so a second read verb would have been refused by plan mode
  and counted as work by the nudge, with every suite green. Nothing changes for a caller:
  `list` is still the only verb that reads.
- `board`: the page's card face carries what a reader decided on without opening it — the cards
  it waits for and the cards it holds up by title as well as id, its note count, with the last
  note's age only where that reads differently from the card's own updated stamp (a note is a
  write, so the same moment printed twice was two bare numbers), and the path hints past its
  `+N` chip on that chip's hover and in the list itself.
- `board`: a card's reason, its holds-up line, and the hints behind `+N` are named by the title
  button's `aria-describedby`, so the sentence a hover shows is read by the keyboard that reaches
  the card, and `j`/`k` steps from the card it is on rather than back to the lane's first card —
  the card the reader is on wears an accent edge and the ones they have read keep a quiet one.
- `board`: a lane of finished cards stops widening at three. Five of them used to take half the
  row while the one card still being worked sat on its floor and elided its own title.
- `board`: two path hints on one card are set a gap apart rather than four pixels, so two mono
  paths no longer read as one path that wrapped.
- `board`: a lane's head pins to the pane's own top edge. The gutter sat on the pane, and a sticky
  head pins below a scroll box's padding, so a scrolled card showed a strip of itself above it.
- `board`: a card's age says what it is on the hover (`updated 2d ago`) and keeps that honest as
  it ticks, and the key sheet carries a line saying a card dialog keeps `/`, `t`, and `?` for
  itself — the kit's sheet takes an optional note for a rule that is not a key.
- `board`: the whole card opens its dialog, not only the title. The card lifted and brightened
  on hover while just one line was clickable; the title stays the focusable button, so `Enter`
  and the focus ring are unchanged, and a drag across a card's text still selects it instead
  of opening the record.
- `board`: a card's priority wears a quiet pill and its path hints wear the mono face. The
  two used the same muted text as the age, so the one field the lane sorts by read as a
  footnote.
- `board`: the flow is plan-then-execute now, in five lanes — `backlog`, `plan`, `execute`,
  `blocked`, `done` — instead of `todo`, `doing`, `blocked`, `done`. A card is pulled from
  `backlog` into `plan` by a claim, promises three lines (goal, acceptance, scope-out) and a
  plan file, and may enter `execute` only once a session that does not hold it has approved
  that contract (`approve`); it may be finished only once one has spot-checked the work
  (`review`). A block records why it is one — `contract`, `dependency`, or `decision` — and
  only a contract defect sends the card back to `plan`. `plan` and `execute` are held to a
  WIP limit (`board.wip` in `bytefly.json`, three and five by default), so the refusal names
  the count instead of the lane quietly filling up.
  The tool is not backward compatible: `plan` is now `contract`, `status` is `lane`, and
  `move` needs a `blocker` to block. A card file keeps reading, because `readCard` maps the
  old `status` and `plan` field names on the way in; nothing on disk is rewritten until a
  card is written again. The page shows the five lanes with their limit in the head, the
  contract and its two signatures in the dialog, and a reason line from one rule shared with
  the transcript.
- `board`: a card file is version 2, and a block is one `blocked` record — `{ kind, note }`
  — instead of the `blocker` and `blockedBy` pair. The tool's parameters do not change. The
  lane log keeps the block it parked on, so a card that resumes still says why it sat, and a
  spot-check is cleared only when the card leaves `execute` for `blocked` or `plan`: a card
  that was blocked and resumed needs another look before `done`, and a card that lands keeps
  the sign that let it through. A version 1 file is read by mapping
  it (the old field names, including a sentence with no kind) and is rewritten as version 2
  on its next write.

- `docs`: the board's `team assign` row says what the rules do — a card somebody already holds
  is refused, and `reclaim` is how it changes hands — and `team`'s limits gain the same
  sentence. The row described a held card keeping the lane it earned, which no path could
  reach: the owner check refuses it before the lane is read.

- `board`: the extension is opt-in, so a session that does not work a board no longer
  registers its tool or `/board`. Set `PI_ENABLED_EXTENSIONS` to the opt-in names to load
  them (`PI_ENABLED_EXTENSIONS=board pi`); `PI_DISABLED_EXTENSIONS` still wins over it, and
  `doctor` names the switch the row is waiting on. The extension stays in the package
  manifest, so Pi still discovers it and its documented surface does not move.

- `team`: the lead's round is opt-in with the board it moves. Naming neither
  `PI_ENABLED_EXTENSIONS` value leaves the `team` tool and `/team` unregistered, so a
  session that never works a board no longer carries the verbs that move one; a lead
  names both (`PI_ENABLED_EXTENSIONS=board,team`). The two stay independent at runtime
  — one name never loads the other — and `doctor` names the switch each row waits on.

- `team`: the lead's round gains `claim`, so a coordinator can take a card from the round it
  reads instead of leaving the tool to point at `board`. It writes the same store operation
  `board`'s claim does — one set of lane rules, one WIP limit, one join — and the card's plan,
  contract, moves, and finish stay `board`'s. `assign` to the caller's own label or id is now
  refused, naming `claim`: it recorded an owner and mailed the lead its own inbox. The join a
  claim asks for moved to `lib/board/join.ts` so both tools answer it once.
- `test`: the duplication guard covers the test tree itself — a `*.test.ts` body identical to
  another test file's now fails, so a scenario two suites need is one fixture instead of a copy.
  Twelve board `card()` builders became `test/helpers/fixtures/board.ts`, and sixteen other
  copies moved to the module that owns them (`fixtures/{http,question,session-bus}.ts`,
  `helpers/tools.ts`, `scratchDir` and `bareCtx` in `helpers/`, `screenText` in `fakes.ts`).
  No test's assertions changed.
- `test`: **`[Unreleased]` fails when two bullets tell one mechanism's story** — two landings
  of one change is the normal shape of a fast session, and the earlier bullet is the one left
  describing behaviour that no longer exists: #136's "announces mail that arrives behind a full
  backlog" outlived #145's rewrite of the same read until it was folded by hand. A pair of
  bullets that open on one scope and share eight consecutive words now fails
  `test/release.test.ts`, naming both lines and the sentence. Eight is where this file stops
  colliding — at six and seven, closers like "no tool parameter or config key changed" fire
  between bullets that never met — and it reads the window a release is cut from, since a
  released one is frozen history. The pair it found there, the round and the Team tab stating
  the owners a bus has no record of, is one bullet now.

### Removed

- **Breaking:** `skills`: the `project-docs` skill is deleted — its `SKILL.md`, its five reference
  modes, and the `scripts/state.ts` it shipped, together with `test/project-docs-skill.test.ts`,
  its `ROOT_TEST_FILES` entry, and the `test/README.md` row. The two entry READMEs drop
  its row and count three packaged skills, `docs/README.md` says three workflows, and
  `next` no longer hands a doc-truth question to a sibling: a changelog bullet, a release
  section, and the front door remain the same edits, made by hand against
  `docs/development.md` and `docs/architecture.md`, which are where the rules live.
- **Breaking:** `docs`: `docs/user-guide/` is deleted — twelve chapters and its reference tables. Of
  the four guards that read it, one went with it and three were trimmed:
  `test/reference-coverage.test.ts` had no other subject, while `test/doc-counts.test.ts`,
  `test/settings-coverage.test.ts`, and `test/extension-load.test.ts` keep the claims that
  outlive the guide. The two entry READMEs drop their guide links and Documentation row;
  each feature's page under `docs/extensions/` is now the whole per-feature surface. The
  one install pin the guide offered moves to both READMEs' Quick start, so
  `test/release.test.ts` still checks it.

### Fixed

- `job`: **every way a job settles announces it, and wakes it** — two of the four paths
  skipped the announce-and-wake pair the close event made by hand: a peer's leftover reaped
  on the clock announced the completion but never woke, and kept the dead peer's `sessionId`,
  so `pendingCompletions` reported it for no session at all; an orphan killed while the
  registry loaded wrote `killed` straight onto the record, announcing nothing. Both now go
  through the one settle path, which announces the completion and fires the wake together
  and adopts the record it settles. A load settles before `session_start` arms the listeners,
  so what it settles is held and replayed when each is armed — the arming order in
  `lib/report.ts` is unchanged.
- `plan`: **the review's body routes take JSON, and say so** — `lib/http`'s `requireJsonBody`
  was exported and tested but called from nowhere, while `docs/security.md` described it as one
  of the checks a mutating page makes: `/api/comment`, `/api/feedback`, `/api/approve`, and
  `/api/share/revoke` parsed whatever arrived and left a form or `text/plain` body to fail on its
  syntax. A body that is not declared JSON is now refused `415` ahead of the role check, so the
  form never reaches the parser; the page's own posts all send `application/json`, so they are
  unchanged.
- `watch`: **`maxWatchers` counts live watchers, and the refusal names an action that works** —
  `add` compared the whole map, so a `stopped` or `exited` watcher kept its slot and the message
  said `stop one first`, which changes a status but frees nothing. The gate is now
  `runningCount()`, the count `config.ts` and the docs already name, and the message reads
  `at most N live watcher(s); stop one first`.
- `board`: **a failed open is not pinned for the session** — the store, the bus directory, and the
  plan directory each kept their promise before it settled, so one failure (a config read, the
  agent directory) would have been replayed for every later call, and `busDir`'s failure would
  have come with the store's. A rejection is now dropped so the next call asks again, the rule
  `lib/lazy.ts` already states for a load it owns, while a success is still opened once and
  shared. Preventive today — every step of a real open already answers for itself — so the retry
  is proved through the new `BoardSessionOptions.open` seam.
- `session-bus`: **the inbox watch announces mail it has not announced, wherever it sorts** —
  the poll read a window of the inbox (the oldest 50, then the newest 50), so mail behind a
  backlog of 50 or more waited for a consume, and a handoff written by a peer whose clock lagged
  was hidden for good by an id that sorts before every other: a handoff assigns work, and the
  notice is the only delivery for a session not calling `session inbox`. One readdir now returns
  up to 50 messages from the front of the queue whose ids the watch does not have, together with
  the ids of everything still unread, so a deep backlog arrives a page at a time; the queue and
  the watch's memory are pruned by what is still on disk rather than by a count of ids, so mail
  already queued keeps the place it held and nothing is announced twice. `inbox` still consumes
  oldest first.
- `test`: **a browser suite states its hooks' budget** — a bare `bun test <path>` gives a hook
  bun's five-second default (`bun run check`'s `--timeout` reaches hooks, so only the standalone
  form bit), and one run of `bun test extensions/board extensions/team` lost all 30 board browser
  cases to "a hook timed out" while the same file passed alone: the board's two suites stated no
  budget at all, and plan's `afterAll` stated none. Every hook that boots or closes a browser now
  states `30_000`, and `test/wait-budget.test.ts` — the guard that already owns the deadlines a
  test states — names the three browser suites in one list and fails a hook with no budget, one
  under ten seconds, or a list entry that is gone or no longer shows a boot call. `test/README.md`
  also stops claiming a bare `bun test` runs with a 30-second timeout.
- `team`: `assign` resolves the peer `to` names before it checks the card, so a handoff to the
  session that already holds it — named by its id, which the schema allows — is the same no-op
  the label is instead of `#4 is held by billing-core`. The check and the write now take one
  actor, resolved once from the bus, so they cannot disagree about who `to` is.
- `job`: **a live session's finished jobs stay its own while it is quiet** — the heartbeat is
  only written while a job runs, and liveness required a fresh one, so a peer that had finished
  its work read as dead within a minute: another session deleted its registry file, adopted its
  records, reported its completion, and clearing them deleted its log, after which the owner
  read "no output yet". Liveness is the roster's three answers now (`live` / `quiet` / `gone`),
  so only a gone pid — dead, or reused, which the marker's own start token now catches — lets
  anything be adopted, and a live pid's marker is kept rather than swept.
- `plan`: **plan mode refuses every `git config` write** — the guard used to accept any
  `git config` that merely contained a read flag, so `git config --show-scope --replace-all
  core.fsmonitor /tmp/hook.sh` wrote `.git/config` from inside a plan and the `git status`
  that followed ran the hook. The flags are an allowlist now (`--get*`, `--list`, one bare
  `git config <name>`, and the modifiers that shape them), and `--add`, `--replace-all`,
  `--unset`, `--unset-all`, `--rename-section`, `--remove-section`, `--edit`, and a `<name>
  <value>` pair are each refused by name.
- `board`: **a card repaints when the card it waits for, or holds up, moves** — a lane was
  rebuilt only when a card in it had itself moved, so a blocker another session finished in
  another lane left the waiting card reading `waits on #11 (execute) Wire retries` after the
  frame that finished it had already landed. The lane's signature now carries the two facts a
  face derives from the rest of the board — what the card waits on and what it holds up — the
  way the Team tab's queue already carried its rows' reasons, so the sentence cannot outlive
  the record it describes. A lane can therefore repaint on a write to a card outside it; the
  fold, the filter, and the page's scroll offset are the reader's own and survive it.
- `docs`: **the pi.dev listing previews five screenshots instead of one** — the chrome hero,
  the terminal plan review, the board, the browser plan review, and the file browser. The
  gallery rewrites a README Markdown image to the npm CDN at the published version, and
  `files` published no `assets/`, so every one of them answered 404; those five PNGs ship in
  the tarball now (1.4 MB more unpacked). The six-screen table and the 1.9 MB tool-renderings
  sheet are raw `<img>` tags, which the gallery drops and GitHub still renders, so they stay
  out of the pack, and `test/release.test.ts` fails on a Markdown image `files` does not
  publish.
- `session-bus`: a message to a session whose process has exited is refused instead of
  reported delivered. `status` and the prune already called that record `gone` and freed the
  paths it held, while `send` resolved it from the roster on disk and answered `Delivered to
  ghost` — so `team assign` could report a handoff delivered to a crashed peer. Naming it now
  answers `no active session "ghost"`, a broadcast skips it, and the doc says mail is never
  queued for a process that is gone.
- `session-bus`: a claim on the repository root says what is wrong with it. `.` at the top of
  a checkout was refused as `outside the repository` — the path is inside it, and is the whole
  of it — because the spelling check refused the root before the rule that owns the sentence
  could. The root is now handed on, and the refusal reads `path "." is the repository, not a
  path in it.`, the same wording a claim's approval uses.
- `session-bus`: a claim batch that loses a create race keeps the claims its session already
  held, and an armed watch no longer announces mail twice after a backlog. The rollback gave
  back every path the batch had listed, including one the session held before the call — a
  live path handed to nobody — and the watch remembered only the ids one read returned, so
  mail a peer's lagging clock sorted ahead of them could be announced again once the front
  was consumed. The batch gives back what it published, and the watch's memory is pruned by
  what is still on disk instead of by a count of ids.
- `board`: a blocked card is told what it can do about a full lane, and three refusals around
  a block say what they mean. A resume into `plan` or `execute` is held to that lane's limit —
  a park frees a slot rather than reserving one — but the refusal offered `finish, block, or
  release`, and a parked card can do neither of the first two; it now reads `wait for a slot,
  or release it back to the pool`, and the docs, `lanes.ts` and an unreleased bullet stop
  promising that `blocked` offers `plan` always. A `blocker` sent with a target that does not
  record one is refused instead of silently dropped, and repeating a park with a new sentence
  says the reason is fixed while the card is parked rather than listing the routes it may take.
- `board`: `execute` asks the same gates at both doors. A card parked in `blocked` used to
  enter `execute` with no contract at all — the transition asked nothing — so `plan` →
  `blocked` → `execute` walked around the approval the flow is built on. Both doors now ask
  for no unfinished dependency, the contract's three lines, and a session that does not hold
  the card having approved them, so a card parked while it was being planned comes back to
  `plan` — which a blocked card may now do whenever that lane has room — instead of slipping
  past the gate.
- `board`: a move to `done` is refused while a card it waits on is unfinished, which the docs
  already said and the rule did not ask for. A link recorded with `edit` on a card that was
  already executing is how a finished card could still read `waits on #1 (backlog)`.
- `board`: a block record belongs to the `blocked` lane. A `release` kept the sentence on
  purpose, but nothing removed it when the card was claimed again, so an executing or finished
  card could still print `blocked: legal signs it (decision)`. The board's one write now
  deletes it the moment the card is elsewhere, and the lane log keeps what the park was.
- `board`: a card written by the four-lane board reads again. Its log entries spell the lane
  `status`, which `readCard` already mapped, but two of the values predate the lanes — `todo`
  was the pool and `doing` the work in hand — so the reader maps them to `backlog` and
  `execute`. A word that is neither a lane nor one of those two still refuses the record,
  because a gap in a log does not have to be guessed at.
- `board`: a file the page could not read is named rather than counted. The footer says
  "N cards could not be read" and its hover carries the tool's own sentence — `0099.json (not a
  card record)` — from one body in `lib/board/skipped.ts`, and the snapshot carries the
  refused files with their reasons (they are in the frame signature too, so a different file
  refusing to read is news even when the count is the same).
- `board`: a lane head's fold control and a finished card's id are 24px targets, the empty
  word and a note's age clear AA on the light theme, and the narrow lane switch wraps at
  420px instead of scrolling the pressed lane out of sight.
- `board`: a filter that matches nothing says so once — "No card matches “x”" with a
  `Clear filter` button — instead of leaving five trays of "no match" over an empty page. The
  button is a view action, not a card write: it clears the field and puts the reader back in
  it.
- `board`: a lane head and a Team panel name their count in words — "Plan, 1 of 3" — while the
  pill keeps `1/3`. The count was inside the heading's text, so a screen reader announced
  "Plan 1/3" as one word.
- `board`: the narrow lane switch is a group of pressed buttons, not a tablist. It has no
  tabpanel behind it, so it said `role="tab"` over a panel that did not exist; it now carries
  `aria-pressed`, and the pressed lane is the one the kit paints as current.
- `board`: the Board|Team switch is a tablist a screen reader can read. It said
  `aria-current` and every tab was in the Tab order; it now says `aria-selected`, holds one
  tab in the order, and `ArrowLeft`/`ArrowRight`/`Home`/`End` move between the two.
- `board`: a card dialog keeps the page's own keys. With a card open, `/` pulled focus into
  the filter behind the scrim, `t` switched to the Team tab underneath the record, and `?`
  stacked the key sheet on top of it — one `Esc` then closed both. The three now do nothing
  while a dialog is open, and `j`, `k`, `Enter`, and `Esc` still work inside it.
- `lib`: `Shift+Tab` no longer walks out of a dialog. The panel is the first focusable and
  the container of the rest, so the trap's two edge checks let a backwards step from the
  close button land on the page behind the scrim; every `Tab` is now redirected, and the
  cycle holds in both directions.
- `team`: `assign` and `offer` check the board with its configured WIP limits before they
  send anything. A board with `board.wip` set could hand a card off — or broadcast an offer —
  that the claim would then refuse, because the precheck ran with the default limits. `offer`
  now carries the `plan`-lane room check as its own rule instead of running a claim as a
  stand-in, so an offer is never sent for work nobody can pick up.
- `plan`: `steps`' `status` names its two values — `completed` ticks a step,
  `pending` reopens it — and says a plan step has no in-progress state, so a model arriving
  from `todo`'s three-state enum does not have a whole batch refused for it.
- `board`: `list` with `round: true` draws the lead's awaiting-approval queue in the
  transcript's expanded block again. The block sectioned owners, unassigned, unplanned,
  blocked, idle, and done while the rollup has a seventh group, so the text above it counted
  `1 awaiting approval` and the block below named nothing that needed a signature — the one
  group a reader acts on. A round-section test now pins every label to the rollup's own
  groups, so a group cannot lose its section unnoticed again, and
  `assets/tools/board-round.png` is captured again from the same fixture.
- `board`: `archive` and `drop` re-check the card's revision before the file is moved or
  removed. The ordinary write path already did, so a writer that landed between the read and
  the rename was re-applied; the two pile moves returned first, which let a note landing in
  that instant recreate `cards/<id>.json` after the card was set aside — the card then sat on
  the board and in the archive at once, with the board's copy winning every read, and it
  could come back the same way beside a dropped card's `ended/` record. The guard asks which
  pile the card is in as well as which revision it had, because `archive` moves the file
  without moving the revision — a note holding the board pile while the archive takes the
  file would otherwise recreate it — and a test drives that ordering through
  `createStore`'s `beforeWrite` seam.
- `board`: a `list` that names a card refuses `lane`, `query`, `mine`, and `round` instead of
  dropping them: the answer is that one card, and a field a call sent is never silently
  ignored. `archived` is kept, because it chooses the pile the card is read from, and the
  archive read refuses the two fields it would otherwise drop in the same sentence. Both
  descriptions say so.
- `board`: a dependency link that names a card which has since been archived is kept.
  `archive` moves a finished card's file rather than deleting its record, so `edit` now keeps
  a link the card already carries instead of refusing it as `#N does not exist` — re-sending
  the list a card holds is a no-op again — while a new link still has to name a card on the
  board, and clearing the list is the way out. `normalizeDepends` takes the card rather than
  its id for that reason.
- `board`: a note belongs to the card's holder, or to anyone while nobody holds it — the rule
  `edit` already followed, and the one that keeps the lead's rollup honest: `updatedAt` moves
  on every write, so a note from a session that did not hold an idle `execute` card hid it
  from the idle group. The capability table states the rule beside `edit`'s.
- `board`: the rollup's description names all seven groups it reports — awaiting approval and
  done were missing from both the action's sentence and the parameter's — and the two
  comments on `RoundSummary` match what `buildRound` does: done-only owners are kept, and
  finished cards are in the board's own order, not oldest first. A test derives the names
  from a round, so a group added there cannot reach the model unnamed.
- dev: the two assertions that kept `check (windows-latest)` red. `lib/plans/paths.test.ts`
  built its store from the POSIX literal `/agent`, which is drive-less on Windows while
  `resolve` answers `D:\agent`; `extensions/board/tools.test.ts` expected the native spelling
  of a plan path from a line `shortenPath` prints with `/`. The first is rooted with `resolve`
  and the second asserts the display form — macOS and Ubuntu were green through both.
- `session-bus`: **a peek no longer deletes a message it cannot read** — the one loop behind
  both reads removed a file whose JSON did not validate even when the read promised not to
  consume, and `/sessions` polls `peek` every second, so a truncated message or one a newer
  build wrote was eaten by the board rather than by its reader. A file that does not parse is
  now skipped and left where it is, still counted in `unread`, and only the consuming `inbox`
  or the 24-hour message TTL clears it — the same rule the board's `Skip` follows for a card
  file it will not list. The store test now says what the code does.
- `watch`: **a command killed by a signal says which one** — `statusWord` reported `exited (<code>)`
  only when the exit code was a number, and node reports a signalled child as a null code plus
  the signal, so SIGKILL and SIGTERM both read as a bare `exited` on `watch status`,
  `watch list`, the `/watch` focus pane, and the empty-tail note. The captured signal is now the
  helper's second answer, so a killed command reads `exited (SIGKILL)` while a numeric code keeps
  the wording it had; the record's `signal` field needed no change — the runtime already stored it,
  and only the sentence was missing.

## [0.21.0] - 2026-10-28

### Added

- `serve`: one loopback server per session, with a mount per page. `/board`, `/browse`,
  and a browser plan review each bound a listener of its own — four sockets for three
  features — so a session held three ports, three chips, and three close paths. They now
  claim a path prefix on the session's one server (`/board`, `/files`, and `/plan/<id>/`),
  which `serve` binds on the first page that opens and closes with its last: one origin to
  bookmark, one `◉ <port>` chip, and one idle policy per page rather than per socket. A
  second session — a WeChat peer conversation, a session in another worktree, another Pi —
  still gets its own server and its own port. Sharing a review asks that one page's mount
  for a single LAN address, so a loopback-only page can never be reached from the network
  and a page that stops sharing leaves it immediately, while another page of the session
  keeps the address it still shares.
  `doctor` names the requirement, so a session loaded without `serve` says why its pages
  refuse instead of leaving three silent 404s.

- `board`: the page names the repository it belongs to. A board is filed under a store key —
  twelve hex characters — so its tab read `board · 8872d3adda0e · 3 open`, and three open
  tabs could not be told apart. The tab now leads with the repository root's own name, and
  the footer opens with it, in front of the store's path and the counts; the root's whole
  path is the footer's hover title, which is the one thing that tells two clones of a
  repository apart. `/board` and `/board status` name it too, so the terminal and the page
  say the same thing, and `status` keeps the store's path beside it.
- `plan`: a second review of a revised plan reads as a diff, and can hide the rest. The
  baseline a review leaves behind now carries one short digest per content block, so the
  browser page marks each block that is new or edited — matched by digest, so an inserted
  step marks itself and leaves the rest of its section alone — and a section that lost
  blocks says how much shorter it became instead of pretending they never existed.
  **All** / **Changed** / **Comments** switch what the page shows, Changed disabled and
  its reason named when the baseline predates block digests, and a printed review is
  always the whole plan. A comment a refinement carried onto another block keeps its
  `moved` marker through a save, and a reviewer's post is signed with the name the server
  bound to her link, so her earlier comments stay hers.
- `plan`: a comment can be settled, and says who wrote every note. A card offers
  **Resolve** to its writer — the note keeps its place, its quote and its history in the
  file, as `> [!REVIEW resolved]`, and collapses to one line with a check — and **Reopen**
  puts it back; a review sends it to the model marked `(resolved)`, so a closed question is
  not answered twice. The panel counts `2 open · 1 resolved`, an own note reads **You** on
  your page and **The owner** on a reviewer's instead of the category `Review`, the facts
  say `Plan steps 4/8 ticked`, and one sentence beside the decisions says what approving
  and saving each do.
- `plan`: `n` and `N` walk from the block you are on to the next or previous one that
  carries a comment — stepping over a block the view hides, so the keys never move the
  reader somewhere they cannot see — and `v` cycles **All**, **Changed** and **Comments**,
  refusing over a half-written comment the way the panel's buttons do. Both come from the
  same table the shortcut sheet and the sidebar hint read, so a key that acts and a key the
  page documents cannot part company.

### Changed

- `file-browse`: the browser answers under `/files` on the session's one server, so every
  page owns a named namespace (`/board`, `/plan/<id>`, `/files`) and nothing claims the
  origin's root. Every URL the page emits — its tree, its file pages, its script, its API
  calls, and the links it rewrites out of Markdown — is built from that prefix rather than
  from the assumption that the root is its own. An old bookmark to
  `http://127.0.0.1:<port>/` now answers 404; `/browse` prints and opens the new address,
  and a page left open across the upgrade keeps its old paths until it reloads.
- `board`, `file-browse`, `plan`: the port is the session's, not a page's. `board.port` and
  `file-browse.port` are gone, and `serve.port` in `bytefly.json` replaces both — one
  number, one bookmark, and a pinned port that is taken is still reported rather than
  walked around. The board also loses its `board` section entirely (the port was its only
  key), a browser review no longer remembers a port per plan, and the footer draws one
  `◉ <port>` chip instead of a board chip and a browse chip that always said the same
  number. The pages keep their own prefixes, so `/board status` and `/browse status` still
  print the port they answer on.

- `board`: a session joins the team when it claims a card, and under a name derived from its
  id. The team's two names are now `team-lead` for the session serving the page and
  `team-agent-<last6>` for everyone else, so a card's owner chip, the Team tab's roster, and
  the bus record are one word that cannot drift when a session is renamed — and no join
  renames Pi's session any more, so the footer keeps the name you gave it (`/team join
  <label>` is the one door that still does). A read, a new card, a note, a plan, an edit, or
  an archive no longer puts a session on the roster: a teammate is a session that holds
  work. `/board status` reports the join whichever door made it, including a claim made
  with no page open, and the browser's `you` chip is the seat's own row. One session object
  per host now holds that seat, so `team`'s writes name the session exactly as `board`'s do
  while the page is served: `team` used to keep a session of its own and write
  `team-agent-…` beside `board`'s `team-lead`.
- `bytefly`: a transcript block derives its lines once, not once per frame. Pi re-renders
  every block on every repaint, and the shared tail block behind a board card, a session's
  peer list, and a shaped tail re-derived its rows and clipped every line each time — so a
  long session paid for blocks that had not changed, and a running tool's once-a-second
  repaint paid again. That block now memoizes on the width and rebuilds only when its input
  or the theme moves, like the tool frame, notice, and separator beside it: a 2000-block
  frame falls from 6.2 ms to 2.6 ms median (p95 8.2 to 3.1), and the share served from a
  render memo rises from 86% to 91%.
- `todo`, `check`, `goal`: the last transcript blocks that rebuilt on every frame now derive
  their lines once, like the rest of the kit. Their rows, their failure list, and their goal
  header are a pure function of the result they were handed, and `setInput`/`update` is
  already where that result changes, so a repaint is one comparison: a 2000-block frame
  falls from 2.3 ms to 0.3 ms median (p95 2.7 to 0.4) and the share served from a render
  memo rises from 91% to 97%, leaving Pi's own three built-ins as the only misses.
- `bytefly`: the footer stops re-measuring its line. `renderLine` assembled the line to
  decide whether it fit, assembled it again to shrink it, and then handed the result to
  `truncateToWidth` even when nothing needed cutting — and that truncation walks the string
  character by character, which was most of the bar's cost on every frame. Each pass now
  keeps the line it measured and a fitting line is returned as assembled: the footer's two
  lines cost 3.5–13 µs instead of 31–85, so the whole bar is under 20 µs per frame at the
  widths a terminal actually uses.
- `bytefly`: the footer repaints from a key instead of rebuilding every frame. Its two
  lines are derived from a snapshot the reader rebuilds each frame, so the bar could not
  memoize on identity the way a transcript block does; it now derives a key from the
  snapshot's own shape — every field, nested ones included, with a map walked as sorted
  entries — and serves an unchanged frame from the memo. A frame where nothing moved costs
  3.8 µs instead of 16–24 µs, and a frame that moved pays the key as well, which is the
  trade: the footer changes on a session event, not on every repaint.

### Fixed

- `board`: a card's path or owner chip longer than the card stays inside it. A chip is one
  line by design, so a long path crossed the card's border and the lane beside it; it now
  elides at the card's edge with the whole value on its hover title, and a title with no
  spaces wraps into its two-line clamp instead of being cut mid-word.
- `board`: a page that cannot read the board says so once and keeps serving. A snapshot read
  that failed under a running page — the board's directory removed or replaced by something
  that is not one — was raised from the ticker with nobody to catch it, so one unreadable
  board could take the session down with it; the frame is dropped, the failure is reported
  once, and the next tick tries again, so the page follows the board again as soon as the
  directory is back. One frame is also one read of the cards pile now, not two: the snapshot
  asked for the cards and for the files it refused separately, which parsed every card twice
  a second for as long as a tab was open.

## [0.20.0] - 2026-10-26

### Added

- `board`: a finished card can leave the board without being destroyed. It had two exits:
  stay in `done` for good, so every read pays for a history that only grows, or be dropped,
  which takes its notes and leaves a line in `ended/`. `archive` is the third — one card, or
  every finished card when none is named — and it moves the card's file into an `archive/`
  pile beside the cards, untouched, so its notes, plan, owner, and landed commit stay
  readable while the board, the rollup, and the page stop reading it. `list archived: true`
  reads the pile (`query` and `mine` narrow it; `status` and `round` do not apply), a
  lane-less `list` counts what it left aside so the omission cannot pass for a deleted
  history, and an id stays spent because the file's name is the id. `ended/` keeps its one
  reason: a drop is still the only thing that leaves a record, and it is also the way to
  delete an archived card. Nothing un-archives.

- `team`: an offer leaves a record, so an unanswered one stops looking like a card nobody
  has looked at. An offer is a bus event and nothing on the card, which meant a card offered
  to three sessions that all ignored it read exactly like one nobody had seen; `offer` now
  writes `offeredAt` after the broadcast — the moment, and no owner, since the first claim
  is still what makes an offer into work. A claim, an assignment, or a release clears it, so
  a record means the offer is open, and `board` reads it three ways: `offered 1m ago, and
  nobody took it` in `list <card>`, `offered 1m ago · nobody took it` under the card on the
  page, and `offered 1m ago — nobody took it` as the Team tab's reason.

- `board`: a card says what it is holding up, not only what it waits for. A link is stored
  on the waiting card alone, so `list <card>` and the page's dialog could name a blocker
  and never the cost of leaving one undone; they now name the cards waiting on it —
  `waited on by 1 card: #2 (todo)` in the tool's result, a `waited on by` rung in the
  dialog, both derived in `lib/board/view.ts` so the page holds no second copy of the
  rule. Both skip a finished card, unlike the drop refusal, which keeps every edge because
  it is about a link rather than about work.

- `plan`: a refinement keeps the revision it replaced, so two versions of a plan can be
  diffed and a comment carried onto a block that moved can be checked against the text the
  reviewer actually read. `write_plan` with `plan_path` overwrote the file in place and
  discarded the previous text — the only record was a per-section digest in a session
  entry, which dies with the session. The replaced text now sits beside the plan as a
  dotfile (`.‹plan›-r001.md`), numbered up to the newest five per plan, with the comments
  as the reviewer left them; a revision is never listed as a plan, opened by `plan_path`,
  or offered for approval, and the write's result names the one it kept. A refinement that
  changed nothing keeps nothing.

- `session-bus`: a session whose process is gone says so. The roster answers `gone` when
  a record's `pid` is no longer running — or when its start time is no longer that pid's,
  so a reused pid is not mistaken for a live peer — instead of waiting out the
  ten-minute TTL. The paths it held are nobody's from that call on, it keeps its row
  until its heartbeat ages out so a lead can see who died and reclaim, `session status`
  and `/sessions` count it as `1 gone`, and its label is free at once. A record with no
  `pid`, and a platform without `ps`, fall back to the heartbeat rather than being
  called dead on no evidence.
- `board`: the Team tab says `gone` for a teammate whose process is no longer running, in
  the refusal colour and ranked above a stale heartbeat. A card that teammate still holds
  joins **Needs a decision** with the reason `is not running — the card is free` and the
  Reclaim it has always allowed, instead of waiting out half an hour of silence first.
- `team`: `/team` reads a dead owner as work to take, not as a quiet teammate. Its presence
  line gains `gone: <labels>`, and one line above it names what the crash left behind —
  `reclaim #2, #3 — billing-core is not running` — for an owner whose process is gone and
  whose cards are unfinished. `reclaim`'s own description says the same, so a lead reading
  the tool's rules does not have to infer it.
- `board`: `list` works while planning. Plan mode shows only read-only tools, and the
  board is one tool over ten verbs, so the whole tool used to disappear — a model
  asking for the board was told it did not exist. It stays visible now and only `list`
  is admitted; `add`, `claim`, and the rest are refused by name with the exit guidance,
  which is the distinction the read-only hint cannot carry because the same tool writes.
- `board`: a dropped card leaves a record, and its number is never reused. `drop` wrote
  the file away and nothing else, and the next `add` took the freed id, so a note or a
  handoff naming `#29` could mean a different feature a minute later. Each drop now
  writes `ended/<id>.json` — the title, the lane, who ended it, when, and why — before
  the card goes, and the next id is the highest in `cards/` or `ended/` plus one, so a
  finished number stays finished.
- `board`: a card file this build cannot read is named instead of looking absent. A
  newer schema, a half-written file, or a record moved under another name was skipped
  silently, so a board written by a newer build read as "nobody has planned anything";
  `list` now says which files it refused and why, the page's footer counts them beside
  the store's size, and an action on one says the file is there and unreadable rather
  than that the card does not exist.

- `board`: a lane says why a card is in it, and what closed it. `blocked` asks a person
  for a decision, so `move` now records that decision in one line (`blockedBy`, at most
  200 characters) and the card face draws it instead of guessing from the last note; the
  sentence survives a `release`, because the decision is still pending, and is cleared on
  the way back into `doing` or `done`. A move to `done` records `landed` — the commit
  `HEAD` resolved to — because `done` is terminal and a finished card could not otherwise
  say which change closed it. Both fields are optional: a card may be blocked with
  nothing recorded, and a board outside a repository finishes cards without a commit.
- `web`: every served page shows the brand mark in its tab. `docHead` links the mark —
  the same `█▀█` / `█▀ █` blocks the header lockup draws, from one geometry — as an SVG
  data URI, with a second link behind `prefers-color-scheme: light` so a light tab does
  not carry a glyph tuned for a dark one. The three `/favicon.ico` stubs and the
  file-browse page's own blue circle are gone: a linked icon is one no browser has to go
  looking for, and the page's CSP already allows `data:` images. All three read by one
  convention, `tabTitle`: `<page> · <subject> · <count>`, the page named lowercase and
  the same word its header lockup carries, a part it does not have left out rather than
  drawn empty.
- `plan`: the review's tab names the plan — `plan review · <title>` — in the document
  rather than from script, so a strip of tabs reads apart before the page has loaded and
  the title has one owner instead of two.
- `board`: the page's tab names its board and how much is open — `board · <key> · 3
  open` — from the store's own key, so two repositories' boards are two tabs a reader
  can tell apart.
- `Tooling`: a capture records the frame it drew, so an asset that fell behind the
  renderer fails the tests. `bun run screenshots <name>` writes the frame's fingerprint to
  `scripts/screens/frames.json`, and `scripts/screenshots.test.ts` fails when the renderer
  no longer produces it — a frame changed without a recapture, on any OS and with no window
  open. The picture cannot be re-proved (two captures of one frame differ by subpixel
  antialiasing), so the frame that was on screen is what is kept; the hero is recorded and
  required, because it is the frame the root README embeds.

- `board`: a card records when it entered the lane it is in, and who moved it. Only the
  last writer survived (`by`, `updatedAt`), so "blocked for two hours" was an inference
  from a stamp that a note resets; every lane change now appends a transition, from the
  one `write()` all of them already pass through, and the card dialog gains an `in lane`
  row carrying the lane and how long it has held it. A card written before the log, or
  one whose entry has dropped off the front, omits the row instead of guessing; the log
  keeps the last eight, counted the way the notes are.

- `plan`: a comment a refinement carried onto another block says so. `carryFeedback` has
  four fallbacks after the anchored text itself — wording overlap, the gap a deleted step
  left, the section's end, the plan's last block — and the page drew the thread under
  whatever block it landed on with no sign that it moved, so a reviewer could read her own
  note attached to unrelated text and never learn it was a guess. Such a marker is now
  `> [!REVIEW moved]`, the card carries a `moved` chip whose tooltip says the block changed
  and the note was placed here, the flag survives a reload, a hand-off, and a save by its
  own author, and a later carry that finds the text again clears it.

### Changed

- `bytefly`: the two pages a session can serve are one cluster on the footer's state
  line. The board's `⊞ <port>` was a mode chip and file-browse's `◉ <port>` a segment
  of its own, so the two facts shared no weight: `◉` dropped four columns before `⊞`,
  and `⎇` sat between them, which made a pair read as two unrelated chips. One `ports`
  segment now reads both, in a fixed order — `⎇ main · ⊞ 5043 · ◉ 4909` — compacts
  from `⊞ 5043 ◉ 4909` to `⊞ ◉`, and drops as a unit. A bar too narrow for a port
  still says a page is up, which it had stopped saying at 56 columns.

- `board`: the status chip leads with `⊞`, a grid that is one column in every profile,
  where `▤` is East-Asian ambiguous and so cost a CJK-width terminal a second column
  and pushed the port beside it out of line.

- `bytefly`: the footer reads as two bands, one job each — modes, alerts, branch,
  worktree, and browse on the state line, the meters and the model on the resource
  line. The mode slot used to trail the meters, so the resource line was the dense
  one: `R96k CH 70%` dropped at 92 columns while the state line drew two chips on a
  92-column row. The state chips now lead their zone, so a mode appearing grows into
  the empty columns instead of pushing the branch and the worktree label sideways,
  and the gauge is the resource line's first segment, so the context percentage
  cannot move at all. The `│` that used to divide the two halves is gone with the
  slot it divided.

- `bytefly`: a failed job's chip is the one fact on the footer that no width drops.
  It was part of the mode slot, which was droppable, so a narrow bar lost `✗1` while
  an 18-column branch name stayed on the line above — the one chip that says the work
  broke was the least protected thing on the bar. It is its own non-droppable segment
  now, ahead of the modes, and it keeps its count (`✗1`) when it compacts.

- `bytefly`: a configured `price.budget` shows on the bar as `spent/limit`, in the
  warning colour once the spend reaches the ceiling. The budget used to speak once, in
  a single notice at the threshold, so the bar that reports the spend never named the
  allowance it was heading for; a fresh session against a ceiling now shows `$0.00/$5`
  from its first frame. The ceiling is formatted by its own `formatLimit` — the round
  number the user typed, trailing zeros dropped — so the notice reads `¥5.25 of ¥5`
  rather than `¥5.25 of ¥5.00`, and the bar and the notice read the same figure.

- `bytefly`: the model chip stops naming a provider its model id already carries, so
  `providerCount > 1` shows `deepseek-v4-pro` where it showed
  `(deepseek) deepseek-v4-pro`. A provider the id does not name still gets its
  parenthetical.

- `board`: a `list` call leaves the finished cards out and says how many it left, so reading
  the board costs what the open work costs rather than what the history costs — this
  repository's own board is mostly finished cards. `status: "done"` reads
  them, and a listing that names a lane or a `card` is unaffected; `query` and `mine`
  narrow what the listing shows rather than reaching past it, so a card the listing left
  out stays out and the count says it exists. `round` still counts every card, since a
  rollup that hid half the board would not be one.

- `file-browse`: a rendered README's links and images have one owner. The Markdown
  renderer and the raw-HTML sanitizer each built the anchor, the external rel attributes,
  and the lazy-decoding `<img>` for themselves, and had already drifted; both now emit
  through `view/emit.ts`, so the same link written either way is the same element.
- `worktree`: a managed worktree with nothing to report says `clean` in
  `list_worktrees`, which used to print a blank column where the `/worktree` screen
  printed the word. Both surfaces now word a row through one function, so the marks they
  show cannot drift apart, and a row the session is in says `current  clean` rather than
  leaving the checkout's state unsaid.
- `worktree`: the plan-mode refusal is one sentence. Five extensions showed their own copy
  of "Plan mode is read-only. Approve the plan before …"; `planModeRefusal` in
  `lib/plan-entry.ts` now names the action, so the guarantee reads the same wherever a
  command is refused.
- `bytefly`: a model the session cannot price is named instead of silently missing from
  the total. `CNY` has no fallback and `USD` falls back to Pi's recorded amount, which is
  `0` for a model its catalog does not know either, so the footer's cost segment now
  carries the count (`¥1.23 · 2 unpriced`), `/bytefly prices` lists the models with the
  `price.rates` key that would price each one, and the once-per-session notice names up to
  three of them instead of only counting records. A session whose every record went
  unpriced shows the count where it used to show no cost segment at all. No rate table and
  no FX conversion: the key is offered, never a price.
- `board`: the page no longer keeps its own copy of three rules the tools own. A card
  arrives in the snapshot with the priority it acts on and, when something unfinished
  blocks it, the dependencies named with their lanes — so the card face, the card dialog,
  and `board`'s refusal all say `waits on #2 (doing)` from one answer instead of three.
  The copies had drifted: the dialog listed a card's raw ids with its finished links still
  in them, so a card whose dependency had landed, or which was refused, said one thing in
  the lane and another inside the dialog. `plural` crosses to the browser as the module's
  own source, so `1 card` has one wording too.
- `todo`: reading the board is not work. The lag reminder treats a tool that may write
  as work, and `board` may write, so every `list` set the flag and could force an extra
  request; a `list` result now reads like any other reader, while `add` or `claim`
  still counts.
- `board`: the ten verbs are described once, in the table the tool description, the
  `action` parameter, and the prompt snippet all read — the parameter no longer
  restates them at a third length, and a new verb reaches every surface as one row.
- `worktree`: a worktree that has not committed since it was created says `no commits`
  instead of `merged`. A branch that never committed is an ancestor of its base, so
  `git branch --merged` called it landed while the work was still in the directory, and
  `list_worktrees`, `/worktree`, and the exit handoff contradicted themselves — `dirty`
  beside `merged`. The counts now come from the commit it was created at: `no commits`
  for an empty checkout, and `commits 2  merged` when that much work did land. A worktree
  this package did not create keeps the coarser answer, since nothing recorded its fork
  point.

- `board`: the card dialog reads like the record it carries. The only place a whole card
  can be read on the page was one flat run of lines, so what a card *is* and its history
  weighed the same. It is now two named sections: a head/value ladder for the card —
  owner, priority, updated, last edited (not "author": that is who wrote last), landed,
  waits on, plan, paths — with empty rows taking their labels with them, then **Notes** at
  body size on a 68ch measure, each sentence attributed under it. The plan and each path
  elide on one line with the whole value on the hover title, the nested scroll inside the
  notes is gone so the dialog's body is the only scrollbar, and `j`/`k` walk to the next or
  previous card without closing it, announced for a screen reader as `card 2 of 3: <title>`.
  The walk follows the board as drawn, so a folded lane is skipped.

- `board`: `list`'s `query` and the page's filter read a card's plan and the text of its
  notes, not only its title, holder, and path hints — the two fields that hold a card's
  reasoning are now two a reader can find it by, so `query: "CHANGELOG"` names the card
  whose notes are about it and `query: "2026-10-26"` names the one executing that plan.
  Both surfaces run one body (`MATCHES_QUERY_JS`), spliced into the page from
  `lib/board/card.ts`, so the filter box cannot find a different set than the tool.

- `Tooling`: the hero capture (`assets/screens/chrome.png`) is true of a real session. The
  frame shows the input editor between the rails and the footer, which it was missing
  entirely; prices its own tokens through the shipped DeepSeek USD table, so it prints
  `$0.023` and `CH 70%` — what a session with those tokens would see — instead of a typed
  `$0.31` and `CH 87%`; names the two jobs its notice is about (the test run that passed and
  the build that failed, the pair the tool gallery lists, where the notice had them swapped);
  counts the one call the turn rule sits under; and drops a version from the rails and a
  worktree chip that nothing else in the frame agreed with. A test re-derives each claim
  from the frame or from the tables.

- `board`: a lane's width follows the work it holds, so two cards earn more of the row than
  one and a long title stops wrapping in a column the lane was not using; a card's reason
  line gets two lines at the Team tab's size, so a blocked card's sentence reads instead of
  cutting at forty characters; and the Done lane keeps its tray, receding through its muted
  title rather than through a hole in the row.

- `bytefly`: the control center draws all three sections in one frame — a header rule
  with the attention at its right (`all clear`, `1 missing`, `2 off`, or `unsaved
  changes`), then one tab row with each section's count, any filter chips, and `writes
  Global` or `writes Project` — and gives the focused row its own pane: the facts and
  findings sit beside the list after a `╎` divider at 96 columns and wider, and the same
  block sits under the list, clipped to three rows, below that. The attention and the
  scope used to be two of several counts on a summary line under a bare title, and the
  focused row's block was always underneath it.

- `bytefly`: a control-center row is named for the thing itself — `worktree`, not
  `worktree/index.ts` — and carries at most one verdict word at the right. The label was
  the resource's file, so the name a reader knows came second and the checkbox shared the
  row with a path.

- `bytefly`: `s` switches where a change is written, Global or Project; `Tab`, `←`, and
  `→` change section, wrapping at either end. `Tab` used to switch the scope, so the key
  every other screen uses to change tab did something else here.

- `bytefly`: `/` filters the rows by text and `!` keeps only the rows that need attention —
  on Settings, only the values you changed. Both leave a chip on the tab row, so a
  narrowed list cannot pass for a short one, and the group counts and scroll range count
  what is on screen.

- `bytefly`: `?` prints every key the section binds, in place of the focused row's facts,
  with the movement keys in their own row. The bindings were described in prose only,
  where they could drift from the table the screen dispatches through.

- `bytefly`: the Settings rows are grouped under **Startup**, **Notifications**,
  **Session**, and **Price**, each value in one aligned column, and eight labels now say
  what they do: **Startup screen**, **When a turn ends**, **When the agent needs you**,
  **When a job ends**, **When a watcher matches**, **Resume after a job**, **Snapshot
  before a turn**, and **Health check at startup**. **Theme**, **Desktop notifications**,
  **Currency**, and **Session budget** keep their names.

- `bytefly`: all three sections draw the same height — the body is padded to the tallest
  section's rows — so switching tabs no longer resizes the dock.

- `bytefly`: `R` reloads to apply what you changed; the header says `unsaved changes` and
  the focused row's block says `Saved · reload to apply`. The only way to apply a switch
  or a setting was to close the screen and accept the reload offer.

- `board`: the page reads at the size a board actually reaches. `done` starts folded past
  six cards, with its count in the lane head, and a reader's toggle decides from then on;
  a lane holding no cards narrows to its head, its word, and its count, so the three lanes
  carrying work keep the width; and a card face offers one verb — `Claim`, or `Move` for
  work in flight — because its title already opens the dialog that holds the note field
  and the move controls. On a 26-card board that is 26 buttons instead of 59.

### Removed

- **Breaking:** `board`: the page no longer changes a card. `/board` serves a live view of the board and
  nothing else — the `board` and `team` tools are the only writers — because a browser is
  not an identity: every page write was made as the page's seat, and a page `assign` had to
  record "no handoff was sent". What went with it is a second copy of the card rules in the
  browser, which had already drifted from the server's. One token replaces the pair, so the
  note a page leaves is safe to hand out, and `/board status` prints one URL. The card
  dialog stays, as a read view of one card whole.

### Fixed

- `board`: a clean shutdown takes its seat note with it. `/board stop` cleared
  `page.json` and `session_shutdown` did not, so quitting Pi while serving left a note
  naming a dead port: every open tab reconnected forever, and the next `/board` anywhere
  spent a probe and a takeover before it could serve. Both closes go through one path now.

- `board`: `/board status` and `/board stop` no longer trust a note they have not probed.
  After the leading session ended, a viewer was still told `watching team-lead on :4812`
  and `stop` still refused with a port nobody held; `status` now probes the note it
  watches, names one that answers nobody, and `stop` drops it — token-safe, so a page that
  came back keeps its own note.

- `board`: `/board` opens the page it is about, and prints its address. The serving
  session's second `/board` did nothing (so a closed tab could not be reopened), a viewer
  opened a new tab every time, and no line carried the URL — though `openInBrowser`
  swallows a failure on the grounds that the URL is printed. One command now opens the
  page in both roles, and the line names `http://127.0.0.1:<port>/?token=…`.

- `board`: a page no tab ever loaded closes after two minutes. The idle grace was armed
  only after a stream had opened, so a browser that never came up left the port bound for
  the session; the server now arms a first grace at bind, and `/board` restarts the page.

- `board` and `lib/http`: a probe asks a page whether it is alive, not for its snapshot.
  The snapshot is a store read and a roster read on the same event loop, so a page busy
  answering its browser could be declared dead and taken over — two servers, one note. A
  new `/api/ping` route answers the question in one line, the probe waits 1.5 s instead of
  600 ms, and a page from an older build is asked for its snapshot once instead of being
  stolen.

- `board`: a start that cannot write its note no longer leaves an orphan listener. Only
  the bind was guarded, so a read-only board directory (or a full disk at the seat write)
  left a bound port with no note, no chip and no notice; the whole start is one `try` that
  closes the server it made and names the reason.

- `board`: `archive` with no card named reports a card it could not set aside. A sweep
  keeps only the cards it moved, so "every finished card" could set aside fewer with no
  word about the rest; the text now appends `· #3 was not archived (…)`, and the details
  carry `failed`.

- `Tooling`: a captured frame is the same frame in every terminal and at every moment, so the
  guard that holds `assets/screens/` to it can run on a runner. Two things broke that: the
  fingerprint hashed the frame's escape codes, which Pi's theme layer picks from `TERM`, so
  the Mac that captured a picture could never hand its hash to macOS, Linux, and Windows CI —
  it records the frame's text now; and a capture drew the frame, re-rendered it to record the
  fingerprint, and a test rendered it a third time, so a screen printing a live age (`/watch`'s
  `720s`) said three different things. `frameLines` draws every one of those moments against
  the clock the fixtures were built with.

- `board`: a call carrying a field its action does not act on is refused, naming the action
  that takes it, instead of being ignored. The parameters are one flat object, so `add`
  published `dependsOn` and then dropped it: the card was created without the link and the
  caller was told it worked. `add dependsOn ["4"]` now answers `add does not act on
  dependsOn: \`edit\` takes it.` — and the same check covers the rest of the family,
  `list` with `text` or `note` with `priority`. Every published field is held to an action
  that acts on it, so the next one cannot be added without an owner.

- `team`: a call carrying a field its action does not act on is refused, naming the action
  that takes it, instead of being ignored. `to` was the one that mattered: an `offer` that
  named a peer broadcast to every live session while the lead believed it had named one,
  and a `reclaim` that named one took the card back from its holder anyway. `offer` with
  `to` now answers `offer does not act on to: \`assign\` takes it.` The table of what each
  action reads is `ACTION_FIELDS` in `team/types.ts`, the sentence is `lib/stray-fields.ts`
  — one body, shared with `board`'s guard — and a test holds every published parameter to
  an action that acts on it.

- `session-bus`: the refusal for a label another session holds names the session that
  holds it, which is what the docs and two shipped changelog entries have promised since
  the join and `session({action:"name"})` landed. `takenLabels` returned a set of lowercase
  labels, so the holder was never in scope and the sentence stopped at
  `the label "billing-core" is already in use.` — a label the caller can see for itself.
  It now keeps the record and answers `… is already in use by session s2.` The other half
  of the promise already held: a refusal leaves both names and the watch alone.

- `plan`: approving a plan that was approved before replaces the todo items the earlier
  approval seeded. Nothing re-seeded a refined plan — `write_plan` needs plan mode, so a
  second round is the way back — and the merge matched by text, so a renamed step added a
  second item and left the first behind; the approval now records what it seeded and the
  next one removes its own untouched leftovers, keeping and naming any item somebody had
  started or finished. `write_plan` says the list is stale when it refines an approved plan.

- `board`: `card` names a field of `list`, and the parameters say so. The `card` description
  promised it was "used by every action but `list`/`add`" — stale the moment `list` grew a
  single-card read — so a model reading the tool built `action: "card"` and got
  `must be equal to constant`, once per verb, with nothing naming the mistake. `list`'s
  sentence now says `card` reads that one card instead of the board, and the action's own
  description says where the field belongs. The refusal itself still enumerates the verbs.

## [0.19.0] - 2026-10-25

- `board`: two sessions starting at the same instant no longer leave one of them saying the
  page did not start, and never leave two pages serving. A note is written before its server
  can accept a connection, so the loser of that race read a note whose page was a few
  milliseconds behind it and called it dead; it now gets the full 600 ms a probe itself may
  spend before the note is taken over, and a name that is momentarily free — a page between
  clearing its note and writing the next one — is chased instead of being counted as a failed
  takeover.

### Added

- `board`: `board.port` in `bytefly.json` pins the page's port, so a bookmarked URL
  survives a restart; the default `0` keeps one free port for the session. A pinned port
  that is already taken fails `/board` with a message naming the key instead of quietly
  serving on another one, and a page another session is serving still wins.
- `board`: opening the board joins this session to the team, and so does the first card
  it works. `/board` lands on the page's seat, `team-lead`, when this session serves it and
  on the session's own label when it watches somebody else's; either way it is listening,
  so a handoff or an offer is reported at its next turn and no turn is raised for it. The
  join is one request on `pi.events` — a command context cannot call a tool — and a board
  with no bus still serves, saying `no team` on the line. `/board status` reports the team
  this session is on, and the line that told you to run `session watch` is gone.
- `board`: the Team tab marks a live teammate that is not listening, with a `not listening`
  chip whose tooltip says mail waits for its next turn. The fact comes from the session's
  own record, so a peer that never wrote it is not accused of ignoring anything, and the
  page's signature includes it — arming a watch is news, not a heartbeat.
- `team`: `/team join [<label>]` puts this session on the team — under that label, or the
  one the bus already derived — and starts listening; `/team` with no argument still prints
  the round, and a label another session holds is refused with its owner named.
- `team`: `offer` is the third verb — a card nobody has taken is broadcast to every other
  live session as an event and **nothing is written**, so the first `board claim` takes it
  and two claimants are settled by the store's compare-and-set. `offer` checks the claim's
  own preconditions through `applyOp`, so a card somebody holds, or one that waits on
  unfinished work, is refused before anything is sent.
- `team`: `assign` and `offer` say whether the message will be woken for. `Not listening:
  <labels>` names the peers the message reached whose record says they are not listening,
  so the lead reads "it waits for that peer's next turn" instead of "delivered"; `/team`
  gains the same clause between who is live and who has gone quiet, and the details carry
  `notListening`.
- `board`: the card dialog can hand an unowned card to a teammate. `Assign to` picks a
  name from the roster (your own session excluded) and records the owner; the page cannot
  message a peer — a command context has no tool calls — so the assignment lands in the
  card's history as a note saying no handoff was sent, in the same revision. `team`'s
  `assign` remains the action that tells somebody.
- `board`: `list` takes `mine: true` — the cards this session holds, filtered by the same
  `holds` rule a claim is checked against, so the queue a teammate works from cannot list
  a card they could not release. It combines with `status` and `query`.
- `team`: `/team` prints the lead's round in the terminal — no page, no browser, and no
  bus required. It is the rollup `board list --round` returns, plus a line saying who is
  live and who has gone quiet, capped at ten lines so a long round says how many it left
  out instead of filling the screen.
- `board`: one page per repository, and a teammate can watch it. `/board` reads the note
  the serving session left beside the board's cards: when a page answers, this session
  opens that one instead of serving a second, and the toolbar and `/board status` say
  whose page it is. A viewer's page is read-only — the note carries a credential that
  satisfies every read and no write, the document says `data-writes="0"`, and the client
  draws no **+ New card**, `Claim`, `Move`, `Edit`, `Drop` or note field, so a teammate
  sees the board without a button the server would refuse. `/board stop` on a watching
  session says who serves it instead of stopping somebody else's page.
- `board`: the page serves as a seat — one fixed name, `team-lead`, with an id derived
  from it — instead of as the session that opened it. A card a browser claims stays the
  seat's after that session ends or `/resume`s, and `/board status` names the seat. The
  Team tab still marks your own row from the session you are reading in, so the seat
  and your terminal are two actors and the page says which is which.
- `board`: a card can be corrected. `board` action `edit` fixes its title, its path
  hints, its priority, and what it waits for — by the session that holds it, or by
  anyone while nobody holds it, including a `done` card, because a title is what a
  reader reads rather than a step of the work. An omitted field is left alone, so an
  edit cannot clear a link it never showed; the page's new-card dialog is the same
  form, prefilled and headed `Edit card #4` with **Save** in place of Add.
- `board`: a card carries a priority — `high`, `normal`, or `low`, set by `add` or
  `edit`. A lane sorts `high` first and then by age, so a lead can order the queue
  without a fifth lane; the card chips its priority only when it is not the ordinary
  one, and the row's trailing text says the same word.
- `board`: a card can name what it waits for. `edit` with `dependsOn` records the ids,
  refusing a card that is not there, the card itself, and a loop through the existing
  edges; while one of them is unfinished the card cannot be claimed, assigned, or
  moved to `doing` or `done`, and a card another one waits on cannot be dropped. The
  refusal, the card's reason line, and the Team tab say `waits on #2 (doing)` in the
  same words, and the page offers no `Claim` on a card the rules would turn down — the
  Team tab gives it a row of its own instead.
- `board`: `reclaim` is a board action now, not only the page's and `team`'s — the
  same operation, from any session, for a card whose owner has gone. `list` also takes
  a `query`, matching a title, a path hint, or a holder with the rule the page's filter
  already used.

- `board`: the page is rebuilt on the shared kit, with the reading of the board put
  first. The toolbar carries the serving session, a live badge, the Board|Team
  switch, done-of-total progress, a filter and a keys button; the composer is a dialog
  behind **+ New card**; four lanes with sticky, foldable heads hold cards that show
  an owner and an age, path chips, and one line saying why the card is where it is; and the Team tab is two tables — owners, then the cards that need a
  decision — instead of five equal panels. `n`, `/`, `j`/`k`, `Enter`, `t`, and `?`
  drive it from the keyboard, and a filter matches a card by title, path, or holder — on
  both tabs, which is what makes it one control; at a narrow width the board opens on
  the first lane that holds a card. The card dialog names its lane with the same dot and
  word a lane head wears, separates its notes with who and when on their own line, and
  offers `Move to` only the lanes the card can reach, so the lane it is already in is
  never a disabled button that looks selected. The Team tab is a dashboard now: a
  **Needs a decision** queue of rows whose left edge carries the kind, with the reason
  on its own line and `Reclaim` — or `Claim` when nobody holds it — on the row's edge,
  beside a **Teammates** list read from the session bus's own records, where each
  session states `live`, `quiet`, or `no record`, shows its `you` chip, its waiting
  mail, and what it holds; an owner whose label nothing answers to keeps its row, and
  with `session-bus` unloaded every state reads `—` and the tab behaves as it did.
  An owner whose last card is done keeps its row instead of vanishing from the rollup
  the moment the work ends. A review pass in the dark theme then took the page's
  outline weight down: decision rows sit on a new `--raised` step above `--surface`
  instead of a hairline box, the roster drops its per-row rules, the Done lane sits on
  the page so history stops competing, the reason line speaks one voice (`no plan
  recorded`, `planned`, or the blocked card's note), a teammate's mail badge sits beside
  its name, the Done strip's ids carry a dotted line, and a dialog focuses its panel
  rather than its close button — so the ring lands on the window, not in a corner.
  The New card dialog then took the shape its job asks for: **Title** and **Paths** are
  stacked with their labels above the boxes, the title is the loudest field on the page
  and shows a `n/120` count once you type, the path hints no longer sit in a 197px
  column, the field box takes the focus ring instead of the input inside it, `Cancel` is
  the dialog's one closer, and an empty board keeps its own explanation instead of
  opening the dialog over it. The dashboard then had to hold a working-sized team: a
  card that is both idle and unplanned is one row now instead of two (and the count
  stops overstating), a decision is two lines with its owner and action on the title's
  line, the queue stops at one screen above 1180px and scrolls inside its panel so the
  roster and Done stay in view, a quiet session says how long it has been quiet, and a
  clamped decision title keeps its own tooltip.
  Its modals are the kit's `bf-dialog` behind one `dialogScript` (the Tab trap,
  `Esc`, the backdrop click, and the focus return the shared contract promises),
  replacing the page's own native-dialog implementation, and a closed tab lets the
  page stop a minute later instead of answering a port for the rest of the session.
  The polish pass on top: the
  composer is the kit's modal, so the page opens on the board and its draft survives
  a stray `Esc` or a backdrop click (`Cancel` discards it), each lane is a tray with
  a sticky head and a count pill, the card title is the page's loudest text, a hovered
  card lifts and a finished one recedes, and the toolbar's controls wrap as one group.
- `team`: the lead's round over the board — `assign` and `reclaim`, the two actions
  that need the session bus. `assign` hands a card to a session that is already
  running: it checks the card's preconditions, sends a handoff through `session send`
  (`kind: "handoff"`, carrying the card, its paths, its plan, and the lead's note),
  and only then records the owner. A failed send leaves the card untouched and says
  so; a card that changed between the send and the assignment is reported with the
  peer told to claim it. Nothing is spawned — the handoff waits in the recipient's
  inbox, and its armed watch is what raises the turn — so `team` is a message, not a
  launch. `reclaim` returns a card to To do and keeps its notes. The owner it records
  is the session — `assign` asks `session status` who answers to the label and keeps
  the id, so a peer that renames itself still holds its card. The call goes through
  `SESSION_TOOL` in `lib/tool-names.ts`, so a tool rename breaks both sides.
  `session-bus` now treats the `handoff` kind as the work order it is: a waking turn
  announces `1 handoff`, keeps 800 characters of the body so the card and its next
  step survive, and tells the peer the work is theirs to record and start — so the
  turn that rises begins the card instead of reporting that mail arrived.
- `board`: one shared feature board per repository. A card is one feature — its
  outcome, the session holding it, path hints, the plan it is executing, and the
  notes that explain it — and each repository has one board, filed under its common
  git directory so every worktree sees the same cards. The `board` tool lists,
  adds, claims, releases, moves, notes, plans, and drops them, and `list` with
  `round` returns the lead's rollup of owners, unassigned, unplanned, blocked, and
  idle cards. A card file is created exclusively and updated by re-checking the
  operation's preconditions, so two sessions cannot share an id and a card that
  changed underneath is refused rather than overwritten. Steps stay in the owner's
  plan and `todo`; ownership is advisory, and `session-bus`'s path claims remain the
  lock. `/board` serves the same cards as a loopback page with a Board tab and a
  Team tab; writes from it are made as the page's own seat and never touch the
  repository.
- `subagent`: a read-only delegation, and every built-in agent that reads files,
  can read a document. `read_doc` joined the reader allowlist, so `explorer`,
  `planner`, `reviewer`, `worker`, `researcher`, `tester`, `debugger`, and
  `documenter` pass it to the child beside `read`, `grep`, `find`, and `ls`, and
  `readOnly` keeps it as a reader instead of dropping it. The name and the reader
  set now come from `lib/tool-names.ts` and `lib/policy.ts`, so the agent lists,
  plan mode's allowlist, and rewind's snapshot policy cannot drift apart.

- `bytefly`: `/bytefly upgrade` installs a pending update through Pi's own package
  manager instead of a command the user has to type. The action confirms first,
  then calls `DefaultPackageManager.update()` — the manager that already names each
  configured package, owns the install root, and honours a project's `npmCommand` —
  so no shell is involved and a pinned npm version or a `PI_OFFLINE` session is
  skipped by Pi itself. The manager reports progress per source, which a TUI
  session shows as it runs, and returns nothing, so the answer is a re-read of what
  is left: `every configured package is updated — reload to use the new version`, a
  warning when a package is still behind, or the manager's own message when the
  install fails. The snapshot, the marker, and the cache are rebuilt from that
  re-read, because the entry they held described the version just replaced. The
  update handle gained `apply()` beside `recheck()`, `/bytefly upgrade` is a
  reserved first argument, and the two copies that assembled a snapshot are now
  one.

- `web-access`: `web_fetch` renders a JSON, CSV, or XML body as text instead of the
  blob it downloaded — an array of records as an aligned table over the union of
  their keys, an object as indented `key: value` lines, comma-separated rows by
  RFC 4180 quoting, and XML as an indented tree with attributes as `@name`. The
  declared content type decides first, a `text/plain` body is sniffed only when it
  has a shape, and anything that does not parse keeps its raw form, so a malformed
  document is never made harder to read than it already was. Rendering happens once
  per fetch, before the cache stores the result, so `startIndex` and `find` page one
  stable string; a body past `MAX_SOURCE_CHARS` stays raw, and the rendered text
  stops at `MAX_RENDERED_CHARS` with a note saying so.

- `plan`: `/plan list` says how big the plan store is. Its header now carries the
  bytes this repository's plans hold and how old the oldest one is —
  `Plans (7) — 24.8 kB — oldest 3mo ago — …` — in both the notice and the docked
  screen, derived from the directory walk that just happened rather than from a
  second index, so reporting a size cannot drift from the files. Nothing deletes a
  plan: the store reports its footprint, it does not manage it. The byte formatter
  this needs moved from `file-browse` to `lib/format.ts`, where the two readers
  share one body.
- `wechat`: `send_wechat` sends one local image beside its text, and it arrives on the
  phone as a picture rather than a document attachment. The upload is now one body
  for both shapes — file and image differ in the media type (3 vs 1) and the item
  they post (`type: 4` file vs `type: 2` image, with `mid_size` and the hex
  `aeskey`) — and a path whose bytes sniff as no image is refused before the
  upload, so the image route cannot become a general file sender. The tool takes
  `text` or `image`, exactly one, and its text half keeps the "do not repeat the
  turn in flight" refusal while an image is allowed mid-turn because the bridge
  never produces one. This reverses half of the documented non-goal: outbound
  video and voice stay out.
- `wechat`: two peers' turns run at once, each with its own interaction channel, so a
  forwarded dialog has one owner per conversation instead of one in the whole
  bridge. `dialog/channels.ts` builds a channel per peer, routes a reply only to the
  prompt that peer is waiting on, and aggregates the waiting prompts so the control
  screen shows one `Prompt` line per peer and `/wechat status`'s dismiss withdraws
  only the sender's. `PEER_CONCURRENCY` is 2 — not a setting, because every
  concurrent turn is a full model run on the user's budget — and the free slot goes
  to the peer whose message has waited longest, so a talkative conversation cannot
  starve a quiet one; a third peer is queued and acknowledged as before. The
  bridge's single-turn accessor is gone with it: `send_wechat` asks whether the
  owner's own turn is running, and presence suppresses its "still working" line
  only for the peer that is waiting on a dialog.
- `wechat`: a turn abandoned by a close now tells the peer instead of going silent.
  `/wechat new`, `/reload`, a fork, a logout, and a process exit all stop the
  peer's running turn, and the shutdown now sends one short line per peer that
  still had work — “the session stopped before this answer finished” — after the
  turns stop and before the connection is released. A peer whose messages were
  only queued gets that same one line rather than a bubble per message, the
  aborted turn no longer adds its own `failed` line beside it, and each notice is
  cancelled on its own five-second deadline so a hung connection cannot hold the
  exit: a notice that could not be delivered is reported on the terminal once and
  not retried. A reconnect after an expired session keeps the silent path, where
  the token is already dead.
- `skills`: a model-invoked `project-docs` skill keeps a project's documents telling
  the truth about the code. A bare `/skill:project-docs` is a read-only audit across
  five faces — the tree against the docs, the docs against each other, the changelog's
  commit window, the roadmap's own ids and caps, and the front door's examples — and
  every finding names the mode that fixes it. Four modes then write, one artefact each:
  `changelog` records a bullet in the same commit as the change, `release <version>`
  curates one version's section from the project's own rules, `roadmap` re-derives its
  items from `git log <last-tag>..HEAD` and deletes what shipped with the reason
  recorded where the item was, and `readme` syncs the catalog rows, the counts the pages
  state, an example that runs, and the mirrored translation. It discovers each project's
  documents, version source, category spelling, item form, and guards instead of
  imposing a template, and leaves judgement — priority, dates, non-goals, contribution
  policy — with the maintainer. Nothing in it assumes this package: the branch is `HEAD`
  rather than a name, several per-package changelogs are a scope question, and a
  changelog a tool generates is refused rather than hand-edited, with the entry sent
  upstream to the commit message, a changeset fragment, or the generator's config. Every
  mode was then walked against a project it had never seen — `master`, no tags, a
  changeset-generated changelog, a roadmap without ids — which added the contributor
  path's commands to the audit's cross-document face, made `release` hand a generated
  file to its generator, and stopped an absent link reference from being read as a
  defect. The mode also verifies a release it did not cut — the tag's own manifest, the
  heading, the link refs, the version stamped in the guides, the release body against
  the section the project's tooling prints, and the publish run still awaiting its
  approval — which is how this window found 0.18.0 half-published.

### Changed

- `team`: the tool's description says what is true of each action — `reclaim` writes the
  card alone and sends nothing, so it needs no bus — instead of tying all three to the
  team, which sent a model looking for a transport `reclaim` never touches.
- `board`: `done` is terminal for `release` too. It was the one transition without a
  finished-card guard, so a card its holder released went back to To do — reopening the
  order every dependency had already been recorded against. A card finished by mistake is
  dropped and added again, and the "a link is an order, not a lock" caveat it created is
  gone with it.
- `session-bus`: `name` and `watch` are one action, `join`. Nothing joins on
  `session_start` in any mode, so a fresh session's `/sessions` board is empty and a peer
  appears only once it joins; `/sessions` and `session status` are reads that never add
  the reader to the bus, while the first action that needs an address — `send`, `inbox`,
  `claim`, or `release` — joins as before. `session({action:"join", label?, wake?,
  listen?})`, `/team join [<label>]`, and the board's `w` are the one way in: they join,
  rename this session on the bus and in Pi when a label is given, and start listening for
  mail, and the join is what starts the heartbeat, so a named session no longer goes stale
  after the ten-minute TTL while it is alive. `/sessions` itself takes no argument and
  does one thing — open the board; its `name`, `watch [off|wake]`, and `help` sub-commands
  are gone. `wake` is `join({ wake: true })`, `listen: false` is how a session is on the
  bus without mail, and the board's `w` starts and stops listening. The empty board says
  how to join, and a status read says it is not on the bus yet.
- `session-bus`: a session's record carries whether it is listening. `join` writes the
  watch state to the record and removes it when listening stops, so a peer's `status` read
  answers "can mail reach this session at all?" without asking it; an absent field means
  no, which is also how a record written before the field existed reads.

- `rewind`: the `/rewind` list answers `Enter` only. `r` chose the focused point as well, was
  never hinted, and means the opposite one screen later, where it reverts — so the shortcut is
  removed rather than taught twice. The poster's fixture alternates its snapshot marks
  (`◆–◆–◆`) so the frame shows both answers instead of a two-then-one run that reads as a
  rendering fault, and its alt text now says "a detail line naming the snapshot the focused
  prompt holds" in place of "focused prompt's snapshot detail", which promised more than the one
  line the screen draws.
- dev: the six screens that drew a short frame into a tall window now ask for the window their
  frame needs — `agents` (46% empty below the closing rule), `check` (35), `check-detail` (34),
  `compaction` (33), `review` (23) and `todo` (23) — with the `bounds`/`size` pair `rewind` and
  `watch` already used, which takes them to 7–13% and flushes the right edge. Only the posters
  moved: no frame gained or lost a line, and the 100-column window `watch` has replaces the
  95-column default, so a few long lines now end five columns further right instead of clipped.
  `question` (11%) and `job` (17%) were measured and left.
- `rewind`: the `/rewind` list's footer names the keys it already answered — `PgUp`/`PgDn`
  and `g`/`G` or `Home`/`End` — instead of only `↑/↓` and `k`/`j`. The cursor has always
  jumped on those keys, `docs/extensions/rewind.md` already said so, and `watch`, `todo`
  and `check` print the same two hints for the same list primitive, so the screen was the
  one place the whole key set was not visible. `assets/screens/rewind.png` is recaptured
  in a window sized to its 13 rows, which takes the poster from 23% empty below the
  closing rule to 7%, like `watch` and `memory`.
- dev: `assets/` is grouped by what writes it — `cards/` the posting posters with
  their stylesheet, `screens/` every captured frame (the terminal surfaces, the two
  browser pages, and the tool gallery), `tools/` the one-PNG-per-tool files — so the
  directory a file lives in is also the command that regenerates it, and no image sits
  loose beside a stylesheet it has nothing to do with. No image changed: the captures
  reproduce byte for byte, and `package.json`'s preview `image` URL follows `chrome.png`.
  The rewinds' screen fixture keeps its own `assets/review.png`, which is text a
  fictional repository shows rather than a path in this one.
- `docs`: the `/context` screen is captured like every other screen — it joins
  `SCREENS`, so the suite renders it at three widths — and the guide embeds the
  image in place of the pasted report, which no longer had to stand in for one.
- `docs`: `assets/chrome.png` is drawn from a fixture like every other asset
  instead of a live `pi -e .` turn, so a recapture is byte-identical for the same
  code and the frame names no machine's model or spend. The `chrome` frame joins
  `SCREENS`; `captureChrome`, the agent-dir seeding, and the session polling that
  waited on a real turn are gone.
- `test`: the docs table check moves into `test/structure.test.ts` and covers every
  Markdown doc rather than the two entry READMEs alone, with `scripts/` added to the
  trees the link check reads. It immediately found two more rows that split
  themselves the way the `worktree` catalogue row did — in
  `docs/extensions/bytefly.md` and `docs/extensions/wechat.md` — both now escaped.
- `docs`: the user guide's edition stamp moves to Pi 1.4.0 after a recheck against
  it: every Pi command and flag the guide names is confirmed against `pi --help`
  on 1.4.0, a real 1.4.0 session loads the pack, and the plan, to-do, rewind, and
  session key tables match the frames `bun run screenshots render` draws on it.
- `test`: the scripts-surface guard reads `scripts/` as well as the doc trees, so
  `scripts/README.md` — the page that states the rule — is covered by it rather
  than exempt from it.
- `docs`: [`scripts/README.md`](./scripts/README.md) is the tooling contract — the
  two capture mechanisms, fixture ownership, and when an asset is recaptured,
  including the hero's live session and the `bun.lock` floor it prints.
  `docs/development.md` keeps the commands and points at it, and the claim that no
  live state can reach the hero's frame is corrected to name what does.
- `test`: `scripts/` is re-cut around the four jobs it does: `capture/` holds the
  two mechanisms (Terminal.app and Playwright, with the JXA crop beside its
  caller), `screens/` the frames and their fixtures, `shots/` one CLI per
  captured page, `tools/` the gallery, `examples/` the sample inputs. Documented
  commands keep their names; module paths, the `SCREENS` export, and the WeChat
  probe's invocation break — it is now `bun run probe:wechat`. Two guards land
  with it: the third shot CLI's argument contract is pinned like its siblings',
  and the hero's agent dir is seeded from an allowlist rather than copying every
  config of the capturing machine.
- `docs`: the catalog now says its groups are the
  promises the roadmap tracks and that the
  user guide (`docs/user-guide/`) covers the same ground chapter by chapter; and the
  Documentation table gains the [documentation index](`docs/README.md`). The
  capture rule moves to
  ``docs/development.md`(`docs/development.md#screenshots), which now says the
  hero prints the floor `bun.lock` resolved and not the `pi` on `PATH`. The
  `worktree` catalogue row's unescaped pipes, which split it into four columns
  wherever the table is rendered, are escaped in both entry READMEs.
- `test`: the dev floor is raised to Pi 1.4.0 (`typebox` 1.4.3, `bun.lock`
  refreshed), so `bun run check` proves the package against the newest published
  peers instead of 1.1.0. The peers keep their `"*"` range; nothing a consumer
  installs changes.
- `docs`: the user guide (`docs/user-guide/`) is re-cut so a page is one job —
  nine chapters and two lookup pages instead of eight chapters whose middle held
  a third of the manual. `plan-and-delegate` becomes `plan-and-verify`,
  `track-and-remember`, and `delegate-and-background`; the five packaged skills
  get `packaged-workflows`, out of four subsections and a closing paragraph;
  memory moves to `track-and-remember` with the rest of the state that outlives a
  turn. Page titles and footers drop their numbers, so a page can be inserted
  without renumbering its neighbours, and the home indexes all 19 extensions and
  5 skills — a row set `test/extension-load.test.ts` now holds. `reference.md`
  folds its command table and alphabetical index into one three-column table,
  which also settles the five descriptions the two copies had drifted on.
- `docs`: every extension's doc is one page under
  [`docs/extensions/`` (`./docs/extensions/`), and it opens with its capabilities —
  one row per capability, the tool, command, or key that delivers it, and what
  you get. The template in
  [`docs/development.md`(`docs/development.md#one-doc-per-extension) is rebuilt
  around that section, the `README.md` beside each extension's code is gone, so
  the page is its only doc, and `test/extension-docs.test.ts` holds the heading
  order, the capability table, the Markdown-free `extensions/` tree, and the
  rule that every tool and command an extension registers is named in it.
  `package.json` ships `docs/extensions/**`, so the pages travel with the
  published package. WeChat, bytefly, plan, check, subagent, and todo rank their
  capability rows by user value and add a `Status` column for shipped,
  unreleased, and partial capabilities; bytefly also names its theme, status-chip,
  delegated-cost, tariff, proactive health, Pi-release, and reload capabilities;
  plan names its git-shell, delegation, goal, split-gate, stale-step, path, and
  store safeguards; check names its plan-mode refusal, single-run guard, target
  selection, rerun, and detection families; subagent names its plan guard, tool
  allowlist, project-agent trust gate, parallel/chain bounds, per-step cwd,
  background cap, and session-owned background run; todo names its atomic
  validation, terminal-safe normalization, compact result, transcript rendering,
  and headless listing; goal, question, job, and watch name their plan lifecycle,
  tab/submit/language, deadline/clear/escalation, and
  outcome/transcript/sanitization capabilities; and session-bus, context,
  worktree, rewind, and memory name their board units and verbs, compact result
  and gauge, plan and PowerShell guards, busy-git and root/untracked bounds, and
  root anchor, recall switch, and headless surfaces; and web-access, file-browse,
  file-read, and file-open name their write-style fetch, printing and live chip,
  extraction progress, and codemode-only exposure.
- dev: the posting cards cover the board and the team — `assets/cards/board.html`
  draws the lanes' trays, one card's atoms, and the lead's round beside the page's seat
  and live badge, and `board-team.html` draws `assign`, `offer`, and `reclaim` as three
  bands — so a capability can be posted without a screenshot of a live page. The
  capture command is `screenshot:cards` (it was `screenshot:plan-flow`, which now names
  only half of what it captures), it takes several card names at once, and the four
  posters share `assets/cards/cards.css` (was `plan-flow.css`).
- dev: `bun run tools:render` forwards `list`, `render`, `html`, `gallery`, and
  `tools` to `scripts/tool-renderings.ts`, and the two asset regenerators compose it
  (`screenshot:tools` and `screenshot:tool-pngs`), so a subcommand is reachable by
  package script instead of a raw file path. `AGENTS.md` and `docs/development.md`
  now name package scripts only, and the scripts table lists every entry —
  `check:static` and `config:migrate` were missing from it.
- `wechat`: the poll probe also reports the `group_id` and `session_id` a message
  carries, and `WeixinMessage` declares both, so one run with `pi` stopped answers
  whether a message posted in a group is delivered at all — the question the
  roadmap's group-chat item turns on. Nothing in the bridge routes on either field:
  a conversation is still keyed by its sender.
- `wechat`: the extension's 34 modules are grouped into seven role directories —
  `transport/` (the only place that talks to iLink), `state/` (the three files a
  session leaves on disk), `peer/` (one peer's session and its queue),
  `commands/` (a slash verb), `text/` (what a peer reads), `dialog/` (a question
  asked over WeChat), and `view/` (a full-screen surface) — with `index.ts`,
  `bridge.ts`, `tools.ts`, `config.ts`, and the shared seams left at the root as
  the wiring, the public surface, and the modules every directory imports. This
  is wechat's half of the roadmap's `F4`, so `rewind` is the only extension still
  flat past the size: behaviour, the manifest entry, and every test are unchanged,
  and the count the roadmap states is still the tree's 34, held by
  `test/roadmap.test.ts`.
- `docs`: [`docs/architecture.md`](`docs/architecture.md`) is rewritten as the target
  architecture rather than a snapshot of the tree: what the host loads, the four
  moments of an extension's life, the hook families, state and derived views, the
  three cooperation mechanisms, the four layers, the process shapes, the trust
  boundaries, and where a change belongs. It owns no inventory — each list belongs
  to the doc that already has it — and the three rules the code has not reached yet
  are named there and carried as `F3`–`F5` in
  `ROADMAP.md`. `test/architecture-doc.test.ts` holds
  the page's own claims: every path it names exists, every `lib/` directory is
  named, and every roadmap id it cites resolves.
- `skills`: the `refactor` skill measures a scope instead of asking the model to eyeball
  it. `scripts/inventory.ts` prints the languages it read, the size distribution, fan-in
  from resolvable imports, churn over a stated window, test proximity, and the files
  above the 90th percentile — and names what it could not measure, such as a shallow
  clone's missing history or a language it cannot parse, rather than reporting zero.
  That outlier list is also the audit's budget, so the report has to say what it left
  outside it. The signal table and the post-selection rules moved to `references/`, the
  procedure gained a quality gate, and the description now names the handoff, so a
  request to execute a refactor routes here instead of missing the audit-only wording.
- `skills`: the `changelog` skill works on any project's changelog instead of this
  package's. It finds the file, its category names and order, the scope prefixes, the
  bullet shape, and the release document, states that profile in one line, and keeps
  each mode's detail in a `references/` file — `SKILL.md` is a router at 77 lines
  rather than a manual at 148. The new `scripts/state.ts` prints the tag, the commits
  in the window, the `[Unreleased]` categories, the empty and duplicate headings, and
  the link refs, so an audit starts from facts instead of a hand-run `git log`.
  `tsconfig.json` now typechecks `skills/` for the script it ships.
- `skills`: the `changelog` skill is now `project-docs`. `/skill:changelog` no longer
  resolves: the read-only audit is the bare `/skill:project-docs`, recording one bullet
  is `/skill:project-docs changelog`, and a release is `/skill:project-docs release
  X.Y.Z`. Its `scripts/state.ts` and references moved with it, `test/changelog-skill.test.ts`
  is `test/project-docs-skill.test.ts`, and the guide's section is now *Keeping the docs
  honest*.

### Removed

- **Breaking:** `plan`: an approval no longer takes `units`, and no longer writes or removes a
  `## Team` section. A plan is approved as one flow, and a table an older
  approval left in a plan file is ordinary prose: nothing reads it, `write_plan`
  accepts it, and `set_plan_steps` ticks its steps like any other section. The
  split's rules — overlapping paths, a dependency cycle, more than two owners, a
  shared file, no lead — went with the parameter that fed them, and so did the
  roster card `exit_plan_mode` printed.

- **Breaking:** `session-bus`: the tool's `join` no longer takes a unit — a session cannot hold
  one — and `leave`, the `team` parameter, and the `units n/m` line in `status`
  went with it. A session claims the paths it means to edit and releases them when
  the work merges: `release` takes a path list, and ending the session is what
  frees everything else. `join` is the membership verb now: it puts this session on
  the bus under a label, listening.

- **Breaking:** `plan`: the `plan.team` row is gone from `/bytefly settings`, and the key is no
  longer read from `bytefly.json`. A project that still sets it keeps an inert
  key, and the screen lists twelve preferences instead of thirteen.

- **Breaking:** `skills`: the `parallel-dev` skill is withdrawn: `/skill:parallel-dev` no
  longer resolves, and nothing replaces it. Its mechanism — a lead and a team of
  sessions sharing one approved plan — was the part the package could not carry:
  a lead cannot start a peer's turn, so every round cost the user a switch per
  owner, and a split too tightly coupled to divide was approved anyway. The bus
  keeps the coordination that does not need one: labels, `send`/`inbox`, path
  claims, and the inbox watch.

- **Breaking:** dev: `assets/cards/parallel-dev.html`, its PNG, and the `terminal.css` it alone
  linked are deleted, and the posting-cards capture takes `flow` or `graphic`.
  The two `lib/` directories the feature had hoisted — `lib/plans/`
  (the `## Team` codec, the split rules, the `plan.team` switch, the plans
  directory) and `lib/claims/` — are dissolved into their one remaining owner:
  the section scan is `extensions/plan/sections.ts`, the plans directory is a
  line of `plans.ts`, and the claim-path rules sit beside the bus that claims
  through them.

### Fixed

- `board`: two sessions starting at the same instant no longer both serve the page. A
  session that had judged a note dead removed the name without reading it again, so it could
  delete the note a faster session had just written — both then served, and only one page
  was findable. The note is moved aside, read again, and put back when it is not the one the
  caller proved dead. `check (ubuntu-latest)` found it: the same run passed on macOS and
  Windows, where the two reads do not interleave.

- `board`: a second `/board` that lost the race for the page note attaches to the session
  that won it instead of reporting `the page did not start (another session is serving
  page.json on this board)`. The ladder that settles the note — write, attach to a winner
  that answers, take over a note proved dead — now runs more than once, so the loser of a
  *takeover* re-reads and attaches rather than describing a page it never asked about, and a
  note that is removed in the same instant is retried instead of being reported as
  unreadable. A note this build cannot read is named with its path, because "another
  session is serving" is a thing the code can see and therefore must not guess.

- `board`: a note left by a page that died no longer blocks `/board`. The note named a
  page that answered nobody, and because the name was taken no later session could serve
  either — `/board` reported `the page did not start` and the repository had no page until
  the file was removed by hand. It is a notice now, naming the port and the URL of the page
  that note named, and the session takes the note over and serves in its place.

- `bytefly`: the Settings section finished losing the two app rows that left the
  catalogue for `/settings`. `applyAppSetting` still switched on `outputPad` and
  `showHardwareCursor` — unreachable branches, kept alive by two `SettingsStore`
  setters nothing called — and the module still called the catalogue "thirteen"
  rows while describing a delivery-method row that has been `bytefly.json`-only
  since it left the screen. The detail pane's description now wraps to the width
  it actually has instead of stopping two columns short, and both the extension
  page and `docs/configuration.md` name only the app rows the screen carries.

- `plan`: `/plan list` keeps its footer. The docked index budgeted seven rows
  around the list while its own frame spends eight — header, summary, blank, the
  focused plan, the closing hint, and the rule — so a list that filled the
  viewport lost its closing rule by one row. It now counts the path block through
  `detailBlockRows`, the arithmetic `/rewind` already uses, and takes the dock to
  itself while it is open, so the goal and todo rails no longer shrink the slot
  it was measured against.

- `plan`: approving a plan no longer reports a goal write when the `goal`
  extension is disabled. The approval probes for the registered tool, the way
  `goal` probes for `enter_plan_mode`, and stays quiet when there is nothing to
  record.

- `plan`: an `enter_plan_mode` call that was already in flight when plan mode came
  on is answered with "Already in plan mode" instead of being refused as not
  read-only. The guard's exemption is still matched by source path, so a
  same-named tool from another extension stays blocked.

- `plan`: a plan can read a document. `read_doc` is a known reader while
  planning, so a plan built from a PDF, Word, OpenDocument, RTF, or Excel file no
  longer has to leave plan mode to read it.

- `session-bus`: pruning no longer deletes a claim that a peer took after the
  pruning session read the session list. `store.prune` decided which claims to
  keep from the caller's active set, and that set is a snapshot: a peer that
  registered and claimed in the window kept its record and lost its claims, and
  nothing told it. The store now derives liveness from its own read of the
  records and treats the caller's set as a floor, so a claim belongs to whoever
  the disk says is alive. A regression test writes a live peer's claim and prunes
  with an active set that does not name it.

- `session-bus`: a second `/resume` of one session no longer costs the first
  pane its claims. Two panes share a session id, and the older process's
  shutdown released every claim under that id and deleted the record the newer
  one had just written. `stop` reads the record and releases only when it owns it,
  which is what the stored `pid` is for — written since the first release and
  never read until now, so the record finally names its process. The runtime
  takes a `pid` seam for the test that registers one id from two processes.

- dev: the posting cards' stylesheet stops declaring `.label` twice, once for the
  SVG diagram's node names and once for a card's section labels, which is a single
  global namespace: the diagram's nodes lost the `650` weight their own block
  declares to a `600` that no longer exists. The diagram's side is now `.node-label`
  and `.node-label--zh`, beside the `lane-label` and `edge-label` it already had,
  and the second `.gate` — the same mistake, setting a colour for a class no page
  uses — is gone.
- `plan`: a comment a refinement carries stays on its own step when a step is
  inserted or deleted above it. Placement fell back to the comment's position
  among the section's blocks, so anything added above shifted every comment below
  it onto its neighbour — a note on a reworded step attached to the step above it.
  Carry now aligns the old and new blocks by their wording, a reword keeping half
  the longer block's words counting as the same block, and a comment whose text is
  gone sits in the gap it left: where the deleted step stood, rather than at the
  section's end.
- `plan`: a comment `write_plan` carries onto a revised plan stays attached to a
  block, instead of the review page listing it under "Comments not attached to a
  current block". A carried comment was written after the blank line before the
  next heading — the section's "end" as the codec measured it — and the page reads
  an anchor back as the block that line belongs to, so the marker anchored the
  blank line itself, which the page never renders. Re-saving from the page
  round-tripped the same anchor, so only Delete cleared it. Carrying now names the
  last block the section still has, and an anchor is always a content block's
  start: a marker already stored after a blank line resolves to the block above it
  on the next page load without a file write, and the page's blocks and its
  comments now come out of one parse of the file instead of two.
- `plan`: a comment a refinement carries stays on the step at the same position
  when a blank line above it moves. The fallback that finds a reworded step by
  position counted blank lines as blocks, so adding or removing one earlier in the
  section pushed every comment below it onto a different step — a note on a
  reworded step showed up under the step that followed it. Positions now count
  content blocks on both sides, so a blank line cannot move a comment.
- `file-browse`: a rendered Markdown table keeps a readable column width in a pane
  narrower than 600px. Auto layout was handing the prose cell whatever a nowrapped
  code span beside it left, so a four-column table stacked one word per line — a
  ten-row table ran to 1758px with 221px rows at a 900px window, and 2154px with
  304px rows on a phone. The frame is now a size container and the cells take a
  14em floor below 600px, so the table overflows into the wrapper that already
  scrolls it instead.
- `file-browse`: a phone gets the file, not four stacked button rows above it. Below
  820px the served folder's path keeps the tail that names it — the ellipsis falls on
  the left instead of on the last segments — and below 520px the card's controls hold
  one scrolling row. The download moves into the action group the diff head already
  had, so a control keeps its own width on the way: shrunk, `copy contents` wrapped
  onto two lines and the `rendered`/`raw` control lost its second half.
- `file-browse`: the listing and the diff index give their name and path columns a
  phone's width. Both fix their trailing columns in pixels — `Modified` at 140 and
  `Changes` at 130 — so at 390px a 342px table gave the name 106px and truncated every
  entry, and gave a changed path 140px while the word `modified` held 130. Below 520px
  those two columns are dropped: the diff keeps its change letter on the badge, and
  the listing's names now fit whole at 360px too.
- `file-browse`: every rendered Markdown table spans the reading column instead of
  stopping at its own content. A shrink-wrapped table left a ragged band beside
  itself — 254px on a 2560px screen, and 300px beside the three-column tables at
  1440 — which reads as a column that failed to draw next to one that ends on the
  text's edge. A table now takes its column's width and never more than the 1012px
  measure, so a document's tables all end where the prose does; below the narrow-pane
  floor the minimum still wins, so a squeezed table scrolls as it did.
- `memory`: a same-size edit to a store is picked up inside one millisecond instead
  of a whole one. The freshness stamp is the nanosecond field a bigint `stat`
  returns, compared with the size as before, so an editor that rewrites a line in
  place is seen on the next injection or tool call rather than waiting for
  `/memory reload`. A filesystem whose own stamp is no finer than the last one read
  keeps the documented caveat — reload is still the way in there — because the
  alternative is reading the file on every run.
- `context`: the largest-messages rows pad the role column to twelve cells, so
  "tool result" — the longest role — no longer runs into its label as
  "tool resultread".
- dev: the hero capture is one whole turn at 100x34 — the prompt, an answer, the
  `edit` diff the tool gallery draws, the jobs notice, the turn rule, the goal and todo
  rails, and a footer naming `deepseek-flash` — so the window reads as a session in
  use; `assets/screens/chrome.png` is refreshed.

## [0.18.0] - 2026-10-24

### Added

- `skills`: the `parallel-dev` skill's turn rule and recipe now release claims when
  the work merges instead of at the end of every turn, which is what its own
  integrate step already said and what `status`'s `units n/m` holder count assumes;
  it also records that a peer pane started inside a worktree inherits that worktree
  and cannot enter its own, and why an owner runs its unit test rather than the full
  check on its branch.
- `session-bus`: `session({action:"name", label})` sets this session's bus label and
  Pi session name — the tool-side twin of `/sessions name`, sharing its validation,
  its uniqueness rule, and its settle when two renames race. An empty label is
  refused rather than keeping the old one, a label a live session holds is refused
  with its owner named, and the result reports the label the bus settled on, so a
  lead can name itself instead of being handed its derived label.
- `plan`: the roster card's last line is the lead's own label — the label itself
  once the session has one, otherwise the `session({action:"name"})` call that sets
  it — so an owner has a named target for its completion report.
- `plan`: approving a plan can split it into slices. With `plan.split` on,
  `exit_plan_mode` takes `units` — a name, path prefixes, a test, and its
  dependencies per unit — validates them before the review opens, shows the split
  as a read-only `Split` section, writes a `## Team` table into the plan on
  approval, and prints a roster card naming the commands for the sessions the
  package cannot start and the order to merge in. Overlapping prefixes, a
  dependency cycle, more than two owners, a unit without a test, or an owner unit
  that claims a shared file are refused by name. Off by default.
- `session-bus`: `session({action:"join"})` claims every path of one unit of an
  approved split, reading the unit from the plan's `## Team` table through the
  same module that wrote it, and `leave` releases them. A claim belongs to the
  live session and not to the branch: an owner that exits releases its unit, a
  restarted owner joins the same unit again, and a crashed one frees it when its
  record goes stale. `status` reports `units n/m` with each unit's holder, which
  is how a lead answers "has everyone started?" without messaging anyone. Off
  while `plan.split` is off; `leave` and `release` are never gated.
- `session-bus`: `/sessions` opens a live board in the TUI — a counts summary,
  session rows with their unread and claim counts, a focus block, and a pane of one
  session's identity and claims — with `w` arming or disarming this session's inbox
  watch, `Enter` opening a session, and `Esc` closing it. Every other mode keeps the
  text listing, and the board reads a read-only snapshot so polling it never rewrites
  this session's record.
- `session-bus`: the `session` tool block lists its rows on expand — sessions and
  claims, the consumed mail, claim conflicts, and the released and not-owned paths —
  instead of a bare count; the collapsed line pluralizes, names the owner that blocked
  a claim and the paths a release did not own, and the mail notice hands every message
  to the renderer so its `… N more` row appears. `TailResult` gained a `sections`
  input for a block with more than one headed row list.
- `session-bus`: `/sessions` now has three scopes — Sessions, Inbox, and Claims,
  switched with `Tab`. Inbox previews this session's unread mail without consuming
  it (`Enter` opens the message wrapped in a pane), and Claims lists every path with
  its holder, so `x` releases a claim you hold after a y/N confirmation, from the
  list or the pane. A peer's claim is refused with its owner named, and the hint row
  keeps the scope key and the verb in a 46-column terminal.
- `session-bus`: `/sessions name <label>` now also sets Pi's session name, so the
  footer shows `[label]` and `/resume` lists it. A rejected label leaves both names
  alone, and a resumed session comes back under the same label because the bus
  derives it from that name.
- `plan`: a review can be **shared**. **Share** in the browser page (or `/plan
  share`) mints a reviewer link with a QR a teammate on the same network opens to
  read the plan and comment under their own name; **Stop sharing** revokes it.
  A reviewer can only post comments: her page renders **Post comments** and no
  approve, save, or close action, posting writes `> [!REVIEW] @alice: …` and never
  ends the review, and only the owner's own **Save feedback**, **Approve & run**,
  or **Back to Pi** does. Every open page follows the change stream instead of
  waiting for a reload, and a page that stops updating says why (`closed`, or
  `revoked` when sharing was stopped).
- Tooling: `bun run screenshot:plan --as reviewer` captures the page a shared
  review link opens, so the reviewer's action set can be rendered without a second
  machine; the shared link binds a loopback-as-LAN snapshot, never a real
  interface. `--share` captures the owner's Share dialog with two links, `--post
  <name>` posts one comment as that reviewer first, so the bound name renders, and
  `--draft <text>` starts the tab with one unsaved comment, which is the state a
  reload restores.
- `session-bus`: a session can arm its own inbox watch — `session({action:"watch"})`
  or `/sessions watch [off|wake]` — so new mail previews at its next turn, or raises
  one turn when `wake` is set, as soon as the session is idle. `wake` is a mode:
  `watch wake` upgrades an armed watch, and `wake: false` returns it to next-turn
  reporting. The bus announces and never consumes, arming is per session and
  session-only, and nothing arms on session start, so an unarmed session stays
  pull-only. It polls this session's own inbox every 2 s and reports through the
  shared pending channel that `job` and `watch` use, which now also accepts an async
  `load` and a runtime without a status chip; the notice text is one `burstText`
  assembly shared by all three.
- `skills`: a model-invoked `parallel-dev` skill runs parallel work as a lead and a
  team: a lead accountable for the contract, the shared files, merge order and a green
  baseline who also owns a workstream of its own, one owner per disjoint outcome slice
  rather than per UI/backend/test layer, a walking skeleton first, and a turn boundary
  at every coordination point. The bus wakes nothing unless an owner arms its inbox
  watch, so the user starts, names, and switches each one — a lead can leave a message
  but not a turn, and the team is sized to the switches the user will actually pay. A
  shared-file change is proposed by an owner and landed by the lead, verification stays
  independent, and the skill stops when there is no stable contract, no accountable
  lead, or a split not worth a team.
- `session-bus`: a new local coordination extension for parallel Pi sessions. The
  `session` tool and `/sessions` let peers on one repository discover each other,
  exchange short messages and events, consume a pull-based inbox, and claim
  paths before editing; TUI sessions join automatically while RPC, JSON, and
  WeChat peer sessions opt in on first use. It uses the common git directory so
  worktrees share one bus, keeps state under the agent directory, and starts no
  server.
- dev: `assets/parallel-dev.html` is a third posting card, `bun run
  screenshot:plan-flow parallel`. It titles itself `Plan, then parallel execute`
  in the poster face, captions itself with the project and the task, and gives the
  rest of the card to a tmux split of five pi panes — one large lead pane and four
  peers working at the same moment — with no window chrome, in the palette, glyphs
  and key-hint footer the terminal captures use, in the same 1200×675 box as the
  plan-flow cards it shares a stylesheet with.
- `file-browse`: a code view can copy a reference to the lines you selected —
  `path:12-30`, or `path:12` for one line — from a `copy reference` control beside
  `copy path` or with `y`. The numbered `<pre>` now names its file, the selection
  is captured when the pointer comes up (a button click collapses it), and the
  status region says what landed on the clipboard. Rendered Markdown and the diff
  view have no source-line spans, so neither offers it.
- `file-browse`: a page that lists a folder now offers `⟳ reload` once a file has
  appeared or gone on disk since it drew its rows, instead of leaving you to
  wonder whether the page is current. The check covers the page's own folder by
  name, once per frame interval, paused while the tab is hidden; a truncated
  folder and a page that lists nothing show no control.
- `plan`: a shared reviewer's post reaches the owner's terminal, not just the open
  page: `Plan review: @alice posted 2 comments.` lands where whoever started the
  review is waiting, so a review is not silent until it is saved.
- `plan`: an open browser review keeps the comments you have not saved yet — and
  the text still in a composer — across a reload. They are held in that tab's
  `sessionStorage`, keyed by a digest of the plan text the page rendered, restored
  only onto that same text with the composer reopened at the caret and the
  selection it quoted, and dropped when the plan changed underneath them; nothing
  is written to the server, and another writer's comment is never part of the
  draft.
- `plan`: a shared review holds **one reviewer link per person**. **New link** in
  the page's Share dialog mints another, the dialog lists every link with the name
  it has bound, and **Revoke** drops one link alone — its page is told, its token
  stops answering, and the others keep working. A review holds at most eight. The
  terminal's `/plan share` prints the newest link and says how many are shared.

### Changed

- dev: `test/docs-parity.test.ts` derives the catalog the front door advertises —
  the extension, skill, and theme counts — from `extensions/`, `skills/*/SKILL.md`,
  and `themes/*.json`, and holds both entry READMEs to it, so a twentieth
  extension fails by naming the sentence that still says nineteen.
- `docs`: the front door carries the pack's hardest promise. The "Delegate and
  parallelize" bullet now says several sessions can run on one repository through
  a shared bus, each owning its slice, instead of leaving `session-bus` to the
  catalog table. The packaging sentence says no installed Pi file is *written
  to* rather than "modified", which is what `bytefly`'s update shim actually
  does — it patches a prototype in memory and restores it — and the `/skill:init`
  bullet wraps like its neighbours.
- `docs`: `ROADMAP.md` is re-derived from the tree rather than the last tag. The
  three `Now` items are the gaps this window left — a split's shared-file rule
  that stops at approval, a WeChat turn that goes silent when it is abandoned,
  and a memory store that can miss a same-size edit — with the update action and
  structured fetch queued behind them, the rest of `Later` re-ranked, and the
  *Deliberately left thin* table rebuilt row by row from each extension README.
  Two claims that the tree had outgrown are gone: delegation is no longer
  described as synchronous now that background runs ship, and a reviewer's name
  is a label bound to a link rather than a name two people can share. The
  update-channel item is deleted rather than deferred, because the release path
  accepts `X.Y.Z` only and publishes to `latest`, so no channel exists to select.
  The north star is now the end state the file can be checked against — every
  promise is behavior, a named limitation, or a `doctor` finding — instead of a
  restatement of the window's items.
- `docs`: the settings screen is counted as the thirteen rows it builds — eleven
  of them in Project scope — in both entry READMEs, the extension README (its
  prose, its sample frame, and both image alt texts), the configuration
  reference, and the guide. `assets/bytefly-settings.png` is recaptured from the
  current screen, whose header reads `Global · 13 settings`.
- dev: `test/settings-coverage.test.ts` derives the settings count each doc states
  from `SETTING_ROWS`, so a fourteenth row fails by naming the file that still
  describes the older screen, and a stale count is named rather than tolerated.
- `plan`: an open browser review follows its plan file, so an edit this review did
  not make — the model rewriting the plan while `/plan review` is open in normal
  mode, or an editor saving it — repaints every reader within about a second
  instead of waiting for one of them to reload. It is a once-a-second read rather
  than a file watcher, and a save that changed nothing but comments stays quiet;
  the save-side `409` remains the guard when a page is stale.
- `lib`: a dialog body that outgrows its panel now scrolls, instead of pushing the
  panel's own action buttons out of the clipped area — the plan review's Share
  dialog is the first body that can grow with the number of links on it.

- `skills`: `init` targets the instruction file Pi actually reads — editing a root
  `AGENTS.override.md` when it shadows `AGENTS.md` instead of writing a file Pi
  ignores — and derives commands, generated and vendored paths, packages, and
  purpose from a sourced evidence sheet before asking, so the interview only fills
  unknown fields. Its plan now uses the canonical `## Steps` and `## Verification`
  sections, so approval seeds the apply actions rather than the draft's bullets.
- `plan`: the review re-attaches a comment onto a rewritten plan by the strongest
  evidence that survived — the anchored block's text, matched per occurrence, then
  the same section at the same position, then the end of that section — instead of
  exact block text alone. A reworded step keeps its comment, two identical steps
  keep theirs apart, and only a comment whose section is gone falls to the end of
  the file. In the page, adding, editing, or deleting a comment puts the tab stop
  back on that block's comment control, the status line says which change landed,
  and a repaint caused by someone else's comment never moves focus.
- `plan`: plans now live in `<agent-dir>/plans/<repo-key>`, keyed by the
  repository's common git directory, so a plan approved in one worktree is the
  same plan from the main checkout and from every other session; they are no
  longer files in the project, so nothing is written into the checkout and a
  `rewind` snapshot never contains one. A store an older version left in
  `<repo>/.pi/plans` is moved in once, with a notice, and `plan_path` accepts the
  `~/.pi/agent/plans/<key>/…` form the tools display.
- `plan`: the `plan` section of `bytefly.json` is read again, holding `split`, and
  `/bytefly settings` gains a thirteenth row for it. Off by default, so an
  existing setup approves plans exactly as before.
- `skills`: `parallel-dev` now carries only the judgment a gate cannot enforce —
  whether a team is worth it, contract first, vertical slices, shared files, merge
  order, and when to stop — because the table, the claims, and the join are the
  extensions' documented behaviour instead.
- `skills`: the `next` skill picks its source from the conversation instead of
  a `session` word — a conversation that has done work is asked what it left
  open, and only an empty one is triaged from the project — and returns a
  numbered list of suggested next todos in priority order, with cost of loss as
  the ladder and the **Do next** / **Worth planning** / **Later** label for
  effort rather than rank.
- `skills`: `next` reads a project's conventions instead of assuming them — the
  evidence table names git as the command form to translate to the project's VCS,
  treats tags and the changelog's unreleased section as optional, and reads the
  host's plan store — so a project without tags, without Keep a Changelog, or on
  another VCS is still triaged.
- `job`, `watch`, `session-bus`: a wake outcome that arrives while a turn is
  running now raises one turn as soon as that run settles, instead of waiting for
  the next turn; an aborted run leaves it queued. The shared pending reporter gates
  each wake on the channel's own `wakeRequested()`, so a non-wake outcome still
  only reports at the next turn.
- `plan`: a review comment carries its author, and every save replaces only its own
  writer's comments, so two reviewers cannot erase each other; a revision carries
  the review onto the rewritten plan instead of dropping it, and the terminal
  review, the dialog, and the phone prompt show the comments in place instead of
  hiding them.
- `plan`: the review server's `Host` allowlist, bind address, and token roles are
  parameters of the shared `lib/http/` kit, so `file-browse` keeps its loopback
  guarantee while a shared review answers the one address it printed.
- `wechat`: the QR renderer moved to `lib/qr.ts` so the review's share dialog uses
  the same matrix, terminal half-blocks, and SVG a login code does.
- `docs`: the guide and the reference cover every packaged skill — `/skill:changelog`
  gains a section, the command index lists `/sessions`, and the five skills get their
  own table instead of one row among the commands — and `ROADMAP.md` names
  `session-bus` and `parallel-dev` with the limits each one documents.
- `docs`: the `session-bus` README and the parallel-session guide name a session by
  the outcome it owns rather than `frontend`, `backend`, or `tests`, say that only the
  session itself can be named, and consume the inbox at the start of a turn.
- `wechat`: one message is one turn and one answer. A queued message is no longer
  merged into another prompt, so its answer cannot arrive ahead of it; outbound
  replies, prompts, and files are serialized per peer; the 4 s and 60 s notices
  still cover a message waiting behind a running turn; and a pending dialog owns
  the peer until it is answered or cancelled.
- `plan`: on a remote turn the plan file is sent first, then one compact editor
  prompt — title, first steps, mode status, and three actions (approve, keep,
  exit). Any other reply refines directly; the file falls back to text if the
  upload fails, and approval records the session goal without a second confirm.
- `question`: on a dialog-only host, two or more questions are asked in one batch
  prompt and answered in one reply, with one retry, instead of one dialog each.
- `plan`: approving from the terminal review asks first. `a` shows
  `Approve and run the plan? y/N` in the footer, where `y` or `Enter` leaves plan
  mode and starts the work, and `n`, `q`, or `Esc` returns to the plan where it
  was left. The browser page already asked, and the phone's one editor prompt is
  unchanged.
- `file-browse`: live status sends a frame every five seconds instead of three,
  each frame carries a revision so an unchanged change set repaints nothing, and
  at most eight pages may hold the stream at once — a ninth reads `offline`
  instead of retrying for a slot that will not open.

### Removed

- **Breaking:** `plan`: the goal prompt is gone. Approving a plan in a session with no goal
  records the plan's objective without asking, and `/bytefly settings` drops the
  **Offer the session goal** row. `plan.goalPrompt` is no longer read; the `plan`
  section now holds only `split`.

### Fixed

- `plan`: a step that wraps onto an indented continuation line keeps its full text
  when the plan is reviewed, seeded into todos, and updated by `set_plan_steps`;
  a checkbox edit still rewrites only the first line, so the continuation stays.
- `plan`: a rejected comment post says why. A `409` is either a plan that moved
  under the page or a shared link already bound to another name, and the review now
  shows the server's own sentence instead of always reporting that the plan changed
  on disk.
- `plan`: a shared link can no longer post under another reviewer's name. The name
  a link's first post signs is bound to its token, every later post from it is
  stored under that name whatever the payload says, and a page that signs a
  different one is refused (`409`) instead of rewriting that reviewer's markers; a
  name another live link already holds is refused when it is first claimed. The
  page shows a bound name rather than offering the dialog again.
- `skills`: the `init` interview stays inside the question tool's four-option cap —
  no question offers a fifth label, or spends one on the free-form escape the tool
  already adds — and the written `AGENTS.md` is verified with the project's own check
  as the plan's last step. `test/skill-bank.test.ts` holds the bank to those shapes.
- `docs`: the tool gallery and the per-tool image directory cover `session` and
  `cancel_plan_mode`, so the README's one-image-per-tool promise holds again; the
  render contract exercises the `session` block at its three widths.
- `session-bus`: another session's text is neutralized wherever it is shown. A
  path, label, or working directory carrying a newline can no longer forge an
  extra inbox entry, and an escape sequence in a message, a claim, or a session
  record can no longer reach the model's listing or the transcript block.
- `session-bus`: a claim is published whole. It is written to a temp file and
  hard-linked into place, so a session that loses the create can no longer take a
  live claim by reading it mid-write.
- `session-bus`: a bus no longer keeps one empty inbox directory for every session
  that ever joined it. A session's directory is removed when its record goes and
  when its last message expires, unless mail for a resumed session is still there.
- `session-bus`: a claim works from a working directory that is a symlinked
  spelling of its repository. The cwd and every stored path are canonicalized, so
  a link inside the repository and its target are one claim and a link that leaves
  the repository is refused.
- `session-bus`: a session whose heartbeat stopped no longer holds its label. A
  label is unique among the sessions the bus counts as active, so a restart under
  the same name keeps that name instead of joining with a short id suffix once the
  crashed record's ten minutes have passed.
- `session-bus`: two sessions that join in the same instant under the same name end
  with distinct labels — whichever notices the other yields to a short id suffix —
  and a name at the 40-character limit no longer swallows that suffix.

## [0.17.0] - 2026-10-22

### Added

- `file-browse`: the file tree is keyboard-navigable. The tree is one tab stop
  (`Home`/`End` included) instead of a stop per twisty and per link: `↑`/`↓` move
  between the rows on screen, `→` opens a folder — reading its children first
  when they have never been loaded — or enters it, `←` closes it or steps out to
  the parent, `Space` toggles, and `Enter` follows the link. A folder's link now
  carries its expanded state for a screen reader, and a mouse click moves the
  tab stop to the row it landed on.

- `plan`: the browser review's **Approve & run** asks first. The button and `a`
  open one confirmation that says what approving does — leave plan mode, start
  the work, keep the comments — starts on **Cancel**, traps `Tab`, and returns
  focus to the button that opened it; only its own **Approve & run** posts.

- `plan`: a half-written review comment is no longer lost. **Save feedback**,
  **Approve & run**, and **Back to Pi** refuse while a composer holds text and
  put the cursor back in it, and a deleted comment is offered back in the header
  for a few seconds.

- `bytefly`: the control center gains a **Skills** section between Extensions and
  Settings — one vertical row per resolved Pi skill, grouped by source, labelled
  with the name its `SKILL.md` declares and toggled with `Space` into the
  `skills` list (or a package's `skills` filter) in the active scope, with `Tab`
  for Global/Project and `x` to drop a project override. A row's verdict comes
  from the file itself (`off`, `hidden`, or `not loaded` with Pi's reason), the
  detail pane carries the resolved path and description, and `/bytefly skills`
  opens the section directly and prints the grouped listing outside `tui`.

- `plan`: plan mode now has an explicit exit on the phone. The review offers
  **Exit plan mode (discard)** and treats a dismissed select as an exit; the new
  `cancel_plan_mode` tool and `/plan cancel` leave without a plan file, record no
  todo items or goal, and keep the plan for later. The review digest names plan
  mode and the off write access, and WeChat recognizes “退出 plan 模式” and
  “exit plan mode” instead of silently retrying them. A select without an Other
  option no longer claims free text is a choice.

- `plan`: the "Record this plan as the session goal?" confirm can be turned off
  with `plan.goalPrompt` in `bytefly.json`, or the new **Offer the session goal**
  row in `/bytefly settings`; off records the plan's objective without asking.
  The displaced **Wake on a match** row leaves `watch.wakeOnMatch` a
  `bytefly.json` edit.

- `skills`: a model-invoked `next` skill triages what to do next from the tree —
  loose work, a broken or unfinished promise, and the command that starts each —
  or from the conversation with `/skill:next session`, and returns a short ranked
  list with evidence. Whatever follows the command is the request, so `session`
  switches mode, the words say what to ask, a path says where to look —
  `plan file outline @extensions/plan/` keeps only that extension's evidence —
  and the report opens by saying how the prompt was read. It only reads — it runs
  no check, edits nothing, commits nothing, and does not start the item it
  recommends.

### Changed

- `file-read`: the ODT parser libraries (`fflate` and `fast-xml-parser`) load on
  the first ODT read instead of at startup. `formats.ts` imports every extractor
  when the tool registers, so a module-scope import was paid by every session;
  `extract/odt.ts` now loads both inside the extractor, the pattern the other four
  formats already used — and `test/dependencies.test.ts` now enforces it for every
  runtime dependency.

- `wechat`: the `qrcode` package loads when a login QR is first drawn instead of
  when the extension registers, so a session that never logs in pays nothing for
  it.

- `worktree`: the bare `/worktree` is the worktree screen now — one row per managed
  worktree with its state (current, dirty, ahead, behind, merged, locked, last
  used), the active one's base and isolation gaps under the focused row, and a
  detail pane holding the facts and the handoff command; `j`/`k` or the arrows
  move, Enter opens the detail, `e` enters the selected worktree, `x` exits the
  active one, `p` prunes in place, and Esc closes. With no terminal attached it
  prints the same facts as text, as it did before. `/worktree status` is gone —
  the bare command is the status — and so are `exit --keep` and `exit --remove`:
  the prompt already offers keep or remove and `worktree.onExit` sets the
  default, so a flag could only disagree with one of them. An argument a
  subcommand does not take prints the usage line instead of being ignored,
  `enter`/`exit`/`prune` refuse while plan mode is read-only, and the exit of a
  kept managed worktree names `/worktree enter <name>`, which re-enters it.

- `lib`: printing a browser page now prints a document: the sheet switches to
  the light palette whatever the screen shows, the header, sidebar, footer, and
  progress bar are dropped, and a file or plan pane stops scrolling inside its
  box. Windows High Contrast keeps the drawn task checkbox and the focus ring,
  and the shell follows a phone's visible viewport (`100dvh`).

- `plan`: the documented outline now has a `## Visual` section for the end state —
  the same surface before and after in one fence each when the change alters one
  that already exists, one frame when it is new, untagged unless every line is
  code, with one line saying what to look at — and asks for one job per section: a
  one-sentence goal, the context as the facts that force the approach, the
  approach with the alternative it rejected, and verification as a fence of
  commands. `write_plan` calls the shape a guide rather than a form: `Context`,
  `Approach`, `Visual`, and `Risks` are dropped when they have nothing to say,
  while `Steps` and `Verification` stay because they carry behavior — the steps
  are read from that section, and without it the shallowest list anywhere becomes
  the steps — and only the shallowest list in `Steps` is tracked, so nested
  bullets stay notes. A refinement is asked to keep its section headings, so the
  review still marks only what changed. A fenced verification block reaches the
  todo list as its commands (`Verify: …`), not its fence lines.
- `lib`: every docked screen — `/bytefly`'s Extensions and Settings sections,
  `/todos`, `/jobs`, `/watch`, `/agents`, `/check`, `/memory`, `/rewind`, the plan
  index and review, `/context`, and the WeChat login and control screens — now
  closes with a full-width `─` rule under its key hints, the edge Pi's own
  `/settings` draws and the editor it replaces carries, instead of a blank row.
  No row is added, so a short terminal keeps its hints.
- `bytefly`: the control center's title rule reads `Bytefly`, capitalised like
  every other screen title, instead of the lowercase command name.
- `subagent`: the transcript's usage footnote no longer prints a dollar figure.
  It keeps turns, token counts, context size, and the model, and a parallel or
  chain `Total:` names a model only when every task ran the same one. Only the
  status bar prices a delegated run, in the configured currency and tariff, so
  the same run no longer shows two different amounts; the child's recorded cost
  still travels in the tool details and `meta.json`. The row now sits under a
  blank line, and the expand hint follows it as the block's last line in every
  mode. A usage payload a child reports with a non-number contributes nothing
  instead of corrupting the row.
- `bytefly`: Pi's own `Update Available` box is bytefly's notice now. Pi still
  resolves the release and makes the request; bytefly replaces the method that
  draws it, so the news arrives as one shared block — `bytefly · pi v1.4.0 is
  available`, a `pi · v1.3.0 → v1.4.0` row, `pi update`, and the changelog — at
  `info` severity, with Pi's optional release note as a sanitized row. The
  header's `Pi v1.3.0` gains the `↑1.4.0` marker, and a host whose method is
  missing or renamed keeps its own box. Both update surfaces now share one
  host-patch helper, one marker-painting step, and one identity ladder.
- `context`: the report now says what its percentages are shares of. A
  `Composition · 11k estimate` header sits above the rows, the drift line prints
  both figures (`rows 11k vs host 26`) and adds `host counts messages only`
  before the first reply, a disabled compaction no longer prints a headroom
  figure for a threshold that will never fire, the section is called **Largest
  messages**, and an injected child's type is no longer clipped nor its message
  count repeated.
- `lib`: a gauge fills the nearest cell instead of flooring, keeping the last
  cell for 100%, so a bar no longer sits a whole cell below the percentage beside
  it; `formatTokens` prints `1.0M` rather than `1000k` for a count just under a
  million.
- `skills`: the `changelog` skill now reads this package's profile instead of
  asking for it, so a recorded bullet is written as the file writes bullets —
  blank-line separated, wrapped near 80 columns, several sentences when the
  outcome needs them — rather than as the one-line stub its example used to show.
  It also names `docs/development.md#release` and `test/release.test.ts` as the
  release authority, says the tag is pushed with `main` and never after it, and
  reminds that a behavior change carries its README catalog rows and its `docs/`
  guide in the same commit.
- `skills`: the `changelog` skill drops draft mode. It keeps **record** (the
  default), **audit**, and **release**, and a run with no mode records rather
  than choosing between drafting and recording from whether the behavior already
  exists; `/skill:changelog draft` therefore behaves as plain `/skill:changelog`.
  Nothing else moved: the one-outcome rule stays with classification and the
  bullet shape stays with record.

### Fixed

- `bytefly`: a CNY session no longer shows a total that silently omits spend it
  could not price. The footer counts the records with no `CNY` rate on the pass it
  already prices, and one notice names the count and both fixes — switch
  `price.currency.code` to `USD` for Pi's per-model cost, or add yuan
  `price.rates` entries. USD sessions and DeepSeek-only sessions stay silent.

- `file-browse`: the page ships its stylesheet once instead of twice. The shared
  theme, layout, and component blocks were concatenated twice on every browse
  response — roughly 16 KB of duplicate CSS per page — which no test could see;
  a count assertion in both page suites now fails on a repeated block.

- `lib`: the primary button's label is legible in both themes. It was white on
  the dark theme's accent, 2.5:1; the label now takes the appearance's canvas
  colour (7.5:1 dark, 5.2:1 light), and `--dim` is measured by the palette test
  rather than left to drift.

- `plan`: a browser save with no comments brings the review screen back instead of
  telling the model to read comments that do not exist. The save carried no
  request, so it is treated like an empty refine editor and the review loop keeps
  going; the fallback line it used to print, `See the review comments in the plan
  file.`, is gone.
- `plan`: plan files follow the worktree you entered instead of landing in the
  main checkout. An extension tool sees the session cwd, not the worktree, so
  `write_plan`, `/plan list`, and the review read and wrote `<main>/.pi/plans`
  and reported paths like `../worktrees/<name>/.pi/plans/…`; the store now
  applies the worktree root the worktree extension publishes before it resolves
  any path. The test preload also clears inherited isolation variables, so a
  suite run inside a worktree is neutral.
- `wechat`: a plan review waits ten minutes instead of three, and its halfway
  reminder names 取消 / “cancel” instead of promising “about a minute”. The
  review is the one dialog the human has to read something before answering, so
  it asks for the longer window through `askHuman`'s new `timeoutMs` and the
  channel's scoped `setPromptTimeout`; every other dialog keeps the three-minute
  bound.
- `wechat`: a slash command is no longer eaten by a waiting dialog. `/stop` and
  `/status` are matched before an inbound message is offered to the prompt, so a
  peer whose turn is blocked on a question can stop it, and `/status` names the
  question instead of replying “Sorry, I didn't recognize that reply”. Any other
  text is still the answer.
- `wechat`: a Chinese conversation stays Chinese after a short reply. The peer's
  language is remembered and only a Chinese message changes it, so answering with
  `1` or `ok` no longer switches every later notice — and the `/help` list — to
  English.
- `wechat`: the two wait notices say what is actually true. The 30-second line
  names the way out (`还在处理这条，发送 /stop 可取消。` / “Still working — send /stop
  to cancel.”), and the 4-second acknowledgement says queued rather than working,
  because it is only sent while no turn has started. A prompt withdrawn by a
  pause, a `/stop`, or a shutdown gets its own line (`问题已撤回。` / “That question
  was withdrawn.”) instead of the timeout notice.
- `lib`: the `?` keyboard sheet is a real modal on both pages. `Tab` now cycles
  inside it instead of walking out behind the scrim, and closing it — `Esc`, the
  close button, or a click on the backdrop — returns focus to the button that
  opened it instead of leaving it on a control the dialog has just hidden.

## [0.16.0] - 2026-10-21

### Added

- `skills`: a model-invoked `changelog` skill drafts the candidate bullet before
  implementation, then records one user-visible bullet in the same commit,
  audits commits since the last tag for missing or weak entries, and curates a
  release section from the project's own rules. Its audit is read-only; release
  actions still need the project's approval.
- `context`: a `/context` report of where the context window goes — system
  prompt, active tool definitions, the conversation by role, injected context by
  type, and the largest blocks — plus the auto-compaction threshold, the headroom
  before it, and the branch's compaction history. `c` on the screen and
  `/context compact [instructions]` compact from the report and refuse while a
  turn is streaming, so a one-key compaction cannot abort a running answer.
- `file-browse`: the server stops when its last page is closed. Ten seconds after
  the final tab's status stream detaches — the `IDLE_STOP_MS` grace in `config.ts`
  — the port is released and the footer chip is cleared, and a reload or a new tab
  inside that grace cancels the stop. A page with JavaScript off, or with live
  status off, never attaches a stream, so there the server still waits for
  `/browse stop` or the end of the session.

### Changed

- `goal`, `todo`, `memory`, `watch`, `wechat`: a tool's failure line is drawn by
  one rule, so a multi-line error keeps its lines and `Error:` is prefixed once;
  these five used to flatten the message onto a single line. A call line is also
  flattened to one line wherever its subject was not sanitized before, so a
  stored note or a task title can no longer wrap the headline into the body
  column.

- `file-browse`: the live chip names its state instead of counting it — `◉ live`,
  `◉ stale`, `◉ connecting`, `◉ offline` — so the header repaints only when that
  state changes and no label carries an elapsed time. Staleness is still three
  missed frames, now one timeout armed per frame instead of a one-second ticker;
  the footer still reports the server's uptime and request count.

- `bytefly`: a transcript notice's headline is painted by the notice's own
  severity, so a warning reads yellow and a failure red where its sentence is;
  `info` and `ok` notices stay body text, and a row's label is body text under
  its own severity glyph, so one failing row does not tint the list.

- `file-read`: the `document` extension is renamed, so its name covers the
  workbooks it has always read. The directory, the `pi` manifest entry, the
  `PI_DISABLED_EXTENSIONS` name, and the `bytefly.json` section are now
  `file-read`; `bun run config:migrate` renames an already-migrated `document`
  section and moves a legacy `document.json` into it. The `read_doc` tool, its
  schema, paging, rendering, and the six formats are unchanged.

## [0.15.1] - 2026-10-21

### Added

- `file-browse`: a page left open now shows live status. A `◉ live · 2s` chip
  beside `read-only` reports whether status is flowing (connecting, live, stale,
  offline), the branch chip, the change chip, and the change markers in the tree
  and the listing update in place as the working tree changes, and the footer
  line reports the server's uptime and request count. One Server-Sent Events
  stream per page carries it, on the same loopback server, so nothing extra is
  opened and nothing is written. `live` and `liveIntervalMs` in the `file-browse`
  section control it, and `live: false` leaves the page as it was.

### Changed

- `bytefly`: the control center's Settings section is one flat list of fourteen
  preferences with each value beside its label, and a three-row detail pane, so
  the whole screen fits a 24-row terminal instead of needing three pages. The
  list is capped at fourteen rows, and a new setting has to displace one.

- `bytefly`: fifteen settings leave the control center for `bytefly.json` — Pi's
  own output padding and hardware cursor (both in `/settings`), and the
  notification title, probe timeout, cost decimals, rail glyph, achieved-goal
  rendering, the four worktree keys, the snapshot count and safety snapshot, the
  keep-jobs-after-exit switch, and note injection. Every key is unchanged, still
  documented in `docs/configuration.md`, and still reachable through the detail
  pane's `J` view where its section keeps a row.

- `docs`: the entry READMEs state the pack's size in digits, and
  `test/extension-load.test.ts` checks every count a page states — extensions,
  tools, skills, themes — against what actually loads and ships, in both entry
  READMEs and the user guide, instead of only the guide's two numbers.

- `docs`: `docs/README.md` and the user guide's "Other documentation" now link
  the entry README's Documentation table instead of restating its one-line
  summaries, so a guide's description is written once.

- `worktree`: `/worktree status` and `list_worktrees` gather the managed
  worktrees' git status a few at a time instead of one after another, roughly
  halving the wait with five of them; the rows, their order, and their marks are
  unchanged. No tool, parameter, or config key changed.

- `rewind`: the busy-git check and the snapshot's two revision ids now cost one
  git call each instead of six and two, so a restore and the snapshot taken
  before a prompt's first write start sooner. What they report is unchanged. No
  tool, parameter, or config key changed.

- `file-browse`: a directory listing now reads its entries through a bounded
  pool instead of one `stat` in turn, reads only the rows it shows, and walks the
  current directory once per page instead of twice, so a large directory fills
  the page in a fraction of the time. The order, the caps, and the symlink marks
  are unchanged. No tool, parameter, or config key changed.

- `file-browse`: the quick-open palette ranks only the best `limit` matches
  instead of sorting the whole index on every keystroke, and computes the
  highlighted columns for those winners only — about a third of the time on a
  20 000-path index, with the same order and the same marks. No tool, parameter,
  or config key changed.

### Fixed

- `lib`: closing a docked screen — `/jobs`, `/watch`, `/check`, `/agents`, and the
  `/rewind` checklists — no longer crashes Pi on the way back to the editor. Pi's
  focus check is `"focused" in component`, and it then assigns that flag; a
  read-only `focused` accessor on those screens made that assignment a
  `TypeError` that ended the process. The row accessor is `focusedRow` now, and a
  source guard refuses a getter-only `focused`.

## [0.15.0] - 2026-10-21

### Added

- `bytefly`: the Settings screen gains a **Theme** row listing `system` first,
  then the two palettes this package ships, `bytefly-dark` and
  `bytefly-light`. It writes Pi's personal `theme` setting and applies after
  reload; Pi's built-ins, other packages' themes, and automatic light/dark pairs
  stay in Pi's `/settings`.

- `file-browse`: the sidebar tree gains a `fold all` / `expand all` control and a
  `-` shortcut, so a deep tree folds down to its top level in one keystroke. A
  path filter still shows every folder, and clearing the filter restores the tree
  exactly as it was.

- `file-browse`: rendered Markdown accepts a sanitized subset of raw HTML, so a
  README's `<details>`/`<summary>`, `<img>`, `<kbd>`, and hand-written tables
  display instead of showing as source. Only allowlisted elements and attributes
  are re-emitted (no `script`, `style`, `svg`, event handlers, `style=`, or
  `class=`), open elements are balanced so a stray tag cannot swallow the page,
  and `markdownHtml: false` restores escape-only rendering.

- `rewind`: `/review` opens the latest prompt's snapshot diff as a changed-file
  list with `M`/`A`/`D` marks and line counts, a scrollable per-file patch, and a
  revert of the selection or the whole turn through the existing safety snapshot:
  `Space` selects, `a`/`n` select all or none, `r` reverts the selection,
  `R` reverts all, and a selected batch is one restore and one safety snapshot.
  When the working tree matches HEAD, the list and confirmations say the changes
  are already committed and that a revert leaves the commits in place. The
  actions are TUI-only; other modes print the changed-path list, and plan mode
  refuses until the plan is approved.

- `rewind`: `h` in `/review`'s file patch opens a hunk checklist, and the
  selection is one reverse patch and one pre-restore safety snapshot, so the rest
  of the file stays as it is. Added, deleted, renamed, and binary files still
  revert whole, and a file edited after its diff was read fails atomically
  instead of applying stale context.

- `check`: `/check` detects a project's test, lint, or typecheck command (or takes
  `check.command`), streams the run, and opens a navigable `file:line` failure
  list with a per-failure detail view; the `run_check` tool returns the same
  failures as structured data. Detection covers package.json, Cargo, Go, pytest,
  just, and Make, and any other stack uses the config command. Runs are bounded
  by a timeout and a log tail, plan mode refuses, and a parser miss falls back to
  the bounded tail instead of inventing a location. The detail pane reads a
  five-line source excerpt around a failure when the file is inside the project
  and not binary or oversized, and Jest/Vitest, Java, and Python stack frames
  attach their `path:line` to the failure.

- `subagent`: a run can start in the background and keep working after the tool
  returns. `/agents` lists running and finished runs with status, elapsed time,
  and usage — `Enter` opens a run, `c` collects a finished result, `x` cancels —
  follows a bounded live preview while a run is active, and a running helper adds
  a `↳ N` footer chip. Start and finish records live on the session branch, so
  `/resume` shows finished runs and a start without a finish as interrupted;
  `backgroundMax` bounds concurrent children, and a finished, failed, or
  timed-out run posts a notice pointing at `/agents`.

- `goal`: a goal now has a phase. Recording a new one asks once whether to plan
  first; accepting enters plan mode and stores the objective as `planning`, which
  the rail shows and every turn restates. Declining — or having no `plan`
  extension, no dialog UI, or a goal that is already pursued — stores it `active`
  as before. A `planning` goal that leaves plan mode without an approved plan
  settles to `active` with its own wording, so the phase never gets stuck.

- `plan`: approving a plan finalizes a `planning` session goal from the plan's
  `## Goal` section (falling back to its title) without an extra dialog; a
  session with no goal keeps the one confirm, and an `active` or `achieved` goal
  is never rewritten.

- `skills`: a model-invoked `refactor` skill audits a project or path for
  refactoring opportunities — duplication, oversized modules, coupling, drift,
  and high-churn code with weak tests — and returns a ranked shortlist with
  `path:line` evidence, risk, effort, and verification commands. Discovery is
  read-only; after a choice it hands off to a contract, a baseline, small
  verified steps, and the full check.

- `plan`: the packaged `init` skill is invoked as `/skill:init`. It reconnoiters
  the repository, asks one built-in interview of at most four questions (purpose,
  verification, rules, isolation, completion, sensitive paths, and dependency or
  network limits, plus state-specific prompts), and turns the answers and
  evidence into a draft or exact edits. Existing and empty repositories are both
  supported, an unavailable or cancelled interview falls back to evidence with
  recorded assumptions, and the skill reviews an existing file instead of
  replacing it — nothing is written until the plan is approved.

- docs: `docs/user-guide/` is an eight-chapter end-user
  manual — guide home, getting started, plan and delegate, keep work safe, web
  and files, WeChat, settings, troubleshooting, and reference — with
  task-focused walkthroughs, key tables, limits, and cross-links. The
  single-page `docs/user-guide.md` is removed and every reference repointed.

### Changed

- `bytefly`: the update surface uses Pi's package manager as its only detector.
  bytefly suppresses Pi's `Package Updates Available` block and posts one themed
  notice listing every updateable configured package plus
  `pi update --extensions`; the header marker still shows only this package's new
  version, and the version arrow and release URL remain. The 24-hour cache is a
  project-scoped snapshot keyed by cwd and package sources, `/bytefly update`
  re-runs the check on demand, and unmanaged installs such as `pi -e .` no longer
  get an update prompt.

- `bytefly`: the footer's group divider is a hardcoded `│` instead of the shared
  `╎`, so the status line reads as a divider while the transcript rail and
  `chrome.rail`'s default keep the dashed glyph.

- `bytefly`: the footer prices a growing session in bounded time. The rate table
  is compiled once per config instead of being re-split for every record, the
  lookup remembers the model it just matched, the context estimate and session
  name join the leaf-keyed memo, and a turn separator reuses its line instead of
  rebuilding the full-width rule each frame. A 3,000-record branch with a 100-key
  `rates` table cost about 200 ms per new message; it now costs fractions of a
  millisecond.

- `bytefly`: the proactive doctor check no longer holds the first prompt. Its
  hard-requirement probes fire after `session_start` returns, and `run_doctor`
  and the panel's refresh probe a few extensions at a time, so both answer in the
  slowest probe's time rather than their sum.

- `file-browse`: a rendered Markdown page fills the card instead of being the
  1012px scroll box itself, so the scroll bar sits at the card edge. Headings,
  prose, and code keep a centred measure of at most 1012px; tables start at that
  column and take the free gutter to its right instead of scrolling inside the
  measure, and a table wider than the pane fades its right edge until scrolled to
  the end.

- `file-browse`: the served pages refuse to be framed (`frame-ancestors 'none'`
  and `X-Frame-Options: DENY`, plus `base-uri 'self'` and `form-action 'none'`),
  matching the review page.

- `goal`: `/goal` on a goal that is still being planned names the phase's exits —
  approve the plan to set the final goal, or leave plan mode to keep the draft's
  wording — instead of showing it like a final objective.

- `check`: `run_check` draws its own transcript block — a status summary, up to
  five failure rows with an expand hint, and the bounded tail when nothing
  parses — instead of printing the model report, and shows a live elapsed line
  while the command runs. A failed run stays a normal result.

- `subagent`: the `/agents` detail header names the run as its title with its
  status and duration beneath, so it reads like the `/jobs` and `/watch` panes.

- `lib`: a stored todo write that fails validation is ignored whole instead of
  partially applied, so `todo`, `plan`, and `goal` read the same list and a
  stored list is normalized before a merge.

- docs: the entry READMEs name the user guide as the manual — a positioning line
  in the intro and a hand-off after the extension catalog, mirrored in
  `README.zh-CN.md` — and the configuration page absorbs the key reference: the
  two scopes and their merge order, the settings screen, and every section and
  key the loaders accept with its default. `docs/references/bytefly-config.md` is
  gone, and `test/config-docs.test.ts` reads the one page.

- docs: the docs tree is one page per job. `docs/extensions.md` is removed, so
  the grouped catalog in `README.md` is the one surface list and commands and
  flags are no longer checked against the docs (tool names stay pinned in
  `test/naming.test.ts`); `docs/getting-started.md` is folded into the user guide
  and the install pin, footprint, and removal checks read it there; and the root
  `SECURITY.md` moves to `docs/security.md`, which already owned the trust
  boundaries.

- docs: the user guide opens with a five-minute tour and a per-feature index,
  teaches the keys that interrupt, clear, expand, and leave (`Esc`, `Ctrl+C`,
  `Ctrl+O`, `Ctrl+D`), names the `/bytefly settings` rows instead of raw config
  keys, says that only DeepSeek's rates are built in, and covers an expired WeChat
  login and a busy browser port in troubleshooting. It gains a glossary, a section
  on cost and what leaves the machine, a per-feature readiness matrix, a recovery
  choice table, a central list of actions that discard work, an alphabetical
  command index, platform and terminal notes, and screenshots through the guide —
  the transcript frame included. Two surprises are named where they bite: a
  deleted memory note has no undo, and a busy browser port is reported rather than
  re-picked.

- docs: [`docs/architecture.md`](`docs/architecture.md`) is redesigned for a
  contributor — five diagrams (the load path, an extension's anatomy, a turn, the
  process shapes, and where new code belongs), the state stores, the three ways
  extensions cooperate, and a reading tour — explaining the reasons and linking
  the normative docs instead of restating them. `AGENTS.md` is rebuilt as a
  leaner machine-facing contract: commands, the worktree and commit discipline,
  the release constraints, the invariants, and the extension-README section
  order.

- dev: `bun run screenshots` crops Terminal's title bar off every capture. Its
  last segment is the foreground process's argv, which no profile title switch
  covers, so each image repeated the capture command's worktree path (and the
  hero its proxy environment) and cut off mid-word. The run gains a `transcript`
  screen and `assets/transcript.png`, drawn from `renderTranscript()` so that
  frame carries no version string, and a new `check-detail` screen; the job
  fixture prints `/home/u/repo` instead of the checkout that happened to capture
  it.

### Removed

- **Breaking:** `file-browse`: the **On this page** outline is gone. Headings keep their stable
  anchor ids, so in-document `#anchor` links still work.

- **Breaking:** `plan`: the `/init` wrapper command is gone. Use `/skill:init` to start the
  packaged `init` skill; the skill enters plan mode itself.

### Fixed

- `bytefly`, `plan`: the plan-mode chip uses `≡` instead of the vertical ellipsis
  `⋮`, which read as a menu affordance rather than the open planning artifact;
  the footer, the plan README, and the glyph vocabulary agree.

- `bytefly`: Windows toast notifications select the text node through
  `$nodes.Item(0)` instead of indexing the live WinRT node list with `[0]`, which
  PowerShell 5.1 rejects with `BadEnumeration`. Delivery remains best-effort and
  silent on failure.

- `bytefly`: the Settings screen keeps the focused setting when `Tab` switches
  scope, names a Project default as `Default` instead of `Inherited from Global`,
  and points an inherited value at the personal file rather than the project one;
  `u` on an inherited Project value says it is inherited instead of claiming it
  is already at its default.

- `bytefly`: the panel's scroll range counts selectable rows, so a clipped
  Settings list reads its row count rather than the entry count including group
  headings; a click below the last body row no longer selects an off-screen row;
  and a short terminal drops the range, project note, or detail pane instead of
  overflowing the viewport.

- `bytefly`: the JSON pane keeps the `Saved · reload to apply` marker, reports the
  correct hidden-line count, no longer advertises `J hide` on a Pi setting, and
  no longer reopens when focus returns to a row after a Global-only one (Theme,
  startup TUI, output pad, hardware cursor).

- `bytefly`: editing a long value scrolls the value to keep the caret visible and
  leaves the row label in place on a narrow terminal.

- `bytefly`: the extension list marks only what needs attention. A clean or
  unprobed row leaves the glyph column blank and says `ok` in words, so `✓` no
  longer comes and goes between rows that are both fine.

- `bytefly`: a value pasted into a Settings text row is stored as typed, because
  the terminal's bracketed-paste markers are stripped first — a pasted
  notification title no longer lands in `bytefly.json` as `[200~…[201~`.

- `bytefly`: a rate key may name a model id that contains a slash, so an
  OpenRouter model can be priced exactly by
  `openrouter/anthropic/claude-fable-5` instead of only through `openrouter/*`. A
  key splits at its first slash and the model segment keeps the rest.

- `bytefly`: changing the footer currency writes the code and its default
  precision in one document pass, so a write that cannot finish leaves neither
  value behind instead of half-applying the row.

- `bytefly`: a background update check that cannot run is no longer cached as
  "everything is current" for 24 hours. It leaves the previous snapshot and the
  header marker alone, and `/bytefly update` reports
  `could not check package updates` instead of `up to date`.

- `check`: the failure detail no longer prints the location line twice — the
  pane's first line names the failure, so the header keeps the run's counts — and
  its row budget was one short, which pushed the title rule off the top when the
  excerpt was clipped.

- `lib`: every docked list screen puts a blank line between the list and the
  focused row's footnotes, so `/check`'s failure excerpt no longer reads as a
  fourth failure and `/review`, `/rewind`, `/jobs`, `/watch` and the `/bytefly`
  panel stop looking like they grew one more row; the frame owns that spacing
  through `detailBlockRows`, so a screen cannot size its body without counting
  it. List rows accent the focused label as well, which `/jobs` and `/watch`
  marked with the `❯` alone.

- `lib`: the hint row colors a key by what it does — accent for the screen's
  primary action, warning for one that discards state. `/review`'s `R all`,
  `/memory`'s `d forget`, `/jobs`'s kill and clear, `/watch`'s stop and clear,
  and `/wechat`'s stop now warn, and the panel's `Space toggle`, the question
  dialog's Enter, and the log and match panes' Enter carry the accent.

- `rewind`: `/review`'s change note no longer ends in the key hints the hint row
  already shows, which at 80 and 120 columns was clipped mid-word with the same
  `r reverts` on the line below; `/agents` drops the footnote that repeated the
  focused run's id, status, and elapsed time.

- `file-browse`: a done task-list item draws the theme's success check instead of
  the UA's disabled gray, and an open one a bordered empty box, so both states
  read the same in light and dark.

- `wechat`: each control verb has one implementation and one message, so the
  control screen's keys and the `/wechat stop|reset|pause|resume` subcommands can
  no longer disagree — they already had, in the reset refusal and the pause
  confirmation.

- `plan`: ticking a step with `set_plan_steps` also ticks the todo item approval
  seeded from it, so the todo widget and the goal's open-item check stop
  reporting work the plan says is done. The match is on the step's text, so a
  renamed item is left alone and reported, and the file stays authoritative when
  the nested write fails. Each update must also carry its `expected` step text:
  an update that omitted it could tick the step that moved into that number after
  an edit, and a missing `expected` is now refused by the tool's schema.

- `goal`: `/goal done` names the todo items the list still has open, in the same
  words the tool's result uses, so completing the *what* cannot silently leave
  the *how* unfinished.

- `goal`: `/goal` argument completions match any case, as the parser already did,
  so `/goal S` offers `set` instead of nothing.

- `goal`: the `/goal <prompt>` confirm step no longer records its answer notes
  into the objective. The `Also: <question> → <answer>` lines sit below a
  `--- notes (not saved) ---` sentinel that is cut on save, so the default Enter
  records the restatement alone; folding an answer into the sentence above the
  line keeps it.

- `rewind`: `/review` and the `/rewind` path checklist show a rename as one `R`
  row, and reverting it recreates the old path and removes the new one; before, it
  was a `D` row and an `A` row, so reverting one left the pair half-applied.
  Rename detection is explicit (`-M`), so a `diff.renames=false` config cannot
  split the row again, and a case-only rename on a case-insensitive filesystem
  keeps the file instead of deleting it with the destination.

- `worktree`: a managed path resolves every missing component, so a worktree
  created under a symlinked directory keeps one registry identity instead of a
  second spelling of the same checkout.

- `job`: output is split on newlines before it is decoded, so a multi-byte
  character that a pipe read splits no longer shows as U+FFFD in `logs`, in a
  completion note, or on the `/jobs` screen. A `\r` progress rewrite is now one
  line whose text after the last carriage return is kept, instead of several
  partial lines.

- `job`: two `wake` jobs finishing in the same tick raise one triggered turn
  instead of two. The second completion queues and is reported at the start of
  that turn, which is what `watch` already did.

## [0.14.0] - 2026-10-19

### Added

- `bytefly`: `/bytefly settings` now covers the package's other extensions —
  `worktree`, `rewind`, `job`, `watch`, `memory`, and `goal` — so twelve more
  preferences (base ref, branch prefix, prune age, snapshot retention, wake on
  finish, note injection, and so on) are editable without hand-editing
  `bytefly.json`. The list is now twenty-eight rows in ten groups: `u` deletes a
  row's key so its default applies again, `J` shows the focused row's whole
  section as stored — the only view of `rates`, `peak`, and the list-valued keys
  — and `[` / `]` jump between groups.

- `bytefly`: the working row now becomes a live run line — the latest top-level
  tool, how many tools the run has started, and the elapsed time
  (`edit · 3 tools · 12s`) — instead of only a clock. It falls back to
  `Working… 12s` until the first tool starts, nested calls neither count nor
  take over the line (so the number matches the transcript's tool blocks), and a
  retry starts a fresh count.

- `bytefly`: the turn separator is now a receipt for the settled run — duration,
  top-level tool count, and `✕N`/`aborted` when a tool failed or the user
  stopped — with a width ladder that sheds the tool count, then the duration,
  then the outcome as the line narrows. A clean turn stays `meta`, a failed one
  paints `bad`, and an aborted one `warn`; a run under a second prints no
  duration, and separators written before the receipt existed keep rendering as
  `turn N`.

- `subagent`: a child run now has a wall-clock deadline
  (`subagent.timeoutMs`, ten minutes by default, `0` disables it). A run past it
  is stopped the way an abort stops one, but reported as a failed run —
  `Timed out after …` — so a chain stops at that step instead of waiting
  forever.

- `subagent`: opt-in per-run transcripts (`subagent.transcripts`: `off`,
  `failed`, or `all`; off by default) under `.pi/subagents/`, written by the
  dispatching process and pruned at session start by age (`retentionDays`, 14)
  and count (`maxRuns`, 100). The child never learns one exists, so the read-only
  tool set is unchanged.

- `dev`: two new guards hold the documented numbers to the code — a settings
  catalogue test checks every row's default and bounds against its loader in both
  directions, and a getting-started test derives the pack's extension and tool
  counts from what registers.

- `plan`: the terminal review screen has its own screenshot, `assets/plan.png`,
  drawn by `PlanViewComponent` and regenerated with `bun run screenshots plan`.
  The capture script can now give a screen its own window bounds and frame size,
  so a document-sized surface is not shot through a 20-row viewport and the
  render no longer races the window resize.

- `docs,test`: four more extension screens now have captures — `/watch`,
  `/memory`, `/bytefly`, and `/wechat` — each drawn by its shipped component,
  embedded in its extension README and the catalog, and regenerated with
  `bun run screenshots <name>`. A new `scripts/screenshots.test.ts` renders every
  frame at three widths and fails when a fixture drifts out of the terminal or a
  fixed-size frame grows taller than its window.

- `docs,test`: `assets/file-browse.png` is regenerable at last — `bun run
  screenshot:file-browse` serves a generated fixture project through the shipped
  server, so the capture names no real checkout, and `--root` points it at a
  directory of your own. Both browser shots now set their theme through the
  page's toggle, and the shared Chrome capture waits for the requested document
  and fails on a page-expression error instead of silently shooting a page its
  steps never touched.

### Changed

- `docs`: the README's "Why this pack" promises now match what ships. "Never
  wreck the checkout" says isolation is one command rather than describing the
  worktree as the default, "Delegate and parallelize" covers background `job`s
  and `watch`ers, and "Reach the web and your files" names the WeChat bridge.
  The Chinese README mirrors each bullet.

- `bytefly`: the startup header now sheds by terminal height as well as width.
  Below 28 rows the middle help group is dropped, below 22 only the `/` commands
  row remains, and below 16 the help block and its leading blank row go, leaving
  the nameplate and rule. A short pane therefore spends its rows on the
  transcript instead of chrome, and an unknown height keeps the full header.

- `themes`: `customMessageBg` now resolves to the terminal default and
  `customMessageLabel` to the accent, so Pi's `/compact` summary, branch
  summaries, and skill blocks sit on the canvas instead of inside a filled
  purple band.

- `docs`: getting started is now a page that ends in a
  decision. It opens with what the pack is for and the conditions on each side of
  the fit question, then a trial with `pi -e .` that writes nothing, install,
  verification, the first three workflows, how to turn parts off, and how to
  remove it. It also states what install changes in the terminal — the chrome is
  always on, the startup header is opt-in, twenty-one tools join the model's
  surface, and at most one npm request per interactive session checks for a newer
  release. The catalog is unchanged.

- `docs`: the entry READMEs no longer repeat the install matrix. Each keeps the npm
  command and points at getting started for git, a
  pinned release, a project-local install, and a trial that writes nothing, so
  the copy-paste options have one home; the `@vX.Y.Z` pin now lives on that page
  alone, and the release steps in [`docs/development.md`](`docs/development.md`)
  say so.

## [0.13.1] - 2026-10-18

### Added

- `bytefly`: the built-in DeepSeek rate tables now carry the day they were last
  checked against the published tariff, and `run_doctor` reports how old that is —
  `ok` inside a 90-day window, `degraded` beyond it with the source URL to re-check.
  A re-pricing therefore becomes a visible warning instead of a quietly wrong cost
  total. The date records 2026-10-18, when the tables were checked against
  DeepSeek's published USD figures and peak schedule; the figures themselves are
  unchanged.

- docs: `ROADMAP.md` is re-derived from the tree: the three ranked items are now
  the `Now` bucket instead of being split across `Now` and `Later`, `C1` is scoped
  to a tariff a table can express so it cannot undercut Pi's recorded cost, the
  `Now` exit condition no longer asks for router coverage that already landed, the
  ledger column is *Open items* rather than a second meaning of `Next`, and every
  limitation the "thin" sections name now has a row in *Deliberately left thin*
  (plan display cap, plan index, subagent cost, `watch` notifications,
  `skipOverrides`, rewind's TUI-only checklist, `memory` truncation, keyless search,
  JSON-only settings, the update cache window) with the OCR row dropped because
  `W6` covers it. The 1.0 gate no longer claims a truth test enforces that triage.

- dev: the browse and plan-review pages are covered through their pure routers and
  rendered HTML, with no browser: a failing `git` diff provider now proves it
  degrades to a page without change markers (and 404 for a single file) instead of
  a 500, a malformed request target answers 400 on both routers, the too-large and
  binary file pages are rendered, and a diff's context lines are asserted to take
  part in the syntax-highlight pairing. `file-browse/html.ts` and
  `plan/web-router.ts` are at 100% lines with those paths reached; the socket
  handlers and the review session's abort cleanup stay out, since they need a real
  connection rather than a router.

- `bytefly`: `price.budget` puts a session budget under the footer's cost total, in
  the selected currency. The first turn that pushes the session's spend to it posts
  one `bytefly · Session budget reached` notice naming the figures and, when notify
  is enabled, one OS notification — through the same capability the run, job, and
  watcher triggers use. It is an alert, not a limit: nothing is blocked or aborted,
  it fires once per session, and `0` (the default) leaves it off. The check reads
  the total the footer already priced, and **Session budget** joins the control
  center's Pricing rows (sixteen preferences now).

### Fixed

- worktree: the `enter_worktree` offer to ignore the managed directory asks git
  (`git check-ignore`) instead of string-matching `.gitignore`, so a repository
  whose wider rule already covers it (`.pi/`) no longer gets a prompt claiming the
  directory "is not ignored". The offer is also re-armed on `session_start`, so it
  is once per session rather than once per process.

- `watch`: `enabled: false` in the `watch` config section now refuses `add` with
  "watch is disabled."; the key was documented but never read.

- `watch`: `add` refuses a path that is not a regular file, and a file that
  vanishes or changes type between a stat and a read is skipped for that tick
  instead of throwing out of the poll timer and taking the session down.

- `watch`: stopping a command watcher, or ending the session with one running,
  now escalates SIGTERM to SIGKILL after a 2 s grace, so a command that ignores
  SIGTERM no longer outlives the session.

- `watch`: the `/watch` screen refreshes from live state without calling the
  runtime's poll tick, so opening it no longer changes the configured `pollMs`
  cadence.

## [0.13.0] - 2026-10-18

### Added

- `worktree`: `exit_worktree` ends with a `Handoff:` block naming the branch, its
  commits beyond the merge target, whether that target contains them, and the
  command that finishes the task. It still never commits, merges, or pushes.

- `watch` / `bytefly`: a `wake` watcher that matches while the agent is idle now
  also raises a desktop notification through bytefly's notify capability, gated by
  `notify.matchFound` (on by default). A busy match still waits for the next turn.

- `rewind`: a code rewind can restore **some** paths instead of the whole tree —
  `Everything (N files)` or a `Choose paths…` checklist marked `M`/`D`/`A`, all
  selected, written through the same temporary index and safety snapshot.

- `bytefly`: Settings covers every scalar in `bytefly.json`, including the three
  announce toggles, **Probe timeout** (`doctor.timeoutMs`), and **Rail glyph**,
  which now refuses a two-column or control-character glyph with a reason.

- ci: `test/structure.test.ts`, `test/naming.test.ts`, `test/docs-truth.test.ts`,
  and `test/docs-parity.test.ts` now hold every doc link and anchor, the catalog,
  and both entry READMEs to the registered surface. The drift they found is fixed.

- docs: `getting-started.md` explains how to start a custom theme from the shipped
  JSON, and the entry READMEs and catalog no longer state counts that drift.

- ci: npm publishing moved into the repository. A `publish.yml` dispatch names the
  version twice, waits for the `npm` environment review, then publishes the tag
  with `--provenance` — no stored token, and a signed attestation per tarball.

- `worktree`: the Windows `powershell` tool is refused while isolated, because it
  was never re-rooted and its grammar is not what the bash guard reads.
  `worktree.guard.blockPowershell` turns the refusal off and reports the trade.

- `bytefly`: the published-version check caches its answer for 24 hours, and the
  new `/bytefly update` re-runs it on demand — reporting the newest version, an
  available release, an offline skip, or an unreadable registry.

- `web-access` / `bytefly`: `run_doctor` now reports what `web_search` resolved
  to — the provider, why it won, and the key's variable name when one is needed,
  never the key. A SearXNG endpoint is probed only on an explicit refresh.

- `plan`: approval carries the plan's `## Verification` section into the todo list
  as a final `Verify: …` item, so the definition of done travels with the work. It
  never counts against the 50-step cap, and `set_plan_steps` numbering is unchanged.

- `subagent` / `bytefly`: the footer shows delegated runs as their own
  `↳ 3 · ¥0.12` roll-up, priced from the same rate table and covering the last 500
  runs. The session total is never restated or folded in.

- `plan`: an active session goal is restated in the injected planning context, and
  approving a plan with no goal offers to record its title as one — never replacing
  an existing goal, and with no extra model call.

- `memory`: `p` in the `/memory` picker moves a note to the other scope, writing
  the destination before removing the source, so a failed second write leaves a
  duplicate (which `m` merges) rather than losing the note.

- `plan`: `/plan list` walks `.pi/plans` and shows each plan's title, modified
  time, and step progress, newest first — a docked list whose `Enter` opens the
  review, and a notice with every path in other modes.

- `document`: the legacy `.doc` path is covered end to end by a committed Word 97
  fixture, so its OLE branch is tested for success and not only for its error.

- dev: `bun run bench:render` measures 500 and 2000 tool blocks at 80 and 120
  columns — lines, median and p95 frame time, heap per frame, and render-memo hits.
  Its determinism half runs in the suite.

- ci: a `compat` job installs the newest published Pi peers, runs typecheck and the
  serial suite, and records the resolved versions; `test/extension-load.test.ts`
  loads every manifest entry, so a host change that breaks loading fails on any OS.

- `memory`: `/memory doctor` reports store health — note counts, bytes, how much of
  `maxInjectBytes` the injection uses and which scope it omits, and the
  near-duplicate pairs the comparison key treats as one fact. `m` merges a pair.

- `worktree`: `/worktree status` and `list_worktrees` name what isolation does not
  cover — your own `!` shell, Windows `powershell`, and shell commands the guard
  cannot verify, counting how many passed through this session.

### Changed

- docs: the changelog holds one subsection set per release window; the duplicated
  `0.11.1` and misordered `0.5.1` windows are merged and reordered, and
  `test/release.test.ts` fails a repeated or empty subsection.

- `themes`: `test/theme.test.ts` measures WCAG AA per semantic role at the layer
  the package paints with, which found dark `dim` at 4.12; it moves from `#6e7681`
  to `#7d8590`, and the galleries and the `chrome.png` hero are regenerated.

- `job`: `detached: true` is refused on Windows instead of starting a job that
  silently did not detach. `job.detachedByDefault` is inert there rather than
  failing every start with a config set elsewhere; `doctor` names both.

- docs: the configuration reference is `docs/references/bytefly-config.md`, since
  the old path repeated "configuration...reference" and read as a sibling of
  `docs/configuration.md`; it now opens with a contents list held to every section.

- docs: the entry READMEs read as a front door again — a two-sentence bytefly
  cell, themes in their own section, Requirements folded into Quick start, and the
  once-per-session version request disclosed next to the install steps.

- docs: the `@vX.Y.Z` install pins in the two entry READMEs and
  `docs/getting-started.md` name the released version again, and
  `test/release.test.ts` now checks every pin against `package.json`.

- packaging: `files` no longer ships `assets/**`, so an install drops from 7.4 MB
  to 2.3 MB unpacked. Nothing reads the screenshots at runtime, and the README's
  image links still resolve on GitHub.

- `document`: extraction has a per-call deadline, `document.extractTimeoutMs`
  (30 s, clamped 1 s – 5 min). A parser that outlasts it is abandoned and the read
  fails with the limit named; one that never yields still cannot be preempted.

- `plan`: `write_plan` and `exit_plan_mode` refuse more than the 50 steps approval
  tracks, naming the count, the cap, and the fix, instead of writing a plan and
  silently dropping every step past 50 at approval.

- `plan`: the review baseline is a `plan-baseline` session entry of per-section
  digests rather than text in runtime memory, so a resumed session or a `/tree`
  restore keeps its changed-section markers.

- `web-access`: independent `web_fetch` calls run in parallel again — its page
  cache only does synchronous map work, so serialising them only delayed the URLs
  the model asked for in one turn. `web_search` keeps its sequential mode.

- `web-access`: paging and `find` no longer expand a page into an array of
  one-character strings; `charLength` walks in place and `sliceChars` cuts by
  offset.

- `web-access`: `web_fetch`'s `find` passages now count against the `maxChars`
  budget, and the result says whether `maxMatches` or the budget hid the rest.

### Fixed

- `worktree`: the `Handoff:` block an exit prints counted the branch's commits
  against the base commit recorded when the worktree was entered, so a branch cut
  from `origin/main` and then rebased onto a newer local `main` reported every
  commit the base had gained as its own ("18 commits ahead"). It now counts against
  the resolved base branch (local first, then `origin/<branch>`), and every lookup
  runs in the main checkout so the count still works after the worktree is removed.

- `worktree`: a redirect to `/dev/null` is no longer refused as an escape. A target
  that discards its stream escapes nothing; every other device path is still
  refused, and `2>/dev/null` inside `bash` works again.

- `plan`: a restored review baseline is looked up by a canonical plan path, so its
  changed-section markers survive on Windows and on a branch that recorded the same
  plan under another spelling.

- `rewind`: `before_agent_start` narrows the host's event union instead of reading
  `prompt` off it, so the package typechecks against Pi 1.3, where a wake is its
  own event, while a user run still records its prompt summary.

- `web-access`: `web_fetch` decodes by byte-order mark, declared charset, or the
  page's own `<meta charset>`, falling back to UTF-8 — a GBK page used to arrive as
  replacement characters.

- `web-access`: `maxBytes` is enforced while the body streams in, so a chunked or
  gzip-compressed response is no longer fully materialised before its size is
  checked.

- `plan`: the review sidebar scrolls again when its outline is taller than the
  window; a details' content wrapper had no definite height, so the panel kept its
  content height and the sidebar only clipped it.

- `file-browse`: a long file tree scrolls in its own pane under the pinned
  quick-open trigger and filter, sharing one breakpoint with the narrow-screen
  disclosure so no width falls between them.

- `file-browse`: a page render resolves its path once and takes the change totals
  from the `--stat` pass, so navigating no longer repeats the `stat` or spawns an
  extra git process.

## [0.12.0] - 2026-10-18

### Added

- docs: `ROADMAP.md` records the next work, grouped by the
  README's promises, with the evidence behind each item; the README and docs
  index link to it.
- `bytefly`: the footer prices in CNY or USD, chosen by `price.currency.code` and
  by the **Currency** row in `/bytefly settings`. The code picks the rate table
  too: CNY prices matched models from the yuan `rates`, USD from a built-in table
  of DeepSeek's published dollars (cache-hit `$0.006`/`$0.044`, cache-miss
  `$0.30`/`$1.32`, output `$1.20`/`$3.96` per million at peak, half off-peak),
  and the peak schedule applies in both. A model with no matching rate shows no
  cost in CNY mode and falls back to Pi's recorded dollars in USD mode, so the
  footer always prints one figure in one currency. `currency.decimals` sets the
  precision.
- `bytefly`: the `/bytefly settings` catalogue grows from five rows to ten across
  six groups, adding the notification delivery method and title, the proactive
  health check, the currency switch, and cost precision; a `bytefly.json` row can
  now edit a nested leaf such as `price.currency.decimals` without disturbing its
  siblings.
- `bytefly`: text settings are editable on the `/bytefly settings` screen. A text
  row opens an inline editor with a caret (`←`/`→`, `Home`/`End`, `Backspace`,
  `Ctrl+U`), `Enter` saves, and `Esc` cancels without touching the file; a value
  that breaks the row's rule keeps the editor open and says why. The
  `notify.title` row uses it, so it stops being JSON-only.
- `bytefly`: `doctor` reports an explicit `notify.method` this host cannot
  deliver — a platform notifier on another platform, or an OSC method with no
  terminal — as a `degraded` finding on `bytefly`, with the fix in its hint. A
  method that suits the host, `auto`, and a disabled capability all stay `ok`.
- `bytefly`: once per interactive session, the loaded version is compared in the
  background with the published `@gavin-hu/my-pi-agent` on npm. A newer one adds
  `↑0.12.0` to the header's chrome version and posts one transcript notice
  naming `pi update --extensions`; `PI_OFFLINE` skips the check and a failed
  request is silent.
- `bytefly`: `x` clears the focused extension's project override in the control
  center's Project scope, dropping the `+`/`-` entry a toggle wrote (and the
  path or package entry beside it) so the row returns to its inherited state
  without a `pi config` round-trip.
- `bytefly`: `bytefly.json` is documented in
  `docs/references/bytefly-config.md`, one table per section with each key's type, default, and bounds. It replaces
  `assets/bytefly.schema.json`, so editor completion for the file goes with it —
  delete a `$schema` line that points at that URL — and `config:migrate` no
  longer stamps `$schema`.

### Changed

- docs: `ROADMAP.md` is re-derived from the tree rather than the
  last tag. Items that had already shipped are gone, the step-budget gap is
  named, `Now` and `Next` hold at most ten items each, and a new *Deliberately
  left thin* table says why the remaining documented limitations have no item.
- docs: the configuration reference moved into `docs/references/`, so the
  exhaustive listings sit in their own directory; every guide and README link
  points at the new path.
- `bytefly`: the `Currency symbol` setting and its `currency.symbol` key are gone,
  and so is the `fallbackToRecordedCost` toggle. The symbol follows
  `currency.code` (`CNY` → `¥`, `USD` → `$`), so the two cannot disagree, and the
  fallback is now implied by the mode instead of configured. `currency.decimals`
  still controls precision.
- `goal`: `/goal <prompt>` no longer makes a second model call to rewrite the
  goal from the answers to its questions. The answers arrive in the confirm/edit
  dialog as `Also: <question> → <answer>` notes under the restatement, so the
  user folds them in, deletes them, or corrects the sentence, and the recorded
  goal holds their own words one model round-trip cheaper. `/goal set`, `/goal
  edit`, and `/goal raw` are unchanged.
- `goal`: `/goal help` names the `achieved` and `-h` / `--help` aliases. The
  parser, the completions, and the help text now come from one `GOAL_VERBS`
  table, so a reserved word cannot be added without being completed and
  documented.
- `goal`: marking a goal achieved while the todo list still has open items now
  says so in the tool result (`3 todo items are still open; close or clear the
  list if that work is done.`), so the model closes the how before it calls the
  what done. The list is replayed from the branch through a shared
  `lib/todo-state.ts` that plan's approval-time merge now uses too; the goal's
  `details`, `structuredContent`, and transcript rendering are unchanged.
- `bytefly`: the footer no longer sums a fallback record's dollars into the
  configured currency. A model with no matching rate shows Pi's recorded amount
  as its own `$` figure beside the rated total (`¥2.50 + $0.31`), so a session
  that mixes a priced provider with an unpriced one cannot print a total in the
  wrong unit.
- `todo`: the lag reminder also covers work that never got a list. A run that
  settles after three successful mutating calls with an empty list is asked to
  record one, provided at least one of them can change files, so three read-only
  shell commands no longer count as work that needed a plan. A list the model
  wrote or cleared in the same turn is left alone, and a single call still never
  triggers a reminder.
- `plan`: the documented plan outline now asks for file-anchored, verifiable
  steps and states the goal's non-goals; the outline test pins the section
  order.
- `file-open`: a launcher that refuses a target is now reported on macOS and
  Linux — a non-zero exit from `open` / `xdg-open` becomes a `Could not open`
  notice instead of silence — and `/open` says `Opening <path>` first so the two
  notices do not contradict each other. Windows opens through `explorer` instead
  of `cmd /c start`, so `cmd` no longer expands `%NAME%` in a path; `explorer`'s
  exit status stays untrusted, and that gap is documented.

### Fixed

- `bytefly`: the README no longer states the rail-glyph limitation twice, its
  Settings table is one table again, and the Currency row and price section both
  say what `USD` mode prices — the published dollar table, with Pi's recorded
  dollars only for a model that table does not list — instead of the recorded
  total it replaced.
- docs: the `wechat` README no longer says there is no pause, and the Chinese
  README's `bytefly` row names ten settings across six groups like the English
  one.
- `goal`: the README now says that `/goal set <prompt>` and
  `/goal edit <prompt>` replace an active goal without the confirmation
  `/goal <prompt>` asks for.
- `plan`: an aborted turn now closes the browser review. `exit_plan_mode`
  forwards the call's abort signal to the review server, so aborting returns
  "not approved" instead of leaving the tool waiting on a page nobody can
  answer, which is what the README already promised.
- `plan`: an approval that came from the browser carries its comments in the
  tool result's `details.annotations`, not only in the result text, so the
  review an approval was conditioned on survives with the result.
- `plan`: `/plan review` no longer consumes the changed-section baseline when
  the review server fails to start, and a resumed or tree-restored session
  starts without one, so the markers match what the docs promise.
- `plan`: a wrapped task step keeps its continuation indent. The review screen
  draws `◻` in place of `[ ]`, and pi-tui indents a wrapped line from the marker
  it was given, so the two freed columns are padded back instead of shifting the
  rest of the item to the body margin.
- `plan`: reloading the browser review no longer cancels it. The page sent a
  cancel on unload, so F5 and the **Reload** a save conflict offers both closed
  the server under the reloaded page; a closed tab is still detected, by the
  event stream dropping.
- `plan`: a plan link is rendered only for an http(s) or mailto target, resolved
  against the review page. A target that is cross-origin only after the URL
  parser strips a tab or newline (`/\t/evil.com`) stays text instead of becoming
  a link.
- `plan`: a plan containing a tab is no longer reported as changed on every
  review. The review diffs its baseline against the sanitized body, so it now
  normalizes both sides the same way.
- `plan`: two sections with the same title are marked and counted separately, so
  editing the second `## Notes` no longer lights up both in the review screen
  and the browser outline.
- `plan`: a heading keeps a trailing hash that is part of its text (`## C#`),
  and only a closing run separated by a space (`## Notes ##`) is stripped. The
  heading rule is now shared by the review screen and the browser outline.
- `plan`: a tab-indented code fence is prose for both parsers, so the review
  screen and the browser no longer disagree about where a section or a step
  starts, which had shifted every browser comment anchor after such a fence.
- `plan`: the browser review page can no longer be framed. Its CSP adds
  `frame-ancestors 'none'`, `base-uri 'self'`, and `form-action 'none'`, and it
  sends `X-Frame-Options: DENY`, so a local page cannot clickjack
  **Approve & run** — the one control with a side effect.
- `plan`: an oversized feedback body now gets a JSON `413` through the same
  header envelope as every other reply instead of having its socket destroyed
  under it, and a reply the client walks away from can no longer leave the
  review waiting.
- `plan`: the review page takes its comment and quote caps from the server via
  the data island (so the comment length is enforced while typing), submits a
  comment only after an IME composition ends, keeps its active block highlighted
  after a re-render, and shows the server's own reason when a save is rejected.
- `bytefly`: the startup header opens with a blank row again. Pi mounts its
  built-in header inside spacers but keeps none for the `quietStartup: true`
  header a custom component replaces, so the nameplate now draws its own
  leading blank instead of sitting flush against the top edge.
- `web-access`: the README's sample document shows the real default for
  `search.endpoint` (`""`, not a localhost URL).
- `wechat`: the README's sample document no longer shows `pollHoldMs: 0` as a
  default; the setting is unset by default and anything below `1000` clears it.

## [0.11.4] - 2026-10-18

### Added

- `wechat`: `/wechat pause` stops polling while keeping the account and peer
  sessions: a running turn may finish and reply, a waiting prompt is withdrawn,
  and the poller lock is released. `/wechat resume` reacquires the lock and
  polls again, reporting when another runtime already holds it. `p` toggles the
  same action on the control screen, the chip shows `wechat paused`, and
  `/wechat doctor` names the paused state. Pause is per runtime, so a reload or
  restart resumes polling.

## [0.11.3] - 2026-10-18

### Added

- `wechat`: `/wechat doctor` prints a read-only health report: connection and
  token age, last poll and how long it held, the lock holder, per-peer session
  and queue state, and recent poll/send failures.
- `wechat`: the control screen is operable in place: `j`/`k` focus a peer, `s`
  stops its turn, `d` starts a fresh conversation, and `h` opens
  `/wechat history <peer> [n]` for that peer's recent messages.
- `wechat`: the control screen can allow a refused sender with `a`, and
  `/wechat allow [peer]` does the same from the command. It confirms against the
  sender and the exact file, appends one entry to `wechat.allowedPeers` in the
  project `.pi/bytefly.json` without touching sibling keys, and says that a
  `/reload` or restart applies it. A malformed config is reported, never
  overwritten.
- `wechat`: the waiting prompt now shows its peer, question, and age, and `c` on
  the control screen withdraws it: the peer is told once and the model receives
  `cancelled`.

### Fixed

- `wechat`: the `/wechat` control screen no longer crashes the host with
  `this.focused is not a function`. The host duck-types a focusable component
  with `"focused" in component` and writes a boolean there, which shadowed the
  screen's private `focused` method; it is now `focusedPeer`.

## [0.11.2] - 2026-10-18

### Fixed

- `wechat`: the refused-sender and dropped-media counters reset when the bridge
  reopens, matching the "since the bridge opened" wording in `/wechat status`.
- `wechat`: `send_wechat` now goes through the same delivery path as a reply, so
  assistant Markdown is flattened and a split message is numbered. A rejection
  that carries `ret: 0` plus a real `errcode` reports that code instead of
  `ret 0`, and a partial failure names how many parts went out.

## [0.11.1] - 2026-10-18

### Added

- `wechat`: the `/wechat` control screen now focuses peer rows with `j`/`k`
  (or the arrows) and stops (`s`), resets (`d`), or opens the focused peer's
  recent messages (`h`) without leaving the console; `/wechat history <peer> [n]`
  prints the same read-only history from the command line.
- `wechat`: `/wechat doctor` prints a read-only health report — connection and
  token age, the last poll and hold, the poller lock, per-peer session/queue
  age, and the last send/poll failure — from the same status facts the control
  screen reads.
- `wechat`: `/wechat stop <peer>` and `/wechat reset <peer>` act on one peer
  from the terminal, by id or label; a refused sender is also named once in a
  terminal notice, so a new sender can be allowlisted without opening the
  control screen.
- `wechat`: an admitted peer can be narrowed to a tool allowlist with
  `peers[<id>].tools` (an empty list leaves none), and `maxTurnsPerHour` caps a
  peer's turns in a rolling hour with one notice when it is reached. Both are
  opt-in; with no config the owner keeps the full toolset, and the hourly cap is
  in memory, so a reload starts a fresh window.
- `wechat`: a remote plan review now offers **Send the full plan** alongside the
  choices; it posts the plan's text and asks again, so the whole plan is
  readable even when the file bubble is never opened.
- `wechat`: `/history [n]` answers with the last messages of the sender's own
  conversation (default 8, at most 20), read from its newest session without
  resuming or writing it. A turn that compacts its context now says so once
  after the answer (`上下文较长，已压缩…` / “The conversation was compacted…”), so
  a peer knows why earlier detail became fuzzy.
- `wechat`: a server replay of an already-handled message is ignored, keyed by
  the WeChat message id and remembered in `state.json` for an hour (500 ids
  across peers), so a reconnect or a reload cannot answer twice. Inbound text is
  capped by `maxInboundChars` (8000 by default, clamped 1000–100000) with a
  truncation marker for the model, instead of an unbounded paste reaching it.
- `plan`: both review surfaces mark what changed since the previous review of
  the same plan. The review screen adds a `N sections changed since your last
  review` line and appends `· changed` to the current section in the scroll row,
  and the browser outline dots each changed section. The baseline is the content
  the previous review in the same session showed, with stored review comments
  stripped, so a resumed session shows no markers instead of marking everything.
- Tool transcript: every tool renders a rejected call as one sanitized `Error:`
  line in the error role, long-running `web_fetch`, `web_search`, `read_doc`,
  `run_doctor`, and `job wait` show a live elapsed label, and a finished long
  call appends its duration (the shared `12.0s` format `subagent` now uses).
- `job`: a log segment rotates to `<id>.log.1` once it reaches `maxLogBytes`
  (8 MiB by default; `0` keeps logs unbounded), and `logs` fills a request from
  the previous segment, so a chatty job cannot fill the disk while its recent
  output stays readable. A POSIX `detached` job writes its own log and is
  exempt, as the limitation now states.
- `job`: `start` accepts `stdin: true`, which gives the child a stdin pipe
  instead of an immediate EOF, and the new `send` action writes to it — a line
  by default, a bare keystroke with `newline: false`, and `eof: true` to close
  it — so a REPL, a debugger prompt, or a `read` can be driven without a TTY.
  The pipe is live-only (a reattached or peer job cannot be written to, and
  `detached` cannot be combined with `stdin`), and stdin stays closed by
  default so an existing job still gets EOF and exits.
- `bytefly`: `/bytefly` is a two-section control center — `←`/`→` switch
  between Extensions (the unchanged list and toggles) and Settings. Settings
  lists five curated preferences: bytefly startup TUI, desktop notifications, the
  transcript rail glyph, output padding, and the hardware cursor. `Space`/`Enter`
  change the focused value, `Tab` switches Global/Project scope, app rows are
  Global-only and Project lists only the `bytefly.json` rows, and a change marks
  the screen `Saved · reload to apply`. `bytefly.json` rows write one key
  through a per-key writer, so sibling keys, other sections, and document
  metadata survive, and a malformed document is refused instead of overwritten.
- `bytefly`: a click on a row in the control center focuses it; the wheel still
  scrolls, and every action keeps its keyboard path.
- `wechat`: every admitted WeChat peer now gets their own Pi session instead of
  sharing the terminal's: own history under `<agent-dir>/wechat/sessions/<peer>/`,
  own model context, the package's tools, and this bridge excluded from its
  resources so it cannot start a second poller. A message therefore starts a turn
  immediately rather than waiting for the terminal to be idle, and the answer is
  that session's own text, so the two conversations cannot contaminate each
  other. Sessions resume on the next message and are disposed after 30 minutes
  idle; turns run one at a time across peers so a forwarded dialog has one owner.
- `wechat`: a reply streams to the chat instead of arriving as one lump. Parts go
  out at a paragraph boundary, after two silent seconds, or at 400 characters,
  and the remainder is sent when the turn ends — so a minute-long answer is
  readable while it is being produced. A part longer than `maxReplyChars` is
  still numbered, and the attachment line rides on the first part only.
- `wechat`: reopening the bridge after a token expiry now stops the old worker
  and aborts its parked poll loop first, so the previous peer sessions are
  disposed and two pollers can never share one cursor. A media burst is admitted
  in arrival order and reserves its queue slot before the download, so a batch of
  photos can no longer slip past the queue cap or be answered out of order. Free
  text from an "Other" answer is keyed to the peer who typed it, and a session
  that finishes opening after a close is disposed instead of leaked.
- `wechat`: a turn waiting on an unanswered dialog no longer also gets the
  30-second `还在处理这条…` line; the prompt's own reminder covers that wait.
- `wechat`: a rejected reply now reports the server's own `errmsg` (for example
  `ret -2: context token invalid`) and does so **once per outage** instead of once
  per streamed part; the rest of a streamed answer is not sent after the first
  failure, the rejected peer's stored reply token is forgotten so the next inbound
  message replaces it, and `send_wechat` reports a body-level rejection instead of
  claiming delivery.
- `wechat`: a peer session now gets the package's whole tool surface. Two SDK
  details made it silently thinner: a freshly built resource loader has discovered
  nothing until `reload()` is called, and an SDK session only declares the
  settings' default tools, so the tools extensions register were present but never
  shown to the model. Both are handled in `openPeerSession`, so a peer session
  matches the terminal's tools instead of `read`/`bash`/`edit`/`write`.
- `wechat`: an opt-in `pollHoldMs` asks the server for a shorter `getupdates`
  long-poll hold, which is the floor on how fast a message can be seen (~18 s on
  the server's default). The request field is only sent when configured, since
  the protocol does not document whether the server honours it;
  `scripts/wechat-poll-probe.ts` measures the effect on a real account and
  refuses to run while a bridge is polling.
- `wechat`: the `/wechat` control screen lists each peer conversation with what it
  is doing (`running 42s, 1 queued` / `queued 2` / `idle`), capped at five rows,
  and the one-line summary names the peer whose turn is running.
- `wechat`: peers can send `/stop` (abort their running turn), `/status` (what
  their conversation is doing, and how long), alongside `/new` and `/help`.
- `wechat`: peer sessions are bound to that peer's dialogs (`bindExtensions` with
  the peer's UI context), so `ask_user_question` and plan approval reach the
  sender instead of a terminal nobody is watching.

### Changed

- `wechat`: a peer session now carries a channel contract in its system prompt,
  so the model knows the reader is on a phone rather than at this terminal. It
  puts the conclusion first, prefers a short list over a wide table, keeps code
  to the key lines, skips absolute paths and internal ids, gives options plus a
  recommendation when a decision is needed, and does not ask the reader to run
  a command. A plan or attachment must be summarized in the message itself,
  since a file bubble may never be opened. The text is a static append
  (cacheable, out of the conversation history) and says nothing about
  individual tools or answer length, which have their own budgets.
- `wechat`: a terminal turn keeps its own dialogs while a WeChat peer turn runs.
  The bridge no longer adapts the terminal's shared `ctx.ui`, which used to route
  a local prompt (and its answer) to whichever peer happened to be running; the
  peer session's own UI context carries the channel instead, which also restores
  the plan-file preface before a peer review. `/wechat` still declines
  `login`/`new`/`logout` and prints the summary for `status` while a peer turn
  runs, now read from the bridge's own state, and `remotePrompts: false` now
  actually stops forwarding: a dialog is answered as cancelled.
- `wechat`: the README gains a “What the peer experiences” section — what the
  sender sees for a queued message, a burst, an unreadable attachment, an
  unanswered prompt, a split answer, and an expired bridge — alongside the
  `allowedPeers` id form and the `wechat` state directory in
  `docs/configuration.md`.
- `wechat`: a queued message no longer reads as silence. The typing indicator
  starts when the message is queued and is refreshed while the turn runs, a
  burst of messages becomes one turn instead of one turn each, and a peer who
  waits more than a few seconds gets a single acknowledgement. More than eight
  queued messages are refused with one line instead of growing the queue.
- `wechat`: a turn that ends without an answer says so (`已停止。` / `Stopped.`),
  a turn that cannot be started reports the failure to the peer, and `/new` is
  declined while a run is in flight instead of replacing the session under it.
- `wechat`: peer-facing notices and `/help` follow the peer's language — Chinese
  when the message contains Chinese — instead of speaking English to everyone.
- `wechat`: a reply is sent as plain chat text. Assistant Markdown is flattened
  for WeChat (fence lines, heading markers, `**`/`__`/`~~` emphasis, inline
  backticks), so a peer no longer reads raw formatting, and an answer longer than
  `maxReplyChars` arrives in numbered parts (`[1/3] …`) instead of as
  indistinguishable consecutive messages. A failed part now names how much was
  delivered in the terminal notice, and a reply that was only formatting reads as
  `已停止。` / `Stopped.` rather than as an empty bubble.

- `bytefly`: a transcript now renders in a fraction of a frame once drawn. The
  tool block and the notice memoize the lines they place on the width and the
  body their inner renderer returned, the tool call line memoizes on its text,
  the header on its shape and help chords, and the footer's context estimate
  joins its pricing scan in the leaf-keyed memo. A repeat frame is one
  comparison instead of a clip and a repaint per line, so a long session stays
  responsive, and a theme change or expand toggle still rebuilds every themed
  string.
- Tool transcript: call lines now clip to the terminal width instead of wrapping
  into the railed body (middle clip for a path or URL, so its head and tail
  survive). `read_doc` reads a not-yet-streamed path as pending instead of
  `[invalid arg]`, `run_doctor` collapses to a one-line summary with an expand
  hint, and `web_fetch` shows its HTTP status and redirect target.
- `bytefly`: bytefly's header is installed only when Pi's `quietStartup` is
  `true`, which hides Pi's own startup header; `false`, `"header"`, and an
  unset value leave Pi's built-in header in place. The Settings row **Bytefly
  startup TUI** exposes this state.
- `bytefly`: doctor's proactive session-start warning is now a transcript notice
  (the shared `my-pi-agent/notice` renderer, one row per missing prerequisite
  with the command that fixes it) instead of a transient UI notification, so it
  stays in the message flow and the model reads it. It is part of the bytefly
  startup TUI, so it shows only when `quietStartup` is `true`; `false`,
  `"header"`, and unset leave Pi's startup surface in charge and the notice
  silent.
- `bytefly`: an extension row now carries one verdict. A row switched off in
  settings reads `off` instead of a doctor health word that contradicted its
  empty checkbox, a row excluded by `PI_DISABLED_EXTENSIONS` reads
  `env disabled`, and an off row's findings no longer count toward the
  headline's problem total. The counts say `off` in both the full and compact
  forms.
- `bytefly`: `Enter` in the Extensions section expands only the focused row's
  findings (the expansion follows the row, not the cursor), the pane grows to
  the free terminal height while expanded instead of stopping at four lines, and
  the hint flips to `Enter collapse`.
- `bytefly`: the control center opens on the session's cached findings and
  probes the doctor on the first Extensions view, so `/bytefly` and
  `/bytefly settings` no longer wait for a probe before mounting, and a failed
  probe is a notice with the screen still open instead of a refused Settings
  screen.
- `bytefly`: `/bytefly <name>` checks the name against the discovered set before
  probing, so a typo fails immediately instead of after every prerequisite
  check.
- `bytefly`: a refusal or a failed write inside the control center now appears
  in the screen's own hint row instead of being appended to the transcript
  behind the screen; the key hints return on the next key. Extension toggles,
  settings writes, and probe failures all use that row.
- `bytefly`: `Space` on a row in the trailing `Not resolved` group now explains
  that there is no settings pattern to write instead of doing nothing.
- `bytefly`: `Saved · reload to apply` stays visible on a terminal too short for
  the Settings detail body, so a change is not shown as applied.
- `bytefly`: Tab after `/bytefly doctor` completes extension names, and after an
  extension name it completes `refresh`; each completion carries the whole
  argument, so the subcommand survives. `/bytefly settings <name>` is refused
  instead of silently ignored.
- `bytefly`: a scope switch that drops the focused row (the app rows in
  Settings' Project scope) leaves the cursor on the nearest row instead of
  jumping back to the top.
- `job`: `list` and `/jobs` now show a live peer session's jobs, tagged `peer`,
  instead of hiding them. The screen opens such a row's log but its `d` and `x`
  leave it alone (`x` counts only this session's finished jobs), the model can
  still reach one by explicit id, and the chips, notices, and pruning stay this
  session's own.

- Tooling: `assets/chrome.png` is recaptured from a real `pi -e .` run, so the
  README hero carries the 0.10.0 header and the current footer fields.
- `wechat`: the README gains a Troubleshooting section — the
  one-runtime-per-account lock, a chip that disagrees with `/wechat status` or
  `send_wechat`, and a code upgrade that needs `/reload` or a restart before
  this runtime owns the poller.

### Fixed

- `wechat`: a fenced code block's body is no longer rewritten when a reply is
  flattened for chat. Heading markers, emphasis, and backticks inside a fence
  survive (the fence lines still go), and blank runs inside code are kept; text
  outside a fence is flattened as before.
- `wechat`: a plan review now sends a short digest — the plan's title, step
  count, and first steps — before the approve/refine choices, so the review can
  be answered from the chat even when the file bubble is never opened. A plan
  file or message preface the bridge cannot deliver is reported on the terminal
  instead of failing silently and leaving the peer with only the choices.
- `plan`: plan files are written atomically — a hidden sibling temp file, then a
  rename — for a new plan, a refinement, a `set_plan_steps` edit, and a browser
  feedback save. An interrupted or failed write now leaves the previous file
  intact instead of a truncated plan, and the temp name never reads as a plan.
- `plan`: the read-only git guard also refuses `git cat-file --filters` (which
  runs a configured smudge filter) and the attached `git grep -O…` forms (which
  open a pager or run a command), closing two ways around the read-only shell.
- `wechat`: a second `/wechat login` now switches the bridge to the account that
  was just scanned. The credentials file keeps every stored account but records
  the last confirmed one as active, so logging in as B no longer leaves the
  poller on A while announcing B; a file written before that pointer existed
  still runs its first account.
- `wechat`: the owner's reply token and every per-peer token are found under
  either id form (`alice` / `alice@im.wechat`), and inbound messages for the two
  forms share one entry. A proactive `send_wechat`, or a reply after an inbound
  message without a fresh token, therefore keeps its `context_token` when the
  login response and `from_user_id` disagree on the suffix.
- `plan`: the browser review's Steps counter uses the same `Steps` section list
  as approval and `set_plan_steps`, instead of counting every checkbox in the
  document. A checklist outside `Steps` (for example in `Verification`) no longer
  makes the page report a different progress than the todo list it seeds.
- `plan`: `write_plan` reports the step caps when a plan exceeds them — more than
  50 steps, or a step longer than 200 characters — instead of leaving the model
  to discover later that the tail cannot be seeded or ticked. The plan file keeps
  the full text; the note names what approval will shorten.
- `plan`: `set_plan_steps` accepts an optional `expected` text with each update.
  When the plan was reordered or rewritten between approval and ticking, the
  call is refused with the text now at that step number instead of silently
  marking the wrong step; the whole batch still validates before anything is
  written. The approval message asks the model to pass it.
- `plan`: approval merges the plan's steps into the todo list instead of
  replacing it. Existing items keep their place and status, a step whose text is
  already there is skipped, and the item cap defers the rest, so approving a plan
  no longer discards the work the user was already tracking. The approval
  message says how many steps were added, skipped, kept, and deferred.
- `plan`: a bare `/plan review` works in a session that did not write the plan.
  When no plan path is remembered it opens the newest file in the plans
  directory (newest modification time) instead of reporting that there is
  nothing to review, so a plan written before `/resume` is still reviewable.
- `plan`: approval seeds the plan's `## Steps` section instead of every top-level
  bullet in the file. Prose lists under Context, Approach, or Risks no longer
  become todos, and the 50-step cap now applies to the checklist that actually
  holds the steps, so a long plan's steps stay addressable by `set_plan_steps`.
  A plan without a `Steps` heading keeps the previous behavior (the shallowest
  list in the document).
- `wechat`: an `allowedPeers` entry matches a sender whether or not it carries
  the `@im.wechat` suffix, and case/whitespace no longer matter, so the id shown
  by `/wechat status` (the label without the suffix) can be pasted straight into
  the config. A refused sender is now named in `/wechat status` and the one-line
  summary instead of only counted, which is what makes the allowlist usable.
- `wechat`: `send_wechat` refuses to send while a turn with the owner is in
  flight, since the bridge replies to that turn itself and the answer otherwise
  arrived twice.
- `wechat`: a remote prompt is bounded. A question forwarded to WeChat sends one
  reminder at 90 seconds and cancels itself at three minutes with a one-line
  notice, so a peer who never answers can no longer freeze the session (the
  terminal cannot answer it either while the WeChat turn owns the dialogs). The
  `confirm` parser also accepts the everyday Chinese answers 确定/行 and 不是/不行.
- `wechat`: an inbound attachment the bridge could not read — over
  `maxMediaBytes`, a failed CDN download, or an image that arrived without its
  AES key — is no longer silent. The peer gets one line folded into the answer,
  the model gets a `[WeChat media skipped: N]` block instead of assuming it saw
  the photo, and an attachment-only message is answered instead of dropped. A
  voice note the server gave no transcript for and a video are also answered
  with a one-line notice.
- `wechat`: a stored account now connects on `session_start` through the same
  bridge handle the commands and tools read, and the already-open guard holds,
  so the RPC double `session_start` on a session switch cannot start a second
  poller; `session_shutdown` stops polling instead of leaving it running.
- `wechat`: `/wechat` typed at the terminal no longer opens its dialogs over a
  WeChat turn. `status` prints the one-line summary, and `login`/`logout` report
  that they are unavailable until the turn finishes, instead of crashing on a
  refused full-screen component or sending the logout confirmation to the
  phone.
- `wechat`: `/wechat new` declines while a WeChat turn is in flight, like
  `login` and `logout`, instead of replacing the session under the run and
  leaving the peer unanswered.
- `wechat`: a confirmed `/wechat login` stops a poller that is already running
  before the new credentials are used, so a rotated token takes effect instead
  of being stored while the old client keeps polling. Stored state belongs to
  one account, so logging in as a different one starts from an empty cursor and
  owner rather than carrying the previous owner over and refusing the new
  account's own sender.
- `wechat`: `/wechat logout` drops the bridge with the account, so `/wechat` no
  longer reports the previous owner and activity counters as if the account were
  still connected, and `send_wechat` reports a stopped bridge.
- `wechat`: `/wechat help` lists each verb with a one-line description and the
  subcommand completions carry the same line; the control screen's keys accept
  their uppercase form, and `logout` in a mode without a dialog reports that it
  needs one instead of doing nothing.
- `wechat`: a finished turn with no text now says `这条处理完了，但没有文字输出。`
  instead of `已停止。`, which is reserved for a turn that was actually aborted.
- `wechat`: a reply is never silently dropped. A non-zero `ret`/`errcode` from
  `sendmessage` (other than the expiry code) is reported in the terminal with how
  many parts went out, and a reply that formats down to nothing is reported
  instead of counting as delivered.
- `wechat`: the poll loop is guarded. `getupdates` gets a watchdog derived from
  the server's own `longpolling_timeout_ms` (fallback 90 s, floor 30 s, +15 s)
  and retries a wedged request with the same cursor, and a body-level
  `ret`/`errcode` rejection is reported once and backed off instead of being
  treated as an empty poll (which spun the loop). The watchdog timer is cleared
  after each request, so a settled poll no longer leaves a pending timer behind.

## [0.10.0] - 2026-10-17

### Added

- `bytefly`: the `chrome` section of `bytefly.json` adds `rail`, the
  single-column glyph the transcript rail draws (default `╎`). A wide, emoji,
  multi-character, empty, or control value falls back to `╎`, so the rail can
  never push the body right.
- `bytefly`: while Pi's working row is up, a live elapsed counter
  (`Working… 12s`) is written to its working message and handed back when the
  row comes down. The value is live only — the extension API has no hook to
  keep a finished run's total — and the row is visible in every interactive
  session.
- Tooling: `bun run screenshot:tools` renders every tool's call and result —
  each tool this package registers plus Pi's built-ins, each resolved through
  the shipped block frame — into one full-page reference
  (`assets/tool-renderings.png`) with headless Chrome, and
  `bun run screenshot:tool-pngs` writes one image per tool under `assets/tools/`.
  Both are embedded in the extension READMEs and the catalog, and
  `bun run scripts/tool-renderings.ts render <name> --width <n>` prints one block
  as ANSI on any OS. A built-in is drawn mid-run, so the gallery shows a partial
  call beside the finished and failed ones.
- `bytefly`: every tool block leads with the tool's own call line as the headline
  — the tool name in the theme's tool-title colour — and its body sits two columns
  in directly beneath it, in place of Pi's filled background box. The frame wraps
  the tool's own renderer, so diffs, syntax highlighting, and previews are
  unchanged. A shell call's `$` / `>` prompt is shown as the tool name, and its
  command is repainted in the body colour so the name is the block's only accent
  (`bash bun run check`); `toolTitle` resolves to the accent.
- `bytefly`: renders the shared transcript notice — a `source · title` headline
  with severity-led rows at the transcript's margin — that any extension posts
  under the shared `my-pi-agent/notice` type.
- `job`, `watch`: a finished job or a matched watched line is now posted as that
  visible notice instead of a hidden context message. The model-facing text is
  unchanged, and each extension still prunes only its own stale notices.
- `bytefly`: each user message opens with a two-row `You` nameplate — the label
  over a full-width rule — above the message.
- Docs: terminal screenshots for the `todo`, `question`, `job`, and `rewind`
  screens plus a refreshed `chrome.png` hero, embedded in each extension
  README, the catalog, and the root and Chinese READMEs; `bun run screenshots`
  re-renders the screens and runs a real `pi -e .` for the hero, capturing the
  real window and its title bar, so no image needs a manual session.
- Tooling: `bun run screenshots render chrome --width <n>` prints one frame of
  the whole chrome — header, nameplate, tool block, notice, turn rule, and
  footer — at the live or requested width, so the chrome can be previewed on any
  OS and at any width without a Terminal capture.
- Tooling: `bun run screenshot:plan <plan.md>` renders one plan through the
  browser review page and captures a full-page PNG with headless Chrome, so a
  plan's Markdown layout can be checked without a browser session.
- `plan`: the browser review can approve the plan. A review opened by
  `exit_plan_mode` shows **Approve & run**, which saves the current comments,
  leaves plan mode, restores write access, and seeds `todo`, so the user no
  longer has to return to the terminal to press `a`.

### Changed

- `bytefly`: the transcript rail leads a result body and a notice row, painted by
  status — a running result takes the accent, a failure red, a finished one
  neutral, a notice its worst severity. A tool call stays plain-indented (a
  multi-line call keeps its two-space continuation).
- `bytefly`: `edit` and `write` carry their result on the call body, so that body
  now hangs from the rail too, and their status band is gone; the diff's own
  red/green line colours and the headline are what mark a file change. A call
  line that wraps — a path too long to sit beside the tool name — keeps its
  continuation lines unrailed and without the accent, so the rail begins with
  the result underneath instead of painting the path as diff content, and the
  name stays the block's only accent.
- `bytefly`: the tool name is a call line's only accent. A primary subject — a
  path, URL, query, or pattern — now reads in the body colour (`read
  src/app.ts`, `read_doc docs/a.pdf`, `web_fetch https://…`, `grep /pattern/`),
  as a shell call's command already did, so the name stands out instead of
  sharing the accent with its subject. The rewrite happens before the line wraps,
  so a long path or URL stays in one role, and only the first line is touched —
  `subagent`'s per-step agent names keep the accent and still match its result
  header. The one exception is a call that degenerates to a bare `edit <path>`
  headline with the path broken onto the body: those continuation lines are the
  call, so they are demoted too. `run_doctor`'s extension subject is promoted from the faintest role to
  the body colour (its `(refresh)` option stays faint), and the model-supplied
  extension name is now sanitized.
- `job`, `watch`: the call line draws through the shared `meta` role instead of
  naming Pi's `muted` token inline. Rendered output is unchanged.
- Tooling: the hero capture (`bun run screenshots chrome`) runs `pi` offline in a
  throwaway demo repo, so an outdated local `pi` can no longer add an "Update
  Available" box to the hero and the bar shows a short path and a branch instead
  of this checkout's worktree path; `assets/chrome.png` is refreshed.
- Tooling: the hero capture asks "how are you today?" and `assets/chrome.png` is
  refreshed, so the hero shows the two-row user nameplate instead of the removed
  `❯` marker.
- Tooling: `bun run screenshot:plan` now crops to the page's own content height,
  so a short plan no longer pads the PNG with the browser viewport.
- Tooling: a per-tool rendering image now leads with its one `name · label`
  caption line instead of repeating the name and label as a page heading above
  it.
- `bytefly`: every transcript block that is not prose shares one frame
  (`lib/tui/indent.ts`), so a notice, a tool block, and a subagent quote hang
  from one left edge, and a tool block is compact — its body follows the call
  headline with no separating blank line.
- `bytefly`: the footer's group divider stays `╎` (DOUBLE DASH), and the
  shared-glyph rule no longer forbids East-Asian *ambiguous* glyphs — only wide,
  fullwidth, and emoji, which are two columns in every profile.
- `subagent`: the quoted output is indented two columns inside the result, so it
  reads as a quote rather than as the result's own text.
- `bytefly`: the shipped themes point `mdHeading` at the accent, so Markdown
  headings — including the user-message nameplate — render in the accent color
  instead of yellow.
- `bytefly`: the user message no longer sits on a filled background. The shipped
  themes set `userMessageBg` to the terminal default, so it renders on the same
  background as the tool blocks, with only the two-row `You` nameplate above it.
- `plan`: the browser review's `Close` is now **Back to Pi**, and every outcome
  settles the page on a terminal chip — `Approved`, `Saved`, or `Closed` —
  instead of falling to a red `Offline` when the server closes the stream.
  `/plan review` stays comment-only and refuses approval.
- `plan`: the browser review's inline code is a soft `--surface` fill instead of a
  bordered chip, so a code-dense plan reads as prose rather than a patchwork of
  buttons.
- `file-browse`: the header's branch chip no longer carries its own dirty dot and
  warn tint. The `● N changes +A −D` chip already reports uncommitted changes, so
  the header row stated the same fact twice, with two amber dots a few pixels
  apart; the branch chip now shows the branch (or detached head) alone.
- `bytefly`: a tool with no renderer of its own now gets a readable fallback
  call line — the leading string argument bare, the rest as trailing options
  (`open_path src/app.ts`, `enter_worktree tool-gallery`) — instead of a dump of
  raw `key="value"` pairs.
- `web_search`: the call line states the requested limit (`(max 8)`), so it no
  longer reads as the result count beside the result's actual `via <provider> ·
  N results`; the direct answer is labelled `Answer:`.
- `read_doc`: the result summary groups its counts and names the next offset
  (`PDF · chars 40,001–120,000 of 250,000 · next at 120,000`) instead of mixing
  a raw bound with a `k`-suffixed one (`1–40k of 42k chars · more at 40k`).
- `memory`, `goal`, `todo`: the call line carries the summary and the body the
  new state, so a note, objective, or task is no longer printed twice in one
  block. `memory` confirms the write (`Added to project memory` plus the new
  counts) without repeating the note, `goal` shows the status header (`Goal ·
  active`) alone instead of restating the objective, and `todo` shows progress
  (`todo → 1/4`) with the items only on the result rows.
- `themes`: the rules, frames, and fences are visible again. `borderMuted` draws
  every divider and the chrome frame, and at `#484f58` and `#d0d7de` it reached
  only 2.3:1 and 1.5:1 on the canvas, so the rule grammar washed out, especially
  in the light theme; `borderMuted` and `border` now clear 3:1 in both
  appearances, `mdCodeBlockBorder` follows `muted` like Pi's own themes, and
  `scrollbarThumb` moved to `muted` so the fullscreen thumb separates from its
  track.

### Fixed

- `rewind`: the hunk checklist reserves the rows its focused preview really
  draws. It charged one row for two lines and no blank line, so on a short
  terminal the footer was pushed off by the block it should have made room for.

- Tooling: the tool gallery draws the decorations a terminal does. The page is
  assembled from ANSI in a process without a TTY, where chalk dropped bold,
  italic, underline, strike, and reverse video, so every tool name was unbolded
  and the `edit` diff's changed words were plain; the capture now emits them,
  and reverse video is rendered as the terminal swaps it — a filled cell —
  instead of an `invert()` filter. The `edit` fixture is a one-line replacement
  so the image shows that word-level highlighting at all.
- `bytefly`: the startup header now takes its left margin from Pi's `outputPad`
  instead of a fixed column, so `outputPad: 0` no longer leaves the nameplate one
  column right of the transcript, and its grouped help hangs one body indent
  inside that margin instead of at `screenHint`'s screen indent. Its rule stops
  at the transcript's right edge instead of the terminal edge. The hint helper
  gains an optional `indent` (default unchanged), which the header uses;
  `bun run screenshots render chrome` now draws the whole frame at Pi's default
  pad so the preview matches a real session.
- `subagent`: the call line survives a partially-streamed call. A streamed
  `tasks` or `chain` element can reach the renderer before its `agent` and
  `task`, and the renderer called `replace` on the missing task, so the call
  block dropped to Pi's generic call line until the arguments settled; a missing
  or wrong-typed field now reads as a placeholder, and a `tasks`/`chain` that is
  not an array reads as absent.
- `themes`: both files point `$schema` at Pi's published schema
  (`https://pi.dev/schemas/theme.schema.json`) instead of a raw GitHub path that
  answers 404, so editor validation and completion work again.
- `themes`: light-theme text clears 4.5:1 on every surface it is painted on. The
  tool title reached only 4.44:1 on the error panel and the accent 4.21:1 on a
  selected row, so the error and selection tints are one step lighter;
  `test/theme.test.ts` now fails when a role drops below its floor, when
  `$schema` is not Pi's, when a theme's name does not match its file, or when the
  light and dark files' role mappings drift apart.
- `bytefly`: the transcript notice and the turn separator now follow Pi's
  `outputPad` setting, like the tool blocks already did. Pi pads its own
  components and hands tool renderers (`context.outputPad`) and message
  renderers (`options.outputPad`) the value, but gives an entry renderer none
  and adds its component raw, so the notice and separator had sat at column 0
  while tool blocks were one column in. One shared `PadSource` carries the value
  to all three; no new config, and Pi's setting is the only knob.
- `bytefly`: the tool-call colour grammar is applied consistently. The generic
  fallback paints a subject with the accent and its options faint, like the
  built-ins, instead of the whole argument dump muted; and `run_doctor`'s call
  line names the tool in bold (`run_doctor`) instead of `doctor` unbolded.
- `subagent`, `question`: the call's content — a task or step, and a question's
  option lines — uses the body colour rather than the faintest, which is the same
  value as the borders and sits under WCAG AA on the dark theme.
- `document`: `read_doc`'s paging options use `faint` like the other call lines,
  instead of the result body's muted.
- `bytefly`: a framed `edit` block sat one column deeper than every other tool
  whenever the output-pad setting was on. Pi's `edit` is a natively self-shell
  renderer and pads its own box by `outputPad`, and the frame applied the pad
  again; the frame now hands the base renderer `outputPad: 0` and applies the
  pad once, so the headline and diff line up with the rest of the transcript.
- `bytefly`: a shell call whose command wraps past the width kept the accent (and
  the bold) on its wrapped fragments — only the first rendered line was
  repainted. The call string is recoloured before it wraps, so the whole command
  reads in the body colour and only the tool name keeps the accent.
- `subagent`: the result header's agent name uses the accent, matching the name
  on the call's step lines; the two agreed only because the shipped themes alias
  `toolTitle` to the accent.
- `todo`: the transcript result rows were indented two columns too far in —
  `todoRailLines` prefixed its own `BODY_INDENT` on top of the indent the
  tool-block frame already applies — so they now start at the standard body
  indent, matching `goal`, `memory`, and the built-ins.
- `job`, `watch`: the transcript result rows drop `listRow`'s reserved
  selection-marker column (the interactive `/jobs` and `/watch` screens keep
  it), so their status glyphs sit at the body indent instead of two columns
  deeper.
- `subagent`, `ask_user_question`: the call's continuation lines (a task/step
  list, or a per-question option list) no longer indent themselves, so they sit
  at the body indent instead of two columns deeper — the tool-block frame
  already supplies it.
- `plan`: the browser review's sidebar hint now names `a` on a review that can
  approve and points at `?` for the full shortcut list, instead of listing only
  `j`/`k`/`c`/`s` after approval moved onto the page.
- `question`: the `ask_user_question` call line no longer jumps a column while
  the call's arguments are still streaming. A partial parse can hand back a
  question before its `header`, or an option before its `label`, and the summary
  helpers passed that straight to `sanitizeLine`, which threw; Pi answers a
  throwing renderer with its own call line, a column to the left of the framed
  one. A non-string field now reads as absent.
- `bytefly`: a tool renderer that throws is now caught by the block frame and
  drawn as the frame's own fallback at the frame's pad, instead of the throw
  reaching Pi and the row dropping to Pi's generic call line. This keeps the
  frame's one-left-edge invariant for every tool, not just `ask_user_question`.
- `plan`: a list item's continuation lines now hang under the item's text in the
  browser review. A hard-wrapped or lazy-continued line was emitted as a bare
  paragraph at the block's left margin, so a multi-line step read as several
  disconnected lines.
- `rewind`: a run started by a custom message (a wake) no longer prints a stack
  trace into the transcript. `before_agent_start` fires for those runs with no
  user prompt, so `summarizePrompt` threw on `undefined`; a missing prompt now
  yields no summary, and rewind still resets its per-run state.
- `file-browse` / `plan`: the app shell now fills the viewport. `min-height:100vh`
  left the shell's height indefinite, so the sidebar, content pane, and code
  viewport all grew with their content and the whole document scrolled instead
  of the panes; the shell now has a definite `height:100vh` and the browser's
  default body margin is reset, while narrow screens return to normal page
  scroll.
- `file-browse`: a diff's pinned hunk header no longer stacks on the next one,
  and `n`/`p` step relative to the code viewport rather than the window top.
  Each hunk is now wrapped in its own section so a pinned header is bounded by
  its body, and the keyboard scrolls the code pane to the hunk instead of
  calling `scrollIntoView` on the pinned (already-at-top) header.
- `file-browse` / `plan`: rendered Markdown tables no longer inherit the prose
  `overflow-wrap:anywhere`. Since `anywhere` also shrinks a cell's min-content
  width, auto layout collapsed a code-span column to one character and split
  identifiers such as `feature-detail` mid-word across two code chips. Cells now
  wrap at `break-word`, headers and code spans stay on one line, and a table too
  wide for the column overflows into its scrolling wrapper instead of being
  squeezed.
- `subagent`: the call's step agent names now read in the body colour, so the
  `subagent` tool name is the call line's only accent, matching the rule every
  other call follows.
- `subagent`: a step whose `agent` or `task` has not finished streaming no
  longer throws, so the call body stays framed instead of falling back to Pi's
  generic call line.

## [0.9.0] - 2026-10-16

### Added

- `file-browse`: a read-only git diff view. A `● N changes` chip links to
  `/diff`, a change overview with `git diff --stat`, and `/diff/<rel>` renders
  one file's unified diff with `head` / `staged` / `worktree` scopes; untracked
  files show as all-add and an unborn `HEAD` falls back to the index. Configured
  by the `gitDiff`, `diffContext`, and `maxDiffLines` keys.
- `file-browse`: diff view polish — changed lines are syntax-highlighted with the
  file's language, dirty files and their directories carry a marker in the
  listing and the tree, and the header chip shows `+A −D` line totals.
- `plan`: the browser review header shows an always-visible status chip —
  connection state, comment count, and whether there are unsaved changes. It
  reads "Connecting…" until the stream first opens, so a slow initial connect
  never flashes "Offline".
- `file-browse`: a `?` keyboard sheet over a shortcut layer — `/` or
  `Ctrl/Cmd+K` quick open, `u` line wrapping, `r` rendered/raw Markdown, and
  `n`/`p` between a diff's hunks. A hairline reading-progress bar follows the
  page's main scroller, a file's diff head shows its own `+A −D` totals and hunk
  count, and a diff's hunk headers pin to the top of the code viewport while its
  body scrolls.
- `file-browse`: rendered Markdown autolinks a bare `http(s)://` or `www.` URL
  the way GitHub does, with trailing punctuation and an unclosed `)` left out of
  the link.

### Changed

- `bytefly`: the TUI chrome and the `/bytefly` screen are drawn from a new
  shared `lib/tui/` design system (semantic roles, rules, rows, columns, gauge),
  so every surface follows the active theme by role rather than by token name.
  The look is refreshed: the header bolds the agent name and anchors its rule
  with an accent lead under the mark, and the screen uses a label-first
  `bytefly ────` title, one row grammar, and `◼`/`◻` checkboxes in place of
  `[x]`/`[ ]`. The footer and the turn rule are unchanged on screen; their
  colors and the context gauge now come from the kit.
- `job`, `watch`: the `/jobs` and `/watch` screens are drawn from the same
  `lib/tui/` design system, so their title rule is now label-first
  (`Jobs ────` instead of `─── Jobs ───`) and their rows use the shared grammar.
  The id-anchored selection and the log/match pane they each re-implemented now
  live once, in `lib/tui/cursor.ts` (`IdCursor`) and `lib/tui/line-pane.ts`
  (`LinePane`), and their footer chips share
  `lib/tui/status-controller.ts`. Keys, wording, and layout are unchanged.
- `todo`, `memory`, `rewind`: the `/todos`, `/memory`, and `/rewind` screens are
  drawn from the `lib/tui/` design system too — a label-first title rule, the
  shared `listRow` rows and `emptyState`, and the shared dock frame. `/rewind`
  now uses that frame, so its blank lines and its row budget match the other
  list screens.
- `question`: the dialog is drawn from the `lib/tui/` design system — a
  label-first `Question ────` title rule over a muted closing rule, the shared
  `◼`/`◻` checkbox in place of `[x]`/`[ ]`, and the kit's new `flowCells` for
  the tab bar.
- `plan`: the review overlay is drawn from the `lib/tui/` design system — a
  label-first `Plan Review ────` title rule in place of the centered one, the
  shared `◼`/`◻` for the plan's `- [ ]` / `- [x]` task lines (in place of
  `[✓]`/`[ ]`), and the kit's `gaugeBar` for the scroll meter. The frame, the
  scroll keys, and the section jumps are unchanged.
- `wechat`: the `/wechat login` and `/wechat status` screens are drawn from the
  `lib/tui/` kit — a label-first title rule, the shared `keyValueRow` for the
  status label column, and role-based colors — closing the last interactive
  screens that still named theme tokens inline.
- `subagent`, `document`: the transcript renderers draw their colors through the
  `lib/tui/` roles, and the subagent's `Task` / `Output` section rules come from
  the kit's `centeredRule`. The rendered output is unchanged; `toolOutput` and
  `toolTitle` stay direct, since they are Pi's tool vocabulary rather than
  chrome.
- every extension's tool renderer and status chip now draws through a
  `lib/tui/` role (`paint`), completing the design-system sweep: no raw theme
  token is left outside the kit, with Pi's `toolOutput` / `toolTitle` (
  tool-block vocabulary, not chrome) the only exception. Rendered output is
  unchanged.
- `bytefly`: one `/bytefly` command replaces the `/bytefly`, `/extensions`, and
  `/doctor` aliases. `/bytefly [extension] [refresh]` opens the screen and
  `/bytefly doctor [extension] [refresh]` prints the doctor report
  (`run_doctor`'s text; the dock screen in `tui`). The header hint and the
  proactive warning now point at `/bytefly doctor`.
- `plan`: browser review reuses a plan's last loopback port across turns, so the
  page origin (and the browser's saved `pi-web-theme` choice) stays stable.
- `plan`: the browser review is a reading-first surface. The page title comes
  from the plan's H1, the document keeps one centred measure with a comment rail
  in its left margin, the side panel reports step progress and per-section
  comment counts, and GFM tables and `---` rules render. `j`/`k` move between
  blocks, `c` comments, `s` saves, and `?` opens a shortcut sheet.
- `plan`: the browser review document is GitHub's Markdown content column (a
  centred measure of at most 1012px) with the comment rail inside it, and a bare
  `http(s)://` or `www.` URL in a plan is autolinked the way GitHub renders it.
- `file-browse`: the rendered Markdown body follows GitHub's Markdown content
  column — one centred measure of at most 1012px carrying headings, prose,
  tables, code, and images, with wide tables scrolling inside it.
- `file-browse`: the root listing is named after the served folder instead of
  `/`, and the file head drops the always-`application/octet-stream` response
  type so the footer carries the relative path instead.

### Fixed

- `question`: the dialog is now height-aware. The option list windows with an
  `option A–B of N` row when the terminal is shorter than the question, so the
  hint and the closing rule can no longer be pushed off-screen by a long list.
- `memory`: the `/memory` hint advertised `g`/`G` but nothing bound them; they
  now jump to the first and last note.
- `plan`: the browser review save/cancel response is delivered before the
  session closes, so a successful save no longer shows "Failed to fetch".
- `plan`: browser feedback stripping is fence-aware, so a `> [!REVIEW]` line
  inside a fenced code block is content, not stored feedback.
- `plan`: a review-page link to a protocol-relative URL (`//host`) is no longer
  followed as an external link.
- `plan`: a 409 save conflict now offers a **Reload** action instead of a
  generic error, and a remembered text selection is cleared on re-render.
- `plan`: the loopback review server rejects a missing or non-string `Host`
  header (fail closed) and returns no content type for the favicon.
- `plan`: the review server removes its abort listener when a session ends.

## [0.8.1] - 2026-10-15

### Changed

- `file-browse`: rendered Markdown demotes document headings one level so the
  page keeps a single `h1`, gives each heading a stable anchor id so in-document
  `#anchor` links resolve, and adds an **On this page** outline for a document
  with four or more headings. The `copy` action reads `copy contents`, and
  task-list items are real disabled checkboxes instead of hidden glyphs.

### Fixed

- Package: the gallery renders the hero screenshot — `README.md` uses Markdown
  image syntax, which the gallery rewrites to the npm CDN, instead of a raw
  `<img>` tag it strips — and `pi.image` is an absolute
  `raw.githubusercontent.com` URL, which the package-preview service requires.
- Docs: the release steps publish with `--registry https://registry.npmjs.org/`,
  so a machine whose default registry is a read-only mirror does not fail with
  `E401`.

## [0.8.0] - 2026-10-15

### Added

- Docs: a Simplified Chinese `README.zh-CN.md`, linked from the root `README.md`.
- `file-browse`: rendered Markdown resolves reference-style links — full
  `[text][id]`, collapsed `[text][]`, and shortcut `[text]`, using `[id]: url`
  definitions, which are no longer shown as paragraphs — and decodes numeric and
  common named character references (`&amp;`, `&#39;`, `&copy;`) as literal text.

### Changed

- `plan`: `set_plan_step` is now `set_plan_steps`. It takes an `updates` array
  instead of a single `step`/`status` pair, so several steps can be ticked off
  or reopened in one all-or-nothing write: nothing changes if any step is out
  of range. Reopening a step now also drops its `[DONE:n]` marker, so the file
  agrees with the checkbox.
- `bytefly`: `/bytefly [extension] [refresh]` opens one docked screen that
  merges the `/extensions` picker and the `/doctor` report into one row per
  extension — enable checkbox, worst-severity glyph, and summary, with the
  focused extension's findings underneath — and `/extensions` and `/doctor`
  are registered against the same handler as aliases.
- `bytefly`: the footer's `price` config is read once per install (session start
  or a session-tree change) instead of every time the footer is toggled back
  on, so an edit is picked up by a new session or tree change rather than a
  toggle.
- `bytefly`: the header docs describe the current nameplate — a two-tone
  half-block mark beside the agent and chrome identities and a grouped help
  block — instead of the older "recolors Pi's brand mark" header, in
  `extensions/bytefly/README.md` and `docs/extensions.md`.
- `bytefly`: the startup header's help block tracks Pi's current expanded
  startup help — `ctrl+d to exit (empty)`, `!!` bash without context, `ctrl+p`
  model cycling, `shift+tab` thinking cycling, `alt+enter` follow-up, and
  `ctrl+v` paste — instead of the older wording that omitted them.
- Docs: the root and Chinese READMEs keep one hero screenshot and move the
  plan-review and file-browse screenshots into their extension READMEs.
- Docs: the "pin a release" install example now pins `v0.8.0`.

### Removed

- **Breaking:** `bytefly`: the `/bytefly header`, `/bytefly footer`, and `/bytefly status`
  subcommands and the master chrome toggle. The header, footer, and turn rule
  are always installed in interactive (`tui`) sessions now; disable the bytefly
  extension through `pi config` to remove its chrome.

### Fixed

- `bytefly`: on terminals without half blocks the header's two-tone `Pi`
  wordmark no longer doubles the name (it read `Pi   Pi v1.2.0`); the wordmark
  is the app name, so only the version follows it.
- `file-browse`: rendered Markdown tables, task-list checkboxes, and images
  are styled again. The web brand migration dropped the `md-*` rules, so tables
  had no borders or padding, alignment was ignored, and task items kept their
  bullet. Columns size to their content rather than filling the card.
- `file-browse`: rendered Markdown tables follow GFM more closely. A delimiter
  row whose cell count differs from the header's is no longer a table, so a
  stray `---` row cannot turn prose into one; header cells carry `scope="col"`;
  a wide table scrolls horizontally instead of wrapping; and a list item whose
  text starts with a pipe (`- | a | b |`) stays a list.

## [0.7.0] - 2026-10-15

### Added

- Docs: an open-source documentation structure. A grouped, end-user-first
  `README.md`, a `CONTRIBUTING.md` and `SECURITY.md`, guides under `docs/`
  (`getting-started`, `extensions`, `configuration`, `architecture`,
  `development`, `security`), and GitHub issue and pull-request templates.
- `plan`: browser review. Press `w` on the `exit_plan_mode` review screen, or
  run `/plan review [path]`, to open a plan in a loopback browser, select text
  to leave inline comments, and save them into the plan file as `> [!REVIEW]`
  lines; the comments come back to the model as a refinement request. The
  server is tokenized, bound to `127.0.0.1`, and closed on save, cancel, tab
  close, or session shutdown.
- `wechat`: inbound slash commands. An admitted peer can type `/new` in the
  chat to start a fresh session; the bridge intercepts it before it becomes a
  turn, replies, and reconnects on the new session. The registry supports
  snippets (a predefined body expanded into the turn) and actions (run locally,
  with no turn), with `/new` as the only entry today.
- `bytefly`: `bytefly.json` is the shared config document for the whole
  package. Every extension owns a top-level section (`document`, `job`,
  `web-access`, …; bytefly owns `price`, `notify`, and `doctor`), and
  `assets/bytefly.schema.json` describes the document for editors.
- `bytefly`: an opt-in notify capability that raises an OS notification when a
  full run settles, when a background `job` finishes (published on the shared
  `my-pi-agent/job-finished` event-bus channel), or when the agent asks for
  input mid-run. Settings live in the `notify` section of `bytefly.json`, and
  delivery picks an OSC 777/99 sequence or a platform notifier (`osascript`,
  `notify-send`, a Windows toast).
- `watch`: tail a file or a command's merged output and match each new line
  against a regular expression (with an optional exclude list, case-insensitive
  by default). Matching lines are sanitized, alerted, and reported to the model
  at the next turn, or wake a turn immediately with `wake: true`. The `watch`
  tool has `add`, `list`, `status`, `matches`, `logs`, `stop`, and `clear`; a
  `⊚ N`/`! N` chip pair shows running watchers and unreported matches, and
  `/watch` opens a dock screen to read matches, stop, and clear. Watchers are
  session-only. Configuration lives in the `watch` section of `bytefly.json`.
- `memory`: an interactive `/memory` picker in the TUI. A bare `/memory` opens a
  dock screen listing both stores, with `j`/`k` (and the wheel) to move, `s`/Tab
  to filter by scope, `Enter`/`e` to edit a note inline, `a` to add one, `d` to
  forget one behind a `y/N` confirm, and `r` to reload. Other modes and
  `/memory list` keep the plain listing.
- `wechat`: `/wechat help`, plus `n` (new session) and `o` (log out) on the
  `/wechat` control screen, so every operator action is one key. A WeChat peer
  can type `/help` to list the chat commands.
- Docs: `README.md` screenshots for the package chrome, the browser plan
  review, and the loopback file browser; the `pi.image` manifest field now
  points at `assets/bytefly-chrome.png`.

### Changed

- Docs: the extension catalog and the contributor contracts move out of the
  root `README.md` into `docs/extensions.md`, `CONTRIBUTING.md`, and the
  `docs/` guides; the tool-naming invariant now names `docs/extensions.md`.
- `plan`: the browser review page is rebuilt on the shared web theme — a sticky
  header with the plan title, comment count, and theme toggle, a section
  outline, a right-hand comment rail aligned to each block, and
  syntax-highlighted code.
  The theme tokens, the pre-paint bootstrap, and the syntax highlighter move to
  `lib/` (`web-theme.ts`, `highlight.ts`, `escape.ts`) and are shared with
  `file-browse`; the light/dark choice now lives under one `pi-web-theme` key.
- The local browser surfaces adopt the Bytefly web brand system (`lib/web/`):
  the palette is derived from the `bytefly-dark`/`bytefly-light` terminal
  themes, and a shared `bf-*` component, app-shell, and markup layer replaces
  the page-local CSS. The file manager, file viewer, and plan review are
  rebuilt on it, and `lib/web-theme.ts` is replaced by `lib/web/`.
- `wechat`: the bridge now starts automatically on `session_start` while an
  account is stored (and after `login`), so it reconnects itself across a
  session replacement. The `/wechat status` screen no longer offers start/stop.
- Config: every per-extension config file (`document.json`, `file-browse.json`,
  `goal.json`, `jobs.json`, `memory.json`, `rewind.json`, `todo.json`,
  `web-access.json`, `wechat.json`, `worktree.json`) moved into a top-level
  section of the shared `bytefly.json`, and bytefly's price keys moved under
  `price`. Breaking: the old files and `doctor.json` are no longer read. Run
  `bun run config:migrate` once per machine and repository to move them.
- Distribution: releases are published to npm as well as tagged in git. The
  package declares `publishConfig.access: public` and a `files` allowlist
  (extensions, lib, themes, assets; tests excluded), and the docs document both
  sources.
- `wechat`: `/wechat` and `/wechat status` open one control screen, and the
  subcommands (`login`, `new`, `status`, `logout`, `help`) are shortcuts for the
  same actions. An unknown subcommand reports the valid verbs instead of
  silently opening the status screen.
- `plan`: browser review comments render inline under the block they anchor to
  instead of in a right-hand rail; the plan fills the review column, the
  two-column grid and `bf-review--no-rail` collapse are gone, and the section
  outline fills the sidebar height.
- `plan`: the terminal review screen no longer shows an `n/m steps done` row
  under the header, and the browser review header no longer shows a comment
  counter.
- `file-browse`: the Markdown file view fills the file card instead of capping
  at an 80ch reading measure.

### Removed

- **Breaking:** `wechat`: `/wechat start` and `/wechat stop`. The stored account now controls
  the bridge lifecycle; `/wechat logout` is the only way to stop polling.

### Fixed

- `plan`: the browser review outline highlights the active section again (the
  observer still selected the pre-rebrand block class), the comment composer and
  editor textareas use the shared theme, the save/cancel message sits inline in
  the header instead of a reserved full-width band, a heading-less plan no longer
  collapses the review into the outline column, and the outline is sticky again
  on wide screens.
- `rewind`: a snapshot taken with `includeUntracked` disabled captures tracked
  files again. The temporary index is seeded from HEAD before `git add -u`, so
  the snapshot is no longer the empty tree (a code rewind had been a silent
  no-op).
- `rewind`: parallel tool calls in one prompt take a single snapshot. The run's
  root and policy are resolved before the first tool call, so the one-snapshot
  guard is synchronous.
- `wechat`: the removed `/wechat start` guidance no longer appears in the source
  comments, the login-failure notice, or the `send_wechat` tool description and
  error.
- `plan`: the browser review no longer stretches every block to fill the window,
  and the outline band sizes to its content.
- `plan`: selecting text in the browser review no longer opens the comment
  composer, so text can be copied; the selection is quoted when you click
  **+ Comment**.
- `file-browse`: the narrow-viewport sidebar is a working disclosure again. The
  shared shell's media rule lost the cascade to the base `display:none`, so the
  file tree, the path filter, and quick open were unreachable below the
  breakpoint; the sidebar now collapses at 860px instead of 720px.
- `file-browse`: the breadcrumb no longer repeats the page heading or card
  title, and the header's theme toggle stays right-aligned when the toolbar
  wraps.
- `plan`: the review outline collapses to its `Sections` disclosure at the same
  860px breakpoint as the shared shell (and its panel label no longer doubles
  the summary on narrow screens).

## [0.6.1] - 2026-10-14

### Fixed

- `memory`: `/memory list` is handled as an explicit subcommand instead of
  falling through to the bare-command default, and an unknown `/memory`
  subcommand now reports a warning instead of silently listing the store.

## [0.6.0] - 2026-10-14

### Added

- `plan`: the plan document is now shaped and trackable. `write_plan` documents
  a canonical outline (a `# <Title>`, then `## Goal`, `## Context`,
  `## Approach`, `## Steps`, `## Risks`, `## Verification`) and guides the model
  to follow it, with steps written as `- [ ]` checkboxes so the review gauge and
  the seeded todo list are meaningful. Guidance only: any markdown is accepted
  and rendered as written. The review screen splits the body at its headings,
  names the current section, and jumps between sections with `n`/`p`; a new
  `set_plan_step` tool marks a step `pending` or `completed` in the approved
  plan file in place, so the artifact stays current as the work is done.

- `bytefly`: the startup header is bytefly's again, restoring the surface the
  `chrome` extension dropped. It reproduces Pi's built-in identity — the brand
  mark and the version — and recolors the mark from the active theme's tokens
  (`accent` / `warning`) instead of the fixed brand palette, so it follows the
  `bytefly-dark` and `bytefly-light` themes. It is installed only in
  interactive (`tui`) sessions and restored on shutdown; the content is
  unchanged and the look is tuned in `header/config.ts`.

- `bytefly`: the two-line, width-adaptive footer formerly shipped as
  `status-bar` and then `chrome`, replacing Pi's built-in footer. The footer
  keeps pwd + session name + git branch/worktree +
  browse chip on line 1 and the context gauge + usage + mode/alert + model +
  thinking level on line 2; `/bytefly [status]` toggles it. The display name,
  command, extension directory, and config file are all `bytefly` now.
- `bytefly`: absorbs the `/extensions` picker, formerly the
  `extension-picker` extension. `/extensions` lists every resolved Pi
  extension across all configured packages and enables or disables one (Global
  or Project settings) by writing `settings.json`; changes apply on reload. The
  footer, turn rule, and picker now share one disable switch
  (`PI_DISABLED_EXTENSIONS=bytefly`), and `bytefly` is omitted from its own
  list.
- `bytefly`: absorbs the `doctor` extension.
  `/doctor [extension] [refresh]` and the read-only `run_doctor` tool report
  whether each extension has what it needs at runtime — missing binaries,
  optional packages, login/state files, and config files that fail to parse —
  with one warning at session start when an enabled extension cannot work. The
  list screen is TUI-only; every other mode prints the same report, and the
  doctor config file stays `doctor.json`. Breaking: there is no separate
  `doctor` row in the report, and `PI_DISABLED_EXTENSIONS=doctor` no longer has
  an effect — disable the whole extension with `bytefly`.

- `goal`: a bare `/goal` with no goal set shows the command usage instead of
  only `No goal set.`, and `/goal help` (or `-h` / `--help`) shows it at any
  time, so a first-time user can discover how to set and manage a goal without
  the README.
- `file-browse`: code files render with first-party syntax highlighting in the
  text view, and fenced code blocks in the rendered Markdown view are
  highlighted too (keywords, strings, numbers, comments, and markup) for
  JavaScript/TypeScript, JSON, CSS (incl. SCSS/Sass/Less), HTML/XML and
  template components, shell, Python, Java, YAML, and SQL. The tokenizer is
  escape-first and dependency-free, so it works without JavaScript and unmapped
  file types or fence languages stay plain.
- `file-browse`: a header theme toggle switches between the dark and light
  palettes and remembers the choice per browser (`localStorage`); until it is
  used the palette follows the system `prefers-color-scheme`, and a pre-paint
  `/theme.js` script applies the saved choice to avoid a flash.
- `memory`: stored notes are re-read when their file changes on disk (an
  mtime/size check before every read) and `/memory reload` forces a refresh, so
  a hand edit or another session lands without a restart.
- `memory`: the tool gains an `update` action that replaces an exact note in
  place, in one mutation, instead of the forget-then-add gap; `to` carries the
  replacement, a non-matching `text` is rejected without writing, and an
  update to the same text is a no-op.
- `memory`: `add` now skips a note that is already stored, comparing under a
  conservative key (case, whitespace runs, and trailing sentence punctuation)
  and returning the stored text as `existing`, so re-stating a fact in new words
  no longer grows the store.
- `goal`: `/goal raw <prompt>` records the typed words verbatim and starts the
  run, skipping the comprehension step, for when the user already knows exactly
  what they want.
- `wechat`: in the TUI, `/wechat status` opens a control screen instead of
  printing one line — account, connection state, owner, activity counters, and a
  pending remote prompt, with `l` to log in/reconnect, `s` to start or stop, and
  `r` to refresh. Other modes keep the one-line summary.

### Changed

- `bytefly`: the startup header is a nameplate instead of a recolor of Pi's.
  It draws a two-tone half-block mark from the `accent` / `warning` tokens beside
  the agent identity (`Pi vX.Y.Z`) and the chrome identity
  (`enhanced by bytefly vX.Y.Z`, read from the package manifest), then a `─` rule
  and a grouped help block whose keys resolve live from Pi's keybindings (so a
  rebound key shows the user's chord). It is a fixed height, sheds the chrome
  version, the chrome line, then the agent name as the terminal narrows, drops
  whole help keys rather than clipping one, and falls back to a two-tone `Pi`
  wordmark on terminals that cannot render half blocks.

- `bytefly`: `/bytefly` now toggles the whole bytefly chrome — the header and
  the footer together — instead of only the footer. `/bytefly header` and
  `/bytefly footer` toggle one surface, `/bytefly status` reports both, and the
  subcommands still complete with Tab.

- `file-browser` is renamed `file-browse` everywhere: the extension directory
  and `pi.extensions` path, the package description and keywords, the
  `PI_DISABLED_EXTENSIONS` name, and the config file (`file-browser.json` is now
  `file-browse.json`). Its command changes from `/serve` to `/browse`, so the
  `◉ <port>` status chip now publishes under the `browse` status key. Point a
  saved `file-browser.json` and any `PI_DISABLED_EXTENSIONS=file-browser` at the
  new names.

- `plan`: `write_plan`'s description and `content` parameter document the
  outline; `exit_plan_mode` numbers the steps it seeds into `todo` and tells the
  model to tick each one off with `set_plan_step` (which is itself refused while
  plan mode is on, so the read-only guarantee is unchanged).

- `document`: `read_doc` extracts every format in process instead of shelling
  out to the `pdfcraft-cli` / `wordcraft-cli` / `gridcraft-cli` executables. PDF
  uses `unpdf`, DOCX `mammoth`, legacy DOC `word-extractor`, ODT `fflate` plus
  `fast-xml-parser`, RTF `rtf-parser`, and XLSX `exceljs`. The libraries ship as
  dependencies and load lazily on first read, so `read_doc` needs no per-format
  install step, `doctor` no longer probes for the three binaries, and every
  format keeps the same paged output.
- `file-open`: the `file-explorer` extension is renamed to `file-open` — the
  directory, package manifest entry, `PI_DISABLED_EXTENSIONS` name, and docs.
  The `/open` command, its `open_path` tool, and its schema are unchanged.
- `question`: the `ask-user-question` extension is renamed to `question` — the
  directory, package manifest entry, `PI_DISABLED_EXTENSIONS` name, and docs.
  The `ask_user_question` tool and its schema are unchanged.
- `goal`: `/goal <prompt>` now establishes a shared understanding of the goal
  instead of rewriting the prompt. The model restates the goal as it understands
  it and, when it cannot yet, the command asks its questions directly through
  host dialogs (`select` / `input`); a second model call folds the answers into
  the final restatement, which the user confirms or corrects in the editor. The
  `ask_user_question` delegation is gone, so the handoff can no longer be lost.
- `lib/ui.ts`: every shared `GLYPHS` entry is now narrow or neutral
  `East_Asian_Width` — the snapshot marker is `⬥` (was the ambiguous `◆`) — and
  a new test asserts the width class, since `visibleWidth` cannot. Status glyphs
  in `job`, `subagent`, `todo`, `goal`, and `plan` now route through `GLYPHS`
  instead of retyping `○`/`◐`/`◎`/`✓`/`✗`, so a CJK-width terminal no longer
  renders them two columns wide.
- `ask_user_question`: the answer hints render through the shared `screenHint`,
  so a narrow terminal drops whole keys instead of wrapping or clipping one.
- `bytefly`: the extension is reorganized into feature folders. `footer/` holds
  the status bar, its price calculation, and the `/bytefly` toggle; `separator/`,
  `picker/`, and `doctor/` are otherwise unchanged. No configuration, command, or
  rendering behaviour changes.
- `themes`: `nocturne-dark` and `nocturne-light` are renamed `bytefly-dark` and
  `bytefly-light` (file names, the `name` field, and the README selectors). An
  existing `theme` setting or `--use-theme` value must be pointed at the new
  name; `"bytefly-light/bytefly-dark"` keeps the automatic light/dark switching.
- `subagent`: a `chain` is capped at 8 steps, matching the parallel task cap; an
  over-long chain is rejected before any process starts.
- `goal`: `/goal` argument completion now offers `achieved` and `-h`/`--help`,
  which the parser already accepted.
- `wechat`: `/wechat login` now starts the bridge on a confirmed scan instead
  of leaving the user to discover and run a second `/wechat start`. That command
  remains for reconnecting after `/wechat stop` or when the automatic connect
  fails (for example, another session holds the poller lock).
- `wechat`: a session that expires while the bridge is running keeps an
  error-colored `✆ wechat expired` status chip instead of the chip vanishing,
  and `/wechat start` / `/wechat status` route the user to the one-step
  `/wechat login` recovery. An explicit stop or logout clears it.
- `wechat`: remote-prompt hints are bilingual (Chinese and English), and an
  unrecognized reply now re-sends the prompt with a short “didn’t recognize
  that” notice instead of repeating it silently.
- `web-access`: `web_fetch` takes a single required `url` again. The `urls[]`
  batch, `formatBatch`, and the `{ pages: [...] }` output wrapper are gone, so
  one call renders one page without a `### <url>` heading; `web_search` now
  labels its answer, shows one URL per result, and keeps a snippet hidden until
  the result is expanded.

### Removed

- **Breaking:** Removed the `scripts/` development checks. `transpile`, `smoke`, and
  `prompt-budget` no longer exist, and `bun run check` now runs `format:check`,
  `typecheck`, and `test`. The real-runtime package load, the per-extension
  lifecycle smoke run, and the tool-prompt size budget are gone;
  `test/prompt-budget.test.ts` still covers the injected-context ceilings.
- **Breaking:** `bytefly`: the `chrome.json` migration and read fallback are gone; the footer
  reads only `bytefly.json`. Rename an existing `chrome.json` to `bytefly.json`
  to keep a saved price configuration.
- **Breaking:** `turn-separator`: absorbed into `bytefly`, which now draws the labeled turn
  rule itself. The rule renders the `bytefly-separator` entry type, so
  separators recorded as `turn-separator` no longer render, and
  `PI_DISABLED_EXTENSIONS=turn-separator` no longer suppresses the rule; use
  `bytefly` instead.
- **Breaking:** `extension-picker`: absorbed into `bytefly`, which now owns the
  `/extensions` command and the picker's discovery, toggle, and dock screen.
  The retired `PI_DISABLED_EXTENSIONS=extension-picker` name no longer has an
  effect; use `bytefly`, `/bytefly`, or `pi config`.

### Fixed

- `subagent`: a delegated run now starts in the active worktree root rather than
  the parent's recorded cwd, so a subagent no longer reads or writes the main
  checkout when the child does not load the worktree extension.
- `subagent`: a child terminated by a signal (an OOM kill, a crash) is reported
  as a failure naming the signal instead of a clean exit 0 with no output.
- `job`: a `detached` POSIX job now writes its own output straight to its log
  file and is unrefed, so it keeps logging and survives the session ending
  instead of losing output (and risking SIGPIPE) when the parent's pipe closes.
- `job`: the durable registry is keyed by the session cwd rather than the active
  worktree root, so entering or leaving a worktree mid-session no longer moves
  the registry out from under the jobs already recorded there.
- `job`: a `wake` completion is marked reported only after the wake send
  succeeds, so a failed send no longer drops it from the next turn.
- `job`: a reattached `wake` job that finishes is now settled by the repaint
  poll with its one wake turn, instead of only being reported at the next turn.
- `worktree`: the `PI_WORKTREE_*` environment is re-exported when a session
  restores a worktree and cleared on session shutdown, so peer extensions and
  child processes no longer follow a stale or non-isolated root after `/new`,
  `/resume`, or `/continue`.
- `worktree`: the shell guard refuses an exported `GIT_DIR`/`GIT_WORK_TREE` that
  leaves the worktree and treats `sh -c`/`bash -c` as unparsable when
  `blockUnparsableCommands` is enabled.
- `plan`: exiting plan mode after navigating the session tree now restores the
  tools of the branch it was left on rather than the previous branch's, so
  `write`/`edit` are not lost and a tool the target branch never had is not
  re-activated.
- `todo`: the lag reminder now appends to the boundary's proposed entries
  instead of replacing them, so it no longer discards another extension's pending
  `agent_before_settle` entries (and is no longer discarded by one that runs
  after it).
- `todo`: the result renderer no longer throws when a call is rejected before
  `execute` — host argument validation and blocked calls carry `details: {}` —
  and falls back to the error message.
- `todo`: a failed or blocked tool call no longer counts as work for the lag
  reminder, so a run that changed nothing is not forced into an extra request.
- `plan`: an approved plan whose steps the `todo` tool rejects now reports that
  tool's reason in the approval message instead of claiming it is unavailable.
- `goal`, `todo`, `memory`, `wechat`, `question`, `subagent`, `bytefly/doctor`,
  `plan`: a tool call Pi rejects before `execute` — argument validation or a
  permission block, which arrives as `details: {}` — now renders the host's
  message instead of a misleading clear, a blank result, or a renderer throw.
- `goal`: `/goal edit <text>` and `/goal set <text>` record the text without
  starting a run; previously `edit <text>` fell through to the free-form prompt
  path and started the work on the literal string.
- `goal`: replacing an active goal with `/goal <prompt>` or `/goal raw <prompt>`
  now asks for confirmation first.
- `goal`: a failed or unusable comprehension call tells the user it is keeping
  their wording, instead of silently prefilling the editor.
- `goal`: `/goal done` on an already achieved goal is a no-op with an info
  notice instead of re-persisting the entry.
- `goal`: a restatement containing braces is kept as plain text instead of being
  mistaken for a failed JSON reply, and a `}` inside a JSON string no longer ends
  the object early.
- `goal`: a free-form answer is sanitized to one line before it is folded into
  the goal.
- `ask_user_question`: question text, tab headers, option labels and
descriptions, and the selection summary are sanitized to one safe line before
rendering, so model-authored control characters cannot reach the terminal.
- `job`: a model-supplied id in an error line and an unknown action in the call
  line are sanitized before rendering.
- `subagent`: agent and tool names are sanitized before rendering, the collapsed
  result leads with the block separator blank line, and `Step` is capitalized
  consistently with the expanded view.
- `doctor`: a disabled extension shows a neutral `∅` instead of a green check,
  and a degraded row's summary is colored `warning` to match its glyph.
- `bytefly`: the picker's dirty line reads `Saved · reload to apply`, since
  each toggle is already persisted and only a reload is pending.
- `bytefly`: `/bytefly status` reports `on`/`off` instead of `footer`/`disabled`.
- `rewind`: the list no longer over-reserves a row, unselected rows use `muted`
  so the code-snapshot marker reads, and the hint names the navigation keys.
- `plan`: the approve hint says approval also runs the plan.
- `bytefly`: a compacted status keeps its own colour instead of losing it exactly
  when the bar tightens; an alert (a failed job) sorts ahead of the modes, and
  the status slot is droppable, so a narrow bar drops it rather than truncating
  the model.
- `bytefly`: the session name is bracketed and `muted` (was `dim`), the branch
  uses a neutral token (was the unrelated `customMessageLabel`), and a missing
  model reads `no model` in `muted` (was an accent-coloured `no-model`).
- `job`: `d` on a finished job and `x` with nothing finished now say so instead
  of a silent no-op; the log pane subheader shows whether the view is
  `following` the tail or `paused`; the list and log hints name their working
  aliases.
- `doctor`: a re-probe shows `refreshing…` and a second `r` is ignored while one
  is in flight, so probes cannot stack.
- `plan`: the scroll gauge stays visible while the inline refine editor is open,
  since the body above it is still clipped.
- `ask_user_question`: `Space` on the `Other` row opens the editor instead of a
  silent no-op.
- `goal`, `todo`, `memory`, `wechat`: a tool error line sanitizes its message
  before rendering, matching `job` and `subagent`, so a probe- or
  model-authored control character cannot reach the terminal through an error.
- `file-browse`: a directory page has an `<h1>` (the table is labelled by it),
  listing and tree rows show a focus ring and not only hover, the sort buttons
  are made non-interactive under `noscript`, the copy buttons announce
  `Copied to clipboard` / `Copy failed` through a live region, and the
  quick-open input has its own label. The README now describes the served
  palette accurately instead of claiming the `nocturne` themes.
- `web-access`: `web_fetch` drops credentials when a redirect leaves the
  original origin, matching the Fetch spec, so an `Authorization`, `Cookie`, or
  `Proxy-Authorization` header is no longer forwarded to another host.

## [0.5.1] - 2026-10-13

### Added

- `file-browse`: `.md`/`.markdown` files render as formatted Markdown
  (headings, lists, tables, code, links, images) with a server-rendered
  Rendered/Raw switch (`/view/<rel>?raw=1`). The renderer is first-party and
  escape-first, so raw HTML and unsafe URL schemes (`javascript:`, `data:`) are
  neutralized and external images are shown as links instead of loaded.
- `file-browse`: directory listings sort by Name/Size/Modified (directories
  first) and the choice is remembered per browser.
- `file-browse`: file pages copy the root-relative path or the file contents,
  and text/raw views toggle line wrapping.
- `file-browse`: a quick-open palette (`/` or `Ctrl/Cmd+K`, or the sidebar
  button) fuzzy-searches a capped index of the served tree and opens the chosen
  file. The index skips `.git`, `node_modules`, and symlinks, is bounded by
  `maxIndexEntries`, and is cached per server; results highlight the matched
  characters and the palette is keyboard- and screen-reader-accessible.

### Changed

- `job`: `start` results badge `detached` and `wake`, so the job's lifetime and
  wake behaviour are visible without reading the arguments.
- `plan`: the review screen renders the plan with Pi's Markdown theme (headings,
  lists, code, links, quotes) and colors task checkboxes (`[✓]` done, `[ ]`
  pending). A step-progress gauge row shows `n/m steps done`, the scroll row is
  a gauge with the position and line range, and the footer colors the
  approve/refine actions.

### Fixed

- `job`: the transcript no longer renders the model-facing `logs` header as
  output; the rail shows the sanitized tail, and a job with no output yet shows
  `No output yet.`
- `job`: a `kill` result confirms the signal sent (`· SIGTERM sent`) instead of
  redisplaying the job's pre-kill running row.

## [0.5.0] - 2026-10-13

### Added

- `goal`: `/goal <prompt>` classifies the prompt with one clarifier call on the
  session model. A clear goal is confirmed or edited, then recorded and run. An
  unclear goal is delegated to the agent, which asks up to three clarifying
  questions with `ask_user_question` before recording the clarified goal itself.
  Classification is best-effort (a failure falls back to the typed text), needs a
  dialog UI and a model, and a dismissed dialog cancels the command. The `goal`
  tool remains the silent setter.

### Changed

- `goal`: `/goal <prompt>` now sets the goal *and* starts the agent on it,
  instead of only recording the objective.

### Removed

- **Breaking:** `prompt`: removed the extension. Ordinary user prompts are no longer refined,
  and the structured question/answer flow and `prompt.json` are gone; prompt
  refinement now happens only for `/goal <prompt>`.

## [0.4.0] - 2026-10-12

### Added

- `prompt`: refine a submitted prompt before the agent acts on it. One clarifier
  call on the session model decides whether the request is clear; when it is
  not, structured dialogs collect the goal and answers and the agent receives
  the original wording plus both. Configured by `prompt.json`;
  `/prompt refine [on|off|status]` toggles it for the session, and any failure
  or cancellation submits the original prompt unchanged.
- `status-bar`: the cost segment can be calculated from your own rates.
  `status-bar.json` maps `provider/model` (with wildcards) to per-million-token
  prices in the currency you choose, with an optional peak/off-peak schedule
  evaluated against each entry's own timestamp. DeepSeek's published yuan rates
  and peak tariff ship as the default table, so a DeepSeek session is priced
  correctly with no file at all, while a model with no matching rate keeps Pi's
  recorded cost. Internally the extension is now a `collect → price → render`
  pipeline.
- `doctor`: reports whether each extension has what it needs at runtime — external
  binaries on `PATH`, optional npm packages,
  login/state files, and config files that fail to parse. Each extension declares
  its prerequisites in `lib/requirements.ts`, so the same table feeds the
  `/doctor` command, the read-only `run_doctor` tool, and one warning at session
  start when an enabled extension cannot work. Malformed config is now named
  instead of silently ignored, and the install hints `document` and `web-access`
  raise come from that table too.
- `file-explorer`: open or reveal a file or directory in the OS-native
  application. `/open [path]` handles the interactive case (`/open -r <path>`
  reveals it in the file manager), and the `codemode`-exposed `open_path` tool
  does the same from a script; both resolve the path against the effective
  working directory.
- Always-on prompt budget: `scripts/prompt-budget.ts` reports each tool's
  model-facing size (description + parameter schema, snippet, and guidelines)
  and `bun run prompt-budget:check` fails past a pinned ceiling; it runs as the
  last step of `bun run check`, and `test/prompt-budget.test.ts` pins the
  per-turn injected-context sizes.

### Changed

- `status-bar`: DeepSeek pricing is now the default rather than an opt-in, so
  `currency` defaults to `¥` — the unit of the built-in rates. A session that
  mixes DeepSeek with a provider the table does not cover sums yuan and dollars
  into one number until the currency or a rate is configured. A wrong-typed
  `peak.windows` now keeps the configured windows instead of silently flattening
  the tariff to a single rate.
- `extension-picker`: the `/extensions` list is now scannable and honest about
  the active scope. It hides the picker's own entry, dims disabled rows, shows
  each source group's extension count, and prints the focused extension's full
  path. The summary leads with the accented Global/Project scope, rapid
  `Space`/`Enter` presses toggle once each instead of dropping the second, and
  `Tab` lands on a real row. The hint row and dirty line are reworded.
- Put every tool's model-facing prompt on one contract: the `description`
  states the contract, `promptGuidelines` state when and how to use it, and
  neither repeats the other. `subagent` no longer tags agents with their
  internal source, `job` spells out both bounds of `timeoutMs`, `plan` says
  "the only file write is `write_plan`", and `ask-user-question` documents
  `multiSelect`. A smoke check now requires a `promptSnippet` on every tool this
  package registers.
- Trimmed the always-on model context: each tool's `description` and
  `promptGuidelines` no longer restate each other, parameter docs and snippets
  are shorter, `subagent`'s description lists built-in agents by name only, and
  the plan-mode, goal, and worktree injections are shorter. The active tool set
  is ~23% smaller (~1,000 tokens per request), and the plan-mode context is down
  about half.

### Removed

- **Breaking:** `web-access`: the optional `playwright` JavaScript-rendering path in
  `web_fetch`. The `render` parameter, the `renderJs`, `renderTimeoutMs`,
  `renderWaitUntil`, `renderMinChars`, and `renderExecutablePath` config keys,
  the `rendered` output field, and the `playwright` prerequisite `doctor`
  reported are gone; `unpdf` PDF extraction, paging, `find`, and the page cache
  are unchanged.
- **Breaking:** The `keep-awake` extension. It held a transient OS inhibitor (`caffeinate` /
  `systemd-inhibit` / `SetThreadExecutionState`) with a `/keep-awake` command and
  a `✦` status chip; the feature is no longer used.
- **Breaking:** The `lib/wake-hold.ts` cross-extension wake-hold contract, along with the
  holds the WeChat bridge announced on it — `keep-awake` was the only subscriber,
  so the mechanism had nothing left to drive.

### Fixed

- Untrusted single-line text reaches a widget through one shared boundary
  (`lib/format.ts`'s `sanitizeLine`): `sanitize` collapsed whitespace but left
  ESC, BEL, and the C1 block in place, and pi-tui's `truncateToWidth` keeps ANSI
  sequences, so a filename, a prompt summary, a stored note, or the session name
  could still send an escape to the terminal. The status bar's own strip removed
  SGR only; it now parses away a CSI or OSC sequence too.
- `doctor`: each extension's `git` check is described in its own terms, so
  `file-browse` no longer reports "worktrees, rewind snapshots, project-scope
  memory, and the branch chip" as its requirement, `document` no longer declares
  a `git` check it never uses, and the missing-check glyph (U+2715) is no longer
  an East-Asian-ambiguous character that some terminals draw two columns wide.
- Config: a value that is not a number (`null`, an empty string, `true`, an
  array) is ignored instead of clamped to the field's minimum.
- `subagent`: launching a nested `pi` no longer reads a user argument as an entry
  script, which broke delegation from a single-file build.

## [0.3.1] - 2026-10-10

### Removed

- **Breaking:** npm publish configuration (`.npmignore` and `publishConfig`). Distribution is
  git-only through `pi install git:github.com/gavin-hu/my-pi-agent@vX.Y.Z`, and
  a release is an annotated `vX.Y.Z` tag plus a GitHub release.

## [0.3.0] - 2026-10-10

### Added

- `memory`: durable cross-session notes stored as human-editable markdown — a
  global file under the agent directory and a project file under the repository
  root's `.pi/`. The `memory` tool adds, forgets, or lists notes; stored notes
  are injected as a hidden `[MEMORY]` context before each run; `/memory` lists,
  edits, or clears a store. Project notes load and write only for a trusted
  project, text is sanitized at the boundary, and writes are read-modify-write
  under the host file-mutation queue and land atomically.
- `doc`: `read_doc` now extracts `.xlsx` spreadsheets through the
  `gridcraft-cli` executable. Every worksheet becomes a `[Sheet]` heading
  followed by tab-separated rows, values use the workbook's displayed text, and
  legacy `.xls` gets a conversion hint.
- `document`: `read_doc` now reads legacy `.doc`, `.odt`, and `.rtf` through the
  same `wordcraft-cli` backend as `.docx`. All four are pageable like any other
  format, and the legacy `.doc` conversion hint is gone.
- `todo`: when a run is about to settle after mutating work (`write`, `edit`,
  `bash`, `powershell`, or a tool declaring `readOnlyHint: false`) without a
  todo update, the extension injects one hidden reminder and forces a single
  continuation, so the list does not drift behind the work. It fires only while
  the list has unfinished items, at most once per user turn, and is dropped
  on the next user turn.
- `keep-awake`: hold a transient OS inhibitor while Pi works so the machine does
  not sleep mid-run. `caffeinate` on macOS, `systemd-inhibit` on Linux, and
  `SetThreadExecutionState` on Windows, each self-terminating when Pi exits.
  `auto` (the default) engages only between `agent_start` and `agent_settled`,
  `always` keeps the whole session awake, and `/keep-awake on|off|auto|status`
  overrides it per session. Shows a `✦` status chip while held; configured
  through `keep-awake.json` (`mode`, `keepDisplay`). Other extensions request a
  wake hold through `lib/wake-hold.ts`, so a long poll can keep the machine
  awake too.
- `wechat`: a thin bridge between the live Pi session and WeChat over Tencent's
  Weixin iLink bot API. An inbound text, image, or file becomes a real user turn
  in that session, with images attached as model image content and files saved
  under `<agent-dir>/wechat/media/` and referenced by path; the reply is sent
  back with a native typing indicator. `/wechat login|start|stop|status|logout`
  manages the connection and the `✆ wechat` status chip, the owner-only
  `send_wechat` tool lets the model message the owner proactively, and
  interactive confirmations raised during a WeChat turn (including plan
  approval) are answered over WeChat. Owner-only by default (`allowedPeers`
  opts in others), and the bridge runs only while the session is alive —
  holding the machine awake through the shared wake hold while it polls.
- `extension-picker`: an `/extensions` dock screen listing every resolved Pi
  extension across all configured packages and settings. `Space`/`Enter`
  toggles one, writing `+pattern`/`-pattern` into the selected `settings.json`;
  `Tab` switches the write scope between Global and Project; changes apply on
  reload.

### Changed

- `document`: the `doc` extension is renamed to `document` — the directory,
  package manifest entry, `PI_DISABLED_EXTENSIONS` name, and docs. Its config
  file is now `document.json`; an existing `doc.json` is ignored, so rename it
  by hand. The `read_doc` tool, its schema, paging, and rendering are unchanged.
- `doc`: `read_doc` extracts `.pdf` and `.docx` by running `pdfcraft-cli` and
  `wordcraft-cli` instead of the in-process `unpdf` and `mammoth` packages, and
  `.xlsx` likewise through `gridcraft-cli`. The extension now ships no document
  parser, a missing executable's error names its `cargo install --git …`
  command, and `mammoth` and `read-excel-file` are no longer dependencies. The
  tool's schema, paging, confinement, and transcript rendering are unchanged.
- `subagent`: the running glyph animates with a braille spinner while a
  delegated agent works.

### Fixed

- `plan`: the read-only git shell guard accepts Windows path separators (a
  backslash before an ordinary character) instead of refusing every backslash,
  so read-only git commands through Git Bash work on Windows. A backslash that
  escapes a metacharacter, whitespace, a quote, another backslash, or ends the
  command is still blocked, and `powershell` remains unavailable.
- `web-access`: a paged `web_fetch` result keeps its `startIndex` hint inside its
  character budget instead of having the batch formatter cut it, and the offset
  is repeated as `nextIndex` in `structuredContent`. A multi-URL call keeps whole
  pages with a `(showing K of N pages)` note rather than cutting a section
  mid-way, and `find` reports `matchesTruncated` when `maxMatches` caps the list.

## [0.2.0] - 2026-10-09

### Added

- `doc`: a `read_doc` tool that extracts plain text from a local `.pdf` or
  `.docx` under the effective working directory, paged with `startIndex` /
  `maxChars` and guarded like the built-in path tools. PDF extraction uses the
  optional `unpdf` package and DOCX the optional `mammoth` package, both loaded
  lazily with a clear install hint when missing. Formats are table-driven, so
  more are additive. `lib/path.ts` now shares `realPathOfNearest` /
  `isInsideReal` with the worktree guard.
- `env`: `PI_DISABLED_EXTENSIONS` (comma- or whitespace-separated extension
  names, case-insensitive) loads the package without the named extensions, so a
  session can omit one without uninstalling it.

### Changed

- Every tool's transcript row was reworked for consistency: a blank line
  separates a header from a multi-line body while single-line status rows stay
  flush, hidden content ends with the `app.tools.expand` hint, and renderers
  reuse `context.lastComponent` instead of allocating each frame. Per row:
  `read_doc` leads with the format and a humanized range instead of repeating
  the path and previews the text when expanded; `todo` shows progress and the
  active item on the call line; `job list` renders the `/jobs` row rail and
  `job logs` a themed tail; `subagent` separates its header from the body and
  binds its expand hint; `plan` separates the plan body from its header;
  `ask_user_question` lists one option line per question; `web_search` expands
  to every title.
- `file-browse`: the `/browse` UI fills the window — a full-height app shell
  with independently scrolling sidebar and content panes (mobile keeps normal
  page scroll).

### Fixed

- `web-access`: search answers/titles and fetched page titles/errors are
  stripped of control characters and ANSI sequences before reaching the
  terminal, so a page cannot restyle or corrupt it.
- `job`: `job list` honours the expanded state (`ctrl+o`) instead of always
  capping at eight rows; capped `todo` and `job` results now advertise the
  expand key.

## [0.1.0] - 2026-10-09

Initial public release: a personal collection of Pi customizations packaged as
one installable Pi package.

### Added

- `worktree`: isolated `git worktree` lifecycle through `enter_worktree` /
  `exit_worktree` / `prune_worktrees` / `list_worktrees`, the `/worktree*`
  commands, and `--worktree <name>`. It rebinds the built-in path tools to the
  worktree and guards file and shell escapes. A disposable managed-worktree
  registry (`.pi/worktrees/index.json`) records provenance and last use;
  `list_worktrees` shows derived dirty/ahead/behind/merged/locked state, and
  `/worktree prune` ages worktrees by last use.
- `rewind`: automatic per-prompt working-tree snapshots plus `/rewind`, which
  lists every prompt on the active branch and restores the **code**, the
  **conversation**, or **both**. Snapshot metadata records the `sessionId` and
  the conversation `entryId` each snapshot precedes, so code and conversation
  rewind share one timeline; the abandoned branch is preserved.
- `plan`: read-only planning through `enter_plan_mode` / `write_plan` /
  `exit_plan_mode`. Plans are saved under `.pi/plans` and approved before
  execution (`--plan` to start, `/plan` toggles, `Ctrl+Alt+P`). Plan mode allows
  `bash` only for read-only git commands, forces `readOnly: true` on `subagent`
  delegation, and blocks `powershell`.
- `subagent`: delegate to a specialized agent (`explorer`, `planner`,
  `reviewer`, `worker`, `researcher`, `tester`, `debugger`, `documenter`) in its
  own `pi` process — single, parallel (max 8, 4 at once), or chained via
  `{previous}`. Optional user agents from `<agent-dir>/agents` and project agents
  from the nearest `.pi/agents` load from markdown frontmatter; `agentScope`
  selects the directories consulted, and an untrusted project is confirmed or
  refused. A `readOnly` parameter runs every spawned agent with a reader-only
  tool list.
- `job`: run long-lived shell commands in the background through `job`
  (`start` / `list` / `status` / `logs` / `kill` / `wait` / `clear`), `/jobs`,
  and the `▸ N` running / `✗ N` failure status chips. `start.timeoutMs`
  auto-kills a job that runs past its deadline.
- `file-browse`: `/browse` starts a read-only local HTTP server on a port fixed
  for the session, rooted at the working directory, and opens a two-pane tree
  browser — a collapsible path tree, directory listings, text pages with a line
  gutter, images, and download cards, plus image thumbnails, per-language icons,
  a client-side path filter, and a git header. It binds `127.0.0.1` only.
- `web-access`: `web_search` (keyless DuckDuckGo by default; `search.provider`
  selects DuckDuckGo, a self-hosted SearXNG JSON instance, or the Brave Search
  API) and `web_fetch` (GET/POST with optional headers and body, redirect
  handling with per-hop SSRF checks, paging and `find`, and optional PDF
  extraction through `unpdf` and JS rendering through `playwright`).
- `ask-user-question`: ask the user one or more structured questions (labelled
  options plus a free-form "Other") and wait for the answer.
- `todo`: a whole-list task list (`pending`/`in_progress`/`completed`) with a
  one-line rail widget and `/todos`. The tool declares an `outputSchema` and
  returns `structuredContent`, so scripts and codemode can read it as data.
- `goal`: a persistent session objective (`active`/`achieved`) shown in a
  one-line rail widget and restated before each turn, with
  `/goal [text|clear|done]` and an `outputSchema`/`structuredContent` result.
- `status-bar`: a two-line colorful footer — pwd + git state + browse chip, then
  context gauge + usage + mode/alert + model + thinking level — toggled with
  `/status-bar`.
- `turn-separator`: a labeled dashed line between completed turns
  (`╌╌╌ turn N ╌╌╌`), rendered from an inert custom entry and TTY-only.
- `nocturne-dark` and `nocturne-light` themes, with
  `nocturne-light/nocturne-dark` auto-switching.

### Changed

- `web-access`: `web_search` is pluggable and works with no configuration. Under
  `"auto"` the first configured non-default provider wins, then DuckDuckGo — one
  provider, no failover. `search.language`, `safeSearch`, and `categories` apply
  to SearXNG only.
- `job`: the registry is one file per session (`registry-<sessionHash>.json`),
  so concurrent sessions in one project cannot clobber each other. Loading
  merges every session file and adopts a dead session's records; job ids are
  reserved atomically with an `O_EXCL` lock. `/jobs`, `job list`, and both
  chips are session-scoped. A POSIX job writes `$?` to a per-job status file so
  a reattached job reports its real exit code.
- `plan`: a `bash` call may chain multiple read-only git commands with `&&` or
  `;`, with every segment validated independently (pipes, substitution,
  redirection, and `||` remain blocked), and a refused call explains the fix.
  The `readOnlyHint` path backstop scans arguments recursively and recognizes
  path-key words and path-shaped values.
- `goal`, `todo`, and `job` share one rail family: label-first one-line widgets
  in a stable `goal` → `todo` → `job` order, hidden while a dock screen
  (`/todos`, `/jobs`, `/rewind`) is open.
- `subagent`: every built-in agent uses an explicit tool allowlist, so `worker`
  can no longer recurse into `subagent` and `explorer` no longer has `bash`. The
  delegated/headless `planner` stays separate from interactive plan mode.
- `todo`: the tool returns a compact progress/current-item result instead of
  echoing the list, and an `in_progress` item requires a non-blank `activeForm`.
- `goal`: the `achieved` widget config takes `show`/`hide` (default `hide`).
- `rewind`: the `↺ N` chip counts every prompt on the active branch, matching the
  `/rewind` list; the per-row code-snapshot marker is `◆`.
- `status-bar`: the context gauge floors its fill and stays in the neutral color
  below the warn threshold, and the line-1 git state shows a worktree fork.
- Cross-platform: CI runs the full `bun run check` on Ubuntu, Windows, and macOS
  (`fail-fast: false`), and the test suite is portable — native real paths, no
  POSIX path literals, and symlink tests skipped when the host cannot create
  symlinks.

### Fixed

- `job`: the default registry directory is resolved under the agent dir
  (`PI_CODING_AGENT_DIR`) instead of a hardcoded `~/.pi/agent/jobs`, and a live
  peer session's unreported failure no longer pins this session's `✗ N` chip.
- `job`: the `/jobs` "clear finished" confirmation no longer counts jobs it will
  not remove and warns when unreported completion reports will be discarded.
- `job`: the cross-session registry race is gone (per-session files plus atomic
  id reservation), and a reattached POSIX job recovers its exit code from a
  status file instead of settling as `unknown`.
- `job`: `/jobs` tracks selection by job id and pins its log pane, so the live
  running-first re-sort cannot move the cursor; `d`/`K` and `x` confirm before
  acting; the log pane repaints only when the tail changes; the repaint clock
  parks while a dock screen is open; `wait` shows a `Waiting on <id>…` row.
- `job`: the footer chip shows `▸N·✗N` when jobs are running and an unreported
  failure waits, and the running chip is re-published on every repaint tick.
- `goal`: `/goal clear` reports "No goal set." when nothing is set, `/goal
  achieved` is a synonym for `done`, an unknown status is rejected, an empty
  objective with `status: "achieved"` is rejected, and `getGoal()` returns a
  copy.
- `todo`: the `/todos` screen re-renders when the list changes while it is open.
- `worktree`: a `name` that resolves outside the managed worktree directory is
  refused; the built-in tool overrides keep their renderers and `edit`'s
  `prepareArguments`; `exit_worktree` reports `removed` from the actual removal.
- `worktree`: the bash isolation guard keeps backslashes in unquoted/Windows
  paths and resolves real paths natively, catches `cd -P`/`cd --`/`pushd -n`
  option forms, `>&file` redirects, and `git -c core.worktree=`, and no longer
  mistakes a `GIT_DIR=` argument for a redirect.
- Cross-platform runtime paths: git's `--show-toplevel` output is canonicalized
  to the native real path, and plan containment and the browse guard resolve
  symlinks with `realpathSync.native`. A traversal check accepts an in-tree
  sibling whose name merely starts with `..` (for example `..notes`).
- `subagent`: `shortenPath` normalizes separators before replacing the home
  prefix, so a Windows home shortens to `~` for `/`-separated paths too.
- Windows: the smoke script waits for a background job to exit before removing
  the worktree it ran in, and the rewind end-to-end test seeds its snapshot with
  the native repo root.

[Unreleased]: https://github.com/gavin-hu/my-pi-agent/compare/v0.40.0...HEAD
[0.40.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.39.0...v0.40.0
[0.39.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.38.0...v0.39.0
[0.38.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.37.1...v0.38.0
[0.37.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.37.0...v0.37.1
[0.37.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.36.1...v0.37.0
[0.36.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.36.0...v0.36.1
[0.36.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.35.1...v0.36.0
[0.35.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.35.0...v0.35.1
[0.35.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.34.0...v0.35.0
[0.34.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.30.0...v0.31.0
[0.30.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.25.1...v0.26.0
[0.25.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.25.0...v0.25.1
[0.25.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.15.1...v0.16.0
[0.15.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.11.4...v0.12.0
[0.11.4]: https://github.com/gavin-hu/my-pi-agent/compare/v0.11.3...v0.11.4
[0.11.3]: https://github.com/gavin-hu/my-pi-agent/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/gavin-hu/my-pi-agent/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.10.0...v0.11.1
[0.10.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/gavin-hu/my-pi-agent/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/gavin-hu/my-pi-agent/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/gavin-hu/my-pi-agent/releases/tag/v0.1.0
