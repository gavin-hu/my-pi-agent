/**
 * The dependency layers: what each extension may reach, and which side answers a request.
 *
 * The workflow domain belongs to neither door. Its directory was renamed out of the board
 * extension's name for exactly this reason: `team` imports the domain, and while the directory
 * was named after the board that read looked like a client reaching into another extension's
 * library. Three rules follow, and this suite is the gate on them:
 *
 * - the bus is the floor: it imports no workflow rule and no extension;
 * - inside `lib/` the ladder is data (`LADDER`): `session/` is the floor, `board/` the record,
 *   `team/` the vocabulary, `workflow/` the domain, and each rung reaches only downward — the
 *   record reads `session/who.ts` and nothing else above it. A surface — `http/`, `web/`, `tui/`,
 *   `diff/`, `stream/`, `markdown/`, `browser.ts` — is above the domain, reaching it neither way;
 * - an extension reaches the domain through its public modules only (`WORKFLOW_PUBLIC`), because
 *   a rule loaded onto a tool's path is a gate the surface installed for itself.
 *
 * The second half is the runtime matrix. An allowed edge is a channel the lower extension answers, so
 * every `answerOn` registration has to live in the bus — anywhere else is an upward call dressed as a
 * request.
 *
 * The third is a served page's namespace: a prefix belongs to the page that claims it, and
 * another page spelling it is a link into a route mounted only while that page is open.
 *
 * Every edge comes from `graph.ts`'s `importEdges`, which parses rather than scans: a specifier
 * inside a comment or a string is not an import, and a type-only or deferred one still is.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { importEdges, resolveFile } from "./helpers/graph.ts";
import { dirsOf, extensionsDir, filesIn, libDir, relative, repo, sourceFiles, textOf } from "./helpers/scan.ts";

interface Edge {
	/** The importing file, relative to the repository. */
	file: string;
	line: number;
	/** The imported module, relative to the repository. */
	to: string;
}

/** Every relative import under `root`, resolved to a repository-relative path. */
function edgesOf(root: string): Edge[] {
	return filesIn(root)
		.filter((name) => name.endsWith(".ts"))
		.flatMap(edgesIn);
}

/** Every edge under `extensions/`: where an extension's reach is read. */
function extensionEdges(): Edge[] {
	return dirsOf(extensionsDir).flatMap((name) => edgesOf(join(extensionsDir, name)));
}

/** Every relative import in one file, resolved to a repository-relative path. */
function edgesIn(file: string): Edge[] {
	return importEdges(file).flatMap((edge) => {
		if (!edge.specifier.startsWith(".")) return [];
		const target = resolveFile(file, edge.specifier);
		if (target === null) return [];
		return [{ file: relative(file), line: edge.line, to: posixPath(target).slice(repo.length + 1) }];
	});
}

/**
 * The surfaces `lib/` splits into, as a suffix of their repository path: the ones that render or
 * serve — the document among them, for the renderer a page splices — the diff renderer, the stream
 * half a page is served from, and the browser launcher. Surface-to-surface is allowed; the compute
 * halves are absent because the domain may reach them, and the root modules are the floor.
 */
const SURFACES = ["markdown/", "http/", "web/", "tui/", "diff/", "stream/", "browser.ts"] as const;

/** One surface's repository path, which is the prefix an edge is matched against. */
function surfacePath(name: string): string {
	return `lib/${name}`;
}

/**
 * Every edge the surface rule reads: the domain's own, each surface directory's, and the launcher's.
 *
 * `edgesIn` is what makes `lib/browser.ts` walkable — `edgesOf` reads a directory.
 */
function surfaceEdges(): Edge[] {
	return [
		...edgesOf(join(libDir, "workflow")),
		...SURFACES.filter((name) => name.endsWith("/")).flatMap((name) => edgesOf(join(libDir, name))),
		...edgesIn(join(libDir, "browser.ts")),
	];
}

/**
 * The edges that break the direction between the domain and the surfaces, in either order.
 *
 * Pure over a list so a case can hand it the violation this tree does not have: a gate whose tree
 * holds no wrong value has to be shown biting by construction, or it is green because nothing tried.
 */
