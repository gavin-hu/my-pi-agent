# Tests

Testing conventions for this package. Keep this file and the layout in sync;
the `layout` and `conventions` laws under `test/gates/rules/` enforce the layout and
the banned-pattern rules below, and `test/gates/rules/test-docs.ts` fails this file
when it names a test the tree does not hold.

## Running

```bash
bun run check               # the landing gate: format, types, this branch's suites, test/
bun run check --parallel=4  # the same gate at four workers, for a change that reaches a hub
bun run check:all           # the full sweep: CI, publish.yml, and a release
bun test                    # the tests alone, one file at a time
bun test extensions/team/  # one extension's suites; any directory is a slice
bun test test/              # the package-level contracts
bun test --changed=main     # what this branch changes, by Bun's own graph
PI_SLOW_TESTS=1 bun test    # with the gated git suites turned on
bun test <path>             # one file, at the same case budget as the gate
```

The gate picks its own worker count: the machine's cores less one, capped at four, on every test
command. There is no run it costs — one file is 28 ms either way, and the full sweep is 91 s against
231 s — and a machine with one core to spare keeps the serial chain. `--parallel=<n>` overrides it,
is clamped to four, and the printed chain names the count that ran.

Selection is Bun's, not ours: a slice is a directory argument and a change is
`--changed=<ref>`. The one thing a flag cannot say is that a run should include the
package-level tests, because they read the tree rather than import a module — so a
narrow run is `bun test --changed=main` **and** `bun test test/`, and a change to
`package.json`, `tsconfig.json`, `bun.lock`, `test/helpers/preload.ts` or
`test/gates/registry.ts` is a change to the runner rather than to the code, which is a
reason to run everything.

Two runs on one machine starve each other's spawns, and the suites that wait on a child are
the ones that break — so capacity is leased per expensive child, not per run (`helpers/slots/`).
A browser suite takes a seat before it boots a browser and gives it back when its file is done, and
its browser closes with it; a suite that only reads strings takes nothing and never waits. A run
killed before it could close leaves its browser standing, and the next lease kills that pid. Two bare runs on one
box announce each other in one line — the second names the first's pid and how long it has held the box —
and nothing is throttled: a run claims no seat, so it never competes with a browser for one. That line
speaks for the test lane only, because a gate's format and types run beside the tests without loading the
preload. A machine allows the seats its `budget.json` states — in `<tmpdir>/pi-<uid>-slots-v<schema>/`, resting on 8, the workers one pane
runs, because each file boots its own browser now that no machine-wide Chrome is shared. A run that
cannot be seated waits five seconds, announces it once, and then runs outside the lease saying so.

A seat is a record in its own slot directory, claimed by `link` and reclaimed by renaming the exact
record judged dead, so one pane acts on a stale seat and a release can never unlink a record a third
pane has since taken. Liveness decides, not the record's presence: a dead pid, an endpoint that
stopped answering, or a record older than the TTL is reclaimable whatever it says. `PI_NO_LEASE=1`
skips the lease entirely, for a repro that needs its own process — `browser-bench.ts` is one.

A browser's Playwright profile is created inside the slot that owns the browser, not in the machine's
temp root: the boot points the temp directory at `slot-<n>/` for the length of one launch
(`scripts/capture/profile.ts`), and the release that ends the file sweeps it — the browser is closed
first, so nothing is deleted under a running one. That window moves the *process's* `TMPDIR`, so the
machine's root is a kept answer (`machineRoot()`) rather than a live read: a boot running while another
file launches would otherwise resolve a root inside that slot, which is the doubled path #1626 found
on the machine and the one shape a one-level sweep could not see. A slot whose record is judged dead has the profile
swept with the record, after the pid the record names is killed. A run killed before it could release
leaves a record naming its browser, so the next lease kills that pid and sweeps the profile beside it;
a boot also writes `browsers/browser-<owner>.json`, which the next run collects (`reapBrowsers`), and
that is the only reach on a browser booted by a run that held no seat — nothing ever revisits a slot
that was never leased. A reap ends a process only when the pid and its argv both name the directory
this package created, so a reused pid is inert and a person's own Chrome is never eligible.
`bun scripts/sweep-profiles.ts` is the backstop for the debris of a machine nobody runs again — by
name and age only, never a process, never a `chrom*` glob, and it reads `outside/` beside the slots
for the boot a run made when it could not be seated. It takes the two names Playwright leaves beside
each other — the profile, and the `playwright-artifacts-*` directory of one launch — without opening
an artifact directory, and it passes over a slot whose record still names a holder: the lease outranks
the floor, which is the one case an mtime cannot see. The gate runs that sweep before every `check`
and prints one line when it reclaimed something, so nobody has to remember the command.

### What a change costs

Measured on 2026-12-11, one file at a time, after a one-line comment edit — `bun test
--changed=<base>` for the suite, `bun run check` for the gate:

| The change | Files | Time |
|---|---|---|
| Nothing, already green | 0 | 0.1 s |
| A leaf module, `extensions/job/watch/format.ts` | 18 | 7-9 s |
| A mid-size module, `lib/record/workflow/actions.ts` | 142 | 16 s |
| A document or an asset | 0 | 0.1 s |
| A hub, `lib/base/text.ts` | 683 | 134 s |

These rows describe `bun test --changed=main`, which is still what a changed selection runs, on the
788-suite tree of 2026-12-11. The box's load ran from 6 to 47 while they were taken — two other
panes were gating for the last two rows — so the seconds are the machine's and the file counts are
the tree's: re-take a row rather than subtracting one from another.

