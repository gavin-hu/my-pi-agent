/**
 * One-time migration into the shared `bytefly.json`.
 *
 * Every extension used to read its own `<name>.json`; they now read a top-level
 * section of one document. This script moves each legacy file's content into its
 * section, renames a section that has since been renamed, moves bytefly's own
 * top-level `currency`/`rates`/`peak` under `price`, moves the pen's three rules
 * out of `board` (`authority` becoming `who`), retires the keys no loader reads any
 * more (`board.lead`, `team.lead`), stamps `version`, and (unless `--keep`) deletes the
 * legacy files. It never reads a legacy file that is malformed and never overwrites an
 * existing section, so a partial migration is safe to re-run.
 *
 * Run:  bun run migrate:config [--project <dir>] [--dry-run] [--keep]
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { readJsonResult } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { SHARED_CONFIG_FILE, writeConfigFile } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/** Top-level bytefly keys that now live under `price`. */
const PRICE_KEYS = ["currency", "rates", "peak"] as const;

/** Legacy file name to the top-level section it becomes. */
export const LEGACY_FILES: ReadonlyArray<readonly [file: string, section: string]> = [
	["worktree.json", "worktree"],
	["rewind.json", "rewind"],
	["todo.json", "todo"],
	["jobs.json", "job"],
	["web-access.json", "web-access"],
	["file-browse.json", "file-browse"],
	["document.json", "file-read"],
	["memory.json", "memory"],
	["wechat.json", "wechat"],
];

/** A section that has since been renamed, as `[old, new]`. */
export const LEGACY_SECTIONS: ReadonlyArray<readonly [from: string, to: string]> = [["document", "file-read"]];

/**
 * A key that has moved to another section, as `[from, key, to, as?]`.
 *
 * The team became a project's own: its list left `board`, whose section is now only the two lane
 * limits. The path, though, is what a file states, so the move is this script's — an existing
 * `board.teammates` is read by nothing and would leave a project with no team at all.
 *
 * The pen became a section of its own, and its three rules left `board` with it. One is renamed on
 * the way — the file's `authority` is the pen's `who` — which is the fourth element: the key's name
 * at the target, when it is not the same word.
 */
export const LEGACY_KEYS: ReadonlyArray<readonly [from: string, key: string, to: string, as?: string]> = [
	["board", "teammates", "team"],
	["board", "authority", "pen", "who"],
	["board", "waiver", "pen"],
	["board", "gate", "pen"],
];

/**
 * A key no loader reads any more, and the section it is dropped from.
 *
 * The lead is the seat's role since #1121, not a configured name, so `team.lead` is retired. A file
 * from before the team moved may still carry `board.lead`, and that spelling is retired where it
 * lies rather than moved first: moving it would write a key this same pass has to delete.
 */
export const RETIRED_KEYS: ReadonlyArray<readonly [section: string, key: string]> = [
	["board", "lead"],
	["team", "lead"],
];

export interface MigrateOptions {
	/** Global scope: the agent directory. */
	agentDir: string;
	/** Project scope: the repository root (its `.pi` directory is used). */
	projectDir: string;
	/** Report what would happen without writing or deleting anything. */
	dryRun?: boolean;
	/** Migrate but keep the legacy files in place. */
	keep?: boolean;
}

/** What happened in one scope. */
export interface ScopeResult {
	/** Absolute path of the `bytefly.json` this scope reads. */
	path: string;
	/** Legacy files moved, as `old -> bytefly.json#section`. */
	moved: string[];
	/** Keys retired because no loader reads them any more, as `bytefly.json#section.key`. */
	retired: string[];
	/** Legacy files left behind because the section already existed. */
	skipped: string[];
	/** Legacy files that exist but are not valid JSON objects. */
	errors: string[];
	/** Whether the document was (or would be) written. */
	wrote: boolean;
}