function surfaceOffenders(edges: readonly Edge[]): string[] {
	const prefixes = SURFACES.map(surfacePath);
	return edges.flatMap((edge) => {
		const fromDomain = edge.file.startsWith("lib/workflow/");
		const toSurface = prefixes.some((prefix) => edge.to.startsWith(prefix));
		if (fromDomain && toSurface)
			return [`${edge.file}:${edge.line}: imports ${edge.to} — the workflow domain is below the surfaces`];
		const fromSurface = prefixes.some((prefix) => edge.file.startsWith(prefix));
		if (fromSurface && edge.to.startsWith("lib/workflow/"))
			return [`${edge.file}:${edge.line}: imports ${edge.to} — a surface is above the workflow domain`];
		return [];
	});
}

/** One rung of the ladder: the directory it reads, the places it may not reach, and why. */
interface Rung {
	/** The directory the rung governs, as a repository-relative prefix. */
	from: string;
	/** Where an edge from `from` may not land: a directory or one module, matched as a prefix. */
	to: readonly string[];
	/** A path a covered prefix still allows, because the rung's own work needs that one module. */
	except?: readonly string[];
	/** The sentence a refusal prints, after the em dash. */
	why: string;
}

/**
 * The ladder inside `lib/`, as data: one row per directory, so a new rung is a row and not a
 * second function.
 *
 * The floor may reach nothing above it, the record nothing but one session module, and the
 * vocabulary nothing above itself. `workflow/` is the top, so its only outward rule is that it
 * imports no extension.
 */
const LADDER: readonly Rung[] = [
	{
		from: "lib/core/",
		to: [
			"lib/host/",
			"lib/board/",
			"lib/session/",
			"lib/team/",
			"lib/workflow/",
			"extensions/",
			...SURFACES.map(surfacePath),
		],
		why: "the floor is below the platform, the record, the domain, every surface and every extension",
	},
	{
		from: "lib/host/",
		to: ["lib/board/", "lib/session/", "lib/team/", "lib/workflow/", "extensions/", ...SURFACES.map(surfacePath)],
		// The one fact the platform reads off the domain: its closed verb table, which the read-only
		// allow-list is classified by. Data, not a rule a tool would be deciding for itself.
		except: ["lib/workflow/actions.ts"],
		why: "the platform is below the record and the domain, and reaches no extension",
	},
	{
		from: "lib/session/",
		to: ["lib/team/", "lib/board/", "lib/workflow/"],
		why: "the session floor is below the vocabulary, the record and the domain",
	},
	{
		from: "lib/board/",
		to: ["lib/team/", "lib/workflow/", "lib/session/", "extensions/", ...SURFACES.map(surfacePath)],
		// The signature's record reads one thing off the floor: whose write it is.
		except: ["lib/session/who.ts"],
		why: "the record is below the vocabulary, the domain, every extension and every surface",
	},
	{
		from: "lib/team/",
		to: ["lib/board/", "lib/workflow/"],
		why: "the team's vocabulary is below the record and the domain",
	},
	{
		from: "lib/workflow/",
		to: ["extensions/"],
		why: "lib/ is below every extension",
	},
];

/** Whether one rung refuses one edge, once the rung's own exception has been read. */
function refusedBy(edge: Edge, rung: Rung): boolean {
	if (!edge.file.startsWith(rung.from)) return false;
	if (rung.except?.includes(edge.to) === true) return false;
	return rung.to.some((prefix) => edge.to.startsWith(prefix));
}

/**
 * Every edge the ladder refuses, in the rung's own words. A suite is exempt: proving a composition
 * through the thing it composes is what a suite is for, and a suite is in no entry's graph.
 *
 * Pure over a list so a case can hand it the violation this tree does not have.
 */
function ladderOffenders(edges: readonly Edge[]): string[] {
	return edges.flatMap((edge) => {
		if (edge.file.endsWith(".test.ts")) return [];
		const rung = LADDER.find((row) => refusedBy(edge, row));
		if (rung === undefined) return [];
		return [`${edge.file}:${edge.line}: imports ${edge.to} — ${rung.why}`];
	});
}

/** The edges the ladder reads: every rung's directory, once each. */
function ladderEdges(): Edge[] {
	return [...new Set(LADDER.map((rung) => rung.from))].flatMap((from) => edgesOf(join(repo, from)));
}

/** One import as the floor's own rule reads it: the file, its line, and what it names. */
interface Specified {
	file: string;
	line: number;
	specifier: string;
}

