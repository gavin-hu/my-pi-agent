/**
 * The lib layer gate: a module imports its own rung or a lower one, never an
 * extension's module, and no directory is named by exclusion or by residue.
 *
 * The rungs are the paths (AGENTS.md#invariants): `base` < `host` <
 * `record/session` < `record/store` < `record/{goal,todo,plans}` < `record/workflow`
 * < `surface`. `base` is the floor and imports no Pi package and no host I/O module.
 *
 * No upward import exists in the tree; the ledger below stays empty and the suite
 * still fails when one appears and when a ledger entry goes stale, the same
 * both-ways shape the tool rubric's gap ledger uses. The surface never imports
 * `record/`, and `lib/README.md` names every shipped module with no broken link.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LIB_ROOT = dirname(fileURLToPath(import.meta.url));

/** Directory segments named by exclusion or residue rather than by a subject. */
const BANNED = ["domain", "core", "common", "shared", "utils", "helpers", "misc", "internal", "lib", "model"];

/** The rung each path prefix occupies, low to high. */
const RUNGS: readonly { prefix: string; rank: number }[] = [
	{ prefix: "base/", rank: 1 },
	{ prefix: "host/", rank: 2 },
	{ prefix: "record/session/", rank: 3 },
	{ prefix: "record/store/", rank: 4 },
	{ prefix: "record/goal/", rank: 5 },
	{ prefix: "record/todo/", rank: 5 },
	{ prefix: "record/plans/", rank: 5 },
	{ prefix: "record/workflow/", rank: 6 },
	{ prefix: "surface/", rank: 7 },
];

/** The upward imports the tree carries today, pinned both ways: none. */
const LEDGER: readonly { from: string; to: string }[] = [];

/**
 * What `base` may not import: the Pi host packages and the machine's I/O modules.
 * `node:path` and `node:url` stay: path arithmetic is the floor's own work; a file,
 * a socket, a child process or the home-directory lookup is the machine's.
 */
const BASE_FORBIDDEN = /^(?:@earendil-works\/|node:(?:fs|child_process|net|http|https|dgram|os)$)/;

/** A specifier on one source line, as the import forms spell it: `from "x"`, `import "x"`, `import("x")`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface Fault {
	kind: "upward" | "unlayered" | "extension" | "base-io" | "surface-record";
	from: string;
	to: string;
}

/** The rung a lib-relative path occupies, or `undefined` when it sits in none. */
function rungOf(path: string): number | undefined {
	return RUNGS.find((rung) => path.startsWith(rung.prefix))?.rank;
}

/** Every `.ts` file under `root`, tests excluded. */
function sourceFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name === "node_modules") continue;
				walk(full);
				continue;
			}
			if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(full);
		}
	};
	walk(root);
	return found.sort();
}

/** Every directory under `root`, relative and posix-slashed. */
function directories(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isDirectory() || entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			found.push(posixPath(root, full));
			walk(full);
		}
	};
	walk(root);
	return found;
}

/** `full` relative to `root`, posix-slashed. */
function posixPath(root: string, full: string): string {
	return full
		.slice(root.length + 1)
		.split("\\")
		.join("/");
}

/** The import specifiers one source names, skipping comment-only lines. */
function specifiersOf(source: string): string[] {
	const out: string[] = [];
	for (const line of source.split("\n")) {
		const trimmed = line.trimStart();
		if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
		for (const match of line.matchAll(SPECIFIER)) {
			const value = match[1];
			if (value !== undefined) out.push(value);
		}
	}
	return out;
}

/** The surface area a lib-relative path belongs to (`surface/<area>/…`), if any. */
function surfaceArea(path: string): string | undefined {
	return /^surface\/([^/]+)\//.exec(path)?.[1];
}

/** The pairs of surface areas that import each other in both directions. */
function surfaceCycles(root: string): string[] {
	const edges = new Set<string>();
	for (const absolute of sourceFiles(root)) {
		const from = posixPath(root, absolute);
		const fromArea = surfaceArea(from);
		if (fromArea === undefined) continue;
		for (const specifier of specifiersOf(readFileSync(absolute, "utf8"))) {
			if (!specifier.startsWith(".")) continue;
			const target = resolve(dirname(absolute), specifier);
			if (!existsSync(target) || !target.startsWith(root)) continue;
			const toArea = surfaceArea(posixPath(root, target));
			if (toArea === undefined || toArea === fromArea) continue;
			edges.add(`${fromArea}→${toArea}`);
		}
	}
	const pairs = new Set<string>();
	for (const edge of edges) {
		const [a, b] = edge.split("→") as [string, string];
		if (edges.has(`${b}→${a}`)) pairs.add(a < b ? `${a}↔${b}` : `${b}↔${a}`);
	}
	return [...pairs].sort();
}

/** Whether `absolute` sits inside any pack's `extensions/` tree. */
function extensionOf(absolute: string): boolean {
	return absolute.includes(`${join("extensions")}/`) && existsSync(absolute);
}

