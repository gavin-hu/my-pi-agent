# lib — shared extension helpers

Small modules imported by two or more extensions. Pi loads each extension with
an **isolated module cache**, so these are *value-only* libraries: pure
functions, constants, and classes. Never keep cross-extension state here — a
module-level variable would have one copy per extension, not one shared copy.
Avoid a module-scope `let`, `var`, `Map`, `WeakMap`, or empty array here. The one deliberate
exception for state that must be shared across those caches is [`host/process-state.ts`](./host/process-state.ts),
which files it under a typed process-wide slot; the event-bus pattern in `rails.ts` keeps its
state in the caller's closure instead.

This directory sits outside `extensions/` on purpose: nothing here is a
loadable extension entrypoint, and every module is a contract shared *between*
extensions rather than private to one. A helper used by only one extension
belongs in that extension instead — see `extensions/web-access/http.ts` and
`extensions/plan/plan-files.ts` — and that is the rule: each module's home is derived from
the roots that reach it, and a module with one owner moves to it.

Here the modules divide by layer, and the layer is the path. `base/` is the floor — values, text,
paths and the escape-first tokenizers — and it is *pure*: no Pi and no I/O, so it is the one part of
this library that could be lifted out of the package whole. `host/` is above it, and it holds the
machine as well as the runtime: tool names and results, the event bus, modes, config, files, timers,
child processes and git. `record/` is what the record is made of, ordered inside itself one rung per
subject: `session/`, the minimal session identity base tools need (the label contract and its identity
rules), then `store/`, the disk those records are written to, then the session's own `goal/`, `todo/`
and `plans/` together, then `workflow/`, base's own verbs and repository state. The
board, round and bus records live in the team pack under
`packages/pi-bytefly-team/extensions/team/` (`board/`, `session/`, `roster/`).
`record/` itself has no rung: every module sits in one, so a file left directly there is in no
layer at all — the failure a reader should see. `surface/` is what renders, serves or launches: `tui/`,
`web/`, `page/`, `http/`, `stream/`, `diff/`, `markdown/`, `browser.ts` and `qr.ts`.
The layers are the paths themselves, so a module's import direction is its own location rather than
a row in a table.

## Contribution contracts

Base never imports or names a facet: `@gavin-hu/pi-bytefly` installs and tests on its own, and
`packages/pi-bytefly/extensions/pack-boundary.test.ts` holds that with an empty allowlist — no
sibling package import or facet name in base source, no sibling-directory read in base tests. The
facet packs build on base's `lib/` subpaths and contribute through contracts in this directory,
answered over `pi.events` so each pack keeps its own module cache and an absent facet simply
contributes nothing:

- [`host/policy/contribution.ts`](./host/policy/contribution.ts) — effect rows, verb tables,
  plan-mode rules and routing exemptions; the effect class for a write to shared records in the
  agent directory is `record` ([`host/effects.ts`](./host/effects.ts)).
- [`host/policy/mode-provider.ts`](./host/policy/mode-provider.ts) — active modes and gate ownership
  over the bus; [`host/policy/ask.ts`](./host/policy/ask.ts) — the shared ask gate.
- [`host/sandbox.ts`](./host/sandbox.ts) — the optional sandbox provider status the capability block
  reports (`none` unless a provider answers).
- [`host/settings.ts`](./host/settings.ts) — declarative rows in `/bytefly`.
- [`host/readiness.ts`](./host/readiness.ts) — a facet's row in project readiness.
- [`host/artifacts.ts`](./host/artifacts.ts) — the held/landed protocol between a base store and a
  facet that records the artifact's use; [`host/artifact-marks.ts`](./host/artifact-marks.ts) keeps
  the held names a facet wrote in the store so a sweep with no provider loaded still spares them.
- [`surface/tui/footer-slot.ts`](./surface/tui/footer-slot.ts) — footer cells and their refresh.

Base owns the neutral contracts, its own tools, settings and records; a facet owns its tools,
records, config sections, pages and the contributions above. With no facet loaded every collect
answers empty and the base loop runs solo; with facets loaded base never reads their directories.

