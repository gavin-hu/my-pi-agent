/**
 * The dependency budget: a runtime dependency must not load when an extension registers. The package ships
 * parser and image libraries as ordinary `dependencies`, and the entrypoint is what Pi calls on every start, so
 * a dependency imported at module scope is paid on every session; the house pattern is a dynamic `import()`
 * inside the function that needs it. This walks each entrypoint's **static** graph and fails on a `dependencies`
 * package, with the chain that reaches it. A module that defers to another may not re-declare a type it exports,
 * because a facade cannot import a value without loading it.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import {
	createSourceFile,
	forEachChild,
	isCallExpression,
	isInterfaceDeclaration,
	isStringLiteral,
	isTypeAliasDeclaration,
	ScriptTarget,
	SyntaxKind,
	type Node,
} from "typescript";
import { tempDir } from "./helpers/env.ts";
import {
	cachedSpecifiers,
	entryName,
	manifestEntries,
	packageOf,
	resolveFile,
	staticGraph,
	staticSpecifiers,
} from "./helpers/graph.ts";
import { packageRoots } from "./helpers/packages.ts";

const REPO = join(import.meta.dir, "..");
/** The published library, where every module under `lib/` lives now. */
const LIBRARY = join(REPO, "packages", "pi-bytefly", "lib");

/** The packages that publish, the workspace root aside: they hand Pi every entry and every dependency. */
const PACKS = packageRoots().filter((pkg) => pkg.root !== "");
/** Every entry Pi is handed, as the packs declare them: the list a budget or a deferral is counted over. */
const ENTRIES = PACKS.flatMap((pkg) => manifestEntries(join(REPO, pkg.root)));

/** The workspace's own packages are the tree's code, not runtime dependencies: the split asks an entry to import the library statically. */
const WORKSPACE = new Set(packageRoots().map((pkg) => pkg.name));
/** What a pack declares as a runtime dependency, by name: the set a static import at registration is judged by. */
const DEPENDENCIES = new Set(PACKS.flatMap((pkg) => pkg.dependencies).filter((name) => !WORKSPACE.has(name)));

/**
 * A dependency allowed to load at registration, with the reason it must: a new exception is a reviewable sentence.
 */
const REGISTRATION_LOAD: Readonly<Record<string, string>> = {};

/**
 * The local modules one file defers through a literal `import()`: the deferral the rule asks for, and why
 * a facade restates what it cannot import. A computed specifier, or a thunk passed in from elsewhere, has
 * no edge here — and `deferralEdges` below counts what this finds, so a walker that stopped resolving
 * cannot pass the budget by finding nothing.
 */
function deferredTargets(file: string): string[] {
	const source = createSourceFile(file, readFileSync(file, "utf8"), ScriptTarget.Latest, true);
	const found: string[] = [];
	const visit = (node: Node): void => {
		if (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword) {
			const [specifier] = node.arguments;
			if (specifier && isStringLiteral(specifier)) {
				const target = resolveFile(file, specifier.text);
				if (target !== null) found.push(target);
			}
		}
		forEachChild(node, visit);
	};
	forEachChild(source, visit);
	return found;
}

/** The names a module exports as a type: an `interface`, or a `type` alias. */
function exportedTypes(file: string): string[] {
	const source = createSourceFile(file, readFileSync(file, "utf8"), ScriptTarget.Latest, true);
	const found: string[] = [];
	for (const statement of source.statements) {
		if (!isInterfaceDeclaration(statement) && !isTypeAliasDeclaration(statement)) continue;
		const exported = statement.modifiers?.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword);
		if (exported !== true || statement.name === undefined) continue;
		found.push(statement.name.text);
	}
	return found;
}

/** How many deferral edges the tree has, so a walker that stopped resolving cannot pass. */
export function deferralEdges(files: readonly string[]): number {
	return files.reduce((total, file) => total + deferredTargets(file).length, 0);
}