/** Move bytefly's own price keys under `price` and stamp `version`. */
export function migrateDocument(document: Record<string, unknown>): {
	document: Record<string, unknown>;
	changed: boolean;
	/** The keys this document moved, as `#old.key -> #new.key`. */
	moved: string[];
	/** The keys it retired because no loader reads them any more, as `#section.key`. */
	retired: string[];
} {
	const next = { ...document };
	const moved: string[] = [];
	const retired: string[] = [];
	let changed = false;

	const price: Record<string, unknown> = isRecord(next.price) ? { ...next.price } : {};
	let movedPrice = false;
	for (const key of PRICE_KEYS) {
		if (key in next) {
			price[key] = next[key];
			delete next[key];
			movedPrice = true;
			changed = true;
		}
	}
	if (movedPrice) next.price = price;

	for (const [from, key, to, as] of LEGACY_KEYS) {
		if (!isRecord(next[from]) || !(key in next[from])) continue;
		const source = { ...(next[from] as Record<string, unknown>) };
		const target = isRecord(next[to]) ? { ...next[to] } : {};
		const name = as ?? key;
		// A section that already states the key keeps it: the loader reads that one, and the old key
		// is dropped because nothing reads it any more.
		if (!(name in target)) target[name] = source[key];
		next[to] = target;
		delete source[key];
		if (Object.keys(source).length === 0) delete next[from];
		else next[from] = source;
		moved.push(`${from}.${key} -> #${to}.${name}`);
		changed = true;
	}

	for (const [section, key] of RETIRED_KEYS) {
		const source = next[section];
		if (!isRecord(source) || !(key in source)) continue;
		const kept = { ...source };
		delete kept[key];
		if (Object.keys(kept).length === 0) delete next[section];
		else next[section] = kept;
		retired.push(`#${section}.${key}`);
		changed = true;
	}

	if (next.version === undefined) {
		next.version = 1;
		changed = true;
	}

	return { document: next, changed, moved, retired };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Migrate one scope (its `bytefly.json` and the legacy files beside it). */
export function migrateScope(scopeDir: string, options: { dryRun?: boolean; keep?: boolean } = {}): ScopeResult {
	const path = join(scopeDir, SHARED_CONFIG_FILE);
	const result: ScopeResult = { path, moved: [], retired: [], skipped: [], errors: [], wrote: false };

	const existing = readJsonResult(path);
	if (existing.state === "error") {
		result.errors.push(`${path} (${existing.error})`);
		return result;
	}

	let document = existing.state === "ok" ? existing.value : {};
	const migrated = migrateDocument(document);
	document = migrated.document;
	result.wrote = migrated.changed;
	for (const key of migrated.moved) result.moved.push(`${SHARED_CONFIG_FILE}#${key}`);
	for (const key of migrated.retired) result.retired.push(`${SHARED_CONFIG_FILE}${key}`);

	for (const [from, to] of LEGACY_SECTIONS) {
		if (!(from in document)) continue;
		if (document[to] !== undefined) {
			result.skipped.push(`${SHARED_CONFIG_FILE}#${from} (already present at #${to})`);
			continue;
		}
		document[to] = document[from];
		delete document[from];
		result.moved.push(`${SHARED_CONFIG_FILE}#${from} -> #${to}`);
		result.wrote = true;
	}

	for (const [file, section] of LEGACY_FILES) {
		const legacyPath = join(scopeDir, file);
		const legacy = readJsonResult(legacyPath);
		if (legacy.state === "absent") continue;
		if (legacy.state === "error") {
			result.errors.push(`${legacyPath} (${legacy.error})`);
			continue;
		}
		if (document[section] !== undefined) {
			result.skipped.push(`${file} (already present at ${SHARED_CONFIG_FILE}#${section})`);
			continue;
		}
		document[section] = legacy.value;
		result.moved.push(`${file} -> ${SHARED_CONFIG_FILE}#${section}`);
		result.wrote = true;
		if (!options.dryRun && !options.keep) rmSync(legacyPath, { force: true });
	}

	if (result.wrote && !options.dryRun) writeConfigFile(path, document);
	return result;
}

/** Migrate both scopes. */
export function migrate(options: MigrateOptions): ScopeResult[] {
	const scopes = { dryRun: options.dryRun, keep: options.keep };
	return [migrateScope(options.agentDir, scopes), migrateScope(join(options.projectDir, ".pi"), scopes)];
}

/** Parse CLI arguments and migrate. */
function main(): void {
	const args = process.argv.slice(2);
	let projectDir = process.cwd();
	const dryRun = args.includes("--dry-run");
	const keep = args.includes("--keep");
	const projectIndex = args.indexOf("--project");
	if (projectIndex !== -1 && args[projectIndex + 1]) projectDir = args[projectIndex + 1] as string;

	console.log(`bytefly config migration${dryRun ? " (dry run)" : ""}`);
	const results = migrate({ agentDir: getAgentDir(), projectDir, dryRun, keep });
	for (const result of results) {
		console.log(`\n${result.path}`);
		if (result.moved.length === 0 && result.retired.length === 0 && result.skipped.length === 0 && !result.wrote) {
			console.log("  nothing to migrate");
		}
		for (const moved of result.moved) console.log(`  moved ${moved}`);
		for (const retired of result.retired) console.log(`  retired ${retired}`);
		for (const skipped of result.skipped) console.log(`  skipped ${skipped}`);
		for (const error of result.errors) console.log(`  error ${error}`);
		if (result.wrote) console.log(dryRun ? "  would write" : "  wrote");
	}
}

if (import.meta.main) main();
