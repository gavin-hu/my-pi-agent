/**
 * The rings: what each `lib/` module may reach, and which side answers a request.
 *
 * `lib/` is four layers — `base/`, `host/`, `record/`, `surface/` — and a module's layer is its path.
 * Inside `record/` the order is a path too, one rung per subject. So the rule is one comparison
 * (`RINGS`, deepest prefix wins): an edge may go to its own rank or any rank below, and `REACHES`
 * names the two upward reads the tree needs. There is no table of allowed pairs, because the path is
 * the table.
 *
 * Three rules survive beside it: the bus is the floor, importing no workflow rule and no extension; an
 * extension reaches the domain through its public modules only (`WORKFLOW_PUBLIC`), because a rule
 * loaded onto a tool's path is a gate the surface installed for itself; and the runtime matrix — every
 * `answerOn` lives in the bus, or it is an upward call dressed as a request. Every edge comes from
 * `graph.ts`'s `importEdges`, which parses rather than scans: a specifier in a comment or a string is
 * not an import, and a type-only or deferred one still is.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { importEdges, resolveFile } from "./helpers/graph.ts";
import { packageOf, packageRelative, packageRoots } from "./helpers/packages.ts";
import { dirsOf, extensionsDir, filesIn, libDir, relative, repo, sourceFiles, textOf } from "./helpers/scan.ts";
import { ioOffenders } from "./gates/graph.ts";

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

/** One ring: the directory that is its name inside a package, its height, and the sentence a reader gets. */
interface Ring {
	/**
	 * The package-relative directory, `lib/base/` — one rung of one library, whichever package roots it.
	 * A ring is not a repository path, or the ladder would be written twice, once per package.
	 */
	dir: string;
	/** Its height, low to high. A module may reach its own height and every one below it. */
	rank: number;
	why: string;
}

/** A ring placed in the checkout: the rung, and the repository prefix it answers for today. */
interface Placed extends Ring {
	prefix: string;
}

/**
 * The rings, low to high, as package-relative directories; a deeper prefix wins. `lib/record/` itself
 * has no row on purpose: every module sits in a rung, so a file left directly in it is in no ring at
 * all — the failure a reader should see, rather than a bar it quietly inherits.
 */
const RINGS: readonly Ring[] = [
	{ dir: "lib/base/", rank: 0, why: "the floor" },
	{ dir: "lib/host/", rank: 1, why: "the platform" },
	{ dir: "lib/record/session/", rank: 2, why: "the bus's floor" },
	{ dir: "lib/record/store/", rank: 3, why: "the bus's disk" },
	{ dir: "lib/record/goal/", rank: 4, why: "the goal" },
	{ dir: "lib/record/todo/", rank: 4, why: "the list" },
	{ dir: "lib/record/plans/", rank: 4, why: "the plan store" },
	{ dir: "lib/record/board/", rank: 5, why: "the record" },
	{ dir: "lib/record/team/", rank: 6, why: "the vocabulary" },
	{ dir: "lib/record/workflow/", rank: 7, why: "the domain" },
	{ dir: "lib/surface/", rank: 8, why: "the surface" },
];

/** One repository prefix, placed under the package that roots it. */
function prefixOf(dir: string, root: string): string {
	return root === "" ? dir : `${root}/${dir}`;
}

/**
 * The ring a repository path sits in: the deepest rung of the package that holds it, and nothing for
 * a stray. The package is resolved first, so `lib/base/` and `packages/pi-bytefly/lib/base/` are the
 * same answer to two layouts rather than one rung written twice.
 */
function ringOf(path: string): Placed | undefined {
	const pkg = packageOf(path);
	const inside = packageRelative(path);
	let found: Placed | undefined;
	for (const ring of RINGS) {
		if (!inside.startsWith(ring.dir)) continue;
		if (found === undefined || ring.dir.length > found.dir.length) {
			found = { ...ring, prefix: prefixOf(ring.dir, pkg?.root ?? "") };
		}
	}
	return found;
}

/** The only upward reads: the platform's one data table, and the record's one floor module. A named rung-relative path, not a prefix, so a third fails. */
const REACHES: readonly { from: string; to: string; why: string }[] = [
	{
		from: "lib/host/",
		to: "lib/record/workflow/actions.ts",
		why: "the closed verb table the read-only allow-list is classified by: data, not a rule",
	},
	{
		from: "lib/record/board/",
		to: "lib/record/session/who.ts",
		why: "the signature's record asks whose write it is",
	},
];

