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

/** A path into the shared document: a section, then the keys below it. */
type ConfigPath = readonly [section: string, ...keys: string[]];

/**
 * A path that has moved, as `[from, to]`.
 *
 * The round's settings are one `team` section now: the lane limits and the names left `board`, the
 * pen's rules left `board` and then `pen`, and mail retention left `session-bus`. A move is a whole
 * path so a nested object (`board.wip`) and a renamed leaf (`session-bus.messageTtlMinutes`) are one
 * shape; the target wins on conflict, and an emptied source container is removed.
 */
export const LEGACY_PATHS: ReadonlyArray<readonly [from: ConfigPath, to: ConfigPath]> = [
	[
		["board", "wip"],
		["team", "wip"],
	],
	[
		["board", "teammates"],
		["team", "names"],
	],
	[
		["team", "teammates"],
		["team", "names"],
	],
	[
		["board", "authority"],
		["team", "pen", "authority"],
	],
	[
		["board", "waiver"],
		["team", "pen", "waiver"],
	],
	[
		["board", "gate"],
		["team", "land", "gate"],
	],
	[
		["pen", "who"],
		["team", "pen", "authority"],
	],
	[
		["pen", "waiver"],
		["team", "pen", "waiver"],
	],
	[
		["pen", "gate"],
		["team", "land", "gate"],
	],
	[
		["session-bus", "messageTtlMinutes"],
		["team", "mail", "ttlMinutes"],
	],
	[
		["session-bus", "unheldGraceMinutes"],
		["team", "mail", "unheldGraceMinutes"],
	],
	[
		["session-bus", "clearOnRead"],
		["team", "mail", "clearOnRead"],
	],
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
	const next = cloneRecord(document);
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

	for (const [from, to] of LEGACY_PATHS) {
		if (!hasPath(next, from)) continue;
		const value = getPath(next, from);
		const targetStated = hasPath(next, to);
		deletePath(next, from);
		if (!targetStated) writePath(next, to, value);
		moved.push(`${from.join(".")} -> #${to.join(".")}`);
		changed = true;
	}

	for (const [section, key] of RETIRED_KEYS) {
		if (!hasPath(next, [section, key])) continue;
		deletePath(next, [section, key]);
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

/** A copy deep enough that a path move cannot write through to the caller's document. */
function cloneRecord(record: Record<string, unknown>): Record<string, unknown> {
	const copy: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(record)) copy[key] = isRecord(value) ? cloneRecord(value) : value;
	return copy;
}

/** Whether a document states the leaf at `path`, along object ancestors only. */
function hasPath(document: Record<string, unknown>, path: ConfigPath): boolean {
	let current: unknown = document;
	for (const key of path) {
		if (!isRecord(current) || !Object.hasOwn(current, key)) return false;
		current = current[key];
	}
	return true;
}

/** The value at a path the document states. */
function getPath(document: Record<string, unknown>, path: ConfigPath): unknown {
	let current: unknown = document;
	for (const key of path) current = (current as Record<string, unknown>)[key];
	return current;
}

/** Set a leaf, creating or replacing intermediate objects as needed. */
function writePath(document: Record<string, unknown>, path: ConfigPath, value: unknown): void {
	const [section, ...keys] = path;
	let current = isRecord(document[section]) ? (document[section] as Record<string, unknown>) : {};
	document[section] = current;
	for (let index = 0; index < keys.length - 1; index += 1) {
		const key = keys[index] as string;
		const child = isRecord(current[key]) ? (current[key] as Record<string, unknown>) : {};
		current[key] = child;
		current = child;
	}
	const leaf = keys.at(-1);
	if (leaf !== undefined) current[leaf] = value;
}

/** Delete a leaf and every ancestor it leaves empty, up to the section. */
function deletePath(document: Record<string, unknown>, path: ConfigPath): void {
	const [section, ...keys] = path;
	const prune = (node: Record<string, unknown>, index: number): boolean => {
		const key = keys[index] as string;
		if (index === keys.length - 1) {
			delete node[key];
		} else {
			const child = node[key];
			if (isRecord(child)) {
				if (prune(child, index + 1)) delete node[key];
				else node[key] = child;
			} else {
				return false;
			}
		}
		return Object.keys(node).length === 0;
	};
	const sectionValue = document[section];
	if (!isRecord(sectionValue)) return;
	if (prune(sectionValue, 0)) delete document[section];
	else document[section] = sectionValue;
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
