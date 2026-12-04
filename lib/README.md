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
`test/shared-home.test.ts` derives each module's home from the roots that reach
it and fails a module with one owner, naming the ones that still owe a move.

Here the modules also divide by direction, not only by topic: `session/` is the
bus's floor — records, reads and the caller contract; `board/` is the record above
it — the card, its contract, its signature and the files it is written to; `team/`
is the vocabulary above both — the key a record carries, the take, the retirement,
the team's section; and `workflow/` is the domain, with `git/` and `plans/` as the
compute halves it may use. `http/`, `stream/`, `web/`, `tui/`, `diff/` and `browser.ts` are
surfaces none of them may reach — nor may they reach the domain, and an extension
reaches the domain only through the modules its gate lists as public.
`test/layering.test.ts` holds every edge, so the tree stays a ladder rather than
one flat namespace.

| Module | Responsibility |
|---|---|
| [`browser.ts`](./browser.ts) | Opening a page in the default browser: `browserCommand`, `openPageInBrowser`, `urlLauncher`, `launchDetached`, `$BROWSER`. |
| [`core/`](./core/) | The floor: values, text, files and paths. No Pi, no domain word, no surface; `test/layering.test.ts` holds the rungs. |
| [`core/copy.ts`](./core/copy.ts) | Refusal sentences: `overLimit`, `tooManyPaths`, `EMPTY_PATH`, `outsideRepository`. |
| [`core/errors.ts`](./core/errors.ts) | The unknown-throw boundary: `messageOf`, `hasErrorCode`, `attempt`. |
| [`core/html.ts`](./core/html.ts) | `Html`, `raw`, `escaped`. |
| [`core/escape.ts`](./core/escape.ts) | `escapeHtml`: the one HTML text/attribute escape, plus `decodeCodePoint`, one numeric character reference as text. |
| [`core/files.ts`](./core/files.ts) | Documents on disk: `readJson`, `readJsonResult`, `readJsonAs`, `readDocuments`, `listJson`, `writeJsonFile`, `writeJsonAtomic`, `publishNew`, `replaceJson`, `writeTextAtomic`, `tempPathFor`, `ensureDir`, `dropIfEmpty`, `ensurePrivateDir`, `tightenMode`, `fileStamp`, `sameStamp`, `FileStamp`, `DIR_MODE`, `FILE_MODE`. |
| [`core/highlight.ts`](./core/highlight.ts), [`core/highlight-scan.ts`](./core/highlight-scan.ts) | The escape-first tokenizer (`detectLanguage`, `fenceLanguage`, `highlightLines`) for `js/ts`, `json`, `css`, `html`, `shell`, `python`, `java`, `yaml` and `sql`, and the scan budget (`createBudget`, `spendStep`). |
| [`core/lazy.ts`](./core/lazy.ts) | Deferred module loading: `lazy`, `assertDeferredPresent`, `deferredSpecifiers`. |
| [`core/lines.ts`](./core/lines.ts) | `LineSplitter`: a byte-safe splitter for program output, capping an over-long line. Shared by `job`, `watch`, `subagent`. |
| [`core/markdown.ts`](./core/markdown.ts) | A markdown link: `linksIn`, `resolveDocLink`, `withoutTargets`, `rewrittenTarget`, `anchorsIn` — the rule the doc gate and the landing door read. |
| [`core/path.ts`](./core/path.ts) | Path arithmetic and containment: `normalizeTarget`, `posixPath`, `isInside`, `realPathOfNearest`, `isInsideReal`, `lastSegment`, `encodePath`. |
| [`core/pool.ts`](./core/pool.ts) | `mapConcurrent`: one async read per entry, at most `limit` in flight, results in input order. |
| [`core/shell.ts`](./core/shell.ts) | Shell escape rule shared by the worktree isolation and plan-mode git guards: `isShellEscapable` and `hasShellEscape`. |
| [`core/storage.ts`](./core/storage.ts) | Reserved paths: `RESERVED_PATHS`, `ReservedPath`, `StorageHome`, `StorageOwner`. |
| [`core/text.ts`](./core/text.ts) | Text, numbers and the page boundary: `formatTokens`, `formatCount`, `formatDuration`, `formatSize`, `formatAge`, `ageWords`, `parseAge`, `formatToolCount`, `plural`, `namesOf`, `listOf`, `clipText`, `boundedTail`, `stripControlChars`, `sanitize`, `sanitizeLine`, `lineOf`, `MAX_OUTPUT_LINE`, `sanitizeUntrustedLine`, `sanitizeUntrustedText`, `pageSource`, `holeIn`, `pathRef`, `shortenPath`. |
| [`core/timer.ts`](./core/timer.ts), [`core/budget.ts`](./core/budget.ts) | Cancellable timer seams, and one call's own clock: `ArmTimer`, `defaultTimer`, `RepeatTimer`, `defaultInterval`, `abortableSleep`, `createBudget`, `Budget`, `BudgetOptions`, `BudgetExpired`, `withDeadline`, `DeadlineOptions`. |
| [`core/value.ts`](./core/value.ts) | An untrusted value, narrowed: `clampInteger`, `clampNumber`, `cleanString`, `optionalString`, `asBoolean`, `stringList`, `asRecord`, `asNumber`, `memberOf`. |
| [`host/`](./host/) | The Pi contract: tool names and results, the event bus, modes, config, and child processes. |
| [`host/bus-request.ts`](./host/bus-request.ts) | The one-shot request/response over `pi.events`: `BusAnswer`, `BusRequest`, `requestOverBus`, `answerOn`, `ANSWER_BOUND_MS`. |
| [`host/child.ts`](./host/child.ts) | One supervised child: `ChildSlot`, `ChildSink`, `createChildSupervisor`, `KILL_GRACE_MS`. |
| [`host/config.ts`](./host/config.ts) | The `bytefly.json` document and its atomic writers: `loadConfigFile`, `SHARED_CONFIG_FILE`, `configSection`, `configValueAt`, `loadConfigSection`, `configStamp`, `sameConfigStamp`, `ConfigStamp`, `writeConfigFile`, `writeConfigSection`, `writeConfigValue`, `writeConfigValueAt`, `writeConfigValuesAt`, `unsetConfigValueAt`. |
| [`host/effects.ts`](./host/effects.ts) | The surfaces a call can land on, as a vocabulary: `EFFECT_CLASSES`, `EffectClass`. |
| [`host/env.ts`](./host/env.ts) | Env-var contracts: `ENV_ROOT`, `worktreeRoot`, `resolveEffectiveCwd`, `effectiveRealCwd`, `extensionEnablement`, `ENV_DISABLED_EXTENSIONS`. |
| [`host/events.ts`](./host/events.ts) | The inter-extension `pi.events` channels and payloads: `JOB_FINISHED_CHANNEL`, `SUBAGENT_FINISHED_CHANNEL`, `WORKTREE_CHANGED_CHANNEL`, and their event types. |
| [`host/interaction.ts`](./host/interaction.ts) | The remote-interaction channel: `INTERACTION_TURN_KEY`, `markRemoteTurn`, `InteractionChannel`, `setPromptTimeout`, `isRemoteTurn`, `remoteLanguage`, `dialogLanguage`, `supportsCustomUI`, `askHuman`, `timeoutMs`. |
| [`host/mode-entry.ts`](./host/mode-entry.ts) | A mode's entry and its refusals: `READ_ONLY_SUMMARY`, `PLAN_CONSENT`, `planConsent`, `PLAN_ENTER_REQUEST`, `PLAN_TOGGLE_REQUEST`, `PLAN_LEAVE_REQUEST`, `PlanModeRequest`, `isPlanExtensionLoaded`, `requestPlanMode`, `requestPlanToggle`, `requestPlanLeave`, `LeashedMode`, `modeRefusal`. |
| [`host/mode-state.ts`](./host/mode-state.ts) | Plan mode as the branch carries it: `SessionMode`, `SESSION_MODES`, `isSessionMode`, `PLAN_MODE_ENTRY_TYPE`, `lastModeState`, `modeOf`, `isPlanModeEnabled`. |
| [`host/notice.ts`](./host/notice.ts) | The shared transcript notice: `NOTICE_TYPE`, `NoticeDetails`, `NoticeItem`, `noticeMessage`, `isNotice`, `pruneStaleNotices`, `retainNewest`. |
| [`host/pdf.ts`](./host/pdf.ts) | The optional `unpdf` seam shared by `web-access` and `file-read`: `pdfGuidance`, `PdfUnavailableError`, `pdfTextFromResult`, the lazy `extractPdfText`. |
| [`host/teardown.ts`](./host/teardown.ts) | A shutdown that hands the host nothing: `createTeardown`, `TEARDOWN_MS`, `StartHandle`, `CloseOptions`, `Teardown`. |
| [`host/pending.ts`](./host/pending.ts) | The drain's contract: `PENDING_CONTEXT_MARKER`, `PENDING_NUDGE_CHANNEL`, `PENDING_COLLECT_CHANNEL`, `PENDING_SETTLE_CHANNEL`, `PendingBurst`, `PendingCollectEvent`, `PendingSettleEvent`, `pendingText`, `pendingDetails`, `pendingNotice`. |
| [`host/pi-invocation.ts`](./host/pi-invocation.ts) | `getPiInvocation`: how to launch a nested `pi` process, shared by `subagent`. |
| [`host/policy.ts`](./host/policy.ts) | A call's effect: `EFFECTS`, `effectOf`, `classOfTool`, `isClassified`, `WORKSPACE_READERS`, `takesPath`, `isReadCall`, `isBoardWork`, `isSubagentWork`, `isWork`, `isFileWrite`, `stack`, `Mode`, `Judge`, `Policy`. |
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
| [`qr.ts`](./qr.ts) | The QR seam shared by `wechat`'s login and `plan`'s review link: `qrMatrix`, `qrLines`, `qrSvg`. |
| [`diff/`](./diff/) | The change vocabulary a diff page reads, in four modules: [`diff/modes.ts`](./diff/modes.ts), [`diff/parse.ts`](./diff/parse.ts), [`diff/status.ts`](./diff/status.ts), [`diff/render.ts`](./diff/render.ts), [`core/highlight.ts`](./core/highlight.ts) |
| [`git/`](./git/) | Shared git plumbing: [`git/runner.ts`](./git/runner.ts), [`git/read.ts`](./git/read.ts), [`git/index.ts`](./git/index.ts) |
| [`http/`](./http/) | The loopback HTTP layer shared by `file-browse`, `plan` and `board`: [`http/serve.ts`](./http/serve.ts), [`http/mount.ts`](./http/mount.ts), [`http/sink.ts`](./http/sink.ts), [`http/headers.ts`](./http/headers.ts), [`http/response.ts`](./http/response.ts), [`http/compress.ts`](./http/compress.ts), [`http/router.ts`](./http/router.ts), [`http/guard.ts`](./http/guard.ts), [`http/token.ts`](./http/token.ts), [`http/port.ts`](./http/port.ts), [`http/server.ts`](./http/server.ts), [`http/index.ts`](./http/index.ts), [`http/mount.ts`](./http/mount.ts) |
| [`tui/`](./tui/) | The terminal design system shared by every interactive surface, documented in `tui/README.md`: [`tui/README.md`](./tui/README.md), [`tui/tokens.ts`](./tui/tokens.ts), [`tui/glyphs.ts`](./tui/glyphs.ts), [`tui/frame.ts`](./tui/frame.ts), [`tui/rules.ts`](./tui/rules.ts), [`tui/rows.ts`](./tui/rows.ts), [`tui/gauge.ts`](./tui/gauge.ts), [`tui/line-pane.ts`](./tui/line-pane.ts), [`tui/status-controller.ts`](./tui/status-controller.ts), [`tui/dock-screen.ts`](./tui/dock-screen.ts), [`tui/confirm.ts`](./tui/confirm.ts), [`tui/tool.ts`](./tui/tool.ts), [`tui/render-cache.ts`](./tui/render-cache.ts), [`tui/cursor.ts`](./tui/cursor.ts) |
| [`repo-key.ts`](./repo-key.ts) | The per-repository key and its stores: `reposRoot`, `repoStoreDir`, `storeIdOf`, `worktreeRootFor`, `repoKeyOf`, `REPO_KEY_LENGTH`, `repoKeyFor`, `repoIdFor`. |
| [`plans/paths.ts`](./plans/paths.ts) | Where a plan lives and which paths are one: `PLANS_DIR_NAME`, `plansDir`, `isPlanFileName`, `isContainedPlan`, `resolvePlanArg`. |
| [`tui/fit.ts`](./tui/fit.ts) | `usableWidth`, `clip`, `clipLine`, `LineClip`, `padTo`, `cells`, `CellsOptions`, `flowCells`, `label`, `Kind`, `TEXT_POLICY`, `sanitizeFor`, `LABEL_WIDTH`, `BODY_INDENT`, `IndentOptions`, `indentBlockLines`, `bodyLines`, `isBlank`. |
| [`tui/screen-session.ts`](./tui/screen-session.ts) | `withPolledScreen`: mount one `ctx.ui.custom` dock — rails suppressed, a tick through the injected `RepeatTimer`, one teardown — handing it `tui`, `theme`, `requestRender`, `close`, `viewportRows`. Shared by `/jobs`, `/watchers`, `/memory`. |
| [`tui/verbs.ts`](./tui/verbs.ts) | A key's three surfaces and the footer's line: `Verb`, `VerbPress`, `PressRun`, `verbHints`. |
| [`tui/compose.ts`](./tui/compose.ts) | The footer's field: `ComposeState`. |
| [`workflow/`](./workflow/) | The feature board: the record, its lifecycle, the store, and the shapes every surface renders. |
| [`board/card.ts`](./board/card.ts) | The card record and its boundary: `Card`, the field caps, the `normalize*` rules, the id's spelling, `isOwner`, priority, `matchesQuery`, `laneSince`, `CLOSE_BY_INSTRUCTION`. |
| [`board/mark.ts`](./board/mark.ts) | What kind of work a card is, and whether it breaks an existing user: `CARD_TYPES`, `normalizeType`, `normalizeBreaking`, `breakingOf`, `PRIORITIES`, `normalizePriority`, `priorityOf`, `priorityRank`. |
| [`board/pile.ts`](./board/pile.ts) | Reading the pile: `readCard`, `scanPile`. |
| [`board/settings.ts`](./board/settings.ts) | The `board` and `team` sections of `bytefly.json`: `MAX_WIP`, `WipLimits`, `DEFAULT_WIP`, `normalizeWip`, `readWipSettings`, `TeamConfig`, `DEFAULT_TEAM_CONFIG`, `MAX_TEAMMATES`, `normalizeTeamConfig`, `normalizeTeammates`, `readTeamConfig`, `BoardWaiver`, `DEFAULT_WAIVER`, `normalizeWaiver`, `readWaiverSetting`. |
| [`workflow/landing.ts`](./workflow/landing.ts) | Resolving a close's landing: `resolveLanding`, `resolveLanded`, `landingVerdict`, `landingGate`, `landingFor`. |
| [`board/lane.ts`](./board/lane.ts) | The lanes, and the one park: `LANES`, `Lane`, `isLane`, `laneOf`, `Waiting`/`isWaiting`/`normalizeWaiting`, `MAX_WAITING`, `OWNERLESS_LANES`, `terminal`, `pulled`, `laneIndex`. |
| [`board/contract.ts`](./board/contract.ts) | What a card promises: the three fields, the completeness gate, the sign an edit drops. |
| [`board/sign.ts`](./board/sign.ts) | The signature's record — `SignRecord`, `SignKind`, `isSign`, `SignRequest`/`isSignRequest`, `PERSON_LABEL`/`PERSON_SIGN`, `personActor`/`isPerson`, `signWord`, `signMark`/`penMark`, `signedAs`, `PenHand`/`penHand`, and `speaks`/`promiseOf` for which one still speaks. |
| [`workflow/links.ts`](./workflow/links.ts) | The dependency graph: blockers, readiness, dependents, cycles, and one stored edge per link. |
| [`workflow/limits.ts`](./workflow/limits.ts) | The WIP arithmetic and its refusal: `limitOf`, `countIn`, `wipRefusal`, `ownerRefusal`. |
| [`workflow/notice.ts`](./workflow/notice.ts) | The workflow's notices: `composeNotice`, `NOTICES`, `NoticeKind`, `NoticeContext`, `handoffText`, `noticeText`, `offerText`, `actorFor`, `ownerFor`. |
| [`workflow/activity.ts`](./workflow/activity.ts) | The board's activity line: `activityOf`, `ActivityEvent`, `ACTIVITY_LIMIT`, `ACTIVITY_LABEL`, `ACTIVITY_KINDS`. |
| [`workflow/artifact.ts`](./workflow/artifact.ts) | An artifact's refusal: `artifactRefusal`, `artifact`. |
| [`workflow/rules.ts`](./workflow/rules.ts) | The lifecycle as a pure dispatch: `createCard`, `mayOp`, `applyOp`, `closedArchive`, and the write that bumps the revision. |
| [`workflow/steps.ts`](./workflow/steps.ts) | The card operations: `claim`, `assign`, `move`, `shelve`, `note`, `approve`, `review`, `drop`. |
| [`workflow/actions.ts`](./workflow/actions.ts) | The action list, and which of them can change a working tree. |
| [`workflow/door.ts`](./workflow/door.ts) | The store: the piles, `mutate`'s locked re-check, the id allocator, the archive, `refusalFor`, `plansGone`, `staleRuleOn`, `primeRuleGuard`. |
| [`workflow/answer.ts`](./workflow/answer.ts) | The result and the door's contract: `BoardDetails`, `ArchiveOutcome`, `refusal`, `CardOp`, `Prepared`, `ArtifactProof`, `LandingVerdict`, `HolderFact`, `VerifyRun`, `isUntold`. |
| [`workflow/archive.ts`](./workflow/archive.ts) | One archive sweep: `archiveCards`. |
| [`workflow/bound.ts`](./workflow/bound.ts) | The shelf bound a person writes: `shelfWidth`. |
| [`workflow/call.ts`](./workflow/call.ts) | The preamble both tools share: `openCall`. |
| [`workflow/card-dispatch.ts`](./workflow/card-dispatch.ts) | The card's verbs: `runCard`. |
| [`workflow/dispatch.ts`](./workflow/dispatch.ts) | The board's five verbs, dispatched: `runAction`, `ActionInput`. |
| [`workflow/input.ts`](./workflow/input.ts) | A new card's input, bent to the record: `createInput`. |
| [`workflow/land-door.ts`](./workflow/land-door.ts) | The `land` action's door: `landCardDoor`. |
| [`workflow/hand-text.ts`](./workflow/hand-text.ts) | A handoff's words: `formatHandoff`, `formatOffer`. |
| [`workflow/hand.ts`](./workflow/hand.ts) | One card given away: `handCard`. |
| [`workflow/listing.ts`](./workflow/listing.ts) | The reads' answers: `read` the board, `showCard` one card. |
| [`workflow/notices.ts`](./workflow/notices.ts) | A write's notice, delivered and recorded: `deliverNotice`, `settleNotice`. |
| [`workflow/params.ts`](./workflow/params.ts) | Both tools' typed arguments: `BoardParams`, `BoardArgs`, `CardParams`, `CardArgs`. |
| [`workflow/proof.ts`](./workflow/proof.ts) | The plan's proof: `moveProofs`. |
| [`workflow/recipient.ts`](./workflow/recipient.ts) | Who a notice is addressed to: `recipientOf`, `seatRecipient`, `Recipient`. |
| [`workflow/seat-answer.ts`](./workflow/seat-answer.ts) | Handing the seat to a peer: `handAnswer`. |
| [`workflow/row.ts`](./workflow/row.ts) | A card as the transcript prints it: `formatCard`, `formatDropped`, `formatBoard`, `formatArchive`. |
| [`workflow/writes.ts`](./workflow/writes.ts) | One write and the row it prints: `mutate`, `dropCard`, `reclaimOp`, `holderFact`. |
| [`store-paths.ts`](./store-paths.ts) | Moving a store to its repository key: `migrateStoreDir` and its answers. |
| [`board/id.ts`](./board/id.ts) | Card numbering and spelling: `nextCardId`, `canonicalCardId`, `normalizeCardId`, `cardRef`, `cardArg`, `cardRefOf`. |
| [`board/path.ts`](./board/path.ts) | Every name in a board's directory: the three piles, `NEXT_ID_FILE`, `boardPaths`, `boardDirFor`, `presenceDirFor` and a card's `fileNameFor`. |
| [`board/lock.ts`](./board/lock.ts) | The board's write lock: `lockBoard`, `.lock-board`, `LOCK_WAIT_MS`, `LOCK_STALE_MS`. |
| [`board/write.ts`](./board/write.ts) | Publishing one file, and removing one only when proved: `serialize`, `writeCardFile`, `publishCard`, `writeEnded`, `moveCard`, `renameInto`, `sweepTemps`, `removeIfProven`. |
| [`workflow/config.ts`](./workflow/config.ts) | The two sections composed: `BoardConfig`, `DEFAULT_BOARD_CONFIG`, `boardConfig` over it, `boardConfigNow`, and `boardConfigReader`, which re-reads when a document moves. |
| [`workflow/session.ts`](./workflow/session.ts) | The session a call works as: a store per directory, its row's name and seat, `cross`, `primeRules`, `rules`. |
| [`workflow/claims.ts`](./workflow/claims.ts) | The bus's path claims as a card's lane wants them: `holdPaths`, `reclaimHeld`, `releaseFinished`, `reconcileClaims`. |
| [`workflow/join.ts`](./workflow/join.ts) | The session's team standing: `onTeam`, `joinTeam`, `TeamState`, `teamStatus`, `NOT_ON_TEAM`, `createMemberTools`, `solo`. |
| [`workflow/leave.ts`](./workflow/leave.ts) | Getting off the team: `leaveBlockers`, `forgetSlot`, `leaveTeam`, `LeaveDoor`, `LeaveFacts`, `formatStillOn`, `formatReleased`. |
| [`workflow/seat-lease.ts`](./workflow/seat-lease.ts) | Who holds the seat, until when, the writes, and `seatStanding` the live read `who()` dresses an actor with. |
| [`workflow/standings-legacy.ts`](./workflow/standings-legacy.ts) | The one-shot migration off `standings/`: `readLegacy`, `migrateStandings`. |
| [`workflow/signs.ts`](./workflow/signs.ts) | The ask and the presentation: `signOfLane`, `liveRequest`, `requestRefusal`, `answered`, `presentGate`, `present`. |
| [`workflow/decide.ts`](./workflow/decide.ts) | The pen answering a parked card. |
| [`workflow/lead.ts`](./workflow/lead.ts) | The gate ladder: who may move, sign, waive or reclaim, and the hand `penRefusal` refuses for. |
| [`workflow/land-subject.ts`](./workflow/land-subject.ts) | A landing's words, and the release's: `landScope`, `landScopeProblem`, `landTitle`, `landSubject`. |
| [`workflow/verb.ts`](./workflow/verb.ts) | Which verb runs: `LANDING_SOURCES`, `verbFingerprint`, `loadLandingVerb`, and the `LandingVerb` it hands the landing. |
| [`workflow/git-call.ts`](./workflow/git-call.ts) | One git answer, folded: `Call`, `GitCall`, `short`, `firstLine`. |
| [`workflow/land.ts`](./workflow/land.ts) | The landing verb: `landCard`, `parseNumstat`, `RunGit`. |
| [`workflow/stale-rule.ts`](./workflow/stale-rule.ts) | `RULE_SOURCES`, `digestOf`, `staleRule`. |
| [`workflow/suite-declarations.ts`](./workflow/suite-declarations.ts) | What a merge may delete: `declaredSuites`, `EXTENSION_SUITES`, `suiteFileOf`, `SuiteOwner`, `DeclaredSuite`, `withoutComments`, `literalBody`, `extensionGroups`. |
| [`workflow/round.ts`](./workflow/round.ts) | The lead's round: `gateOf`, `ready`, `unassigned`. |
| [`workflow/round-text.ts`](./workflow/round-text.ts) | The round's lines: `formatDecisions`, `historyLines`, `SCREEN_REFS`, `withLiveOwner`, `teamPhrase`. |
| [`workflow/skipped.ts`](./workflow/skipped.ts) | The sentence for the card files a board refused. |
| [`team/name.ts`](./team/name.ts) | The take: which name a session answers to, and the pool it draws from (`takeName`, `wearerOf`, `freeNames`, `takenNotice`). |
| [`team/retirement.ts`](./team/retirement.ts) | The retirement document: `TEAM_FILE`, `TeamNames`, `Retirement`, `asTeamNames`, `teamFile`. |
| [`workflow/team-retired.ts`](./workflow/team-retired.ts) | The retirement record: `readNames`, `retireName`, and the one locked write it takes. |
| [`team/tab.ts`](./team/tab.ts) | The Team tab's rows: `ViewTeammate`, `teammatesOf`, `rosterSignature`, `refusedSuffix`. |
| [`workflow/view.ts`](./workflow/view.ts) | The page's snapshot, and `laneFacts`: one lane as a surface reads it. |
| [`workflow/page-pointer.ts`](./workflow/page-pointer.ts) | How a session finds a page already serving, and proves a stale note dead. |
| [`workflow/verify.ts`](./workflow/verify.ts) | The acceptance command a contract names, and the run a spot-check records: `runVerification`, `verifiedCommand`, `verifySpotCheck`, `shaOf`. |
| [`workflow/tone.ts`](./workflow/tone.ts) | The lane and decision-row words, their colour, and their order. |
| [`workflow/reason.ts`](./workflow/reason.ts) | Why a card sits where it does, in one sentence. |
| [`session/layout.ts`](./session/layout.ts) | The bus's layout: `busPaths`, `BusPaths`, `storedName`. |
| [`session/hosts.ts`](./session/hosts.ts) | Machine records: `HostRecord`, `HostIdentity`, `readHosts`, `readHostIdentity`, `ensureHostIdentity`. |
| [`session/record.ts`](./session/record.ts) | A document's shape: `SessionRecord`, `ClaimRecord`, `SessionMode`, the parsers, `claimsWithLiveLabels`, `seenOf`. |
| [`session/details.ts`](./session/details.ts) | The extensions' half of a record, stored and never read: `SessionDetails`, `MAX_DETAIL_CHARS`, `MAX_DETAIL_KEYS`, `withDetails`. |
| [`session/temps.ts`](./session/temps.ts) | The debris a crashed writer leaves: `dropStaleTemps`, `TEMP_TTL_MS`. |
| [`team/teammate.ts`](./team/teammate.ts) | The team's key on a session: `TEAM_KEY`, `Teammate`, `TeammateRow`, `teammateOf`, `teamPatch`, `namedRows`, `displayName`, `labelOf`. |
| [`session/roster.ts`](./session/roster.ts) | The bus as rows: `readRoster`, `RosterSession`, `readTeam`, `recordFacts`, `rosterStateOf`, `SESSION_TTL_MS`, `sessionRow`, `PeerRow`, `peerRowOf`, `peerOf`, `lookupPeer`, `addressable`, `peerNamed`, `peerAlarm`, `ALARM_REASON`. |
| [`session/membership.ts`](./session/membership.ts) | Membership: `Me`, `Membership`, `MembershipSeams`, `membershipOf`. |
| [`session/mail.ts`](./session/mail.ts) | The mailbox: `BusMessage`, `MessageKind`, `MAX_MESSAGE_TEXT`, `isBusMessage`, `listArrivals`, `listMessages`, `inboxAsk`, `MAX_SHOWN_ASKS`, `rememberAsks`, `shownAsk`, `ShownAsk`, `WatchMode`, `isWatchMode`, `watchingOf`. |
| [`session/ledger.ts`](./session/ledger.ts) | Mail counted: `MailLedger`, `readMailLedger`, `untoldIn`, `mailOf`, `refusedIn`, `unaccountedOf`. |
| [`session/client.ts`](./session/client.ts) | The `session` tool as callers use it: `register`, `unregister`, `peers`, `send`, `claimPaths`, `releasePaths`, `sendOutcome`, `notDeliveredLine`. |
| [`session/who.ts`](./session/who.ts) | The one identity: `Who`, `sameWho`, `sameWord`, `recordOf`, `labelKey`, `shortId`, `normalizeLabel`, `MAX_LABEL`. |
| [`session/self.ts`](./session/self.ts) | This process's own session, from the host: `sessionNameOf`, `sessionIdOf`. |
| [`goal/record.ts`](./goal/record.ts) | Row: `Goal`, `GoalStatus`, `GOAL_STATUSES`, `MAX_OBJECTIVE`, `readGoal`, `isGoal`, `isPursued`, `resolveGoal`. |
| [`goal/replay.ts`](./goal/replay.ts) | Branch fold: `GOAL_ENTRY_TYPE`, `entryOf`, `lastGoal`. |
| [`todo/item.ts`](./todo/item.ts) | Row: `TodoItem`, `TodoStatus`, `TODO_STATUSES`, `MAX_TODOS`, `MAX_CONTENT`, `readStatus`, `itemKey`, `isOpen`, `labelOf`. |
| [`todo/read.ts`](./todo/read.ts) | Boundary: `ListRefusal`, `ListRead`, `readList`, `refusalText`. |
| [`todo/replay.ts`](./todo/replay.ts) | Fold: `lastList`. |
| [`todo/list.ts`](./todo/list.ts) | Facts: `Progress`, `progressOf`, `currentItem`, `hasOpen`. |
| [`markdown/`](./markdown/) | Document: [`markdown/README.md`](./markdown/README.md), [`markdown/scan.ts`](./markdown/scan.ts), [`markdown/inline.ts`](./markdown/inline.ts). |
| [`page/`](./page/) | Assembly: [`page/README.md`](./page/README.md), [`page/atoms.ts`](./page/atoms.ts), [`page/names.ts`](./page/names.ts), [`page/theme.ts`](./page/theme.ts), [`page/keys.ts`](./page/keys.ts), [`page/bundle.ts`](./page/bundle.ts), [`page/client-script.ts`](./page/client-script.ts), [`page/client/dom.ts`](./page/client/dom.ts), [`page/client/keys.ts`](./page/client/keys.ts), [`page/client/status.ts`](./page/client/status.ts), [`page/client/http.ts`](./page/client/http.ts), [`page/client/base.ts`](./page/client/base.ts). |
| [`stream/`](./stream/) | Wire: [`stream/README.md`](./stream/README.md), [`stream/server.ts`](./stream/server.ts), [`stream/client.ts`](./stream/client.ts). |
| [`web/`](./web/) | The web brand system shared by the browser surfaces: [`web/README.md`](./web/README.md), [`web/tokens.ts`](./web/tokens.ts), [`web/reset.ts`](./web/reset.ts), [`web/media.ts`](./web/media.ts), [`web/components.ts`](./web/components.ts), [`web/contrast.ts`](./web/contrast.ts), [`web/components/identity.ts`](./web/components/identity.ts), [`web/components/control.ts`](./web/components/control.ts), [`web/components/panel.ts`](./web/components/panel.ts), [`web/components/listing.ts`](./web/components/listing.ts), [`web/components/code.ts`](./web/components/code.ts), [`web/components/prose.ts`](./web/components/prose.ts), [`web/components/comment.ts`](./web/components/comment.ts), [`web/shell.ts`](./web/shell.ts), [`web/sheet.ts`](./web/sheet.ts) |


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
  [`design-system.md`](../docs/design-system.md#color-is-a-role) and the primitives are in
  [`tui/README.md`](./tui/README.md#color-roles): draw through
  [`tui/tokens.ts`](./tui/tokens.ts) (`paint(theme, role, text)`) so a theme swap
  re-skins every surface. `TUI_TOKENS` is the one place a Pi token is named, Pi's
  tool vocabulary (`toolTitle`, `toolOutput`) included — a renderer names the
  role, and a theme that maps the token elsewhere is respected.