/** The faults in one lib tree rooted at `root`. */
function faultsIn(root: string): Fault[] {
	const faults: Fault[] = [];
	for (const absolute of sourceFiles(root)) {
		const from = posixPath(root, absolute);
		const fromRung = rungOf(from);
		const source = readFileSync(absolute, "utf8");
		for (const specifier of specifiersOf(source)) {
			if (specifier.startsWith(".")) {
				const target = resolve(dirname(absolute), specifier);
				if (!existsSync(target)) continue;
				if (extensionOf(target)) {
					faults.push({ kind: "extension", from, to: posixPath(root, target) });
					continue;
				}
				if (!target.startsWith(root)) continue;
				const to = posixPath(root, target);
				const toRung = rungOf(to);
				if (toRung === undefined) {
					faults.push({ kind: "unlayered", from, to });
					continue;
				}
				if (fromRung !== undefined && toRung > fromRung) faults.push({ kind: "upward", from, to });
				if (fromRung === 7 && to.startsWith("record/")) faults.push({ kind: "surface-record", from, to });
				continue;
			}
			const lib = /^@gavin-hu\/pi-bytefly\/lib\/(.+)$/.exec(specifier);
			if (lib?.[1] !== undefined) {
				const to = lib[1];
				const toRung = rungOf(to);
				if (toRung === undefined) faults.push({ kind: "unlayered", from, to });
				else if (fromRung !== undefined && toRung > fromRung) faults.push({ kind: "upward", from, to });
				if (fromRung === 7 && to.startsWith("record/")) faults.push({ kind: "surface-record", from, to });
				continue;
			}
			if (specifier.includes("/extensions/")) {
				faults.push({ kind: "extension", from, to: specifier });
				continue;
			}
			if (fromRung === 1 && BASE_FORBIDDEN.test(specifier)) faults.push({ kind: "base-io", from, to: specifier });
		}
	}
	return faults;
}

/** A synthetic lib tree written to a temp dir and scanned by the same walker. */
function syntheticLib(files: Record<string, string>): Fault[] {
	const root = mkdtempSync(join(tmpdir(), "bytefly-layering-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return faultsIn(root);
}

describe("lib layering", () => {
	test("names no directory by exclusion or residue", () => {
		const offenders = directories(LIB_ROOT).filter((dir) => dir.split("/").some((segment) => BANNED.includes(segment)));
		expect(offenders).toEqual([]);
	});

	test("gives every lib module a rung", () => {
		const unlayered = sourceFiles(LIB_ROOT)
			.map((absolute) => posixPath(LIB_ROOT, absolute))
			.filter((path) => rungOf(path) === undefined);
		expect(unlayered).toEqual([]);
	});

	test("imports its own rung or a lower one, with the ledger both ways", () => {
		const measured = faultsIn(LIB_ROOT)
			.filter((fault) => fault.kind === "upward")
			.map((fault) => `${fault.from} → ${fault.to}`)
			.sort();
		const declared = LEDGER.map((entry) => `${entry.from} → ${entry.to}`).sort();
		expect(measured).toEqual(declared);
	});

	test("imports no extension module and no unlayered lib module", () => {
		const faults = faultsIn(LIB_ROOT).filter((fault) => fault.kind === "extension" || fault.kind === "unlayered");
		expect(faults).toEqual([]);
	});

	test("keeps surface areas one-way between siblings", () => {
		expect(surfaceCycles(LIB_ROOT)).toEqual([]);
	});

	test("keeps base free of Pi and of the machine's I/O modules", () => {
		const faults = faultsIn(LIB_ROOT).filter((fault) => fault.kind === "base-io");
		expect(faults).toEqual([]);
	});

	test("keeps surface free of record imports", () => {
		const faults = faultsIn(LIB_ROOT).filter((fault) => fault.kind === "surface-record");
		expect(faults).toEqual([]);
	});

	test("names every shipped lib module in README.md, with no broken relative link", () => {
		const readme = readFileSync(join(LIB_ROOT, "README.md"), "utf8");
		const modules = sourceFiles(LIB_ROOT).map((absolute) => posixPath(LIB_ROOT, absolute));
		expect(modules.filter((module) => !readme.includes(module))).toEqual([]);
		const links = [...readme.matchAll(/\]\(\.\/([^)#]+)\)/g)].map((match) => match[1] as string);
		expect(links.filter((link) => !existsSync(join(LIB_ROOT, link)))).toEqual([]);
	});

	test("the gate flags an upward import, an unlayered target, a base I/O import and a surface record read", () => {
		const faults = syntheticLib({
			"base/floor.ts":
				'import { readFileSync } from "node:fs";\nimport { homedir } from "node:os";\nimport { x } from "../host/thing.ts";\n',
			"host/thing.ts": 'import { card } from "../record/workflow/actions.ts";\n',
			"host/sloppy.ts": 'import { loose } from "../record/loose.ts";\n',
			"record/workflow/actions.ts": "export const card = 1;\n",
			"record/loose.ts": "export const loose = 1;\n",
			"surface/tui/leak.ts": 'import { card } from "../../record/workflow/actions.ts";\n',
		});
		const summary = faults.map((fault) => `${fault.kind}:${fault.from}->${fault.to}`).sort();
		expect(summary).toEqual(
			[
				"base-io:base/floor.ts->node:fs",
				"base-io:base/floor.ts->node:os",
				"surface-record:surface/tui/leak.ts->record/workflow/actions.ts",
				"unlayered:host/sloppy.ts->record/loose.ts",
				"upward:base/floor.ts->host/thing.ts",
				"upward:host/thing.ts->record/workflow/actions.ts",
			].sort(),
		);
	});
});
