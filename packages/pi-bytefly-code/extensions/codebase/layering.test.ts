/**
 * The codebase layer gate: a module imports its own rung or a lower one, no relative import leaves
 * this area, and no directory is named by exclusion or by residue.
 *
 * The rungs follow the page's own flow: the leaf values (`config`, `schema`, `ttl`, the comparison
 * vocabulary) sit under the readers (`tree`, `diff`), the records and values they share
 * (`comment`'s store and ledger, the shell's views), the shell and page surfaces, the routers, and
 * the doors and the entry on top. A handful of single files sit at their own rung because the flow
 * needs them there (`diff/modes.ts`, `diff/scope.ts`, `transport/browse/rev.ts` low;
 * `transport/browse/live.ts`, `transport/review/links.ts`, `diff/scope-work.ts` mid;
 * `page/holder.ts`, `comment/session.ts` high); rungs match by longest prefix, so a file sits at
 * its own rung while its folder keeps its own.
 *
 * No upward import exists in the tree; the ledger below stays empty and the suite still fails when
 * one appears and when a ledger entry goes stale, the same both-ways shape the lib gate uses.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const CODEBASE_ROOT = dirname(fileURLToPath(import.meta.url));

/** Directory segments named by exclusion or residue rather than by a subject. */
const BANNED = ["domain", "core", "common", "shared", "utils", "helpers", "misc", "internal", "lib", "model"];

/** The rung each path prefix occupies, low to high; the longest matching prefix wins. */
const RUNGS: readonly { prefix: string; rank: number }[] = [
	{ prefix: "schema.ts", rank: 1 },
	{ prefix: "ttl.ts", rank: 1 },
	{ prefix: "config.ts", rank: 1 },
	{ prefix: "config/", rank: 1 },
	{ prefix: "contribution.ts", rank: 1 },
	{ prefix: "diff/modes.ts", rank: 1 },
	{ prefix: "diff/scope.ts", rank: 1 },
	{ prefix: "tree/", rank: 2 },
	{ prefix: "diff/", rank: 2 },
	{ prefix: "comment/types.ts", rank: 3 },
	{ prefix: "comment/store.ts", rank: 3 },
	{ prefix: "comment/report.ts", rank: 3 },
	{ prefix: "comment/ledger.ts", rank: 3 },
	{ prefix: "shell/views.ts", rank: 3 },
	{ prefix: "shell/", rank: 4 },
	{ prefix: "diff/scope-work.ts", rank: 4 },
	{ prefix: "page/types.ts", rank: 4 },
	{ prefix: "page/file.ts", rank: 4 },
	{ prefix: "page/workspace.ts", rank: 4 },
	{ prefix: "transport/browse/rev.ts", rank: 3 },
	{ prefix: "transport/browse/live.ts", rank: 4 },
	{ prefix: "transport/review/links.ts", rank: 4 },
	{ prefix: "view/browser-source.ts", rank: 4 },
	{ prefix: "view/wrap.ts", rank: 4 },
	{ prefix: "view/", rank: 5 },
	{ prefix: "transport/", rank: 6 },
	{ prefix: "page.ts", rank: 7 },
	{ prefix: "page/holder.ts", rank: 8 },
	{ prefix: "comment/session.ts", rank: 9 },
	{ prefix: "tools.ts", rank: 10 },
	{ prefix: "command.ts", rank: 10 },
	{ prefix: "doors/", rank: 11 },
	{ prefix: "index.ts", rank: 12 },
];

/** The upward imports the tree carries today, pinned both ways: none. */
const LEDGER: readonly { from: string; to: string }[] = [];