/**
 * The specifiers that name Pi: the floor's one refusal, because a module that needs the host's API
 * is not a floor — it is the platform, or a surface above it.
 *
 * A suite is exempt, like every other rung here: proving that the floor composes with the host's
 * types is what a suite for the two is for.
 */
function piOffenders(specs: readonly Specified[]): string[] {
	return specs.flatMap((spec) => {
		if (!spec.file.startsWith("lib/core/") || spec.file.endsWith(".test.ts")) return [];
		if (!spec.specifier.startsWith("@earendil-works/")) return [];
		return [`${spec.file}:${spec.line}: names ${spec.specifier} — the floor knows no Pi`];
	});
}

/**
 * The edges from the floor or the platform into a root leaf, which is where a surface helper and the
 * store topology still live: neither directory is below those, so such an edge is a module in the
 * wrong place rather than a direction this tree allows.
 */
function rootLeafOffenders(edges: readonly Edge[]): string[] {
	return edges.flatMap((edge) => {
		if (!edge.file.startsWith("lib/core/") && !edge.file.startsWith("lib/host/")) return [];
		if (!/^lib\/[^/]+\.ts$/.test(edge.to)) return [];
		return [`${edge.file}:${edge.line}: imports ${edge.to} — a root leaf is above the floor and the platform`];
	});
}

/** Every specifier a directory names, resolved or not, as the floor's rule reads them. */
function specifiersUnder(dir: string): Specified[] {
	return filesIn(join(repo, dir))
		.filter((file) => file.endsWith(".ts"))
		.flatMap((file) =>
			importEdges(file).map((edge) => ({ file: relative(file), line: edge.line, specifier: edge.specifier })),
		);
}

/** The edges the two new rungs read: the floor's own and the platform's. */
function floorAndPlatformEdges(): Edge[] {
	return [...edgesOf(join(libDir, "core")), ...edgesOf(join(libDir, "host"))];
}

/**
 * The `lib/workflow/` modules an extension may import: the surface a tool or a page calls, rather
 * than a rule it would be re-deciding.
 *
 * Derived from the tree rather than imagined — `extensions/` names no other workflow module. Each
 * entry says what a surface needs it for; a module that is absent is a rule, and an extension
 * importing one is a defect the gate prints.
 */
const WORKFLOW_PUBLIC: readonly { module: string; why: string }[] = [
	{ module: "actions.ts", why: "the closed action list and the docs a tool registers" },
	{ module: "activity.ts", why: "the activity line a page prints" },
	{ module: "answer.ts", why: "the tool result's shape, its refusal sentence, and the card fact a row prints" },
	{ module: "card-dispatch.ts", why: "the call that runs a parsed card verb" },
	{ module: "claims.ts", why: "the claim a store opens" },
	{ module: "dispatch.ts", why: "the one call that runs a parsed action" },
	{ module: "door.ts", why: "the store every surface opens" },
	{ module: "join.ts", why: "the join a command runs" },
	{ module: "leave.ts", why: "the leave a command runs" },
	{ module: "notice.ts", why: "the transcript notice a handover writes" },
	{ module: "notices.ts", why: "the notices a sweep writes" },
	{ module: "page-pointer.ts", why: "the paths a page serves" },
	{ module: "params.ts", why: "the tool's parameter schema" },
	{ module: "proof.ts", why: "the proof a command reports" },
	{ module: "reason.ts", why: "the page's sentence for what happens next" },
	{ module: "round.ts", why: "the round a page builds" },
	{ module: "round-text.ts", why: "the round's lines and its two budgets" },
	{ module: "row.ts", why: "the block a row prints" },
	{ module: "seat-answer.ts", why: "the hand `/lead` writes the lease with" },
	{ module: "seat-lease.ts", why: "the lease a page's driver holds" },
	{ module: "session.ts", why: "the session a surface opens the board as" },
	{ module: "skipped.ts", why: "the sentence for the cards a sweep refused" },
	{ module: "team-retired.ts", why: "the retirement a standing reports" },
	{ module: "tone.ts", why: "the tone table every renderer reads" },
	{ module: "view.ts", why: "the wire the page and the tool both build" },
];

/** The edges an extension has into a workflow module that is not the domain's public surface. */
function workflowOffenders(edges: readonly Edge[]): string[] {
	const open = new Set(WORKFLOW_PUBLIC.map((entry) => entry.module));
	return edges.flatMap((edge) => {
		if (edge.file.endsWith(".test.ts")) return [];
		if (!edge.to.startsWith("lib/workflow/")) return [];
		const module = edge.to.slice("lib/workflow/".length);
		if (open.has(module)) return [];
		return [`${edge.file}:${edge.line}: imports ${edge.to} — ${module} is a rule, not the surface a tool calls`];
	});
}