/**
 * Rule 5: a module that defers another may not re-declare a type that module exports.
 *
 * A facade cannot import a value without loading it, so it restates — `review-lazy.ts`
 * carried copies of `review.ts`'s decision types, and they had already drifted apart. A
 * *type* import is erased, so naming the contract costs nothing and the copy is the only
 * thing that can go wrong.
 */
export function restatedTypes(files: readonly string[]): string[] {
	const types = new Map(files.map((file) => [file, exportedTypes(file)]));
	const violations: string[] = [];
	for (const file of files) {
		const mine = types.get(file) ?? [];
		if (mine.length === 0) continue;
		for (const target of deferredTargets(file)) {
			const theirs = new Set(types.get(target) ?? []);
			for (const name of mine) {
				if (!theirs.has(name)) continue;
				violations.push(
					`${repoRelative(file)}:${name} re-declares ${repoRelative(target)}:${name}; name it with an import type instead`,
				);
			}
		}
	}
	return [...new Set(violations)].sort();
}

/** A readable chain from the entrypoint to the module that made the import. */
function chainOf(parents: ReadonlyMap<string, string>, file: string): string {
	const walked = [file];
	let current = parents.get(file);
	while (current !== undefined) {
		walked.unshift(current);
		current = parents.get(current);
	}
	return walked.map((step) => relative(REPO, step)).join(" → ");
}

/** Each dependency one entrypoint loads at registration, with the chain that reaches it. */
function registrationLoads(entry: string): string[] {
	const parents = new Map<string, string>();
	const queue = [entry];
	const found: string[] = [];
	while (queue.length > 0) {
		const file = queue.shift() as string;
		for (const specifier of staticSpecifiers(file)) {
			const pkg = packageOf(specifier);
			if (pkg !== null && DEPENDENCIES.has(pkg) && !(pkg in REGISTRATION_LOAD)) {
				found.push(`${chainOf(parents, file)} imports "${pkg}"`);
				continue;
			}
			if (pkg !== null) continue;
			const target = resolveFile(file, specifier);
			if (target !== null && !parents.has(target)) {
				parents.set(target, file);
				queue.push(target);
			}
		}
	}
	return found;
}

describe("dependency budget", () => {
	test("no runtime dependency loads when an extension registers", () => {
		const loads = [...new Set(ENTRIES.flatMap(registrationLoads))].sort();
		expect(
			loads,
			"load the package inside the function that needs it (the extract/xlsx.ts pattern), or name a reason in REGISTRATION_LOAD",
		).toEqual([]);
	});

	test("the scan tells a static import from a dynamic one", () => {
		// The guard is only as good as this distinction: a dynamic import is the fix.
		const dir = tempDir("dep-scan-");
		const file = join(dir, "sample.ts");
		writeFileSync(
			file,
			[
				'import value from "static-default";',
				'import { named } from "static-named";',
				'import type { Shape } from "type-only";',
				'import { type Only } from "type-named";',
				'import mixed, { type Also } from "mixed";',
				'import "side-effect";',
				'export * from "reexported";',
				'export type { Gone } from "type-reexport";',
				'const lazy = await import("dynamic");',
				"void lazy; void value; void named; void mixed;",
			].join("\n"),
		);
		expect(staticSpecifiers(file).sort()).toEqual([
			"mixed",
			"reexported",
			"side-effect",
			"static-default",
			"static-named",
		]);
	});
	test("a cached reader hands a shared module to the walk once, however many entries reach it", () => {
		// Every entry reaches the same shared modules, and each uncached read is a parse: one walk of this tree
		// spent 19,513 reads over 946 files.
		const dir = tempDir("graph-cache-");
		writeFileSync(join(dir, "shared.ts"), "export const shared = 1;\n");
		writeFileSync(join(dir, "one.ts"), 'import { shared } from "./shared.ts";\nvoid shared;\n');
		writeFileSync(join(dir, "two.ts"), 'import { shared } from "./shared.ts";\nvoid shared;\n');
		const reads: string[] = [];
		const read = cachedSpecifiers((file) => {
			reads.push(file);
			return staticSpecifiers(file);
		});
		expect(staticGraph(join(dir, "one.ts"), read).size).toBe(2);
		expect(staticGraph(join(dir, "two.ts"), read).size).toBe(2);
		const shared = reads.filter((file) => file.endsWith("shared.ts"));
		expect(shared, "a shared module is parsed once per reader").toHaveLength(1);
	});
});

