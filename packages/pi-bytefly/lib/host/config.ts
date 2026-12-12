/**
 * The shared `bytefly.json` document, and the config-file loader over it.
 *
 * Most settings live in one shared document, `bytefly.json`, under the agent
 * directory and the repository's `.pi`: each extension owns a top-level section
 * (bytefly itself owns `price`, `notify`, and `doctor`), and project values
 * override global ones. A missing or malformed file is ignored.
 *
 * The project document is the repository's, not the tree a session happens to sit
 * in: inside a worktree every reader resolves it at the checkout's root
 * ({@link projectDocumentRoot}), so a document written in a worktree is one nothing opens.
 *
 * The JSON boundary underneath is `json.ts`: parsing a file, publishing a
 * write, and narrowing an untrusted field. This module is what that document
 * means — sections, leaves, and the metadata a leaf edit must not drop — so a
 * caller that only clamps a number imports `json.ts` and none of this.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { asRecord } from "../base/value.ts";
import { checkoutRoot } from "./env.ts";
import { fileStamp, readJson, readJsonResult, sameStamp, type FileStamp, writeJsonFile } from "./files.ts";

/**
 * Where a session's project document lives: the checkout a worktree belongs to, else `cwd`.
 *
 * Settings are the repository's — a worktree is transient and materialises tracked files only — so
 * a `.pi/bytefly.json` written inside one is read by nobody. The read and the stamp both ask here,
 * which is what keeps a stamp from watching a file the load did not parse.
 */
export function projectDocumentRoot(cwd: string): string {
	return checkoutRoot(cwd) ?? cwd;
}

/**
 * Load an effective config: `base`, then the global file, then the project file.
 * `normalize` validates/clamps the merged object over the running base.
 * `agentDir` defaults to Pi's agent directory; `worktree` resolves it explicitly.
 */
export function loadConfigFile<T>(
	cwd: string,
	fileName: string,
	base: T,
	normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	agentDir: string = getAgentDir(),
): T {
	let config = base;
	config = normalize(readJson(join(agentDir, fileName)), config);
	config = normalize(readJson(join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, fileName)), config);
	return config;
}

// --- The shared document ----------------------------------------------------

/** The one JSON file every extension reads: `bytefly.json`. */
export const SHARED_CONFIG_FILE = "bytefly.json";

/** A top-level section of a config document, or `undefined` when it is absent or not an object. */
export function configSection(
	raw: Record<string, unknown> | undefined,
	key: string,
): Record<string, unknown> | undefined {
	return asRecord(raw?.[key]);
}

/**
 * The value at `path` in a document or section, or `undefined` when a step is
 * absent or not an object. A one-element path reads a top-level key, so this
 * also answers "is this setting stated here" for the flat case. `raw` may be an
 * untrusted JSON value or an already-normalized config object.
 */
export function configValueAt(raw: unknown, path: readonly string[]): unknown {
	let current: unknown = raw;
	for (const key of path) {
		const record = asRecord(current);
		if (!record) return undefined;
		current = record[key];
	}
	return current;
}

/** Options for {@link loadConfigSection}. */
interface SectionOptions {
	/** Agent directory override; `worktree` resolves it explicitly. */
	agentDir?: string;
}

/**
 * Load one top-level section of the shared document: `base`, then the global
 * file's section, then the project file's section. Each later layer is
 * normalized over the previous, so a normalizer's own merge rules (such as
 * `rates` key by key) still hold.
 */
export function loadConfigSection<T>(
	cwd: string,
	section: string,
	base: T,
	normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	options: SectionOptions = {},
): T {
	return loadConfigFile(
		cwd,
		SHARED_CONFIG_FILE,
		base,
		(raw, running) => normalize(configSection(raw, section), running),
		options.agentDir,
	);
}

/** The stamps of the two documents a section is read from. */
export interface ConfigStamp {
	global: FileStamp | undefined;
	project: FileStamp | undefined;
}

/**
 * The identity of the settings documents as a re-read would find them.
 *
 * A caller that kept what it read asks this on each use and pays a stat rather than a parse, which
 * is what lets a setting be obeyed by the next call instead of the next session. Absence is a value
 * here — two missing documents are one state — so a checkout that states nothing does not re-read
 * its defaults on every call.
 */
export function configStamp(cwd: string, options: SectionOptions = {}): ConfigStamp {
	return {
		global: fileStamp(join(options.agentDir ?? getAgentDir(), SHARED_CONFIG_FILE)),
		project: fileStamp(join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE)),
	};
}

/** Whether two stamps describe the same pair of documents. */
export function sameConfigStamp(a: ConfigStamp, b: ConfigStamp): boolean {
	return sameStamp(a.global, b.global) && sameStamp(a.project, b.project);
}

/**
 * Merge `value` under `section` in the document at `path`, preserving every
 * other section and top-level key. Creates the file and its directory.
 */
export function writeConfigSection(path: string, section: string, value: unknown): void {
	const document = readJson(path) ?? {};
	document[section] = value;
	writeConfigFile(path, document);
}