/** The edges under one extension that land in a place the layer matrix forbids. */
function offenders(from: string, forbidden: readonly string[]): string[] {
	return edgesOf(join(extensionsDir, from))
		.filter((edge) => forbidden.some((prefix) => edge.to.startsWith(prefix)))
		.map((edge) => `${edge.file}:${edge.line}: imports ${edge.to} — ${from} may not reach that layer`);
}

/** Edges from the floor's teammate key into the workflow domain, which is the direction #1089 removed. */
function domainReachers(edges: readonly Edge[]): string[] {
	return edges
		.filter((edge) => edge.to.startsWith("lib/workflow/"))
		.map((edge) => `${edge.file}:${edge.line}: imports ${edge.to} — the teammate's key is the floor`);
}

describe("the dependency layers", () => {
	test("the bus is the floor: no workflow rule and no other extension", () => {
		// A bus that knew a card, or another extension, could not be the transport the other two
		// keep working without — and its independence row would be a lie. Its own modules are of
		// course in `extensions/session-bus/`; every other extension is what the rule forbids.
		const others = dirsOf(extensionsDir)
			.filter((name) => name !== "session-bus")
			.map((name) => `extensions/${name}/`);
		expect(offenders("session-bus", [...others, "lib/workflow/"])).toEqual([]);
	});

	test("the team's key is the floor: it reaches no workflow module, value or type", () => {
		// The bus asks this module for a record's word (#1099). A value back into the domain would load a
		// rule on the bus's start path, and a type would put the edge on the floor's own import line.
		expect(domainReachers(edgesIn(join(libDir, "team", "teammate.ts")))).toEqual([]);
	});

	test("that rule bites, so a case nobody has seen fail is not a gate", () => {
		expect(domainReachers([{ file: "lib/team/teammate.ts", line: 9, to: "lib/workflow/team-name.ts" }])).toEqual([
			"lib/team/teammate.ts:9: imports lib/workflow/team-name.ts — the teammate's key is the floor",
		]);
	});

	test("the round, the entry's second half (#1182), reaches the cards through lib and never their modules", () => {
		expect(offenders(join("board", "round"), ["extensions/board/card/", "extensions/board/seat/"])).toEqual([]);
	});

	test("the ladder holds: the floor, the record and the vocabulary stay below what is above them", () => {
		// #1100's ladder, now the record's too: a card, a read and a signature reach no rule, the
		// vocabulary reaches neither the record nor the domain, and no domain module imports an
		// extension. The record reads the floor through `session/who.ts`, which the rung allows.
		expect(ladderOffenders(ladderEdges())).toEqual([]);
	});

	test("the floor knows no Pi, and neither the floor nor the platform reaches a root leaf", () => {
		// The floor is defined by what it may not know: a `@earendil-works/*` specifier would make it
		// the platform. And a root leaf — a surface helper, the store topology — sits above both, so an
		// edge into one is a module filed in the wrong place rather than a direction this tree allows.
		expect(piOffenders(specifiersUnder("lib/core"))).toEqual([]);
		expect(rootLeafOffenders(floorAndPlatformEdges())).toEqual([]);
	});

	test("both new rules bite, and leave a suite, a platform specifier and a core edge alone", () => {
		expect(piOffenders([{ file: "lib/core/text.ts", line: 4, specifier: "@earendil-works/pi-ai" }])).toEqual([
			"lib/core/text.ts:4: names @earendil-works/pi-ai — the floor knows no Pi",
		]);
		expect(rootLeafOffenders([{ file: "lib/host/env.ts", line: 9, to: "lib/repo-key.ts" }])).toEqual([
			"lib/host/env.ts:9: imports lib/repo-key.ts — a root leaf is above the floor and the platform",
		]);
		// A suite may name the host, the platform may name Pi, and the platform may reach the floor.
		expect(
			piOffenders([{ file: "lib/core/files.test.ts", line: 13, specifier: "@earendil-works/pi-coding-agent" }]),
		).toEqual([]);
		expect(
			piOffenders([{ file: "lib/host/config.ts", line: 31, specifier: "@earendil-works/pi-coding-agent" }]),
		).toEqual([]);
		expect(rootLeafOffenders([{ file: "lib/host/config.ts", line: 40, to: "lib/core/files.ts" }])).toEqual([]);
	});

	test("the ladder rule bites on every rung, and leaves a suite and an allowed path alone", () => {
		// The table is the gate, so each row is shown refusing one edge of its own: a row nobody has
		// seen fire is a row the tree never tried.
		expect(ladderOffenders([{ file: "lib/session/who.ts", line: 3, to: "lib/team/name.ts" }])).toEqual([
			"lib/session/who.ts:3: imports lib/team/name.ts — the session floor is below the vocabulary, the record and the domain",
		]);
		expect(ladderOffenders([{ file: "lib/board/settings.ts", line: 13, to: "lib/workflow/limits.ts" }])).toEqual([
			"lib/board/settings.ts:13: imports lib/workflow/limits.ts — the record is below the vocabulary, the domain, every extension and every surface",
		]);
		expect(ladderOffenders([{ file: "lib/board/page.ts", line: 4, to: "lib/http/index.ts" }])).toEqual([
			"lib/board/page.ts:4: imports lib/http/index.ts — the record is below the vocabulary, the domain, every extension and every surface",
		]);
		expect(ladderOffenders([{ file: "lib/board/write.ts", line: 8, to: "lib/session/roster.ts" }])).toEqual([
			"lib/board/write.ts:8: imports lib/session/roster.ts — the record is below the vocabulary, the domain, every extension and every surface",
		]);
		expect(ladderOffenders([{ file: "lib/team/name.ts", line: 9, to: "lib/workflow/config.ts" }])).toEqual([
			"lib/team/name.ts:9: imports lib/workflow/config.ts — the team's vocabulary is below the record and the domain",
		]);
		expect(ladderOffenders([{ file: "lib/team/tab.ts", line: 12, to: "lib/board/card.ts" }])).toEqual([
			"lib/team/tab.ts:12: imports lib/board/card.ts — the team's vocabulary is below the record and the domain",
		]);
		expect(ladderOffenders([{ file: "lib/workflow/view.ts", line: 5, to: "extensions/board/page.ts" }])).toEqual([
			"lib/workflow/view.ts:5: imports extensions/board/page.ts — lib/ is below every extension",
		]);
		// A suite may prove a composition, and the record may read the one floor module it names.
		expect(ladderOffenders([{ file: "lib/team/tab.test.ts", line: 12, to: "lib/workflow/view.ts" }])).toEqual([]);
		expect(ladderOffenders([{ file: "lib/board/sign.ts", line: 20, to: "lib/session/who.ts" }])).toEqual([]);
	});

	test("the workflow domain and the surfaces never reach each other", () => {
		expect(surfaceOffenders(surfaceEdges())).toEqual([]);
	});

	test("the surface rule bites either way, and leaves a surface-to-surface edge alone", () => {
		// This tree holds no wrong edge, so the wrong value is manufactured: a case that has never
		// failed is a case nobody knows holds.
		expect(surfaceOffenders([{ file: "lib/workflow/x.ts", line: 3, to: "lib/http/index.ts" }])).toEqual([
			"lib/workflow/x.ts:3: imports lib/http/index.ts — the workflow domain is below the surfaces",
		]);
		expect(surfaceOffenders([{ file: "lib/tui/y.ts", line: 7, to: "lib/workflow/rules.ts" }])).toEqual([
			"lib/tui/y.ts:7: imports lib/workflow/rules.ts — a surface is above the workflow domain",
		]);
		// `web/` is a surface too, and building on the HTTP kit is the direction it is allowed to take.
		expect(surfaceOffenders([{ file: "lib/stream/server.ts", line: 28, to: "lib/http/index.ts" }])).toEqual([]);
	});

	test("an extension reaches the domain's public modules and no rule", () => {
		// `WORKFLOW_PUBLIC` is the surface a tool or a page calls. An edge to anything else is a rule
		// the extension would be deciding for itself, which is the import that made the domain a
		// second board extension in the first place.
		expect(workflowOffenders(extensionEdges())).toEqual([]);
	});

	test("the allowlist bites, and leaves a public module, a suite and the rest of `lib/` alone", () => {
		expect(workflowOffenders([{ file: "extensions/board/tools.ts", line: 31, to: "lib/workflow/rules.ts" }])).toEqual([
			"extensions/board/tools.ts:31: imports lib/workflow/rules.ts — rules.ts is a rule, not the surface a tool calls",
		]);
		// A public module, a suite proving the rule it tests, and an edge outside the domain: all three
		// pass, so the refusal above is the module and not the scan.
		expect(
			workflowOffenders([
				{ file: "extensions/board/tools.ts", line: 20, to: "lib/workflow/dispatch.ts" },
				{ file: "extensions/board/tools.test.ts", line: 9, to: "lib/workflow/land.ts" },
				{ file: "extensions/board/tools.ts", line: 12, to: "lib/board/card.ts" },
			]),
		).toEqual([]);
	});

	test("board reaches the other two by request, not by import", () => {
		// The edge is permitted; the form is not. A static import would make the page and the
		// tool unloadable with team or the bus switched off, which the independence rows forbid.
		expect(offenders("board", ["extensions/team/", "extensions/session-bus/"])).toEqual([]);
	});

	// The rule that forbade the spelling `lib/board` was the rename of #1089 proved finished, not a
	// layering invariant: `lib/team/` and `lib/session/` already carry surface names, and #1102 puts the
	// record's floor back under `lib/board/`. The ladder above says which directory reaches which.

	test("a served prefix is spelled only by the page that claims it", () => {
		// Two pages answer on the session's one origin, and each prefix is mounted only while its
		// own page is open: a link across them 404s whenever the other page is not serving. One row
		// per pair — a page that starts naming a third prefix adds its line.
		const OWNED: ReadonlyArray<{ owner: string; foreign: string }> = [
			{ owner: "code-review", foreign: "/files" },
			{ owner: "file-browse", foreign: "/review" },
		];
		// Source can spell it with either quote or inside a template, so all three count.
		const spellings = (foreign: string): string[] => [`"${foreign}`, `'${foreign}`, `\`${foreign}`];
		const offenders = OWNED.flatMap(({ owner, foreign }) =>
			sourceFiles(join(extensionsDir, owner))
				.filter((file) => spellings(foreign).some((spelling) => textOf(file).includes(spelling)))
				.map((file) => `${relative(file)} spells ${foreign}, which another page owns`),
		);
		expect(offenders).toEqual([]);
	});
});