/**
 * The surfaces a rule keeps out, rather than a list that keeps growing.
 *
 * A full-screen surface lives under `view/` — the `wechat` doc's "`view/` draws a
 * full-screen surface" is the same rule — the served-page kit (`lib/surface/http/`,
 * `mount.ts` excepted) is only reachable from one, and the serve runtime
 * (`extensions/serve/{serve,server,sink,compress}.ts`) loads on the first bind.
 * Filing a screen under `view/` is therefore what makes it lazy; there is no row to remember.
 */
const DEFERRED_BY_RULE: readonly RegExp[] = [
	/^(?:packages\/pi-bytefly(?:-[a-z]+)?\/)?extensions\/[^/]+\/view\/[^/]+\.ts$/,
	/^packages\/pi-bytefly\/lib\/surface\/http\/(?!mount\.ts$)[^/]+\.ts$/,
	/^packages\/pi-bytefly\/extensions\/serve\/(?:serve|server|sink|compress)\.ts$/,
];

/** Whether a repo-relative module is one the rules keep off the registration path. */
function deferredByRule(path: string): boolean {
	return DEFERRED_BY_RULE.some((rule) => rule.test(path));
}

/** Why a rule-matched module is deferred, for the failure message. */
function ruleOf(path: string): string {
	if (path.startsWith("packages/pi-bytefly/extensions/serve/")) {
		return "the serve runtime loads on the first bind, never at registration";
	}
	return path.startsWith("packages/pi-bytefly/lib/surface/http/")
		? "the served-page kit loads when a page is served, never at registration"
		: "a full-screen surface loads in the TUI branch that opens it";
}

/**
 * The deferrals a rule cannot express, each with the sentence that says when it loads: the entry modules are what Pi
 * calls on every start, so a static import here is the regression. Each facet's rows share one prefix.
 */ const CODEBASE = "packages/pi-bytefly-code/extensions/codebase";
const TEAM = "packages/pi-bytefly-team/extensions/team";