/**
 * Read the document a per-key edit targets.
 *
 * A malformed document is refused rather than replaced: the edit came from a
 * row that would otherwise write over content it could not parse, and the
 * caller reports the reason. A missing file is a new document.
 */
function readEditableDocument(path: string): Record<string, unknown> {
	const result = readJsonResult(path);
	if (result.state === "error") throw new Error(`Cannot update ${path}: ${result.error}`);
	return result.state === "ok" ? result.value : {};
}

/**
 * Set one key in one top-level section, preserving every sibling key, every
 * other section, and document metadata (`$schema`, `version`, unknown keys).
 * Creates the file and the section when they are absent. Refuses to rewrite a
 * malformed document.
 */
export function writeConfigValue(path: string, section: string, key: string, value: unknown): void {
	writeConfigValueAt(path, section, [key], value);
}

/**
 * Set the leaf at `keyPath` in one top-level section, with the same guarantees
 * as {@link writeConfigValue}: siblings, other sections, and metadata survive,
 * and the file and the section are created when absent. Intermediate objects
 * are created as needed; a non-object in the way is replaced, because a refused
 * edit would leave a hand-written typo unfixable from the screen. Refuses a
 * malformed document and an empty path.
 */
export function writeConfigValueAt(path: string, section: string, keyPath: readonly string[], value: unknown): void {
	writeConfigValuesAt(path, [{ section, path: keyPath, value }]);
}

/** One leaf edit for {@link writeConfigValuesAt}. */
export interface ConfigLeafEdit {
	section: string;
	path: readonly string[];
	value: unknown;
}

/**
 * Set several leaves in one document pass, with the guarantees of
 * {@link writeConfigValueAt}.
 *
 * A row that also writes a companion leaf (the currency writes its default
 * precision) must not read, write, and re-read the file between the two: a
 * failure in the second write would leave the first one on disk while the
 * caller reports that nothing was saved. Every edit is applied to one parsed
 * document and written once, so the file is either wholly updated or untouched.
 * Later edits see the sections earlier ones built.
 */
export function writeConfigValuesAt(path: string, edits: readonly ConfigLeafEdit[]): void {
	if (edits.length === 0) return;
	for (const edit of edits) {
		if (edit.path.length === 0) throw new Error(`Cannot update ${path}: empty key path`);
	}
	const document = readEditableDocument(path);
	const sections = new Map<string, Record<string, unknown>>();
	for (const edit of edits) {
		const current = sections.get(edit.section) ?? configSection(document, edit.section) ?? {};
		sections.set(edit.section, setPath(current, edit.path, edit.value));
	}
	for (const [section, value] of sections) document[section] = value;
	writeConfigFile(path, document);
}

/** Copy `source` with the leaf at `path` replaced; every sibling key is kept. */
function setPath(source: Record<string, unknown>, path: readonly string[], value: unknown): Record<string, unknown> {
	const [head] = path;
	const next = { ...source };
	if (head === undefined) return next;
	if (path.length === 1) {
		next[head] = value;
		return next;
	}
	next[head] = setPath(asRecord(source[head]) ?? {}, path.slice(1), value);
	return next;
}

/**
 * Delete the leaf at `keyPath` from one top-level section, preserving every
 * sibling key, every other section, and document metadata. An object left empty
 * by the deletion goes with it, the section included, so a file does not fill
 * with `{}` shells. A no-op when the file, section, or leaf is absent; refuses a
 * malformed document and an empty path.
 */
export function unsetConfigValueAt(path: string, section: string, keyPath: readonly string[]): void {
	if (keyPath.length === 0) throw new Error(`Cannot update ${path}: empty key path`);
	const result = readJsonResult(path);
	if (result.state === "absent") return;
	if (result.state === "error") throw new Error(`Cannot update ${path}: ${result.error}`);

	const document = result.value;
	const current = configSection(document, section);
	if (!current) return;

	const next = withoutPath(current, keyPath);
	if (next === current) return;
	if (next === undefined) delete document[section];
	else document[section] = next;
	writeConfigFile(path, document);
}

/**
 * Copy `source` without the leaf at `path`, or `undefined` once nothing is left.
 * Returns `source` itself when the leaf is absent or sits behind a non-object,
 * so the caller can tell "nothing to delete" from "a deletion happened".
 */
function withoutPath(source: Record<string, unknown>, path: readonly string[]): Record<string, unknown> | undefined {
	const [head, ...rest] = path;
	if (head === undefined || !(head in source)) return source;
	const next = { ...source };
	if (rest.length === 0) {
		delete next[head];
	} else {
		const child = asRecord(source[head]);
		if (!child) return source;
		const pruned = withoutPath(child, rest);
		if (pruned === child) return source;
		if (pruned === undefined) delete next[head];
		else next[head] = pruned;
	}
	return Object.keys(next).length === 0 ? undefined : next;
}

/** Write a whole config document atomically (sibling temp file, then rename). */
export function writeConfigFile(path: string, document: Record<string, unknown>): void {
	writeJsonFile(path, document);
}