| Module | Responsibility |
|---|---|
| [`surface/browser.ts`](./surface/browser.ts) | Opening a page in the default browser: `browserCommand`, `openPageInBrowser`, `openPageFor`, `urlLauncher`, `launchDetached`, `$BROWSER`. |
| [`base/`](./base/) | The floor: values, text and paths. No Pi, no I/O, no domain word, no surface; the layer order holds the rungs. |
| [`base/copy.ts`](./base/copy.ts) | Refusal sentences: `overLimit`, `tooManyPaths`, `EMPTY_PATH`, `outsideRepository`. |
| [`base/theme.ts`](./base/theme.ts) | A theme document, its resolution and the colour arithmetic: `Appearance`, `ThemeDocument`/`ThemeFile`, `asThemeDocument`, `resolve`, `ink`, `inkOn`, `isHex`, `channels`, `linear`, `luminance`, `ratio`, `mix`, `withAlpha`, `hue`/`hueGap`, `oklab`/`distance`, and `simulate` for a deuteranope or protanope reader. The palette law and the face suite measure with it; `surface/web/tokens.ts` reads the themes' `web-*` vars directly. |
| [`base/errors.ts`](./base/errors.ts) | The unknown-throw boundary: `messageOf`, `hasErrorCode`, `attempt`. |
| [`base/html.ts`](./base/html.ts) | `Html`, `raw`, `escaped`. |
| [`base/escape.ts`](./base/escape.ts) | `escapeHtml`: the one HTML text/attribute escape, plus `decodeCodePoint`, one numeric character reference as text. |
| [`host/files.ts`](./host/files.ts) | Documents on disk: `readJson`, `readJsonResult`, `readJsonAs`, `readDocuments`, `listJson`, `writeJsonFile`, `writeJsonAtomic`, `publishNew`, `replaceJson`, `writeTextAtomic`, `tempPathFor`, `ensurePrivateDir`, `tightenMode`, `fileStamp`, `sameStamp`, `FileStamp`, `DIR_MODE`, `FILE_MODE` (owner-only modes are POSIX-only; sync and async atomic writers share the Windows rename retry). |
| [`host/themes.ts`](./host/themes.ts) | The shipped theme files on disk: `shippedThemes`, `defaultShippedTheme`, `ShippedTheme`. |
| [`base/highlight.ts`](./base/highlight.ts), [`base/highlight-scan.ts`](./base/highlight-scan.ts), [`base/highlight/`](./base/highlight/) | The escape-first tokenizer: the entry is `highlightLines`' dispatch, `detectLanguage`/`fenceLanguage` answer for a file or a fence, `createBudget`/`spendStep` are the scan budget, and one module per language scans. |
| [`base/highlight/markup.ts`](./base/highlight/markup.ts) | The token vocabulary and the emitter five scans share: `TokenClass`, `ScanState`, `createState`, `span`. |
| [`base/highlight/carry.ts`](./base/highlight/carry.ts) | The two carried tokens every scan reads: `quoteRun`, `commentRun`. |
| [`base/highlight/languages.ts`](./base/highlight/languages.ts) | Which tokenizer a file or a fence asks for: `HighlightLanguage`, `detectLanguage`, `fenceLanguage`. |
| [`base/highlight/clike.ts`](./base/highlight/clike.ts) | The C-like scan, `scanCLike`, and the `js`/`ts`/`json`/`java` tables it reads. |
| [`base/highlight/css.ts`](./base/highlight/css.ts) | The `css`/`scss`/`sass`/`less` scan, `scanCss`, which reads brace depth across lines. |
| [`base/highlight/html.ts`](./base/highlight/html.ts) | The `html`/`xml`/`vue`/`svelte` scan: `scanHtml`. |
| [`base/highlight/shell.ts`](./base/highlight/shell.ts) | The `sh`/`bash`/`zsh` scan, `scanShell`: quotes are per line, heredocs are not parsed. |
| [`base/highlight/python.ts`](./base/highlight/python.ts) | The Python scan, `scanPython`: a triple-quoted string carries across lines. |
| [`base/highlight/yaml.ts`](./base/highlight/yaml.ts) | The YAML scan, `scanYaml`: a key before `:` is a property, and no block scalar is carried. |
| [`base/highlight/sql.ts`](./base/highlight/sql.ts) | The SQL scan, `scanSql`: case-insensitive keywords, `--` and block comments. |
| [`host/lazy.ts`](./host/lazy.ts) | Deferred module loading and its freshness: `lazy`, `lazySeam`, `digestOfFiles` (a list of paths, in order), `keyedSpecifier` (the relative `./x.ts?v=<digest>` a second evaluation is imported under), `loadOrRepair`, `moduleGone`. |
| [`base/path.ts`](./base/path.ts) | Path arithmetic and containment: `normalizeTarget`, `posixPath`, `isInside`, `lastSegment`, `encodePath`. |
| [`base/project.ts`](./base/project.ts) | Pure project-readiness model: `ProjectRepo`, `PROJECT_SECTION`, `PROJECT_CHECK_KEY`, `MAX_PROJECT_CHECK`, `normalizeProjectCheck`, `ProjectCheck`, `ProjectFacts`, `ReadinessAction`, `ReadinessItem`, `ProjectReadiness`, `evaluateReadiness`. |
| [`base/pool.ts`](./base/pool.ts) | `mapConcurrent`: one async read per entry, at most `limit` in flight, results in input order. |
| [`base/page-source.ts`](./base/page-source.ts) | The splice boundary: how a function's body crosses into a page's bundle — `pageSource`, `moduleSource`, `holeIn`. |
| [`base/text.ts`](./base/text.ts) | Text and numbers as a renderer shows them, with the `*_JS` copies of the bodies that cross into a page: `formatTokens`, `formatCount`, `formatDuration`, `formatSize`, `formatAge`, `ageWords`, `parseAge`, `formatToolCount`, `plural`, `namesOf`, `listOf`, `clipText`, `boundedTail`, `stripControlChars`, `sanitize`, `sanitizeLine`, `lineOf`, `MAX_OUTPUT_LINE`, `sanitizeUntrustedLine`, `sanitizeUntrustedText`, `pathRef`, `shortenPath`, `posixPath`. |
| [`host/timer.ts`](./host/timer.ts), [`host/budget.ts`](./host/budget.ts) | Cancellable timer seams, and one call's own clock: `ArmTimer`, `defaultTimer`, `RepeatTimer`, `defaultInterval`, `abortableSleep`, `createBudget`, `Budget`, `BudgetOptions`, `BudgetExpired`, `withDeadline`, `DeadlineOptions`. |
| [`base/value.ts`](./base/value.ts) | An untrusted value, narrowed: `clampInteger`, `clampNumber`, `cleanString`, `optionalString`, `asBoolean`, `stringList`, `asRecord`, `asNumber`, `memberOf`. |
| [`host/`](./host/) | The Pi contract and the machine: tool names and results, the event bus, modes, config, child processes, files, timers and git. |
| [`host/real-path.ts`](./host/real-path.ts) | The symlink-resolving answers the guards share: `realPathOfNearest`, `isInsideReal`. |
| [`host/project.ts`](./host/project.ts) | Read-only project probes: `loadProjectConfig`, `instructionFileAt`, `probeRepo`, `detectCheckCommand`. |
| [`host/shell.ts`](./host/shell.ts) | Shell command grammar over its facts only: `isShellEscapable`, `hasShellEscape`, `ShellWord`/`ShellSegment`/`Redirect`, `isAssignment`, `splitShellSegments`/`splitSegments`, `tokenizeShell`/`wordsOf`, `stripHeredocs`, `bare`, `normalizeShellSegment`, `nestedShellBodies`, `redirectionTargets`, `SHELL_INTERPRETERS`/`SHELL_WRAPPERS`, `unwrapShellCommand`. |
| [`host/executable.ts`](./host/executable.ts) | Finding an executable without spawning it: `findExecutable` — the PATH walk over directories, Windows' `PATHEXT` names and the executable bit that git, codegraph and job share; `pathDirs` reads `PATH`/`Path`; `windowsPowerShell` resolves the toast's PowerShell (`powershell`, then `pwsh`). |
| [`host/platform.ts`](./host/platform.ts) | The host's platform facts and the choices built on them: `hostPlatform`, `isWsl`, `ShellFlavor`, `pathFold`, `systemRoots`, `tempCandidates`, `spawnShell`, `preferredShell`, `fileModesEnforced`, `startTokenCommands`, `OpenCommand`, `urlOpener`, `fileOpener`. |
| [`host/bus-request.ts`](./host/bus-request.ts) | The one-shot request/response over `pi.events`: `BusAnswer`, `requestOverBus`, `answerOn`. |
| [`host/config.ts`](./host/config.ts) | The `bytefly.json` document and its atomic writers: `loadConfigFile`, `SHARED_CONFIG_FILE`, `configSection`, `configValueAt`, `loadConfigSection`, `configStamp`, `sameConfigStamp`, `ConfigStamp`, `writeConfigFile`, `writeConfigValueAt`, `writeConfigValuesAt`, `unsetConfigValueAt`. |
| [`host/effects.ts`](./host/effects.ts) | The surfaces a call can land on, as a vocabulary: `EffectClass` (`none`, `session`, `record`, `tree`, `remote`, `process`), `PathScope`, `ProcessOrigin`, `EffectAtom` and `atomLabel`. |
| [`host/environment.ts`](./host/environment.ts) | The process environment: `withProcessEnv`, `ENV_DISABLED_EXTENSIONS`, `ENV_CAPABILITY_PROFILE`, `isExtensionEnabled`, `isExtensionAreaEnabled`, `isOffline`. |
| [`host/worktree.ts`](./host/worktree.ts) | Worktree isolation: `ENV_ROOT`, `ENV_BRANCH`, `ENV_CHECKOUT`, `ENV_GIT_READ_ONLY`, `WorktreeBinding`, `bindWorktree`, `clearWorktreeBinding`, `worktreeRoot`, `worktreeIsolated`, `worktreeBranch`, `resolveEffectiveCwd`, `effectiveCwdOf`, `checkoutRoot`, `linkedWorktreeCheckout`, `effectiveRealCwd`. |
| [`host/session-context.ts`](./host/session-context.ts) | The minimal session context: `SessionContextLike`, `sessionIdOf`. |
| [`host/channel.ts`](./host/channel.ts) | One typed event-bus channel: `defineChannel`, `Channel`, `Decoded`, `AddPayload`, and the shared payload helpers `isRecord`, `accepted`, `refused`, `decodeVoid`, `decodeAddPayload`, `collectOver`, `answerWith`. |
| [`host/process-state.ts`](./host/process-state.ts) | Typed process-wide slots that survive Pi's isolated module caches: `processSlot`. |
| [`host/events.ts`](./host/events.ts) | The inter-extension `pi.events` channels, typed channel objects and payloads: `POLICY_CONTRIBUTION_CHANNEL`, `POLICY_MODE_CHANNEL`, `POLICY_GATE_CHANNEL`, `SETTINGS_CONTRIBUTION_CHANNEL`, `SANDBOX_PROVIDER_CHANNEL`, `READINESS_COLLECT`, `PENDING_NUDGE`, `PENDING_COLLECT`, `PENDING_SETTLE`, `JOB_FINISHED`, `SUBAGENT_FINISHED`, `WORKTREE_CHANGED`, and their event types. |
| [`host/artifacts.ts`](./host/artifacts.ts) | The neutral artifact protocol: `ARTIFACT_HELD_CHANNEL`, `ARTIFACT_LANDED_COLLECT_CHANNEL`, `ARTIFACT_LANDED_CHANNEL`, their payloads, `readArtifactLanded`, and the collect/answer helpers. |
| [`host/artifact-marks.ts`](./host/artifact-marks.ts) | The held-marks dotfile a store carries: `ARTIFACT_HELD_MARKS_FILE`, `artifactMarksPath`, `readArtifactHeldMarks`, `writeArtifactHeldMarks`. |
| [`host/readiness.ts`](./host/readiness.ts) | The readiness contribution contract: `collectReadinessContributions`, `registerReadinessContribution`. |
| [`host/settings.ts`](./host/settings.ts) | The settings contribution contract: `SettingsContribution`, `SettingRowContribution`, `SettingValidation`, `collectSettingsContributions`, `registerSettingsContribution`. |
| [`host/sandbox.ts`](./host/sandbox.ts) | The optional sandbox provider status: `SANDBOX_PROVIDER_CHANNEL`, `SandboxProvider`, `SandboxProviderEvent`, `collectSandboxBackend`, `registerSandboxProvider`. |
| [`host/interaction.ts`](./host/interaction.ts) | The remote-interaction channel: `INTERACTION_TURN_KEY`, `markRemoteTurn`, `InteractionChannel`, `remoteChannel`, `isRemoteTurn`, `dialogLanguage`, `supportsCustomUI`, `askHuman`. |
| [`host/mode-entry.ts`](./host/mode-entry.ts) | A mode's entry and its refusals: `READ_ONLY_SUMMARY`, `planEnterOptions`, `planConsent`, `PLAN_TOGGLE_REQUEST`, `PLAN_LEAVE_REQUEST`, `PlanModeRequest`, `isPlanExtensionLoaded`, `requestPlanToggle`, `requestPlanLeave`, `modeRefusal`. |
| [`host/mode-state.ts`](./host/mode-state.ts) | Plan mode as the branch carries it: `SessionMode`, `PLAN_MODE_ENTRY_TYPE`, `lastModeState`, `modeOf`, `isPlanModeEnabled`. |
| [`host/notice.ts`](./host/notice.ts) | The shared transcript notice: `NOTICE_TYPE`, `NoticeDetails`, `NoticeItem`, `noticeMessage`, `isNotice`, `pruneStaleNotices`, `retainNewest`. |
| [`host/pdf.ts`](./host/pdf.ts) | The optional `unpdf` seam shared by `web-access` and `file-read`: the lazy `extractPdfText`. |
| [`host/teardown.ts`](./host/teardown.ts) | A shutdown that hands the host nothing: `createTeardown`, `StartHandle`, `Teardown`. |
| [`host/policy.ts`](./host/policy.ts) | A call's effect and its modes: `EFFECTS`, `effectOf`, `classOfTool`, `isClassified`, `WORKSPACE_READERS`, `takesPath`, `isWork`, `isFileWrite`, `supportsReadOnlyDelegation`, `pinReadOnlyDelegation`, `pinReadOnlySubagent`, `buildPolicyTable`, `collectPolicyContributions`, `registerPolicyContribution`, `collectPolicyModes`, `registerPolicyMode`, `policyGatePresent`, `registerPolicyGate`, `POLICY_CONTRIBUTION_CHANNEL`, `POLICY_MODE_CHANNEL`, `POLICY_GATE_CHANNEL`, `PolicyContribution`, `PolicyModeContribution`, `PolicyModeContributionEvent`, `stack`, `TIER_ORDER`, `Mode`, `ModeJudge`, `Rule`, `Tier`, `Policy`, `Verdict`, `ToolInfo`, `ToolLookup`, `notReadOnly`, `Effect`, `AskGate`, `AskGateOptions`, `ASK_CHOICES`, `ASK_DENY_REPO_CHOICE`, `ASK_DENY_SESSION_CHOICE`, `ASK_ENTRY`, `ASK_ONCE_CHOICES`, `ASK_REPO_CHOICE`, `allowedKeys`, `deniedKeys`, `createAskGate`, `declinedReason`, `unanswerableReason`. |
| [`host/policy/`](./host/policy/) | The policy kit, re-exported by [`host/policy.ts`](./host/policy.ts): [`host/policy/effect-table.ts`](./host/policy/effect-table.ts) (the effect table, path and work questions, delegation pin), [`host/policy/mode-stack.ts`](./host/policy/mode-stack.ts) (tiers, rules, door, judge, prefix and `stack`), [`host/policy/contribution.ts`](./host/policy/contribution.ts) (the contribution contract, its channel and payload, and `buildPolicyTable`), [`host/policy/mode-provider.ts`](./host/policy/mode-provider.ts) (active-mode and gate-ownership collection), [`host/policy/ask.ts`](./host/policy/ask.ts) (the shared ask gate and session decision entries) and [`host/policy/verbs.ts`](./host/policy/verbs.ts) (the verb-table shape, its readers, and base's `GIT_ACTIONS`/`GIT_VERBS` table). |
| [`host/routing.ts`](./host/routing.ts) | Which tool owns a shell-shaped job: `ROUTES`, `ROUTE_EXEMPT`, `GIT_SHELL_VERBS`/`GIT_SHELL_EXCEPTIONS`, `CODEGRAPH_SHELL_VERBS`, `routeOf`, `routeRule`, `routeRules`, `routeNudge`. |
| [`host/rails.ts`](./host/rails.ts) | Above-editor widget ordering (`goal` → `todo`) and dock-screen suppression, carried on `pi.events`. |
| [`host/pending-source.ts`](./host/pending-source.ts) | The drain's source half: `registerPendingChannel`, `PendingSourceRuntime` — arm, answer, settle. |
| [`host/serve-config.ts`](./host/serve-config.ts) | The `serve` section of `bytefly.json`: `ServeConfig`, `DEFAULT_SERVE_CONFIG`, `normalizeServeConfig`, `loadServeConfig`. |
| [`host/spawn.ts`](./host/spawn.ts) | Spawning and killing a process tree: `SpawnedProcess`, `SpawnFn`, `KillTreeFn`, `spawnOptions`, `DetachedSpawnOptions`, `detachedSpawnOptions`, `killPlan`, `applyKillPlan`, `killChildTree`, `isPidAlive`, `startTokenOf` (`ps` on POSIX, PowerShell/pwsh on Windows), `defaultSpawn`, `defaultKillTree` (its Windows kill seam spawns asynchronously; every spawn hides its Windows console window). |
| [`host/stray-fields.ts`](./host/stray-fields.ts) | Stray-field refusal: `ActionFields` and `strayField`. |
| [`host/tool-names.ts`](./host/tool-names.ts) | Tool names two extensions must agree on, so a rename breaks the build. |
| [`host/tool-result.ts`](./host/tool-result.ts) | Tool results and their details: `textResult`, `failedResult`, `toolError`, `errorResult`, `toolResultDetails`, `mirrorOf`, `mirrorResult`. |
| [`host/tool-schema.ts`](./host/tool-schema.ts) | The tool-schema helpers: `StringEnum`. |
| [`host/tool-search.ts`](./host/tool-search.ts) | The deferred-tool door: `ToolDiscoveryHost`, `ensureDeferredToolSearch` — activate `tool_search` when a deferred tool is registered, or the deferred tools directly when the host has none. |
| [`host/usage.ts`](./host/usage.ts) | Usage counters: `USAGE_COUNTERS`, `UsageCounts`, `zeroUsage`. |
| [`host/git/`](./host/git/) | Shared git plumbing: [`host/git/runner.ts`](./host/git/runner.ts), [`host/git/probe.ts`](./host/git/probe.ts) (zero-spawn checks: `insideRepository`, `gitOnPath`, `hasGitPointerFile`), [`host/git/read.ts`](./host/git/read.ts) (read-only queries, `RepoHint`), [`host/git/activate.ts`](./host/git/activate.ts) (repository activation: `ActivationAnswer`, `excludePiDir`, `hasAnyCommit`, `ensureBaselineCommit`, `initializeRepository`), [`host/git/index.ts`](./host/git/index.ts) |
| [`surface/http/`](./surface/http/) | The served-page kit shared by `codebase`, `plan` and `board`: [`surface/http/index.ts`](./surface/http/index.ts) (the barrel), [`surface/http/mount.ts`](./surface/http/mount.ts), [`surface/http/headers.ts`](./surface/http/headers.ts), [`surface/http/response.ts`](./surface/http/response.ts), [`surface/http/router.ts`](./surface/http/router.ts), [`surface/http/guard.ts`](./surface/http/guard.ts), [`surface/http/token.ts`](./surface/http/token.ts) |
| [`surface/tui/`](./surface/tui/) | The terminal design system shared by every interactive surface, documented in `tui/README.md`: [`surface/tui/README.md`](./surface/tui/README.md), [`surface/tui/tokens.ts`](./surface/tui/tokens.ts), [`surface/tui/glyphs.ts`](./surface/tui/glyphs.ts), [`surface/tui/screen.ts`](./surface/tui/screen.ts), [`surface/tui/frame.ts`](./surface/tui/frame.ts), [`surface/tui/dock.ts`](./surface/tui/dock.ts), [`surface/tui/strip.ts`](./surface/tui/strip.ts), [`surface/tui/field.ts`](./surface/tui/field.ts), [`surface/tui/rules.ts`](./surface/tui/rules.ts), [`surface/tui/rows.ts`](./surface/tui/rows.ts), [`surface/tui/gauge.ts`](./surface/tui/gauge.ts), [`surface/tui/line-pane.ts`](./surface/tui/line-pane.ts), [`surface/tui/dock-list.ts`](./surface/tui/dock-list.ts), [`surface/tui/dock-screen.ts`](./surface/tui/dock-screen.ts), [`surface/tui/place-memory.ts`](./surface/tui/place-memory.ts), [`surface/tui/confirm.ts`](./surface/tui/confirm.ts), [`surface/tui/tool.ts`](./surface/tui/tool.ts), [`surface/tui/tool-clock.ts`](./surface/tui/tool-clock.ts), [`surface/tui/render-cache.ts`](./surface/tui/render-cache.ts), [`surface/tui/cursor.ts`](./surface/tui/cursor.ts) |
| [`surface/tui/dock-list.ts`](./surface/tui/dock-list.ts) | The docked list core: `DockList` — list frame, cursor, field, verbs, place memory and list keys. |
| [`surface/tui/place-memory.ts`](./surface/tui/place-memory.ts) | The row each place returns to: `PlaceMemory`. |
| [`record/store/repo-key.ts`](./record/store/repo-key.ts) | The per-repository key and its stores: `reposRoot`, `repoStoreDir`, `legacyFlatStore`, `storeIdOf`, `repoKeyOf`, `REPO_KEY_LENGTH`, `settingsRootFor`, `repoKeyFor`, `repoIdFor` (both memoized per host and canonical root, and skipping git outside a repository or on `fromGit: false`). |
| [`record/plans/paths.ts`](./record/plans/paths.ts) | Where a plan lives and which paths are one: `PLANS_DIR_NAME`, `isPlanFileName`, `isContainedPlan`, `resolvePlanArg`. |
| [`record/plans/sections.ts`](./record/plans/sections.ts) | A plan's sections and their order: `PLAN_SECTIONS`, `SECTION_TABLE`, `SectionId`, `REQUIRED_SECTIONS`, `sectionById`/`sectionIdOf`/`sectionTitle`/`sectionHeadings`/`sectionOrderText`/`sectionRank`, `planSkeleton`, `skeletonNotes`. |
| [`record/plans/note.ts`](./record/plans/note.ts) | A plan note's record and codec: `PlanNote`, `NoteIntent`, `NoteScope`, `NoteOutcome`, `NoteSurface`, `MAX_NOTE_LENGTH`, `MAX_NOTES`, `MAX_QUOTE_LENGTH`, `NOTE_INTENT_IDS`, `NOTE_SCOPES`, `NOTE_OUTCOMES`, `readNote`, `noteRecord`. |
| [`record/plans/ledger.ts`](./record/plans/ledger.ts) | A plan file's machine block: `PlanLedger`, `PlanState`, `hasLedger`/`readLedger`/`renderLedger`, `coerceNotes`, `LEDGER_SCHEMA`, `LEDGER_MARKER`, `DIGEST_LENGTH` (re-exports `PlanNote` from `note.ts`). |
| [`record/plans/plan-file.ts`](./record/plans/plan-file.ts) | The one reader of a plan file's shape and state: `readPlanFile`, `stateOf`, `opensPromiseBlock`, `PlanFile`, `PlanStateRead` — `unsigned`, `approved`, `closed` or `unrecorded`. |
| [`record/plans/text.ts`](./record/plans/text.ts) | A plan's words for a signature: `planWords`, `planTextDigest`, `plainInline` — the ledger, a schema-1 promise block, ticks and soft wraps left out. |
| [`surface/tui/screen.ts`](./surface/tui/screen.ts) | The kit's entry: a `Screen` value a surface describes — title, attention run, strip, lead rows, a body and its hint row — and `placeScreen` / `screenComponent`, the walk that prices the body by its rows' lines and paints the chrome. |
| [`surface/tui/detail-pane.ts`](./surface/tui/detail-pane.ts) | What a detail pane is: `DetailContents`, `DetailSource`, `paneText` — prose wrapped to the width the pane renders at — and `paneTextWidth`. |
| [`surface/tui/fit.ts`](./surface/tui/fit.ts) | `ROW_HOLD`, `usableWidth`, `clip`, `clipLine`, `LineClip`, `asLines`, `padTo`, `cells`, `flowCells`, `label`, `BODY_INDENT`, `isBlank`, `bodyIndent`, `indentBlockLines`. |
| [`surface/tui/screen-session.ts`](./surface/tui/screen-session.ts) | `withPolledScreen`: mount one `ctx.ui.custom` dock — rails suppressed, a tick through the injected `RepeatTimer`, one teardown — handing it `tui`, `theme`, `requestRender`, `close`, `viewportRows`. Shared by `/jobs`, `/mails`, `/memory`. |
| [`surface/tui/verbs.ts`](./surface/tui/verbs.ts) | A key's three surfaces and the footer's line: `Verb`, `VerbPress`, `PressRun`, `verbHints`. |
| [`surface/tui/compose.ts`](./surface/tui/compose.ts) | The footer's field: `ComposeState`. |
| [`surface/tui/footer-slot.ts`](./surface/tui/footer-slot.ts) | The footer slot and contribution contract: `FooterContribution`, `FooterCell`, `FooterSegment`, `FooterShift`, `FOOTER_LADDER`, `FOOTER_CONTRIBUTION_CHANNEL`, `FOOTER_REFRESH_CHANNEL`, `registerFooterContribution`, `collectFooterContributions`, `collectFooterCells`, `emitFooterRefresh`, `onFooterRefresh`. |
| [`record/workflow/tree.ts`](./record/workflow/tree.ts) | The repository states a door names before the work needs it: `repoStateNote`, `repoStateNoteFor` (unborn tree, missing git, detached HEAD). |
| [`record/store/store-paths.ts`](./record/store/store-paths.ts) | Moving a store to its repository key: `migrateStoreDir`, `repoStoreDirFor`, `StoreRepo`. |
| [`record/store/adopt.ts`](./record/store/adopt.ts) | Adopting a shared root: `adoptStoreDir`, `AdoptEntry`. |
| [`record/store/move.ts`](./record/store/move.ts) | One directory move used by the store migrators: `moveDir`. |
| [`record/session/who.ts`](./record/session/who.ts) | The one identity base tools need: `Who`, `sameWho`, `sameWord`, `labelKey`, `shortId`, `normalizeLabel`, `MAX_LABEL`. |
| [`record/session/self.ts`](./record/session/self.ts) | This process's own session, from the host: `sessionNameOf`, `sessionIdOf`. |
| [`record/session/label.ts`](./record/session/label.ts) | The session-label contract: `SESSION_LABEL_REQUEST`, `SessionLabelRequest`, `ANONYMOUS_SESSION_LABEL`, `defaultSessionLabel`, `resolveSessionLabel`. |
| [`record/goal/record.ts`](./record/goal/record.ts) | Row: `Goal`, `GoalStatus`, `GOAL_STATUSES`, `MAX_OBJECTIVE`, `GOAL_ENTRY_TYPE`, `entryOf`, `readGoal`, `isGoal`, `isPursued`, `resolveGoal`. |
| [`record/goal/replay.ts`](./record/goal/replay.ts) | Branch fold: `lastGoal`. |
| [`record/todo/item.ts`](./record/todo/item.ts) | Row: `TodoItem`, `TodoStatus`, `TODO_STATUSES`, `MAX_TODOS`, `MAX_CONTENT`, `readStatus`, `itemKey`, `isOpen`, `labelOf`. |
| [`record/todo/read.ts`](./record/todo/read.ts) | Boundary: `ListRefusal`, `readList`, `refusalText`. |
| [`record/todo/replay.ts`](./record/todo/replay.ts) | Fold: `lastList`. |
| [`record/todo/list.ts`](./record/todo/list.ts) | Facts: `progressOf`, `currentItem`, `hasOpen`. |
| [`base/markdown/`](./base/markdown/) | Document: [`base/markdown/README.md`](./base/markdown/README.md), [`base/markdown/scan.ts`](./base/markdown/scan.ts), [`base/markdown/inline.ts`](./base/markdown/inline.ts). |
| [`surface/page/`](./surface/page/) | Assembly: [`surface/page/README.md`](./surface/page/README.md), [`surface/page/paths.ts`](./surface/page/paths.ts), [`surface/page/atoms.ts`](./surface/page/atoms.ts), [`surface/page/controls.ts`](./surface/page/controls.ts), [`surface/page/frame.ts`](./surface/page/frame.ts), [`surface/page/theme.ts`](./surface/page/theme.ts), [`surface/page/modality.ts`](./surface/page/modality.ts), [`surface/page/dialog.ts`](./surface/page/dialog.ts), [`surface/page/tabs.ts`](./surface/page/tabs.ts), [`surface/page/kit.ts`](./surface/page/kit.ts), [`surface/page/client-script.ts`](./surface/page/client-script.ts), [`surface/page/markdown-view.ts`](./surface/page/markdown-view.ts), [`surface/page/client/dom.ts`](./surface/page/client/dom.ts), [`surface/page/client/keys.ts`](./surface/page/client/keys.ts), [`surface/page/client/status.ts`](./surface/page/client/status.ts), [`surface/page/client/http.ts`](./surface/page/client/http.ts), [`surface/page/client/base.ts`](./surface/page/client/base.ts), [`surface/page/note/`](./surface/page/note/). |
| [`surface/page/note/`](./surface/page/note/) | The browser note kit shared by plan and code review: [`surface/page/note/draft.ts`](./surface/page/note/draft.ts) (`readStoredDraft`, `writeStoredDraft`, `clearStoredDraft`, `mintDraftId`), [`surface/page/note/keys.ts`](./surface/page/note/keys.ts) (`keyRoute`, `peelEscape`), [`surface/page/note/composer.ts`](./surface/page/note/composer.ts) (`checkComposerText`, `submitOnModEnter`, `clipQuote`). |
| [`surface/stream/`](./surface/stream/) | Wire: [`surface/stream/README.md`](./surface/stream/README.md), [`surface/stream/server.ts`](./surface/stream/server.ts), [`surface/stream/client.ts`](./surface/stream/client.ts). |
| [`surface/web/`](./surface/web/) | The web brand system shared by the browser surfaces: [`surface/web/README.md`](./surface/web/README.md), [`surface/web/breakpoints.ts`](./surface/web/breakpoints.ts), [`surface/web/tokens.ts`](./surface/web/tokens.ts), [`surface/web/reset.ts`](./surface/web/reset.ts), [`surface/web/media.ts`](./surface/web/media.ts), [`surface/web/components.ts`](./surface/web/components.ts), [`surface/web/components/identity.ts`](./surface/web/components/identity.ts), [`surface/web/components/turn.ts`](./surface/web/components/turn.ts), [`surface/web/components/control.ts`](./surface/web/components/control.ts), [`surface/web/components/panel.ts`](./surface/web/components/panel.ts), [`surface/web/components/outline.ts`](./surface/web/components/outline.ts), [`surface/web/components/listing.ts`](./surface/web/components/listing.ts), [`surface/web/components/code.ts`](./surface/web/components/code.ts), [`surface/web/components/diff.ts`](./surface/web/components/diff.ts), [`surface/web/components/prose.ts`](./surface/web/components/prose.ts), [`surface/web/components/comment.ts`](./surface/web/components/comment.ts), [`surface/web/components/thinking.ts`](./surface/web/components/thinking.ts), [`surface/web/shell.ts`](./surface/web/shell.ts), [`surface/web/sheet.ts`](./surface/web/sheet.ts), [`surface/web/markdown.ts`](./surface/web/markdown.ts) |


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
- **A helper that exists here must be imported, not redefined.** Keep a top-level
  extension declaration from repeating a name exported by `lib/`, and keep a body copied
  from `lib/` or another file out; a deliberate wrapper belongs where it is and a copy
  belongs here with its declared capability suite.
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