const DEFERRED_FROM_REGISTRATION: Readonly<Record<string, string>> = {
	"packages/pi-bytefly-wechat/extensions/wechat/bridge.ts": "the bridge loads when a bound session starts it",
	"packages/pi-bytefly/extensions/plan/web.ts":
		"the browser page loads on /plan list's Enter or the plan tool's exit action",
	"packages/pi-bytefly/extensions/plan/review.ts": "the review gate and its TUI screen load on the first plan exit",
	"packages/pi-bytefly/extensions/plan/plan-note.ts":
		"a note loads inside the save that carries one, never at registration",
	[`${TEAM}/page.ts`]: "the board page loads on the first /board",
	"packages/pi-bytefly/extensions/subagent/log.ts": "the run log is opened by the spawn, not at registration",
	"packages/pi-bytefly/extensions/subagent/prune.ts": "the log sweep loads on the first session start",
	[`${TEAM}/mail/record.ts`]: "the record's one writer loads when the bus starts, never at registration",
	[`${TEAM}/mail/status.ts`]: "the rows load on the first status, board, or snapshot read",
	[`${CODEBASE}/config/browse.ts`]: "the browse config loads when /browse opens a page",
	[`${CODEBASE}/tree/paths.ts`]: "the browse path guard loads when /browse resolves or serves a path",
	[`${CODEBASE}/diff/repo.ts`]: "the browse status and diff load when /browse opens a page",
	[`${CODEBASE}/config/review.ts`]: "the review config loads when /review opens a page",
	[`${CODEBASE}/diff/read.ts`]: "the review's snapshot reader loads when a page opens or a write checks it",
	[`${CODEBASE}/transport/review/router.ts`]: "the review's routes load with the page's mount",
	[`${CODEBASE}/page.ts`]: "the page loads on the first /browse, /review or code_review open",
	[`${CODEBASE}/comment/store.ts`]: "the review's own record loads with the page that holds it",
	[`${CODEBASE}/comment/session.ts`]: "the session's page lifecycle loads on its first open",
	"packages/pi-bytefly/extensions/git/worktree/screen.ts": "the worktree screen loads in the TUI branch of /worktree",
	"packages/pi-bytefly/extensions/bytefly/panel/tui.ts": "the panel screen loads in the TUI branch of /bytefly",
	"packages/pi-bytefly/extensions/bytefly/panel/kit.ts":
		"the panel's listing, prices, and theme names load when /bytefly opens a surface",
	"packages/pi-bytefly/extensions/bytefly/panel/format.ts": "the panel's listing text loads with panel/kit.ts",
	"packages/pi-bytefly/extensions/bytefly/panel/join.ts": "the panel's model loads with panel/kit.ts",
	"packages/pi-bytefly/extensions/bytefly/panel/prices.ts": "the price report loads on /bytefly prices",
	"packages/pi-bytefly/extensions/bytefly/panel/themes.ts":
		"the shipped theme names load when /bytefly builds a settings view",
	"packages/pi-bytefly/extensions/bytefly/picker/resources.ts":
		"the resource helpers load with the picker, when /bytefly resolves a listing",
	"packages/pi-bytefly/extensions/bytefly/panel/settings-runtime.ts":
		"the settings runtime loads when /bytefly opens settings or the panel",
	"packages/pi-bytefly/extensions/bytefly/picker/discovery.ts":
		"resource discovery loads when /bytefly lists or opens the panel",
	"packages/pi-bytefly/extensions/bytefly/picker/runtime.ts":
		"the picker runtime loads when /bytefly opens its panel or a listing",
	"packages/pi-bytefly/extensions/bytefly/panel/skills.ts":
		"the skill lookup loads when /bytefly lists skills or opens the panel",
};