/** Whether one edge is one the tree keeps by name rather than by height, read inside its package. */
function reaches(edge: Edge): boolean {
	const from = packageRelative(edge.file);
	const to = packageRelative(edge.to);
	return REACHES.some((row) => from.startsWith(row.from) && to === row.to);
}

/**
 * Every edge the rings refuse, in the ring's own words: an import that goes up, or a path in no ring
 * at all. A suite is exempt — proving a composition through the thing it composes is what a suite is
 * for, and a suite is in no entry's graph.
 *
 * Pure over a list so a case can hand it the violation this tree does not have: a gate whose tree
 * holds no wrong value has to be shown biting by construction, or it is green because nothing tried.
 */
function ringOffenders(edges: readonly Edge[]): string[] {
	return edges.flatMap((edge) => {
		if (edge.file.endsWith(".test.ts")) return [];
		const from = ringOf(edge.file);
		if (from === undefined) return [`${edge.file}:${edge.line}: imports ${edge.to} — a lib module sits in no ring`];
		const to = ringOf(edge.to);
		if (to === undefined) return [];
		if (to.rank <= from.rank || reaches(edge)) return [];
		return [`${edge.file}:${edge.line}: imports ${edge.to} — ${from.why} is below ${to.why}`];
	});
}

/** The edges the rings read: every ring's own directory, once per package that has it. */
function ringEdges(): Edge[] {
	const roots = packageRoots().flatMap((pkg) =>
		RINGS.map((ring) => join(repo, prefixOf(ring.dir, pkg.root))).filter((dir) => existsSync(dir)),
	);
	return [...new Set(roots)].flatMap((root) => edgesOf(root));
}

/**
 * The `lib/record/workflow/` modules an extension may import: the closed verb table (a tool registers
 * the actions it offers and a refusal names the verb it refused), and the evidence rule a spot-check
 * asks before it starts a process — a decision a door must be able to prove without a shell.
 *
 * That is the whole list; every other module there is a rule. The board's own rules left `lib/` for
 * `extensions/team/card/`, so `test/boundaries.test.ts` refuses the rest — the stronger rule. */
const WORKFLOW_PUBLIC: readonly { module: string; why: string }[] = [
	{ module: "actions.ts", why: "the closed action list and the docs a tool registers" },
	{ module: "evidence.ts", why: "the run-or-reuse decision a spot-check asks before any process" },
];

