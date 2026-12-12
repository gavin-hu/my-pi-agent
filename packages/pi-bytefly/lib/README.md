# lib — shared extension helpers

Small modules imported by two or more extensions. Pi loads each extension with
an **isolated module cache**, so these are *value-only* libraries: pure
functions, constants, and classes. Never keep cross-extension state here — a
module-level variable would have one copy per extension, not one shared copy.
`test/boundaries.test.ts` fails a module-scope `let`, `var`, `Map`, `WeakMap`, or
empty array, so this is a test and not a convention. The single exception is the
event-bus pattern in `rails.ts`, where the state lives in the caller's closure,
not in this module.

This directory sits outside `extensions/` on purpose: nothing here is a
loadable extension entrypoint, and every module is a contract shared *between*
extensions rather than private to one. A helper used by only one extension
belongs in that extension instead — see `extensions/web-access/http.ts` and
`extensions/plan/plan-files.ts` — and that is a gate, not a convention:
`test/gates/rules/shared-home.ts` derives each module's home from the roots that reach
it and fails a module with one owner, naming the ones that still owe a move.

Here the modules divide by layer, and the layer is the path. `base/` is the floor — values, text,
paths and the escape-first tokenizers — and it is *pure*: no Pi and no I/O, so it is the one part of
this library that could be lifted out of the package whole. `host/` is above it, and it holds the
machine as well as the runtime: tool names and results, the event bus, modes, config, files, timers,
child processes and git. `record/` is what the record is made of, ordered inside itself one rung per
subject: `session/`, the bus's floor (records, reads and the caller contract), then `store/`, the disk
those records are written to, then the session's own `goal/`, `todo/` and `plans/` together, then
`board/`, the record (the card, its contract, its signature and the files it is written to), `team/`,
the vocabulary above it (the key a record carries, the take, the retirement), and `workflow/`, the
domain. `record/` itself has no rung: every module sits in one, so a file left directly there is in no
layer at all — the failure a reader should see. `surface/` is what renders, serves or launches: `tui/`,
`web/`, `page/`, `http/`, `stream/`, `diff/`, `markdown/`, `browser.ts` and `qr.ts`.
`test/layering.test.ts` is one comparison over those paths plus the two upward reads the tree keeps by
name, so a module's import direction is its own location rather than a row in a table.