/**
 * What each entry may statically evaluate, keyed by extension name.
 *
 * Like `LONG_MODULES`, the bar may only fall: a feature that needs more modules
 * has to justify the raise here, and a deferral that lands lowers it. The budget
 * is per entry rather than one total because Pi imports each extension with its
 * own module cache — a shared `lib/` module is paid once *per importing entry* —
 * so a total lets one entry balloon while another's deferral pays for it, and a total nothing
 * asserts is a fact with nothing holding it: the rows are the fact.
 *
 * `board` 62 -> 63, `team` 52 -> 53, `job` 45 -> 46 and `session-bus` 44 -> 45 for
 * `lib/record/session/layout.ts`: the bus's layout, its one stored-name rule and its two publishes are the
 * file layer every bus reader shares, and they are reached through `lib/record/session/roster.ts`, which
 * each of those entries already loads — so the cost is one pure module in four graphs, not a new
 * graph. It cannot defer: a record, an inbox name and a claim are spelled by it before the first
 * read, and the board's tab counts a repository's mail through it with no bus running.
 *
 * That reason was wrong about three of the four, and #658 is the correction rather than a
 * deletion: nothing spells a path before the first read — every use is inside an async body — so
 * the layer now loads where a read needs it, and `board` 63 -> 62, `team` 53 -> 52 and
 * `job` 46 -> 45 pay it back. What could not defer was the *edge*, not the read: the roster's
 * constants, `workflow/session.ts`'s `BUS_DIR_NAME` and `session-mail.ts`'s four imports were each
 * a static import used only inside functions, and the one genuine blocker was `idOfFile`, a
 * synchronous rule over the bus's suffix — it moved to its only caller, `session-bus`'s
 * `mail-store.ts`, which already imports it. `session-bus` keeps 45: its
 * `createBusStore` and `createMailStore` are synchronous factories whose methods close over
 * `busPaths`, so deferring there means an async factory, which is a refactor of the writer for a
 * budget three other rows are about. The lesson for a later reader is the one this note exists
 * to carry: "reached through X" names one carrier, and a static import is a graph edge that can be
 * moved into a function without changing what any caller waits on.
 * `plan` went 56 -> 57 for the transcript's preview drawing the review's task box through the
 * kit's `checkbox`, and 53 -> 54 for `plans-command.ts`: a command's completer is synchronous, so
 * a `/plans` line's four words exist before the first turn while its verbs load behind the handler.
 *
 * `session-bus` went 44 -> 45 for `send-request.ts` and 45 -> 46 for `claim-request.ts`, and came
 * back to 42 when the two folded into `requests.ts` with the membership pair (#1097). The reason
 * both went up is the reason they are one surface: a send, a claim and a join all have to be
 * answerable before any tool or session start, so a listener cannot defer behind a first call — and
 * they are one `answerOn` registration each either way. The sixth answer, the roster, costs no
 * module at all: `lib/bus-request.ts` is already in this graph, and `lib/record/session/client.ts` lost the
 * nested `session` call and the deferred `session/layout.ts` read it needed to answer one.
 *
 * `subagent` went 33 -> 34: an aborted or timed-out run signals the process tree, so
 * `run.ts` asks `lib/spawn.ts` for a child in its own group and for the group kill, the
 * rule `job` and `watch` already share, instead of a second copy of `kill(-pid)` and
 * `taskkill /T` in the runner.
 *
 * `board` went 59 -> 60 and `team` 49 -> 50 for the board lock (now `extensions/team/board/lock.ts`): the window a
 * card's write is checked and renamed in is one responsibility, and the module bar
 * keeps it out of `board/store.ts` — nor can it be deferred, because it is the path
 * every write takes rather than a surface a session may never open.
 *
 * `board` 61 -> 62 and `team` 51 -> 52 for `lib/pool.ts`: a pile read is one round trip
 * per card file, so `board/read.ts` fans the reads out on the bound `file-browse` and
 * `worktree` already share — which is the honest fix for a path every listing, every write
 * and every page frame takes, rather than a third worker loop or a deferral of a pure
 * module behind the first read. Same reason as the lock: not a surface a session may never
 * open.
 *
 * `wechat`'s row went 30 -> 31 for `state/binding.ts`: the session's binding is a
 * pure reader of the branch that the lifecycle events consult before any bridge
 * exists, so it cannot defer behind the account check it decides. It went 31 -> 32
 * for `text/remedy.ts`: every notice that reports a missing bridge names the step
 * that fixes it, and the command path asks which step that is before any bridge
 * is loaded, so the sentences cannot live behind the bridge or the screen.
 *
 * The heights moved as the tree did: the board's `bytefly.json` section became
 * one module (`board/config.ts`, read by `board` and by `team` through the store)
 * and the signer rule another (`board/lead.ts`); the page's seat (`board/seat.ts`)
 * became `lib/`, which the settings screen loads too. Folding `plan` into one
 * action tool adds one to `plan` and defers none — `tools/refusal.ts` is the one
 * rejected-call shape five actions share — and `worktree`'s folded tool draws
 * bytefly's generic fallback, exactly as its four tools did. `job`'s 1017-line
 * runtime became three modules of one responsibility, only the last of which
 * brings `lib/child.ts` with it: the three are the split, and every one of them
 * is what the old single module already evaluated, spread differently.
 * `worktree`'s one raise is `lib/events.ts`: the channel `file-browse` follows moved
 * out of the publishing module, so both sides compile against one name. The fourteen entries
 * that declare a string-enum parameter each pay one more for `lib/tool-schema.ts`, the type
 * Pi's typings dropped — `board` and `team` joined in #748, and built at load it cannot defer.
 * `lib/config.ts`'s JSON boundary became `lib/json.ts`. Fifteen entries that clamp a
 * number *and* load their own `bytefly.json` section now evaluate both modules —
 * bytefly, board, file-read, goal, job, memory, rewind, serve, subagent, team, todo,
 * watch, web-access, worktree and wechat — and fourteen of them raise their row, because
 * `wechat`'s 30 already held one of slack over its 29, so the total went 704 -> 718. That
 * is what the seam costs. What it buys is `session-bus`: the one entry that needs the
 * boundary and no document, which swaps `config.ts` for `json.ts` at the same count.
 * `board`'s and `team`'s rows go up one for `lib/record/board/kind.ts` and one for `lib/record/workflow/signs.ts`: the card's kind, its two
 * normalizers and the sign rules are read by the record's parser, by every write, and by `config.ts` before any surface draws,
 * so they cannot defer behind the call that needs them, and moving them out is what keeps `card.ts` and `lead.ts` under the bar.
 *
 * #1126 split json into `value.ts`/`files.ts` and format into `text.ts`/`copy.ts`; each entry
 * that reached both halves deferred what it does not need before its first draw (card #1126).
 */