The cost is **fan-out × the cost of one suite**, and the second row against the last is the whole
story: the same edit is 8 s or 134 s depending on how many suites import the file. `lib/base/text.ts`
is reached by 683 of the 788 suites — and that is the design rather than a misplacement, because
every surface sanitizes at its own text boundary: the heaviest call sites are each surface's own
formatter (`session-bus/format.ts` 30, `subagent/render.ts` 19). On the 407-suite tree this file last
counted, 298 suites reached it, 265 of them through `sanitizeLine` alone, and 281 of those reached
the sanitizer only through the code under test. So a hub change is expensive by nature, and the two
things that look like fixes are not: splitting the file by concept leaves the worst module reached by
most of them (282 of 407 on that tree, measured), and a content cache cannot help when every
importer's input genuinely changed. The one outlet is parallelism, for a change that must touch a
hub, and the gate chooses it now: every test command carries `--parallel` at the machine's cores less
one, capped at four, so a bare `bun run check` runs four workers and a serial run is what
`--parallel=1` asks for. The flag is the override, clamped to the same cap and printed in the chain,
and a step that took 30 s or more still says so on its way past. Measured on this tree: `test/` is
10 s at four workers, and 15 s under a loaded box.

One row is a habit rather than a number. A document or an asset reaches no suite, because nothing
imports one, so a narrow run says nothing about it: add `bun test test/` (43 files) for the sweeps
that read the tree.