| Module | Responsibility |
|---|---|
| [`surface/browser.ts`](./surface/browser.ts) | Opening a page in the default browser: `browserCommand`, `openPageInBrowser`, `urlLauncher`, `launchDetached`, `$BROWSER`. |
| [`base/`](./base/) | The floor: values, text and paths. No Pi, no I/O, no domain word, no surface; `test/layering.test.ts` holds the rungs. |
| [`base/copy.ts`](./base/copy.ts) | Refusal sentences: `overLimit`, `tooManyPaths`, `EMPTY_PATH`, `outsideRepository`. |
| [`base/colour.ts`](./base/colour.ts) | Colour arithmetic: `mix`, `withAlpha`, `ratio`, `hue`/`hueGap`, `oklab`/`distance`, and `simulate` for a deuteranope or protanope reader. |
| [`base/theme.ts`](./base/theme.ts) | A theme document and its resolution: `Appearance`, `SHIPPED_THEMES`, `ThemeDocument`/`ThemeFile`, `asThemeDocument`, `resolve`, `ink`, `inkOn`, `isHex`. |
| [`base/errors.ts`](./base/errors.ts) | The unknown-throw boundary: `messageOf`, `hasErrorCode`, `attempt`. |
| [`base/html.ts`](./base/html.ts) | `Html`, `raw`, `escaped`. |
| [`base/escape.ts`](./base/escape.ts) | `escapeHtml`: the one HTML text/attribute escape, plus `decodeCodePoint`, one numeric character reference as text. |
| [`host/files.ts`](./host/files.ts) | Documents on disk: `readJson`, `readJsonResult`, `readJsonAs`, `readDocuments`, `listJson`, `writeJsonFile`, `writeJsonAtomic`, `publishNew`, `replaceJson`, `writeTextAtomic`, `tempPathFor`, `ensureDir`, `dropIfEmpty`, `ensurePrivateDir`, `tightenMode`, `fileStamp`, `sameStamp`, `FileStamp`, `DIR_MODE`, `FILE_MODE`. |
| [`base/highlight.ts`](./base/highlight.ts), [`base/highlight-scan.ts`](./base/highlight-scan.ts), [`base/highlight/`](./base/highlight/) | The escape-first tokenizer: the entry is `highlightLines`' dispatch, `detectLanguage`/`fenceLanguage` answer for a file or a fence, `createBudget`/`spendStep` are the scan budget, and one module per language scans. |
| [`base/highlight/markup.ts`](./base/highlight/markup.ts) | The token vocabulary and the emitter five scans share: `TokenClass`, `ScanState`, `createState`, `span`. |
| [`base/highlight/carry.ts`](./base/highlight/carry.ts) | The two carried tokens every scan reads: `quoteRun`, `commentRun`, `Run`. |
| [`base/highlight/languages.ts`](./base/highlight/languages.ts) | Which tokenizer a file or a fence asks for: `HighlightLanguage`, `EXTENSIONS`, `detectLanguage`, `FENCE_ALIASES`, `fenceLanguage`. |
| [`base/highlight/clike.ts`](./base/highlight/clike.ts) | The C-like scan, `scanCLike`, and the `js`/`ts`/`json`/`java` tables it reads. |
| [`base/highlight/css.ts`](./base/highlight/css.ts) | The `css`/`scss`/`sass`/`less` scan, `scanCss`, which reads brace depth across lines. |
| [`base/highlight/html.ts`](./base/highlight/html.ts) | The `html`/`xml`/`vue`/`svelte` scan: `isTagName`, `isAttrName`, `scanTagTail`, `scanHtml`. |
| [`base/highlight/shell.ts`](./base/highlight/shell.ts) | The `sh`/`bash`/`zsh` scan, `scanShell`: quotes are per line, heredocs are not parsed. |
| [`base/highlight/python.ts`](./base/highlight/python.ts) | The Python scan, `scanPython`: a triple-quoted string carries across lines. |
| [`base/highlight/yaml.ts`](./base/highlight/yaml.ts) | The YAML scan, `scanYaml`: a key before `:` is a property, and no block scalar is carried. |
| [`base/highlight/sql.ts`](./base/highlight/sql.ts) | The SQL scan, `scanSql`: case-insensitive keywords, `--` and block comments. |
| [`host/lazy.ts`](./host/lazy.ts) | Deferred module loading and its freshness: `lazy`, `lazySeam`, `digestOfFiles` (a list of paths, in order), `keyedSpecifier` (the relative `./x.ts?v=<digest>` a second evaluation is imported under), `assertDeferredPresent`, `deferredSpecifiers`. |
| [`base/lines.ts`](./base/lines.ts) | `LineSplitter`: a byte-safe splitter for program output, capping an over-long line. Shared by `job`, `watch`, `subagent`. |
| [`base/path.ts`](./base/path.ts) | Path arithmetic and containment: `normalizeTarget`, `posixPath`, `isInside`, `realPathOfNearest`, `isInsideReal`, `lastSegment`, `encodePath`. |
| [`base/pool.ts`](./base/pool.ts) | `mapConcurrent`: one async read per entry, at most `limit` in flight, results in input order. |
| [`base/round.ts`](./base/round.ts) | The round's two sentences: `JOIN_DOORS`, the door a session joins by, and `ROUND_CLOSED`, what a closed surface says. |
| [`base/text.ts`](./base/text.ts) | Text, numbers and the page boundary: `formatTokens`, `formatCount`, `formatDuration`, `formatSize`, `formatAge`, `ageWords`, `parseAge`, `formatToolCount`, `plural`, `namesOf`, `listOf`, `clipText`, `boundedTail`, `stripControlChars`, `sanitize`, `sanitizeLine`, `lineOf`, `MAX_OUTPUT_LINE`, `sanitizeUntrustedLine`, `sanitizeUntrustedText`, `pageSource`, `holeIn`, `pathRef`, `shortenPath`. |
| [`host/timer.ts`](./host/timer.ts), [`host/budget.ts`](./host/budget.ts) | Cancellable timer seams, and one call's own clock: `ArmTimer`, `defaultTimer`, `RepeatTimer`, `defaultInterval`, `abortableSleep`, `createBudget`, `Budget`, `BudgetOptions`, `BudgetExpired`, `withDeadline`, `DeadlineOptions`. |
| [`base/value.ts`](./base/value.ts) | An untrusted value, narrowed: `clampInteger`, `clampNumber`, `cleanString`, `optionalString`, `asBoolean`, `stringList`, `asRecord`, `asNumber`, `memberOf`. |
| [`host/`](./host/) | The Pi contract and the machine: tool names and results, the event bus, modes, config, child processes, files, timers and git. |
| [`host/real-path.ts`](./host/real-path.ts) | The symlink-resolving answers the guards share: `realPathOfNearest`, `isInsideReal`. |
| [`host/bus-request.ts`](./host/bus-request.ts) | The one-shot request/response over `pi.events`: `BusAnswer`, `BusRequest`, `requestOverBus`, `answerOn`, `ANSWER_BOUND_MS`. |
| [`host/child.ts`](./host/child.ts) | One supervised child: `ChildSlot`, `ChildSink`, `createChildSupervisor`, `KILL_GRACE_MS`. |
| [`host/config.ts`](./host/config.ts) | The `bytefly.json` document and its atomic writers: `loadConfigFile`, `SHARED_CONFIG_FILE`, `configSection`, `configValueAt`, `loadConfigSection`, `configStamp`, `sameConfigStamp`, `ConfigStamp`, `writeConfigFile`, `writeConfigSection`, `writeConfigValue`, `writeConfigValueAt`, `writeConfigValuesAt`, `unsetConfigValueAt`. |
| [`host/effects.ts`](./host/effects.ts) | The surfaces a call can land on, as a vocabulary: `EffectClass`. |
| [`host/env.ts`](./host/env.ts) | Env-var contracts: `ENV_ROOT`, `worktreeRoot`, `resolveEffectiveCwd`, `effectiveRealCwd`, `extensionEnablement`, `ENV_DISABLED_EXTENSIONS`. |
| [`host/events.ts`](./host/events.ts) | The inter-extension `pi.events` channels and payloads: `JOB_FINISHED_CHANNEL`, `SUBAGENT_FINISHED_CHANNEL`, `WORKTREE_CHANGED_CHANNEL`, and their event types. |
| [`host/interaction.ts`](./host/interaction.ts) | The remote-interaction channel: `INTERACTION_TURN_KEY`, `markRemoteTurn`, `InteractionChannel`, `setPromptTimeout`, `isRemoteTurn`, `dialogLanguage`, `supportsCustomUI`, `askHuman`, `timeoutMs`. |
| [`host/mode-entry.ts`](./host/mode-entry.ts) | A mode's entry and its refusals: `READ_ONLY_SUMMARY`, `PLAN_CONSENT`, `planConsent`, `PLAN_ENTER_REQUEST`, `PLAN_TOGGLE_REQUEST`, `PLAN_LEAVE_REQUEST`, `PlanModeRequest`, `isPlanExtensionLoaded`, `requestPlanMode`, `requestPlanToggle`, `requestPlanLeave`, `modeRefusal`. |
| [`host/mode-state.ts`](./host/mode-state.ts) | Plan mode as the branch carries it: `SessionMode`, `PLAN_MODE_ENTRY_TYPE`, `lastModeState`, `modeOf`, `isPlanModeEnabled`. |
| [`host/notice.ts`](./host/notice.ts) | The shared transcript notice: `NOTICE_TYPE`, `NoticeDetails`, `NoticeItem`, `noticeMessage`, `isNotice`, `pruneStaleNotices`, `retainNewest`. |
| [`host/pdf.ts`](./host/pdf.ts) | The optional `unpdf` seam shared by `web-access` and `file-read`: the lazy `extractPdfText`. |
| [`host/teardown.ts`](./host/teardown.ts) | A shutdown that hands the host nothing: `createTeardown`, `TEARDOWN_MS`, `StartHandle`, `CloseOptions`, `Teardown`. |
| [`host/pi-invocation.ts`](./host/pi-invocation.ts) | `getPiInvocation`: how to launch a nested `pi` process, shared by `subagent`. |
| [`host/policy.ts`](./host/policy.ts) | A call's effect: `EFFECTS`, `effectOf`, `classOfTool`, `isClassified`, `WORKSPACE_READERS`, `takesPath`, `isWork`, `isFileWrite`, `stack`, `Mode`, `Judge`, `Policy`. |
| [`host/rails.ts`](./host/rails.ts) | Above-editor widget ordering (`goal` → `todo`) and dock-screen suppression, carried on `pi.events`. |
| [`host/pending-source.ts`](./host/pending-source.ts) | The drain's source half: `registerPendingChannel`, `PendingSourceOptions`, `PendingSource` — arm, answer, settle. |
| [`host/serve-config.ts`](./host/serve-config.ts) | The `serve` section of `bytefly.json`: `ServeConfig`, `DEFAULT_SERVE_CONFIG`, `normalizeServeConfig`, `loadServeConfig`. |
| [`host/spawn.ts`](./host/spawn.ts) | Spawning and killing a process tree: `SpawnedProcess`, `SpawnFn`, `KillTreeFn`, `spawnOptions`, `killPlan`, `applyKillPlan`, `killChildTree`, `isPidAlive`, `startTokenOf`, `defaultSpawn`, `defaultKillTree`. |
| [`host/stray-fields.ts`](./host/stray-fields.ts) | Stray-field refusal: `ActionFields` and `strayField`. |
| [`host/tool-names.ts`](./host/tool-names.ts) | Tool names two extensions must agree on, so a rename breaks the build. |
| [`host/tool-result.ts`](./host/tool-result.ts) | Tool results and their details: `textResult`, `details`, `structuredContent`, `failedResult`, `isError`, `toolError`, `errorResult`, `toolResultDetails`. |
| [`host/tool-schema.ts`](./host/tool-schema.ts) | The tool-schema helpers: `StringEnum`, `TUnsafe`. |
| [`host/tool-set.ts`](./host/tool-set.ts) | The active tool set and the mode narrowing it: `createToolSetNarrowings`, `Narrowing`, `ToolSetNarrowings`, `ToolSetHost`. |
| [`host/usage.ts`](./host/usage.ts) | Usage counters: `USAGE_COUNTERS`, `UsageCounter`, `UsageCounts`, `zeroUsage`. |
| [`surface/qr.ts`](./surface/qr.ts) | The QR seam `wechat`'s login reads: `qrMatrix`, `qrLines`. |
| [`surface/diff/`](./surface/diff/) | The change vocabulary a diff page reads, in four modules: [`surface/diff/modes.ts`](./surface/diff/modes.ts), [`surface/diff/parse.ts`](./surface/diff/parse.ts), [`surface/diff/status.ts`](./surface/diff/status.ts), [`surface/diff/render.ts`](./surface/diff/render.ts), [`base/highlight.ts`](./base/highlight.ts) |
| [`host/git/`](./host/git/) | Shared git plumbing: [`host/git/runner.ts`](./host/git/runner.ts), [`host/git/read.ts`](./host/git/read.ts), [`host/git/facts.ts`](./host/git/facts.ts), [`host/git/index.ts`](./host/git/index.ts) |
| [`surface/http/`](./surface/http/) | The loopback HTTP layer shared by `codebase`, `plan` and `board`: [`surface/http/serve.ts`](./surface/http/serve.ts), [`surface/http/mount.ts`](./surface/http/mount.ts), [`surface/http/sink.ts`](./surface/http/sink.ts), [`surface/http/headers.ts`](./surface/http/headers.ts), [`surface/http/response.ts`](./surface/http/response.ts), [`surface/http/compress.ts`](./surface/http/compress.ts), [`surface/http/router.ts`](./surface/http/router.ts), [`surface/http/guard.ts`](./surface/http/guard.ts), [`surface/http/token.ts`](./surface/http/token.ts), [`surface/http/port.ts`](./surface/http/port.ts), [`surface/http/server.ts`](./surface/http/server.ts), [`surface/http/index.ts`](./surface/http/index.ts), [`surface/http/mount.ts`](./surface/http/mount.ts) |
| [`surface/tui/`](./surface/tui/) | The terminal design system shared by every interactive surface, documented in `tui/README.md`: [`surface/tui/README.md`](./surface/tui/README.md), [`surface/tui/tokens.ts`](./surface/tui/tokens.ts), [`surface/tui/glyphs.ts`](./surface/tui/glyphs.ts), [`surface/tui/screen.ts`](./surface/tui/screen.ts), [`surface/tui/frame.ts`](./surface/tui/frame.ts), [`surface/tui/dock.ts`](./surface/tui/dock.ts), [`surface/tui/strip.ts`](./surface/tui/strip.ts), [`surface/tui/field.ts`](./surface/tui/field.ts), [`surface/tui/rules.ts`](./surface/tui/rules.ts), [`surface/tui/rows.ts`](./surface/tui/rows.ts), [`surface/tui/gauge.ts`](./surface/tui/gauge.ts), [`surface/tui/line-pane.ts`](./surface/tui/line-pane.ts), [`surface/tui/status-controller.ts`](./surface/tui/status-controller.ts), [`surface/tui/dock-screen.ts`](./surface/tui/dock-screen.ts), [`surface/tui/confirm.ts`](./surface/tui/confirm.ts), [`surface/tui/tool.ts`](./surface/tui/tool.ts), [`surface/tui/render-cache.ts`](./surface/tui/render-cache.ts), [`surface/tui/cursor.ts`](./surface/tui/cursor.ts) |
| [`record/store/repo-key.ts`](./record/store/repo-key.ts) | The per-repository key and its stores: `reposRoot`, `repoStoreDir`, `storeIdOf`, `worktreeRootFor`, `repoKeyOf`, `REPO_KEY_LENGTH`, `repoKeyFor`, `repoIdFor`. |
| [`record/plans/paths.ts`](./record/plans/paths.ts) | Where a plan lives and which paths are one: `PLANS_DIR_NAME`, `plansDir`, `isPlanFileName`, `isContainedPlan`, `resolvePlanArg`. |
| [`record/plans/text.ts`](./record/plans/text.ts) | A plan's words for a signature: `planWords`, `planTextDigest`, `plainInline` — the ledger, stored feedback, ticks and soft wraps left out. |
| [`surface/tui/screen.ts`](./surface/tui/screen.ts) | The kit's entry: a `Screen` value a surface describes — title, attention run, strip, lead rows, a body and its hint row — and `placeScreen` / `screenComponent`, the walk that prices the body by its rows' lines and paints the chrome. |
| [`surface/tui/detail-pane.ts`](./surface/tui/detail-pane.ts) | What a detail pane is: `DetailContents`, `DetailSource`, `paneText` — prose wrapped to the width the pane renders at — and `paneTextWidth`. |
| [`surface/tui/fit.ts`](./surface/tui/fit.ts) | `usableWidth`, `clip`, `clipLine`, `LineClip`, `padTo`, `cells`, `CellsOptions`, `flowCells`, `label`, `Kind`, `TEXT_POLICY`, `sanitizeFor`, `LABEL_WIDTH`, `BODY_INDENT`, `IndentOptions`, `indentBlockLines`, `bodyLines`, `isBlank`. |
| [`surface/tui/screen-session.ts`](./surface/tui/screen-session.ts) | `withPolledScreen`: mount one `ctx.ui.custom` dock — rails suppressed, a tick through the injected `RepeatTimer`, one teardown — handing it `tui`, `theme`, `requestRender`, `close`, `viewportRows`. Shared by `/jobs`, `/watchers`, `/memory`. |
| [`surface/tui/verbs.ts`](./surface/tui/verbs.ts) | A key's three surfaces and the footer's line: `Verb`, `VerbPress`, `PressRun`, `verbHints`. |
| [`surface/tui/compose.ts`](./surface/tui/compose.ts) | The footer's field: `ComposeState`. |
| [`record/workflow/`](./record/workflow/) | The closed verb table an extension may import; the board's rules and records moved to `extensions/team/card/`. |
| [`record/board/card.ts`](./record/board/card.ts) | The card record and its boundary: `Card`, the field caps, the `normalize*` rules, the id's spelling, `isOwner`, priority, `matchesQuery`, `laneSince`, `CLOSE_BY_INSTRUCTION`. |
| [`record/board/mark.ts`](./record/board/mark.ts) | What kind of work a card is, and whether it breaks an existing user: `CARD_TYPES`, `normalizeType`, `normalizeBreaking`, `breakingOf`, `PRIORITIES`, `normalizePriority`, `priorityOf`, `priorityRank`. |
| [`record/board/pile.ts`](./record/board/pile.ts) | Reading the pile: `readCard`, `scanPile`. |
| [`record/board/live-plans.ts`](./record/board/live-plans.ts) | `livePlanPaths`, `boardBesidePlanStore`. |
| [`record/board/settings.ts`](./record/board/settings.ts) | The `board` and `team` sections of `bytefly.json`: `MAX_WIP`, `WipLimits`, `DEFAULT_WIP`, `normalizeWip`, `readWipSettings`, `TeamConfig`, `DEFAULT_TEAM_CONFIG`, `MAX_TEAMMATES`, `normalizeTeamConfig`, `readTeamConfig`, `BoardWaiver`, `DEFAULT_WAIVER`, `normalizeWaiver`, `readWaiverSetting`. |
| [`record/board/lane.ts`](./record/board/lane.ts) | The lanes, and the one park: `LANES`, `Lane`, `isLane`, `laneOf`, `Waiting`/`isWaiting`/`normalizeWaiting`, `MAX_WAITING`, `OWNERLESS_LANES`, `terminal`, `pulled`, `laneIndex`. |
| [`record/board/contract.ts`](./record/board/contract.ts) | What a card promises: the three fields, the completeness gate, the sign an edit drops. |
| [`record/board/verification.ts`](./record/board/verification.ts) | The run a sign keeps, and the floor of the record's four modules: `Verification`/`SizeGatesOutcome`, `isVerification`, `optionalText`, and the checks that read a run's optional fields. |
| [`record/board/pair.ts`](./record/board/pair.ts) | The pair a run records: `commitAndTree` (one `rev-parse`), `treeOfCommit`/`TreeOfSha`, `pairRefusal` and its sentence (#1623). |
| [`record/board/sign.ts`](./record/board/sign.ts) | The signature's record — `SignRecord`, `SignKind`, `isSign`, `SignRequest`/`isSignRequest`, `PERSON_LABEL`/`PERSON_SIGN`, `personActor`/`isPerson`, `signWord`, `signOfLane`/`liveRequest`, `isUntold`, `signMark`/`penMark`, `signedAs`, `PenHand`/`penHand`, and `speaks`/`promiseOf` for which one still speaks. |
| [`record/board/links.ts`](./record/board/links.ts) | The dependency graph: `BoardIndex`/`indexOf`, `DependentIndex`/`dependentIndexOf`, `blockersOf`, the `dependents*`/`openDependents*` walks, `waitingOn`/`readiedBy`/`dependedOn`, `wouldCycle`, `normalizeDepends`, and the two renderers `lanesText` and `cardRefs`. |
| [`record/board/round.ts`](./record/board/round.ts) | The rollup two entries read: `buildRound`, `gateOf`, `archivableOf`, `UNTOUCHED_MS`, `RoundGroup`/`RoundSummary`, and the closed tables it groups by — `GATES`/`Gate`, `GATE_WORD`, `DECISION_KINDS`/`DecisionKind`, `DECISION_LABEL`, and the two `*_JS` splices the bundle carries. |
| [`record/workflow/actions.ts`](./record/workflow/actions.ts) | The action list, and which of them can change a working tree. |
| [`record/workflow/evidence.ts`](./record/workflow/evidence.ts) | Which run an ask makes: `RecordedRun`/`recordedRuns` for the green runs a board already holds, `TargetTree`/`EvidencePlan`/`planEvidence` for reuse-or-run on one tree and command, and `reusedEvidence` for the citation a sign records. |
| [`record/store/store-paths.ts`](./record/store/store-paths.ts) | Moving a store to its repository key: `migrateStoreDir`. |
| [`record/store/adopt.ts`](./record/store/adopt.ts) | Adopting a shared root: `adoptStoreDir`, `AdoptEntry`, `AdoptStatus`/`AdoptOutcome`. |
| [`record/board/id.ts`](./record/board/id.ts) | Card numbering and spelling: `nextCardId`, `canonicalCardId`, `normalizeCardId`, `cardRef`, `cardArg`, `cardRefOf`. |
| [`record/board/path.ts`](./record/board/path.ts) | Every name in a board's directory: the three piles, `NEXT_ID_FILE`, `boardPaths`, `boardDirFor`, `presenceDirFor` and a card's `fileNameFor`. |
| [`record/board/lock.ts`](./record/board/lock.ts) | The board's write lock: `lockBoard`, `.lock-board`. |
| [`record/board/write.ts`](./record/board/write.ts) | Publishing one file, and removing one only when proved: `serialize`, `writeCardFile`, `publishCard`, `writeEnded`, `moveCard`, `renameInto`, `sweepTemps`, `removeIfProven`. |
| [`record/team/join.ts`](./record/team/join.ts) | Membership and what it offers: `JoinSession`/`JoinLoads`, `NameSession`/`NameStore`, `TeamAnswer`, `joinTeam`, `teamStatus`, `teamAnswer`, `onTeam`, `membershipAt`, `namePool`/`wornOf`, `createMemberTools`/`MemberTools`, `JOIN_DOORS`/`causeOf`/`notOnTeam`. |
| [`record/team/root.ts`](./record/team/root.ts) | The round's one root: `TEAM_DIR_NAME`, `PAGE_FILE`, `TeamPaths`/`teamPaths`, `teamDirFor`, `roundDirBesidePlans`, `adoptionSources`, `BOARD_ADOPT_ENTRIES`/`BUS_ADOPT_ENTRIES`. |
| [`record/team/open.ts`](./record/team/open.ts) | Opening it: `openTeamStore`, `TeamLocation`, `TeamRepo`, `OpenTeamOptions`. |
| [`record/team/team-retired.ts`](./record/team/team-retired.ts) | The retirement an older release wrote: `readNames`, so a name it barred stays barred. |
| [`record/team/standings-legacy.ts`](./record/team/standings-legacy.ts) | The old store's `standings` upgrade: `migrateStandings`, run by the one door that names a session. |
| [`record/team/name.ts`](./record/team/name.ts) | The take: which name a session answers to, and the pool it draws from (`takeName`, `wearerOf`, `freeNames`, `takenNotice`). |
| [`record/team/round-text.ts`](./record/team/round-text.ts) | What the round and a card's row print: `formatRound`, `roundHeadline`, `roundTally`, `formatDecisions`, `historyLines`, `noRecordOf`, `ranClause`/`landedClause`, `holdingOf`/`holdingLine`, `liveLabelOf`, `withLiveOwner`, `heldSentence`, `teamPhrase`, and the `*_JS` sources. |
| [`record/team/seat.ts`](./record/team/seat.ts) | The seat's record: `SEAT_FILE`/`SEAT_VERSION`, `LEASE_MS`/`RENEW_AFTER_MS`, `SeatLease`/`SeatHolder`/`SeatRead`/`SeatState`/`SeatPlace`/`SeatRefusal`/`SeatWrite`/`SeatFile`/`SeatNamer`, `asSeatLease`/`seatHolderOf`/`sameSeat`/`seatPlaceOf`/`seatState`, the four verbs `readSeat`/`takeSeat`/`renewSeat`/`handSeat`/`dropSeat` with their `takeRefusal`/`holdRefusal`, and `seatStanding`. |
| [`record/team/who.ts`](./record/team/who.ts) | What a session is called, and who a write is made as: `TeamState`/`stateOfRecord`, `TeamStanding`, `SessionName`, `wordOf`, `actorOf`, and `whoAt` over its `WhoSeams`. |
| [`record/team/retirement.ts`](./record/team/retirement.ts) | The retirement document: `TEAM_FILE`, `TeamNames`, `Retirement`, `asTeamNames`, `teamFile`. |
| [`record/team/tab.ts`](./record/team/tab.ts) | The Team tab's rows: `ViewTeammate`, `teammatesOf`, `rosterSignature`, `refusedSuffix`. |
| [`record/session/layout.ts`](./record/session/layout.ts) | The bus's layout: `busPaths`, `BusPaths`, `storedName`. |
| [`record/session/hosts.ts`](./record/session/hosts.ts) | Machine records: `HostRecord`, `HostIdentity`, `readHosts`, `readHostIdentity`, `ensureHostIdentity`. |
| [`record/session/record.ts`](./record/session/record.ts) | A document's shape: `SessionRecord`, `ClaimRecord`, `SessionMode`, the parsers, `claimsWithLiveLabels`, `seenOf`. |
| [`record/session/details.ts`](./record/session/details.ts) | The extensions' half of a record, stored and never read: `SessionDetails`, `MAX_DETAIL_CHARS`, `MAX_DETAIL_KEYS`, `withDetails`. |
| [`record/session/temps.ts`](./record/session/temps.ts) | The debris a crashed writer leaves: `dropStaleTemps`. |
| [`record/team/teammate.ts`](./record/team/teammate.ts) | The team's key on a session: `TEAM_KEY`, `Teammate`, `TeammateRow`, `teammateOf`, `teamPatch`, `namedRows`, `displayName`, `labelOf`. |
| [`record/session/roster.ts`](./record/session/roster.ts) | The bus as rows: `RosterSession`, `recordFacts`, `rosterStateOf`, `SESSION_TTL_MS`, `sessionRow`, `PeerRow`, `peerRowOf`, `peerOf`, `lookupPeer`, `addressable`, `peerNamed`, `peerAlarm`, `ALARM_REASON`. |
| [`record/session/roster-read.ts`](./record/session/roster-read.ts) | The disk: `readRoster`, `readTeam`, `TeamRead`, `TeamReadOptions`. |
| [`record/session/membership.ts`](./record/session/membership.ts) | Membership: `Me`, `Membership`, `MembershipSeams`, `membershipOf`. |
| [`record/session/mail.ts`](./record/session/mail.ts) | The mailbox: `BusMessage`, `MessageKind`, `MAX_MESSAGE_TEXT`, `isBusMessage`, `listArrivals`, `listMessages`, `inboxAsk`, `MAX_SHOWN_ASKS`, `rememberAsks`, `shownAsk`, `ShownAsk`, `WatchMode`, `isWatchMode`, `watchingOf`. |
| [`record/session/ledger.ts`](./record/session/ledger.ts) | Mail counted: `MailLedger`, `readMailLedger`, `untoldIn`, `mailOf`, `refusedIn`, `unaccountedOf`. |
| [`record/session/client.ts`](./record/session/client.ts) | The `session` tool as callers use it: `register`, `unregister`, `peers`, `send`, `claimPaths`, `releasePaths`, `sendOutcome`, `notDeliveredLine`. |
| [`record/session/who.ts`](./record/session/who.ts) | The one identity: `Who`, `sameWho`, `sameWord`, `recordOf`, `labelKey`, `shortId`, `normalizeLabel`, `MAX_LABEL`. |
| [`record/session/self.ts`](./record/session/self.ts) | This process's own session, from the host: `sessionNameOf`, `sessionIdOf`. |
| [`record/goal/record.ts`](./record/goal/record.ts) | Row: `Goal`, `GoalStatus`, `GOAL_STATUSES`, `MAX_OBJECTIVE`, `readGoal`, `isGoal`, `isPursued`, `resolveGoal`. |
| [`record/goal/replay.ts`](./record/goal/replay.ts) | Branch fold: `GOAL_ENTRY_TYPE`, `entryOf`, `lastGoal`. |
| [`record/todo/item.ts`](./record/todo/item.ts) | Row: `TodoItem`, `TodoStatus`, `TODO_STATUSES`, `MAX_TODOS`, `MAX_CONTENT`, `readStatus`, `itemKey`, `isOpen`, `labelOf`. |
| [`record/todo/read.ts`](./record/todo/read.ts) | Boundary: `ListRefusal`, `ListRead`, `readList`, `refusalText`. |
| [`record/todo/replay.ts`](./record/todo/replay.ts) | Fold: `lastList`. |
| [`record/todo/list.ts`](./record/todo/list.ts) | Facts: `Progress`, `progressOf`, `currentItem`, `hasOpen`. |
| [`base/markdown/`](./base/markdown/) | Document: [`base/markdown/README.md`](./base/markdown/README.md), [`base/markdown/scan.ts`](./base/markdown/scan.ts), [`base/markdown/inline.ts`](./base/markdown/inline.ts). |
| [`surface/page/`](./surface/page/) | Assembly: [`surface/page/README.md`](./surface/page/README.md), [`surface/page/atoms.ts`](./surface/page/atoms.ts), [`surface/page/file.ts`](./surface/page/file.ts), [`surface/page/frame.ts`](./surface/page/frame.ts), [`surface/page/names.ts`](./surface/page/names.ts), [`surface/page/theme.ts`](./surface/page/theme.ts), [`surface/page/keys.ts`](./surface/page/keys.ts), [`surface/page/bundle.ts`](./surface/page/bundle.ts), [`surface/page/client-script.ts`](./surface/page/client-script.ts), [`surface/page/markdown-view.ts`](./surface/page/markdown-view.ts), [`surface/page/client/dom.ts`](./surface/page/client/dom.ts), [`surface/page/client/keys.ts`](./surface/page/client/keys.ts), [`surface/page/client/status.ts`](./surface/page/client/status.ts), [`surface/page/client/http.ts`](./surface/page/client/http.ts), [`surface/page/client/base.ts`](./surface/page/client/base.ts). |
| [`surface/stream/`](./surface/stream/) | Wire: [`surface/stream/README.md`](./surface/stream/README.md), [`surface/stream/server.ts`](./surface/stream/server.ts), [`surface/stream/client.ts`](./surface/stream/client.ts). |
| [`surface/web/`](./surface/web/) | The web brand system shared by the browser surfaces: [`surface/web/README.md`](./surface/web/README.md), [`surface/web/tokens.ts`](./surface/web/tokens.ts), [`surface/web/reset.ts`](./surface/web/reset.ts), [`surface/web/media.ts`](./surface/web/media.ts), [`surface/web/components.ts`](./surface/web/components.ts), [`surface/web/components/identity.ts`](./surface/web/components/identity.ts), [`surface/web/components/control.ts`](./surface/web/components/control.ts), [`surface/web/components/panel.ts`](./surface/web/components/panel.ts), [`surface/web/components/outline.ts`](./surface/web/components/outline.ts), [`surface/web/components/listing.ts`](./surface/web/components/listing.ts), [`surface/web/components/code.ts`](./surface/web/components/code.ts), [`surface/web/components/diff.ts`](./surface/web/components/diff.ts), [`surface/web/components/prose.ts`](./surface/web/components/prose.ts), [`surface/web/components/comment.ts`](./surface/web/components/comment.ts), [`surface/web/components/thinking.ts`](./surface/web/components/thinking.ts), [`surface/web/shell.ts`](./surface/web/shell.ts), [`surface/web/sheet.ts`](./surface/web/sheet.ts), [`surface/web/markdown.ts`](./surface/web/markdown.ts) |


## Conventions

- **No dependencies on an extension.** Shared code imports only `node:*`, host
  packages, and other `lib/` modules; extensions import from `lib/`.
- **Inject the host seam.** Modules that need a host capability take a function
  (`RunGit`, `HttpRunner`) rather than the whole `ExtensionAPI`, so the logic is
  testable without a runtime.
- **Constants that must agree across both sides live in `tui/glyphs.ts`** — a
  glyph and the `setStatus` key are one contract, not two literals. Tool names
  shared by an orchestrating tool and the tool it calls — and parameter names
  one extension probes on another — live in `tool-names.ts`.
- **A helper that exists here must be imported, not redefined.**
  `test/shared-helpers.test.ts` fails a top-level extension declaration whose
  name is also exported by `lib/`, and a body copied from `lib/` or from any
  other file — a second extension, a sibling module, or `lib/` itself. A
  deliberate wrapper goes on that test's reasoned exception list; a copy belongs
  here with its declared capability suite.
- **An export is a promise to another module.** A value only its own file reads stays
  private, and when its last importer moves away the `export` goes with it: its row in
  the table above names what another module can reach, not what the file happens to
  declare. No test reads whether an export has an importer, so a review does.
- **A color is a role, not a token.** The rule is
  [`surface/tui/README.md`](./surface/tui/README.md#color-is-a-role), and the primitives are in
  the same file's [`Primitives`](./surface/tui/README.md#primitives): draw through
  [`surface/tui/tokens.ts`](./surface/tui/tokens.ts) (`paint(theme, role, text)`) so a theme swap
  re-skins every surface. `TUI_TOKENS` is the one place a Pi token is named, Pi's
  tool vocabulary (`toolTitle`, `toolOutput`) included — a renderer names the
  role, and a theme that maps the token elsewhere is respected.