function repoRelative(file: string): string {
	return posixPath(relative(REPO, file));
}

/** Every `.ts` module under the four packs' `extensions/` and the base's `lib/`. */
function everySourceFile(): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(path);
		}
	};
	for (const dir of ["pi-bytefly", "pi-bytefly-code", "pi-bytefly-team", "pi-bytefly-wechat"].map((pkg) =>
		join("packages", pkg, "extensions"),
	))
		walk(join(REPO, dir));
	walk(join(REPO, "packages", "pi-bytefly", "lib"));
	return found;
}

/** Every local module one entrypoint loads statically, its entry included. */

describe("registration module budget", () => {
	test("the deferred surfaces do not load when an extension registers", () => {
		const offenders: string[] = [];
		for (const entry of ENTRIES) {
			const graph = staticGraph(entry);
			const reached = new Set([...graph].map(repoRelative));
			for (const path of reached) {
				if (deferredByRule(path)) offenders.push(`${repoRelative(entry)} statically imports ${path}; ${ruleOf(path)}`);
			}
			for (const [path, when] of Object.entries(DEFERRED_FROM_REGISTRATION)) {
				if (!reached.has(path)) continue;
				offenders.push(`${repoRelative(entry)} statically imports ${path}; ${when}`);
			}
		}
		expect(
			offenders,
			"load the module inside the command, handler, or TUI branch that needs it; a static import pays it on every start",
		).toEqual([]);
	});

	test("the deferral map carries no stale entry", () => {
		const stale = Object.keys(DEFERRED_FROM_REGISTRATION).filter((path) => !existsSync(join(REPO, path)));
		expect(stale, "drop the row, or restore the module it names").toEqual([]);
	});

	test("every rule still names a module on disk", () => {
		// A rule that matches nothing has quietly stopped applying, the same failure
		// mode `LONG_MODULES`' stale-entry test covers.
		const files = everySourceFile().map(repoRelative);
		const dead = DEFERRED_BY_RULE.filter((rule) => !files.some((file) => rule.test(file)));
		expect(dead.map(String), "a rule that matches nothing has stopped applying; fix it or drop it").toEqual([]);
	});

	test("plan pays for nothing it only reaches from a call", () => {
		// The property, not the row: put any of #720's edges back as a static import and this
		// fails on the module itself, where reading its budget row would still pass — a reverted
		// deferral with the row left lowered is exactly the drift a row alone cannot see. Each
		// path is named with the call that owns it now.
		const deferred: readonly (readonly [string, string])[] = [
			["lib/record/store/repo-key.ts", "`plans.ts`'s resolve, when a plan path is first needed"],
			["lib/host/git/index.ts", "the cluster repo-key loads with it"],
			["lib/host/git/runner.ts", "the cluster repo-key loads with it"],
			["lib/host/git/read.ts", "the cluster repo-key loads with it"],
			["packages/pi-bytefly/extensions/plan/plan-files.ts", "the write and saveFeedback calls"],
			["lib/host/files.ts", "the temp name plan-files keeps"],
			["lib/rails.ts", "the index command, which loads it with the dock"],
			["packages/pi-bytefly/extensions/plan/review-lazy.ts", "the review screen, on exit"],
		];
		const graph = [...staticGraph(join(REPO, "packages", "pi-bytefly", "extensions", "plan", "index.ts"))].map(
			repoRelative,
		);
		const reached = deferred.filter(([path]) => graph.includes(path)).map(([path]) => path);
		expect(reached, "a deferral was reverted: load the module inside the call that needs it").toEqual([]);
	});

	test("the injected-context rule is loaded by the handler that needs it", () => {
		// The property, not a row: the five that only prune their own message must not pay
		// `lib/notice.ts`, while the one that builds it and the one that draws it do (#658).
		const viaHandler = ["goal", "todo", "plan", "memory", "board"];
		const notice = join(LIBRARY, "host", "notice.ts");
		const paying = ENTRIES.filter((entry) => viaHandler.includes(entryName(entry)) && staticGraph(entry).has(notice));
		expect(paying.map(entryName), "load the rule inside the context handler that calls it").toEqual([]);
		// The two that pay it are the premise of no row moving: `pending` assembles the notice and
		// bytefly draws it, and a source no longer builds one.
		const loaders = ["bytefly", "pending"];
		const missing = loaders.filter((name) => {
			const entry = ENTRIES.find((candidate) => entryName(candidate) === name);
			return entry === undefined || !staticGraph(entry).has(notice);
		});
		expect(missing, "the notice's own loaders are what make the zero-raise shape work").toEqual([]);
	});

	test("the bus's file layer is owned by one entry, and no other pays it", () => {
		// The rows above say the other entries no longer pay `lib/record/session/layout.ts`; this says
		// why that is a property rather than a number. Every read of the bus happens inside an async
		// body, so the layer loads where a read needs it — a graph that still reaches it is a static
		// import somebody put back. `team` is the exception and owns the writer: the mail's store and
		// mail stores are synchronous factories whose methods close over `busPaths`, so an async
		// factory would be the price of its row falling.
		const carriers = ENTRIES.filter((entry) => entryName(entry) !== "team");
		const reached = carriers.filter((entry) => staticGraph(entry).has(join(LIBRARY, "record/session/layout.ts")));
		expect(reached.map(entryName), "load the layer inside the read that spells a path").toEqual([]);
		const owner = ENTRIES.find((entry) => entryName(entry) === "team");
		expect(owner, "the merged entry is the layer's owner").toBeDefined();
		expect(
			staticGraph(owner as string).has(join(LIBRARY, "record/session/layout.ts")),
			"team keeps the layer: its mail factories are synchronous",
		).toBe(true);
	});
});