A localised run is started bounded, never under `timeout`: `bun run check:suite <path…>` gives
`bun test` its own process group, hands it the gate's `--timeout`, and signals that group at its
deadline — 600 s, `--seconds` to change it — so no run outlives the wrapper watching it.
`timeout N bun test …` signals only the direct child, and the `bun test` under it goes on holding
the box: five of those were found expired 20 to 80 minutes earlier with a live child each (#1726).

#### Where a run's wall clock goes

That table says what a *change* costs; this one says where a single *run* goes, and the two answer
different questions — nothing below supersedes those rows. Measured on 2026-12-11 on the tree of
788 files and 10832 tests, on an 8-core laptop at the worker count the gate chooses for itself
(`workersFor`: the cores less one, capped at four). The load average ran 6-47 throughout, because
other panes were gating at once; the paragraphs after the table are what that does to a number, and
it is why the slow rows give a range rather than one.

| Step | What runs | Measured |
|---|---|---|
| Format | `bun run check:format` | 0.5-0.8 s |
| Types | `bun run check:types` | 2.7-2.9 s warm; 9.2 s on the first run after the tree moved; 10.5 s with the buildinfo deleted |
| The profile sweep, before the chain | `bun scripts/sweep-profiles.ts` | 0.03 s, and 2.5 s once a day |
| This branch's suites | `bun test --changed=main` | 0.1 s — no file, because a document reaches no suite |
| The package sweep | `bun test test/` | 10 s — 43 files, 688 tests; 15 s under a loaded box |
| The narrowed gate | `bun run check`, a one-line leaf change | 28.4 s |
| The widened gate | `bun run check`, or `check:all` | 117 s — 788 files, 10832 tests |
| The full sweep alone | `bun test` at four workers | 91 s, 106 s, 112 s, 128 s |

Three things follow, and the first is the one a person does not expect.

**The first gate in a fresh worktree is not the gate.** The type check is 2.7-2.9 s warm and 10.5 s
with `.pi/cache/`'s buildinfo deleted — 9.2 s was the first run after the tree moved, the same cache
answering a different question — and the package sweep then pays Bun's own first parse of 43 files.
That is a cache and not a change, and both halves of it are what a new worktree pays for every other
worktree's history.

**The static lane hides inside the test lane, until it does not.** Format and types run beside the
tests (`scripts/check.ts` starts the static lane and joins it after the test lane), so a narrowed
gate is the tests' time — 24 s of test steps against 3.5 s of static work — and the gate pays the
slower lane rather than the sum. The exception is a fresh worktree, where the type check's cache is
empty and 28.9 s (measured 2026-12-09) can outlast a narrowed run's tests.

**The widened gate is four times the narrowed one**, 117 s against 28.4 s, and the file counts say
why: 788 files against the 18 a leaf reaches plus `test/`'s 43. It is not only the cases: a `bun test`
on one file pays 25-40 ms of runner and preload before its first case, a suite that builds a tree pays
a `realTree()` walk at 272 ms, and a browser suite pays its slot connect and a tab, ~270 ms each —
which is the same reason the next section's "structure follows the fixture" rule exists.

**The box is bigger than any of it.** The same full sweep measured 91 s, 106 s, 112 s and 128 s within
an hour, with nothing in the tree changing between any of them, and `bun run check` read 139.2 s
while `check:all` read 117.3 s on the same tree and the same three commands. That is the 55 s
deadline case read from the other side: a red at 55 s is a report about the machine, and a gate that
looks slow is usually two panes on one box.

Avoidable, in one line each: the type check has a knob and it is its cache (`.pi/cache/`'s buildinfo,
worth 8 s here — 10.5 s against 2.7 s — and 26 s on a fresh worktree); the workers are already at
their cap on every test command; and the profile sweep stopped being a cost — it was 10.8 s of every
gate, because it read a temp root holding 815,000 entries and opened 57,000 Playwright artifact
directories to find no profile in any of them, and it is 30 ms now that it opens neither. The rest is
by nature — a suite's fixture is what the 400-line bar exists to keep, a browser suite pays its
connect before its first case, and a hub's fan-out is what `--changed=main` costs by design. The lock
is not on this list because it is not a cost: a file, and a queue.

**Structure follows the fixture, not the line count.** A split is not free: the runner charges per
file — one `realTree()` walk is 272 ms, and a browser file pays its slot's connect and a tab (~270 ms)
before its first case — so a suite is split when a capability needs a different fixture, and the
400-line bar in `test/gates/rules/suite-sizes.ts` is a ceiling on one file rather than a reason to
split it. The mirror trade does not pay either: merging a browser layer's files back into families
would save per-file setup against case time, and `test/ledger/` pins the result anyway.

### A red that will not reproduce

One red in the real-repository suites is neither proof nor nothing. Rerun that file on its own,
keep its output, and say in the handover that it did not reproduce — which beats both a shrug and
a second full run. Never pipe a gate through `tail` while doing it: a truncated run cannot name
the case it lost, and a red nobody can name is a red nobody can file.

A `slots:` line saying it waited means another pane was on this machine, which is the ordinary
cause of a starved spawn: the same suite, failing alone at the wrong moment and green on the
re-run. Check `pgrep -fl "[b]un test"` and `uptime` first — a load seen while a known sweep runs is
that sweep — and if a gate refused rather than reddened, read `scripts/gate-lock.ts`'s own line.
Nothing about the first red is a regression until it comes back, and then it is a card.

One case budget reaches both invocations. `helpers/budget.ts` states
`CASE_BUDGET_MS`; `helpers/preload.ts` hands it to every case with
`setDefaultTimeout`, and the `check` command passes it as `--timeout`, which is the
only form that reaches hooks — `bunfig.toml` has no key for it, so
`test/wait-budget.test.ts` holds the command and the constant together. A case is
therefore budgeted the same under `bun test <path>` and `bun run check` — the old
5 s default is why one suite used to pass under the gate and fail on its own. The spawn watchdog is that budget less the
margin a failure needs to report in, so a starved `git` call or shell names
itself just before the case gives up rather than after. Raising one number raises
all of them — up to a bound: `test/gates/rules/case-budget.ts` refuses a case budget above a minute
or below the 30 s the browser layer's hooks already ask for, so the number cannot creep back to the
quarter of an hour a stuck case would then hold the run for.

A suite that boots a browser states its hooks' budget — `}, 30_000);` on its
`beforeAll`/`afterAll` — because `setDefaultTimeout` does not reach a hook, and
that setup needs longer than bun's five-second hook default: a temp store, a
seeded board, a loopback socket, and Chromium. Without it the suite is dropped
whole when it is run as `bun test <path>`, and every case under it goes with it.
`test/wait-budget.test.ts` reads the browser suites from one list —
`helpers/browser-suites.ts`, which also feeds `test/gates/rules/browser-budget.ts`'s check
that every extension suite importing a boot helper is on it, and every entry still
imports one — and fails a hook that states no budget, or one under ten seconds. It
holds the clocks too: the watchdog leaves its case room to report, and a case that
states a budget names a constant rather than writing a number.

A browser case waits on the page, not on the page's silence. `waitUntil:
"networkidle"` is Playwright's five-hundred-millisecond idle floor — measured at
682–745 ms against 184–196 ms for `load` plus the page's own first paint — so
`test/gates/rules/browser-budget.ts` fails it in every suite and every helper, with one
stale-checked file exemption while its card lands.

A case that waits for a served page's stream to die is waiting on the browser's own
backoff, not on a paint: the fixture serves a shorter `retry:` hint
(`serveBoardPage`'s `retryMs`) rather than a wider budget, so the case stays a wiring
check instead of a bet on the runner's clock.

The always-on model-facing prompt size is budgeted. `test/prompt-budget.test.ts`
covers the pure per-turn injected-context builders, which are re-injected every
turn, so a regression in that text fails fast.

`bun test` runs one file at a time, so a run leaves the machine's other cores to
whatever else is running on it, and that is the shape every CI job and `publish.yml`
run too. Files do not run in separate processes, and one that registers a global mock
or leaves a handle open can still be felt by the next: the suites keep their own state
to themselves for that reason, not because the runner does it for them —
`helpers/preload.ts` snapshots and restores the tracked env vars around every test.
The `check` command's `--timeout` is the case budget and reaches a hook too, which is
why a browser suite's own statement is the thing that makes it independent of how it
was invoked.

`bun run check` costs what its commands cost: format 0.3 s, typecheck 12.7 s cold and 3.2 s warm,
then the tests this branch reaches — its own selection plus the 39 files of `test/`, which read the
tree and so cannot be selected by a graph. A leaf change is ~9 s; a hub change is as long as the
branch says. `bun run check:all` adds the full sweep: 9,468 cases in 569 files, 146 s one file at
a time, which is why CI pays it and a landing does not. The one suite
that used to own a fifth of that sweep, `extensions/plan/web/web-outline-live.test.ts`, is gone:
it read 22.3 s and 5.6 s alone before and after it stopped waiting on frames that could not
answer, and the plan page's browser coverage now lives in `web-e2e` (#1837), as does the codebase
surface's (#1838). The narrow gate
widens
to that sweep by itself when the change is the runner's, when there is no branch to narrow against,
or when `git` cannot say — `scripts/check.ts` decides and `scripts/check.test.ts` holds each answer. So that the answer survives a reader who only sees the end of a run, the gate prints its chain before either lane starts and its own line again at the end: `narrowed` or the widen's reason, the command count, the elapsed time, and the step that went red.
The browser layer's declaration is the one runner path that is data rather than logic: a row added
for a suite the branch's own diff names keeps the ordinary chain, and a row removed or moved plans
the layer it declares — the suites it still names as one command — because coverage moved. A change to
the registry or to `check.ts` itself still widens, since a law that never ran is worse than a slow
sweep.
There is no browser tier. There was — four smoke suites run locally with the layer's other 43
ignored, one exact `--path-ignore-patterns` path apiece — and it bought a fast local gate by letting
a suite the landing never ran go red on `main`, which is a trade a gate cannot make. The ordinary
plan now runs whatever `--changed=main` reaches, every declared page suite included, so a slow local gate
after a new page suite is a fact about the layer rather than a list to curate. `check:all` and every
widened answer still run the full sweep, and the cost of a hub change is the cost of the layer. The
team, plan and codebase pages' browser coverage lives in the isolated `web-e2e` package behind
`bun run verify:e2e`, not in this layer (#1836, #1837, #1838).

What that used to buy, and no longer does, was a local gate that could be green while the layer was
red: `card land` pushes before CI runs, so a landing that reaches a page watched the run and said
what it did, and a non-smoke suite red on `main` was that trade being paid. It was 40.60 s to 14.18 s
on a hub change's
`--changed=main` line, while the `test/` sweep stays 26.61 s either way because no browser suite lives under
`test/`; when the change is a view layer's, `check:all` is the local gate that covers it.

One cost reads like the layer and is not: a suite keeping one tab must park it
(`page.goto("about:blank")`) before releasing a per-case mount, or the page's stream polls a dead origin
and the next navigation pays — `web-blocks` spent 32 s, once 214 s, on two 0.3 s cases until the tab was
parked, and 0.9 s after.
The typecheck is incremental from `tsconfig.json` into `.pi/cache/tsconfig.tsbuildinfo`: 12.7 s the
first time and 3.2 s after that. CI checks out fresh, so every job still proves the cold result;
`rm -f .pi/cache/tsconfig.tsbuildinfo` reproduces it here.

The git-heavy `rewind`, `worktree`, and `session-bus` real-repository tests create
real repositories and real git commands, so `test/helpers/slow-suite.ts` gates
them: they skip unless `CI` is set (GitHub Actions sets it) or `PI_SLOW_TESTS=1`
is exported. A local `bun run check` therefore stays fast while CI keeps the
coverage. Run them locally with `PI_SLOW_TESTS=1 bun test` (or with a path, for one
suite); a new slow suite opts in with
`describe.skipIf(!runSlowSuites)("...", () => { ... })`. The exit's own cases are
`extensions/worktree/exit.test.ts`: they prove the trunk read that `bun run check` never runs.
CI and `publish.yml` run `check:all --parallel=1`; a landing runs `check`. One wrapper, one budget, two widths. A
`--parallel` worker can drop the subprocess exit notification for its first spawn
(`oven-sh/bun#41024`, `#39709`) and hang the first git-using test of a file until
the case's budget runs out, which showed up as a rotating red macOS job and as a
33-minute park on ubuntu (run 41560292494) — so nothing here runs one, and the flag
is spelled out there rather than left to `workersFor`, which would pick three on a
four-core runner.

**A wait that expires on a busy machine is contention until the test says otherwise.**
The budgets here are deliberately generous — `waitFor` 2 s, a 60 s case budget, a
55 s spawn watchdog — and the whole suite still passes at load ~52 on an 8-core box
under eight busy loops (6905 pass, 86 s against 30 s idle), so a wait that expires
there is much likelier to be contention than a bug. The failure says so itself:
`waitFor` and the spawn watchdog both end with `CONTENTION_HINT`
(`helpers/wait-site.ts`), which names the test that waited. That name is the
diagnosis, and a second red on the same test is a card: it is a wait whose budget no
longer fits its work. A wait is therefore retried past its budget rather than failed at
it — `waitFor`'s ask is the quiet cost, and `waitCeilingMs` (`helpers/budget.ts`) is the
deadline, four times the ask and never past the 55 s watchdog — so a starved wait
reports the ceiling it hit and the host's load, and only a real hang reds there. A
case that holds a deadline of its own — the job suite's two waits over one spawned
shell — passes it as `waitFor`'s `ceilingMs`, and that number is the deadline as
given: a cap tightens the factor and never widens it, so the pair cannot spend the case
twice.
`test/helpers/preload.ts` additionally snapshots and restores the tracked env
vars (`PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`, `PI_WORKTREE_ROOT`,
`PI_WORKTREE_BRANCH`, `PI_WORKTREE_MAIN`) around every test, and clears them for
the test itself: a suite run inside a worktree session inherits its root, which
would re-root every test that resolves an effective cwd.

POSIX-shell and symlink tests self-skip on hosts that cannot support them; the
gate is stated in the test.

## Test tiers

1. **Capability suites** (`extensions/<name>/<capability>.test.ts`) — grouped by
   behaviour, not by module. A suite may cover several source modules, and a
   module may be covered by more than one suite. Exercise the public contract,
   use one setup per capability, and table-drive cases that share a shape. The
   path is the declaration: a `*.test.ts` under `extensions/`, `lib/`, `scripts/`, or
   `test/` is a suite.
2. **Library suites** (`lib/<area>.test.ts`, `lib/surface/tui/<area>.test.ts`) — the
   same grouping over a `lib/` subsystem, keeping pure-unit and platform-seam
   contracts.
3. **Package-level laws** (`test/gates/rules/<id>.ts`) — cross-cutting
   rules, one law per export: `{ id, why, check(tree), broken(tree) }`,
   listed in `test/gates/registry.ts`. `test/gates/laws.test.ts` runs
   every law twice — the repository must answer nothing, and the law's
   own broken fixture must answer something — so a law cannot be written
   without the case that proves it bites. `Tree` (`test/gates/tree.ts`)
   is the seam: a law reads text, never the disk, and a fixture is
   `treeOf({…})` or `withFiles(realTree(), {…})`.

   A contract that cannot be a law — it needs the runtime, git, the
   TypeScript AST, a spawned browser or a process — stays a `.test.ts` contract
   under `test/` and is named in `test/gates/migration.ts` with its reason. That list is the ceiling on what is not yet a law,
   and it may only fall.
Rule of thumb: if a test needs `mock.module`, a global stub, or a real timer,
the code under test is missing a seam. Add the seam instead of the mock.

## Principles

1. **Test the contract, not the internals.** Exercise each capability through
   the public surface of the modules it covers. Reach into a private helper only
   when that module is itself a pure unit with its own public export.
2. **One behaviour per test; Arrange–Act–Assert.** Name `test("...")` as a
   sentence about behaviour, not a method name. No multi-phase mega-tests.
3. **Deterministic by construction.** No real clock, network, process, or
   filesystem outside the OS temp root. Inject seams (spawn/kill/liveness/now)
   instead of stubbing globals. Real git inside a tracked temp dir is allowed.
   `--isolate` covers module state, but helpers must still avoid cross-test
   shared mutable state — the same value-only rule `lib/` follows.
4. **Prefer fakes to mocks.** One shared `ExtensionAPI` double
   (`helpers/fakes.ts`); fake child processes over spies; never assert on call
   counts when the observable effect is available.
5. **DRY belongs in the helper layer only.** Share doubles, fixtures, and setup.
   Do not abstract assertions behind custom matchers; a test should read
   top-to-bottom without chasing indirection.
6. **Assert the contract, not incidental formatting.** Check width/fields/
   ordering, not space padding; no self-referential (tautological) assertions.
7. **Table-driven where cases share a shape** (config contracts, naming, glyph
   sets) to keep the case list obvious and small.
8. **Skips are explicit and reasoned.** A guarded skip states why, and the gate
   is documented. Never `.only`; never silently delete coverage.
9. **A suite lives beside the extension or `lib/` subsystem it covers.** Its
   imports name the module under test (`./module.ts`), not a copy, so coverage
   and edits stay local.
10. **A path is compared through `node:path` or `posixPath`.** A filesystem value
    is matched with `join`/`relative`/`basename`/`dirname`, or spelled once with
    `posixPath` from `lib/path.ts` before a literal tail is compared; a listing
    whose order is asserted is sorted where it is read. `gates/rules/conventions.ts`
    fails a hand-typed separator, and the rest is this rule rather than a scan:
    a literal with a separator in it is only ever compared against a value
    `walkFiles`/`filesIn`/`posixPath` produced.

## Fixtures

An extension that needs an extension-specific `FakePi` / `fakeCtx` pair or
suite harness owns fixture modules under `test/helpers/fixtures/`, one per
capability, named for the capability (`picker.ts`, `footer.ts`) or
`<ext>-<capability>.ts` where the bare name would be ambiguous
(`wechat-bridge.ts`). A suite imports the capability its doubles serve, so a
footer suite never loads the panel harness. An extension that needs only the
shared `FakePi`/`fakeCtx` pair may build it inline from `test/helpers/` instead
of adding a fixture. A fixture must:

- build the `FakePi` / `fakeCtx` pair with that extension's defaults;
- export it under a capability name — `makePlanPi`, `fileBrowseCtx`, `RewindCtxOptions` — never the shared helper's own name, so a reader can tell the narrowed double from the one in `test/helpers/`;
- expose a **suite harness** returning `{ repo/dir, pi, ctx, ...actions }` and
  owning teardown, so tests never use `try/finally` to clean up;
- export only the recorders and actions its tests read;
- stay value-only (no module-level mutable state).

Shared doubles live in `test/helpers/` and are value-only. Extension fixtures
wrap them; tests must not re-declare a theme double, a `makeFakePi` wrapper, or
`PI_CODING_AGENT_DIR` save/restore.

Half of that list is a machine's and half is a reader's. The `fixtures` law holds the
mechanical half: every fixture module is reached from a suite, every export of one is read
somewhere outside it, no fixture is named after a shared helper or declares a function the
helper already owns, a fixture keeps no module-level state, and the directory holds capability
modules plus one `files/` of committed bytes. A fixture added and never imported, an export
nothing reads, or a double named after a shared helper fails there in the pull request that
adds it. The harness's shape — one setup returning `{ dir, pi, ctx, …actions }` that owns its
teardown — is the half no parser can hold, and stays a review of the module's header and its
suite.

### Tiers

`test/` may hold **tiers** beside the helpers, and `test/gates/rules/layout.ts` keeps a closed list of
which ones exist — a tier joins it with the first file that lives in it, never in advance,
because a directory that holds nothing is a promise rather than a place. The rule that decides
what goes in one is **placement follows ownership**: a tier is for code no extension owns, and
for the cases about that code; a case about an extension's behaviour stays beside the extension.
That is why there is no `test/surface/` — `extensions/goal/replay.test.ts` *is* that tier, named
for the behaviour and filed where the next session looks for it — and no `test/contracts/`: a
package-wide contract is either a flat `test/<rule>.test.ts`, naming the rule it holds, or a law
under `test/gates/rules/`, whose one export is the rule.

Three tiers exist, and each joined the list in `test/gates/rules/layout.ts` with the first file to live in it:
`test/kernel/` (the session double, `session.ts`), `test/property/` (`generators.ts` and the two suites
that assert its invariants) and `test/acceptance/` — `session.test.ts`, which writes the same state
through a real `SessionManager` and through `openSession` and asserts that both of `lib/`'s folds answer
the same over both branches. That last one is what keeps this honest: the double is checked against Pi,
not only against itself. Beside them sit the two directories that are not tiers: `test/ledger/` holds a
module per named suite height — data `gates/rules/suite-sizes.ts` reads and `bun test` never collects — so a
split deletes a file there instead of editing the one table every split card contends on (#1247); and
`test/gates/` holds the laws, one rule per module under `rules/`, with the seam each reads beside it. A real session needs no model, no credential and no network —
`SessionManager.create(cwd, sessionDir)` is the whole machine — and `ExtensionRunner` is deliberately
not used, because it wants a `ModelRegistry` and this question does not need one.

`kernel/session.ts` is the one double that spans a session: `openSession(factory,
options?)` composes the shared `FakePi` and `fakeCtx` and gives them a single branch, so
`appendEntry` writes the array `sessionManager.getBranch()` folds, a tool call's result is
appended to it as the host appends it, and `restart()` opens a second session over the same
rows. That joining is the point. A suite that typed the branch it had just written —
`resultEntry(active("first"))` — could assert a replay that never read the write, and did.
Both kinds of row are there because both exist: `entries` is the custom ones (`goal` publishes
one) while `branch()` is the whole thing (`todo` publishes tool-result `details`, and publishes
nothing else, so it is the suite that proves the branch is the channel). A suite that crosses a
boundary instead of a module imports the extension's default export, the names it needs from
`lib/`, and the kernel, and nothing else from the extension, so a red names a behaviour rather
than an internal function: `extensions/goal/replay.test.ts` and `extensions/todo/replay.test.ts`
are the two. `job` is next, and it is where a clock and a child are doubled — at its own port in
`fixtures/`, never in the kernel. A session also takes a `cwd`, because a start path
reads config: a suite that leaves it alone reads this repository's own `bytefly.json` and
tests the developer rather than the code.

A session also ends, and the end is a state rather than an event: `shutdown()` fires
`session_shutdown` and closes it, after which `call`, `command` and `emit` refuse — while
`branch()`, `entries` and `record` stay readable and `restart()` opens the next session over the
same rows. That asymmetry is the assertion worth having: acting on a session that is gone is
refused, and the end of a session is not the loss of its record. Two consumers prove it is the
kernel's contract rather than one hook's — `goal` and `todo` both register `session_shutdown`,
and both funnel suites assert the shape.

The kernel gets no clock, no child and no socket, and that is a decision rather than a gap: a tier
holds what only the *host* gives a suite — a branch, an event, a mode — because that is the part no
extension can fake for itself. An extension's time, child process and HTTP are doubled at *its* port
in `test/helpers/fixtures/`: `job`'s runtime is `fixtures/job-runtime.ts`, over the
`extensions/job/waiters.ts` seam, and the kernel imports neither. So `test/kernel/clock.ts` is
recorded here as **not built** — it would have no importer — and the sketch that drew one file for
each of clock, spawn and http stops at this paragraph (#1238).

## Determinism and seams

- Inject `now`, `spawn`, `kill`, `liveness`, and `startToken` (the job pattern);
  extend the same idea to timestamps and identifiers.
- No `setTimeout` / `setInterval` in tests; use `settle()` to drain pending
  work.
- A deadline is a seam, not a short real timer. A test that gives a reload 40 ms
  to reconnect fails when the runner is busy, which says nothing about the code;
  inject the one-shot timer (`lib/timer.ts`), fire it from the test, and assert
  what the code did with it. `settle()` stays for draining work whose completion
  point is already known.
- A wait on the *host* is the one thing a turn count cannot express: a run writes
  a temp prompt file through the process-wide file queue before it spawns, and a
  loaded runner takes longer over that write than any fixed number of ~1 ms
  turns. `waitFor` therefore takes an elapsed-time budget (2 s by default) — not
  an attempt count — and times out loudly rather than turning runner load into a
  coin flip. The budget is the wait's quiet cost and the deadline is
  `waitCeilingMs(budget)` (`helpers/budget.ts`), so a busy machine costs a slow case
  instead of a red one; the clock is a parameter (`waitFor`'s `{ clock }`), so a case that
  asserts the retry drives it rather than sleeping. A caller with a bound of its own — two
  waits over one deadline — states it as `{ ceilingMs }`, and the wait spends exactly that.
  Reach for it only when the completion point is
  genuinely outside the test; otherwise `settle()` plus an assertion. A timeout names
  the test that waited, its `path:line`, the predicate, the elapsed time against the
  budget, the ceiling, and the host's load (`helpers/wait-site.ts`), so a red is
  diagnosed from its log instead of
  re-run to see whether it repeats.
- No `Date.now()` / `new Date()` in tests; inject `makeClock` (`helpers/clock.ts`).
  `waitFor` is the exception, for the reason above.
- No real network. Drive request handlers / routers directly; web-access injects
  its HTTP fetch.
- Real git only inside temp dirs tracked by the suite harness.
- The one real-process exception is the job exit-trap suite: it runs a POSIX
  shell to exercise shell `EXIT`-trap semantics, with fixed commands and exit
  codes, and is skipped on Windows. A child is the one thing `settle()` cannot
  drain, so both of its waits share one `SPAWN_WATCHDOG_MS` deadline and are bounded with
  `waitFor` — the shell's exit, which reports "the shell did not exit within 55000ms", and
  the status file the trap writes as the shell exits, which lands after the
  child's `close`. Each takes what the other left, and passes that remainder as its
  `ceilingMs`, so the two cannot overrun the case between them. An unbounded wait there is
  what a rotating failure looked like — a timeout on the test, with no reason in it.
- `PI_CODING_AGENT_DIR` is touched only through `helpers/env.ts`
  (`useAgentDir` / `withAgentDir`).

## Banned patterns (enforced)

`test/gates/rules/conventions.ts` scans every `*.test.ts` under `extensions/` and `lib/`,
and fails on:

- `mock.module(` / `mock.restore(`;
- `process.env.<NAME> =`, `process.env[NAME] =`, or `delete process.env.*`
  (reads are allowed);
- `setTimeout(` / `setInterval(` — the one exception is the watchdog inside
  `test/helpers/git.ts`'s `execP`, which bounds a single git call so a lost
  subprocess exit notification (`oven-sh/bun#41024`) cannot hang a whole test;
- `Date.now()` / `new Date(` used for assertions;
- padding assertions — a string literal with three or more consecutive spaces
  passed to an assertion helper;
- local theme doubles — an object literal with an `fg:` property;
- `any` — `as any`, `: any`, `<any>`. A fake typed `any` keeps answering a member that moved and
  nothing fails, and a suite is where a host interface moves under a double: name the host type, or
  declare the double as `Partial<Iface>` / `Pick<>`. `test/` is outside this scan because its helpers
  *are* the seams and the doubles — `helpers/process.ts` arms the real timer the ban above forbids in
  a test — so a double the suites share is written in `test/helpers/` and carries its one cast there;
- an interface cast at a seam — `as unknown as <Name>Runtime`, which skips every member of the
  interface a double stands in for. Declare the double against the interface instead (`Partial<Iface>`
  with a plain `as` at the return, or a `Pick<>`), so a member that moves fails `check:types` here
  rather than after it lands. One line carried a fake that had drifted three ways while the cast
  stood (#862, from #859's signature move); a real seam — a host global, a two-call stub — opts out
  with `allow:interface-cast` and its reason on the same line.

Keep the scan total: a new extension is covered automatically. The check has
one exemption list in `test/gates/rules/conventions.ts`. A single line may also opt out
of one ban with an `allow:<name>` comment on that line or in the comment block
directly above it, when the match is genuine content (for example a
whitespace-normalisation assertion) and not layout padding. Add to either only
with a stated reason; do not silently widen a regex.

## Less than a linter (by design)

There is no lint rule set, and the format step is `biome format`, not `biome check`: Biome 2's assist
would have rewritten 724 `.ts` files on the day it landed, and every rule that matters
here is a ban in `gates/rules/conventions.ts` with a reason and a case proving it fires. Two surfaces no
tool reaches: Biome has no handler for Markdown or YAML, so a page's links are `gates/rules/doc-links.ts` and
a workflow file is GitHub's to reject, and the served HTML pages are held by their render captures
rather than by a parser. `@biomejs/biome` is pinned to an exact version because a formatter's minor
release is its output.

## Source conventions (enforced)

`test/gates/rules/conventions.ts` scans extension, `lib/`, and `scripts/` **source**
(`.ts`, not `.test.ts`), so the mechanical half of the code-quality rules is a
failing test rather than a review note. The renderer rules further down are the four
`test/gates/rules/tui-*.ts` laws, and the line bar is `test/gates/rules/module-sizes.ts`.
The capture scripts are unshipped dev tooling, so they are in the banned-pattern
scan and the line bar but not in the renderer and boundary scans. It fails:

- a `TODO` / `FIXME` / `HACK` / `XXX` marker — the work is finished, or it is a
  card on the board;
- a suppression comment (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`,
  `biome-ignore`, `eslint-disable`) — fix the type or the rule instead;
- `as any` / `: any` / `<any>` / `any[]` — use `unknown` at the boundary, or
  name the host type;
- a commented-out statement, in the shapes it takes (`// const`, `// return`,
  `// if (`, a bare `// }`, …). Prose is not code, so `// for the duration of a
  call` stays.

A tool renderer is also failed when it:

- defines `renderCall(` / `renderResult(` without referencing
  `context.lastComponent`;
- hardcodes the expand key (`Ctrl+O` / `ctrl+o`) instead of binding through
  `keyText(EXPAND_KEYBINDING)`;
- repeats the raw `"app.tools.expand"` id instead of importing
  `EXPAND_KEYBINDING` from `lib/surface/tui/glyphs.ts`.

A source line takes its opt-out the same way, with the reason in the comment.
Two stand today: `allow:todo` in `extensions/todo/nudge.ts`, whose marker is
text the model reads rather than a to-do for a human, and `allow:any` in
`lib/surface/tui/tool.ts`, whose parameter is a partial result Pi types separately for
every tool.

## Extension boundaries (enforced)

An extension never imports another extension's modules. Pi loads each extension
in isolation, so the coupling is invisible at runtime and easy to reintroduce
from a test. `test/boundaries.test.ts` scans every `.ts` file under
`extensions/<name>/` — tests included — and fails any import that resolves into
a different `extensions/<other>/`, in every form: `from`, a side-effect import,
`export ... from`, or a dynamic `import()`. Share the contract instead: tool and
parameter names in `lib/tool-names.ts`, glyphs and status keys in `lib/surface/tui/glyphs.ts`,
everything else under `lib/`.

## lib/ is value-only (enforced)

State is the other half of the same boundary: Pi gives each extension its own
module cache, so a module variable in `lib/` is one copy per extension rather
than one shared value. `test/boundaries.test.ts` fails an unindented `let` or
`var`, and a module-scope `Map`, `WeakMap`, or empty array, anywhere under `lib/`.
A `new Set` is allowed because a keyword table is data; the state that has to
live somewhere is carried in the caller's closure, as `rails.ts` does. A `let`
inside a function is the closure and stays.

## Layout

Tests are grouped into capability suites beside the extension or `lib/`
subsystem they cover. `test/` holds only shared infrastructure and package-level
contracts.

```text
BEFORE  (~300 files, one per module)        AFTER  (~100 declared suites)
  extensions/bytefly/block/component.test.ts    extensions/bytefly/block/block.test.ts
  extensions/bytefly/block/fallback.test.ts     extensions/bytefly/chrome.test.ts
  extensions/bytefly/block/register.test.ts     extensions/bytefly/panel/component.test.ts
  extensions/bytefly/header/component.test.ts   ...
  extensions/bytefly/header/register.test.ts
  ...
```

```
extensions/<name>/<capability>.test.ts
extensions/<name>/<sub>/<capability>.test.ts
lib/<area>.test.ts
lib/host/git/<area>.test.ts
lib/surface/tui/<area>.test.ts
scripts/<area>.test.ts
test/
  README.md
  helpers/                 # ALL shared doubles and fixtures
    fakes.ts  context.ts  process.ts  env.ts  entries.ts  config.ts
    git.ts    platform.ts  preload.ts  clock.ts  files.ts  comments.ts
    slots/                 # the machine's capacity: browsers.ts, dir.ts, lease.ts, lines.ts
    surface.ts             # the catalog and the registered surface, counted from the tree
    docs.ts                # the Markdown readers the page contract shares (headings, sections, tables)
    board-page.ts          # the shipped board page, served over a fixture store
    board-browser.ts       # that page in a browser, over a board a suite seeds
    board-dom.ts           # the DOM shape a board suite's page predicates read, and the reads over it
    board-fixture.ts       # the working board the page suites seed through the gates
                           #   (team, plan and codebase browser coverage now lives in `bun run verify:e2e`)
    board-flow.ts          # drive a card through the board's gates, for suites about something else
    plan-view.ts           # the plan review component at a fixed width and row count, for the TUI review suites
    tool-block.ts          # a tool drawn through bytefly's frame: the extension set, the render
                           #   context, the widths, and the COLLAPSED_ROWS ceiling table
    serve.ts               # a real server a suite mounts a shipped page on, LAN share
                           #   included, and the loopback port probes that name one
    fixtures/<cap>.ts      # one per capability, never one per extension; the stem is its own
    fixtures/files/<name>  # committed binary fixtures (a legacy .doc, etc.)
  ledger/                  # one module per named suite height, read by gates/rules/suite-sizes.ts
  gates/                   # the laws: rules/<id>.ts is one rule, registry.ts the sorted list, and
                           #   laws.test.ts proves each answers nothing on this tree and something on
                           #   its own broken one; tree.ts, graph.ts and markdown.ts are the seams
  kernel/                  # the session double, checked against Pi by acceptance/session
  property/                # generators.ts, and the two suites that hold lib/base to it
                           # every contract the tree holds under `test/`, by its repo-relative path:
  test/acceptance/session.test.ts      # the session double against Pi itself: one state, both folds
  test/board-gate-actions.test.ts      # the board's write gate against every tool it can see
  test/boundaries.test.ts              # what a module may depend on, and what `lib/` may hold
  test/browser-handle.test.ts          # a browser that dies is reported as a death, not as a lost budget
  test/browser-reap.test.ts            # a boot's record, the reap, and the profile its release sweeps
  test/card-landed-close.test.ts       # a card's merge closes the plan it records, and nothing else does
  test/changelog-growth.test.ts        # a changelog only grows: one bullet per card a release landed
  test/command-doors.test.ts           # a backticked slash-command in the tree's prose is one that exists
  test/dependencies.test.ts            # a runtime dependency must not load when an extension registers
  test/doctor-skill.test.ts            # the `doctor` skill's structure
  test/effects.test.ts                 # the effect table against the tools that exist, and each mode against the list it replaced
  test/extension-docs.test.ts          # docs/extensions/: the template's order, its cap, and the surface on the page
  test/extension-load.test.ts          # the `pi` manifest and every extension loading through the fake runtime
  test/gates/graph.test.ts             # the graph seam's own cases: imports, resolution and reach
  test/gates/laws.test.ts              # the two loops every law answers, and the three facts that keep the list honest
  test/gates/markdown.test.ts          # the link rule: what a link points at, and the anchors a page answers
  test/helpers/palette-contrast.test.ts# the contrast maths, and the floors the kit's palette is held to
  test/helpers/ratchet.test.ts         # the comparison every budget table shares, at its boundaries
  test/layering.test.ts                # the rings: what each `lib/` module may reach, and which side answers
  test/lifecycle.test.ts               # a shutdown cannot hold the host
  test/naming.test.ts                  # the model-facing tool names, and the entry READMEs' tool tables
  test/pending-seam.test.ts            # real sources' bursts through the real drain, on one turn
  test/pictures.test.ts                # every committed picture's recorded size, its page's declared pair, the site's copies, and the screens' own record
  test/prompt-budget.test.ts           # the per-turn injected context, and every tool surface a request pays for
  test/property/paths.test.ts          # `lib/base/path.ts`'s invariants, over generated inputs
  test/property/text.test.ts           # `lib/base/text.ts`'s invariants, over generated inputs
  test/refactor-inventory.test.ts      # the `refactor` skill's inventory script: measures, graph, churn, budget
  test/release.test.ts                 # package version, newest tag, and the changelog's shape and bullets
  test/settings-coverage.test.ts       # the settings catalogue against the config loaders it shows
  test/shared-helpers.test.ts          # no re-declared `lib/` or helper export, and no body two files share
  test/site-docs.test.ts               # the docs site: its navigation table, walk order, Pages config and assets
  test/slots.test.ts                   # the machine's capacity, driven through its seams
  test/spliced-bodies.test.ts          # the bodies a served page receives, how they reach it, and the helpers they carry
  test/theme.test.ts                   # `themes/*.json`, incl. WCAG AA per semantic role
  test/tool-caps.test.ts               # the shape of the tool surface: every bound in the schema
  test/tool-render.test.ts             # every tool's call and result through the shared frame
  test/tool-rows.test.ts               # the rows a collapsed block may draw, and the token each must keep
  test/wait-budget.test.ts             # no wait on a literal budget under a second, and a timeout names its test
  test/wait-load.test.ts               # a starved wait's deadline is a ceiling of its budget
  test/web-classes.test.ts             # the class half of the kit's contract, across every served page
```

Rules:

- Every directory under `extensions/` holds at least one capability suite.
- A suite's path is its declaration: every `*.test.ts` file under `extensions/`,
  `lib/`, `scripts/`, or `test/` is a suite, and `test/gates/rules/layout.ts` fails a
  `.test.ts` anywhere else or an extension directory without one.
- A suite groups a capability, not a module: it may cover several modules, and a
  large module may be covered by more than one suite. Keep a suite under roughly
  400 lines; split it by capability when it grows past that. `test/gates/rules/suite-sizes.ts`
  holds the bar for the whole tree: every `.test.ts` file the tree holds is measured
  by one walk, the suites already past it are named in `test/ledger/` at their
  height, and a named height may only fall. Each row records the suite's **setups**
  too — its top-level `describe` blocks, one capability group and the world it
  builds — at a count that may only fall for the same reason: a second world in one
  file is what a split answers, and a hook count would see nothing, because a suite
  here builds its fixture inline per case. A suite's case count is not gated — a
  table-driven suite hides its count — so the line count stands in for the 40 cases
  this rule used to name.
- A card's `verify` names the size gate its work moves: a module past
  `gates/rules/module-sizes.ts`'s 600, a suite past `gates/rules/suite-sizes.ts`'s 400, a directory past
  `gates/rules/module-sizes.ts`'s 25 source modules. A spot-check
  runs both gates before the card's own line, serially and in the same tree, and refuses
  the sign when either is red, naming the gate and its tail; the sign still records the
  card's own command, so a changed `verify` cannot ride an old result. A tree without
  those two files keeps no size gates: the gates are skipped, and the sign records the
  skip — the files are what is read, never the command's exit, so the repository that
  owns the gates keeps its veto. Naming the gate
  tells the next reader which bar the work was near — leaving it out costs the
  explanation, never the run.
- Helper files live only under `test/helpers/`.
- A contract under `test/` is a `.test.ts` file the tree holds there: `test/gates/rules/test-docs.ts`
  requires `test/README.md` to list every one and no file the tree does not hold, so a root contract
  and its inventory row go together. A package-wide rule that needs only the tree's text is a law
  under `test/gates/rules/` instead, and `test/gates/migration.ts` names each contract still not one,
  with its reason — that list may only fall.
- A test that asserts platform behaviour pins it through the injectable seam
  (`isWindows: () => false`) rather than the ambient `process.platform`: the
  suite runs on all three OSes and the seam is how the other two are simulated.
  `process.platform` stays for what genuinely needs the real host — symlink
  creation, a detached child's own output, a shell `EXIT` trap, or a root whose
  own spelling the case reads (a Windows path cannot open with `/`).

## Imports

| From | Source under test | Shared helper | Fixture |
| --- | --- | --- | --- |
| `extensions/<name>/<capability>.test.ts` | `./<module>.ts` or `./<sub>/<module>.ts` | `../../test/helpers/<module>.ts` | `../../test/helpers/fixtures/<capability>.ts` |
| `lib/<area>.test.ts` | `./<module>.ts` | `../test/helpers/<module>.ts` | `../test/helpers/fixtures/<capability>.ts` |
| `scripts/<area>.test.ts` | `./<module>.ts` | `../test/helpers/<module>.ts` | `../test/helpers/fixtures/<capability>.ts` |
| `test/<name>.test.ts` | `skills/<name>/scripts/<module>.ts` | `./helpers/<module>.ts` | `./helpers/fixtures/<capability>.ts` |