/** A specifier on one source line, as the import forms spell it: `from "x"`, `import "x"`, `import("x")`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface Fault {
	kind: "upward" | "unlayered" | "outside";
	from: string;
	to: string;
}

/** The rung a codebase-relative path occupies, or `undefined` when it sits in none. */
function rungOf(path: string): number | undefined {
	let best: { prefix: string; rank: number } | undefined;
	for (const rung of RUNGS) {
		if (!path.startsWith(rung.prefix)) continue;
		if (best === undefined || rung.prefix.length > best.prefix.length) best = rung;
	}
	return best?.rank;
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
	return relative(root, full).split("\\").join("/");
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

/** The faults in one codebase tree rooted at `root`. */
function faultsIn(root: string): Fault[] {
	const faults: Fault[] = [];
	for (const absolute of sourceFiles(root)) {
		const from = posixPath(root, absolute);
		const fromRung = rungOf(from);
		const source = readFileSync(absolute, "utf8");
		for (const specifier of specifiersOf(source)) {
			if (!specifier.startsWith(".")) continue;
			const target = resolve(dirname(absolute), specifier);
			if (!existsSync(target)) continue;
			const relativeTarget = relative(root, target);
			if (
				relativeTarget === "" ||
				relativeTarget === ".." ||
				relativeTarget.startsWith(`..${sep}`) ||
				isAbsolute(relativeTarget)
			) {
				faults.push({ kind: "outside", from, to: target.split("\\").join("/") });
				continue;
			}
			const to = relativeTarget.split("\\").join("/");
			const toRung = rungOf(to);
			if (toRung === undefined) {
				faults.push({ kind: "unlayered", from, to });
				continue;
			}
			if (fromRung !== undefined && toRung > fromRung) faults.push({ kind: "upward", from, to });
		}
	}
	return faults;
}

/** A synthetic codebase tree written to a temp dir and scanned by the same walker. */
function syntheticCodebase(files: Record<string, string>, outside: Record<string, string> = {}): Fault[] {
	const parent = mkdtempSync(join(tmpdir(), "codebase-layering-"));
	temps.push(parent);
	const root = join(parent, "codebase");
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	for (const [path, source] of Object.entries(outside)) writeFileSync(join(parent, path), source);
	return faultsIn(root);
}

describe("codebase layering", () => {
	test("names no directory by exclusion or residue", () => {
		const offenders = directories(CODEBASE_ROOT).filter((dir) =>
			dir.split("/").some((segment) => BANNED.includes(segment)),
		);
		expect(offenders).toEqual([]);
	});

	test("gives every codebase module a rung", () => {
		const unlayered = sourceFiles(CODEBASE_ROOT)
			.map((absolute) => posixPath(CODEBASE_ROOT, absolute))
			.filter((path) => rungOf(path) === undefined);
		expect(unlayered).toEqual([]);
	});

	test("imports its own rung or a lower one, with the ledger both ways", () => {
		const measured = faultsIn(CODEBASE_ROOT)
			.filter((fault) => fault.kind === "upward")
			.map((fault) => `${fault.from} → ${fault.to}`)
			.sort();
		const declared = LEDGER.map((entry) => `${entry.from} → ${entry.to}`).sort();
		expect(measured).toEqual(declared);
	});

	test("imports no unlayered module and nothing outside this area", () => {
		const faults = faultsIn(CODEBASE_ROOT).filter((fault) => fault.kind === "unlayered" || fault.kind === "outside");
		expect(faults).toEqual([]);
	});

	test("the gate flags an upward import, an unlayered target and an escape from the area", () => {
		const faults = syntheticCodebase(
			{
				"schema.ts": 'import { x } from "./tree/thing.ts";\n',
				"tree/thing.ts": 'import { y } from "../view/thing.ts";\nimport { z } from "../loose.ts";\n',
				"view/thing.ts": 'import { q } from "../../outside.ts";\n',
				"loose.ts": "export const z = 1;\n",
			},
			{ "outside.ts": "export const q = 1;\n" },
		);
		const summary = faults.map((fault) => `${fault.kind}:${fault.from}`).sort();
		expect(summary).toEqual(
			["outside:view/thing.ts", "unlayered:tree/thing.ts", "upward:schema.ts", "upward:tree/thing.ts"].sort(),
		);
	});
});
