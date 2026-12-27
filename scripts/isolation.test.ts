/**
 * The extension isolation gate: no extension imports another extension's modules
 * and no directory is named by exclusion or by residue.
 *
 * Pi loads each extension with its own module cache, so a module of one
 * extension reached from another is a private surface frozen into a contract.
 * Shared helpers live in `packages/pi-bytefly/lib/`; the bus in
 * `lib/host/events.ts` is how two extensions talk (AGENTS.md#invariants).
 *
 * Tests are not scanned: they do not ship (the manifests exclude `*.test.ts`) and
 * Pi never loads them, so the module cache the rule protects is not at stake.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

/** Every pack lives under `packages/`. */
const PACKAGES_ROOT = join(REPO, "packages");

/** Directory segments named by exclusion or residue rather than by a subject. */
const BANNED = ["domain", "core", "common", "shared", "utils", "helpers", "misc", "internal", "lib", "model"];

/** A specifier on one source line, as the import forms spell it: `from "x"`, `import "x"`, `import("x")`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** A package import that reaches an extension directory: `@gavin-hu/<pkg>/extensions/<ext>/…`. */
const PACKAGE_EXTENSION = /^(@gavin-hu\/[^/]+)\/extensions\/([^/]+)\//;

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface Pack {
	dir: string;
	name: string;
	extensions: string;
}

interface SourceFile {
	pack: Pack;
	ext: string;
	absolute: string;
	path: string;
	source: string;
}

/** Every pack under `packagesRoot` that carries an `extensions/` directory. */
function packsUnder(packagesRoot: string): Pack[] {
	const packs: Pack[] = [];
	for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === "node_modules") continue;
		const dir = join(packagesRoot, entry.name);
		const extensions = join(dir, "extensions");
		let manifest: { name?: unknown };
		try {
			manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown };
		} catch {
			continue;
		}
		if (typeof manifest.name !== "string") continue;
		let extensionDirs = 0;
		try {
			extensionDirs = readdirSync(extensions, { withFileTypes: true }).filter((child) => child.isDirectory()).length;
		} catch {
			continue;
		}
		if (extensionDirs === 0) continue;
		packs.push({ dir, name: manifest.name, extensions });
	}
	return packs;
}

/** Every shipped source file under every extension of `packagesRoot`. */
function extensionsUnder(packagesRoot: string): SourceFile[] {
	const files: SourceFile[] = [];
	const walk = (pack: Pack, ext: string, dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(pack, ext, full);
				continue;
			}
			if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
			files.push({
				pack,
				ext,
				absolute: full,
				path: relative(pack.extensions, full).split(sep).join("/"),
				source: readFileSync(full, "utf8"),
			});
		}
	};
	for (const pack of packsUnder(packagesRoot)) {
		for (const entry of readdirSync(pack.extensions, { withFileTypes: true })) {
			if (entry.isDirectory()) walk(pack, entry.name, join(pack.extensions, entry.name));
		}
	}
	return files.sort((left, right) => left.path.localeCompare(right.path));
}

/** Every directory under every extension, relative to its pack's `extensions/`, posix-slashed. */
function extensionDirectories(packagesRoot: string): string[] {
	const found: string[] = [];
	for (const pack of packsUnder(packagesRoot)) {
		const walk = (dir: string): void => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				if (!entry.isDirectory()) continue;
				const full = join(dir, entry.name);
				found.push(relative(pack.extensions, full).split(sep).join("/"));
				walk(full);
			}
		};
		walk(pack.extensions);
	}
	return found;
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

/** Whether `target` sits inside `dir` on a segment boundary. */
function inside(target: string, dir: string): boolean {
	return target.startsWith(`${dir}${sep}`);
}

/** The cross-extension imports in `packagesRoot`, as `from -> to` strings. */
function crossExtensionImports(packagesRoot: string): string[] {
	const packs = packsUnder(packagesRoot);
	const faults: string[] = [];
	for (const file of extensionsUnder(packagesRoot)) {
		const own = join(file.pack.extensions, file.ext);
		for (const specifier of specifiersOf(file.source)) {
			if (specifier.startsWith(".")) {
				const target = join(dirname(file.absolute), specifier);
				if (inside(target, own)) continue;
				const foreign = packs.find((pack) => inside(target, pack.extensions));
				if (foreign !== undefined)
					faults.push(`${file.path} -> ${relative(foreign.extensions, target).split(sep).join("/")}`);
				continue;
			}
			const match = PACKAGE_EXTENSION.exec(specifier);
			if (match === null) continue;
			if (match[1] === file.pack.name && match[2] === file.ext) continue;
			faults.push(`${file.path} -> ${specifier}`);
		}
	}
	return faults.sort();
}

/** A synthetic root with two packs and two extensions, scanned by the same walker. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-isolation-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return root;
}

describe("extension isolation", () => {
	test("names no directory under extensions by exclusion or residue", () => {
		const offenders = extensionDirectories(PACKAGES_ROOT).filter((dir) =>
			dir.split("/").some((segment) => BANNED.includes(segment)),
		);
		expect(offenders).toEqual([]);
	});

	test("no extension imports another extension's modules", () => {
		expect(crossExtensionImports(PACKAGES_ROOT)).toEqual([]);
	});

	test("the gate flags a sibling import and a package import into another extension", () => {
		const root = syntheticRoot({
			"pack-a/package.json": JSON.stringify({ name: "@gavin-hu/pack-a" }),
			"pack-b/package.json": JSON.stringify({ name: "@gavin-hu/pack-b" }),
			"pack-a/extensions/alpha/index.ts":
				'import { beta } from "../beta/index.ts";\nimport { gamma } from "@gavin-hu/pack-b/extensions/gamma/index.ts";\nimport { kit } from "@gavin-hu/pi-bytefly/lib/base/text.ts";\n',
			"pack-a/extensions/alpha/own.ts": "export const own = 1;\n",
			"pack-a/extensions/beta/index.ts": "export const beta = 1;\n",
			"pack-b/extensions/gamma/index.ts": "export const gamma = 1;\n",
		});
		expect(crossExtensionImports(root)).toEqual([
			"alpha/index.ts -> @gavin-hu/pack-b/extensions/gamma/index.ts",
			"alpha/index.ts -> beta/index.ts",
		]);
	});
});