describe("the request matrix", () => {
	/** Every channel the caller side exports: each is a question asked downward. */
	const CHANNELS = [
		"SESSION_REGISTER_REQUEST",
		"SESSION_UNREGISTER_REQUEST",
		"SESSION_SEND_REQUEST",
		"SESSION_CLAIM_REQUEST",
		"SESSION_RELEASE_REQUEST",
		"SESSION_STATUS_REQUEST",
	];

	/** The bus's own source, joined once: the one place a channel may be answered. */
	function busText(): string {
		return filesIn(join(extensionsDir, "session-bus"))
			.filter((file) => file.endsWith(".ts"))
			.map(textOf)
			.join("\n");
	}

	test("each channel is named only by the caller side and the bus", () => {
		// The caller side declares the channel; the bus answers it. A third file naming one would
		// be either an upward listener or a second owner of the envelope, and both are the edge
		// this matrix exists to prevent.
		const files = [...sourceFiles(libDir), ...sourceFiles(extensionsDir)];
		for (const channel of CHANNELS) {
			const stray = files
				.filter((file) => textOf(file).includes(channel))
				.map(relative)
				.filter((file) => file !== "lib/session/client.ts" && !file.startsWith("extensions/session-bus/"));
			expect(stray, `${channel} is named outside the caller side and the bus`).toEqual([]);
		}
	});

	test("the caller side exports the channels the bus answers", () => {
		const caller = textOf(join(libDir, "session/client.ts"));
		for (const channel of CHANNELS) {
			expect(caller).toContain(`export const ${channel} `);
			expect(busText()).toContain(channel);
		}
	});

	test("the domain and the page ask by channel rather than owning one", () => {
		// A channel named for a board or team listener would be the upward edge the matrix
		// forbids; the caller side's exports are the closed list of questions asked.
		const caller = textOf(join(libDir, "session/client.ts"));
		const named = [...caller.matchAll(/export const ([A-Z_]+_REQUEST)\b/g)].map((match) => match[1]).sort();
		expect(named).toEqual([...CHANNELS].sort());
	});
});