describe("deferred contracts", () => {
	test("a module that defers to another restates none of its types", () => {
		const files = everySourceFile();
		// A walker that stopped resolving `import()` would leave both checks below vacuous.
		expect(deferralEdges(files), "the tree defers tens of modules").toBeGreaterThan(20);
		expect(
			restatedTypes(files),
			"import the type from the module the facade defers to; a type import is erased, so it costs the registration path nothing",
		).toEqual([]);
	});

	test("the check tells a restated type from an imported one", () => {
		const dir = tempDir("deferral-");
		const impl = join(dir, "impl.ts");
		const facade = join(dir, "facade.ts");
		writeFileSync(impl, "export interface Choice { action: string }\nexport type Decision = { ok: boolean };\n");
		// The facade restates one type and names the other, which is the whole rule.
		writeFileSync(
			facade,
			[
				'import type { Choice } from "./impl.ts";',
				"export type Decision = { ok: boolean };",
				'export const load = (): Promise<unknown> => import("./impl.ts");',
				"export type Loaded = Choice | Decision;",
			].join("\n"),
		);

		const violations = restatedTypes([impl, facade]);
		expect(violations).toHaveLength(1);
		expect(violations[0]).toContain("facade.ts:Decision re-declares");
		expect(violations[0]).toContain("impl.ts:Decision");
		expect(deferralEdges([impl, facade])).toBe(1);

		// The fix is what the real tree does: the facade names the type and declares none.
		writeFileSync(
			facade,
			[
				'import type { Choice, Decision } from "./impl.ts";',
				'export const load = (): Promise<unknown> => import("./impl.ts");',
				"export type Loaded = Choice | Decision;",
			].join("\n"),
		);
		expect(restatedTypes([impl, facade])).toEqual([]);
	});
});