/** The edges an extension has into a workflow module that is not the domain's public surface. */
function workflowOffenders(edges: readonly Edge[]): string[] {
	const open = new Set(WORKFLOW_PUBLIC.map((entry) => entry.module));
	return edges.flatMap((edge) => {
		if (edge.file.endsWith(".test.ts")) return [];
		if (!edge.to.startsWith("lib/record/workflow/")) return [];
		const module = edge.to.slice("lib/record/workflow/".length);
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
		.filter((edge) => edge.to.startsWith("lib/record/workflow/"))
		.map((edge) => `${edge.file}:${edge.line}: imports ${edge.to} — the teammate's key is the floor`);
}

/** One import as the floor's own rule reads it: the file, its line, and what it names. */
interface Specified {
	file: string;
	line: number;
	specifier: string;
}

/** The specifiers that name Pi: a module needing the host's API is the platform, not the floor. A suite is exempt. */
function piOffenders(specs: readonly Specified[]): string[] {
	return specs.flatMap((spec) => {
		if (!spec.file.startsWith("lib/base/") || spec.file.endsWith(".test.ts")) return [];
		if (!spec.specifier.startsWith("@earendil-works/")) return [];
		return [`${spec.file}:${spec.line}: names ${spec.specifier} — the floor knows no Pi`];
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

describe("the rings", () => {
	test("every edge stays at its own rank or goes down", () => {
		// The tree's own edges, read from the three rings' directories. One refusal here is a module
		// filed in the wrong ring or an import that reaches over the one it belongs to.
		expect(ringOffenders(ringEdges())).toEqual([]);
	});

	test("the order bites upward at every rank, and leaves a downward edge, a suite and both exceptions alone", () => {
		// The list is the gate, so each step is shown refusing one edge of its own: a rank nobody has
		// seen fire is a rank the tree never tried.
		expect(ringOffenders([{ file: "lib/base/text.ts", line: 4, to: "lib/host/config.ts" }])).toEqual([
			"lib/base/text.ts:4: imports lib/host/config.ts — the floor is below the platform",
		]);
		expect(ringOffenders([{ file: "lib/host/env.ts", line: 9, to: "lib/record/session/who.ts" }])).toEqual([
			"lib/host/env.ts:9: imports lib/record/session/who.ts — the platform is below the bus's floor",
		]);
		expect(ringOffenders([{ file: "lib/record/session/who.ts", line: 3, to: "lib/record/board/card.ts" }])).toEqual([
			"lib/record/session/who.ts:3: imports lib/record/board/card.ts — the bus's floor is below the record",
		]);
		expect(ringOffenders([{ file: "lib/record/board/lane.ts", line: 8, to: "lib/record/team/name.ts" }])).toEqual([
			"lib/record/board/lane.ts:8: imports lib/record/team/name.ts — the record is below the vocabulary",
		]);
		expect(ringOffenders([{ file: "lib/record/plans/text.ts", line: 9, to: "lib/record/team/name.ts" }])).toEqual([
			"lib/record/plans/text.ts:9: imports lib/record/team/name.ts — the plan store is below the vocabulary",
		]);
		expect(ringOffenders([{ file: "lib/record/team/tab.ts", line: 12, to: "lib/record/workflow/view.ts" }])).toEqual([
			"lib/record/team/tab.ts:12: imports lib/record/workflow/view.ts — the vocabulary is below the domain",
		]);
		expect(ringOffenders([{ file: "lib/record/workflow/view.ts", line: 5, to: "lib/surface/tui/tool.ts" }])).toEqual([
			"lib/record/workflow/view.ts:5: imports lib/surface/tui/tool.ts — the domain is below the surface",
		]);
		// A path in no ring is a module in the wrong place, and says so rather than passing.
		expect(ringOffenders([{ file: "lib/stray.ts", line: 2, to: "lib/base/text.ts" }])).toEqual([
			"lib/stray.ts:2: imports lib/base/text.ts — a lib module sits in no ring",
		]);
		// Downward is the direction everything takes, a suite may prove a composition, and the two
		// named reads are allowed at the height they cross.
		const allowed: Edge[] = [
			{ file: "lib/surface/web/shell.ts", line: 7, to: "lib/record/board/lane.ts" },
			{ file: "lib/record/team/tab.test.ts", line: 12, to: "lib/record/workflow/view.ts" },
			{ file: "lib/host/policy.ts", line: 36, to: "lib/record/workflow/actions.ts" },
			{ file: "lib/record/board/sign.ts", line: 20, to: "lib/record/session/who.ts" },
		];
		expect(ringOffenders(allowed)).toEqual([]);
	});

	test("every named read still names the edge it is for", () => {
		// An exception nobody takes is a path that moved, so the list is read against the tree.
		const reached = new Set(ringEdges().map((edge) => packageRelative(edge.to)));
		expect(REACHES.filter((row) => !reached.has(row.to)).map((row) => row.to)).toEqual([]);
	});

	test("the floor knows no Pi, and that rule bites while leaving a suite and the platform alone", () => {
		// A floor that knew the host's API would load the runtime onto every entry that reads a value.
		expect(piOffenders(specifiersUnder("lib/base"))).toEqual([]);
		expect(piOffenders([{ file: "lib/base/text.ts", line: 4, specifier: "@earendil-works/pi-ai" }])).toEqual([
			"lib/base/text.ts:4: names @earendil-works/pi-ai — the floor knows no Pi",
		]);
		expect(
			piOffenders([{ file: "lib/host/files.test.ts", line: 13, specifier: "@earendil-works/pi-coding-agent" }]),
		).toEqual([]);
		expect(
			piOffenders([{ file: "lib/host/config.ts", line: 31, specifier: "@earendil-works/pi-coding-agent" }]),
		).toEqual([]);
	});

	test("the floor holds no I/O, and that rule bites while leaving the platform and a suite alone", () => {
		expect(ioOffenders(specifiersUnder("lib/base"))).toEqual([]);
		expect(ioOffenders([{ file: "lib/base/text.ts", line: 4, specifier: "node:fs/promises" }])).toEqual([
			"lib/base/text.ts:4: names node:fs/promises — the floor holds no I/O; put it in host/",
		]);
		expect(ioOffenders([{ file: "lib/host/files.ts", line: 3, specifier: "node:fs/promises" }])).toEqual([]);
		expect(ioOffenders([{ file: "lib/base/text.test.ts", line: 3, specifier: "node:fs" }])).toEqual([]);
	});

	test("an extension reaches the domain's public modules and no rule", () => {
		// `WORKFLOW_PUBLIC` is the surface a tool or a page calls. An edge to anything else is a rule
		// the extension would be deciding for itself, which is the import that made the domain a
		// second board extension in the first place.
		expect(workflowOffenders(extensionEdges())).toEqual([]);
	});

	test("the allowlist bites, and leaves a public module, a suite and the rest of `lib/` alone", () => {
		expect(
			workflowOffenders([{ file: "extensions/team/tools.ts", line: 31, to: "lib/record/workflow/rules.ts" }]),
		).toEqual([
			"extensions/team/tools.ts:31: imports lib/record/workflow/rules.ts — rules.ts is a rule, not the surface a tool calls",
		]);
		// A public module, a suite proving the rule it tests, and an edge outside the domain: all three
		// pass, so the refusal above is the module and not the scan.
		expect(
			workflowOffenders([
				{ file: "extensions/team/tools.ts", line: 20, to: "lib/record/workflow/actions.ts" },
				{ file: "extensions/team/tools.test.ts", line: 9, to: "lib/record/workflow/land.ts" },
				{ file: "extensions/team/tools.ts", line: 12, to: "lib/record/board/card.ts" },
			]),
		).toEqual([]);
	});

	/** The areas of the merged entry: no half may reach another, and each half names the same others. */
	const AREAS = ["card", "mail", "member", "view", "transport"].map((area) => `extensions/team/${area}/`);
	const siblings = (own: string): string[] => AREAS.filter((area) => area !== `extensions/team/${own}/`);

	test("the bus is the floor: no workflow rule and no sibling area", () => {
		// The one allowed edge: the descriptions come from the verb table, which is data and not a rule.
		const reached = offenders("team/mail", [...siblings("mail"), "lib/record/workflow/"]);
		expect(
			reached.filter((line) => !line.includes("mail/tools.ts:") || !line.includes("/workflow/actions.ts ")),
		).toEqual([]);
	});

	test("the team's key is the floor: it reaches no workflow module, value or type", () => {
		// The bus asks this module for a record's word (#1099). A value back into the domain would load a
		// rule on the bus's start path, and a type would put the edge on the floor's own import line.
		expect(domainReachers(edgesIn(join(libDir, "record", "team", "teammate.ts")))).toEqual([]);
	});

	test("that rule bites, so a case nobody has seen fail is not a gate", () => {
		expect(
			domainReachers([{ file: "lib/record/team/teammate.ts", line: 9, to: "lib/record/workflow/team-name.ts" }]),
		).toEqual([
			"lib/record/team/teammate.ts:9: imports lib/record/workflow/team-name.ts — the teammate's key is the floor",
		]);
	});

	test("the membership reaches neither the cards nor the mail", () => {
		expect(offenders("team/member", siblings("member"))).toEqual([]);
	});

	test("the cards reach no sibling area, because the entry is the only wiring", () => {
		expect(offenders("team/card", siblings("card"))).toEqual([]);
	});

	test("a served prefix is spelled only by the page that claims it", () => {
		// Two pages answer on the session's one origin, and each prefix is mounted only while its
		// own page is open: a link across them 404s whenever the other page is not serving. One row
		// per pair — a page that starts naming a third prefix adds its line.
		const OWNED: ReadonlyArray<{ owner: string; foreign: string }> = [
			{ owner: "codebase/transport/review", foreign: "/files" },
			{ owner: "codebase/transport/browse", foreign: "/review" },
		];
		// Source can spell it with either quote or inside a template, so all three count.
		const spellings = (foreign: string): string[] => [`"${foreign}`, `'${foreign}`, `\`${foreign}`];
		const stray = OWNED.flatMap(({ owner, foreign }) =>
			sourceFiles(join(extensionsDir, owner))
				.filter((file) => spellings(foreign).some((spelling) => textOf(file).includes(spelling)))
				.map((file) => `${relative(file)} spells ${foreign}, which another page owns`),
		);
		expect(stray).toEqual([]);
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
		return filesIn(join(extensionsDir, "team", "mail"))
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
				.filter((file) => file !== "lib/record/session/client.ts" && !file.startsWith("extensions/team/mail/"));
			expect(stray, `${channel} is named outside the caller side and the bus`).toEqual([]);
		}
	});

	test("the caller side exports the channels the bus answers", () => {
		const caller = textOf(join(libDir, "record", "session", "client.ts"));
		for (const channel of CHANNELS) {
			expect(caller).toContain(`export const ${channel} `);
			expect(busText()).toContain(channel);
		}
	});

	test("the domain and the page ask by channel rather than owning one", () => {
		// A channel named for a board or team listener would be the upward edge the matrix
		// forbids; the caller side's exports are the closed list of questions asked.
		const caller = textOf(join(libDir, "record", "session", "client.ts"));
		const named = [...caller.matchAll(/export const ([A-Z_]+_REQUEST)\b/g)].map((match) => match[1]).sort();
		expect(named).toEqual([...CHANNELS].sort());
	});
});
