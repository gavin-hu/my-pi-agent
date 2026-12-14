/**
 * Pure resource helpers: grouping, labels, display names, and the settings
 * pattern arithmetic the toggle layer needs.
 *
 * The pattern functions are a trimmed port of Pi's own config selector
 * (`dist/modes/interactive/components/config-selector.js`) restricted to the
 * two resource types the screen toggles. Keeping them here, pure and separately
 * tested, makes a future drift from the built-in easy to diff.
 */

import { homedir } from "node:os";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";
import { posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { CONFIG_DIR_NAME, type PathMetadata } from "@earendil-works/pi-coding-agent";
import { PACKS, packOf } from "../release.ts";
import type { Entry, ResourceItem, ResourceKind } from "./types.ts";

/** Settings scope of a single resource, in the config selector's vocabulary. */
type ItemScope = "user" | "project";

/** User settings resolve from the agent directory; project settings from `.pi`. */
export function getTopLevelBaseDir(scope: ItemScope, cwd: string, agentDir: string): string {
	return scope === "project" ? join(cwd, CONFIG_DIR_NAME) : agentDir;
}

/** A resource's settings scope (`temporary` resources count as user-level). */
export function getItemScope(item: ResourceItem): ItemScope {
	return item.metadata.scope === "project" ? "project" : "user";
}

/** Relative path using forward slashes, matching how settings patterns are written. */
function relativePattern(from: string, to: string): string {
	return posixPath(relative(from, to));
}

/** Strip the `!` / `+` / `-` modifier from a settings pattern entry. */
export function getPatternEntryTarget(entry: string): string {
	return entry.startsWith("!") || entry.startsWith("+") || entry.startsWith("-") ? entry.slice(1) : entry;
}

/** Pattern naming a top-level resource relative to its settings base directory. */
export function getResourcePattern(item: ResourceItem, cwd: string, agentDir: string): string {
	if (item.metadata.source === "builtin") return item.path;
	const scope = getItemScope(item);
	const baseDir = item.metadata.baseDir ?? getTopLevelBaseDir(scope, cwd, agentDir);
	return relativePattern(baseDir, item.path);
}

/** Pattern naming a package resource relative to the package root. */
export function getPackageResourcePattern(item: ResourceItem): string {
	const baseDir = item.metadata.baseDir ?? dirname(item.path);
	return relativePattern(baseDir, item.path);
}

/** `getResourcePattern`, but relative to the scope a project override writes to. */
export function getResourcePatternForScope(
	item: ResourceItem,
	scope: ItemScope,
	cwd: string,
	agentDir: string,
): string {
	const sourceScope = getItemScope(item);
	if (scope !== sourceScope || item.metadata.source === "builtin") return item.path;
	const baseDir = item.metadata.baseDir ?? getTopLevelBaseDir(sourceScope, cwd, agentDir);
	return relativePattern(baseDir, item.path);
}

/** Every pattern that could name `item` in a project top-level override. */
export function getTopLevelOverridePatterns(
	item: ResourceItem,
	scope: ItemScope,
	cwd: string,
	agentDir: string,
): Set<string> {
	const baseDir = getTopLevelBaseDir(scope, cwd, agentDir);
	const patterns = new Set([
		getResourcePatternForScope(item, scope, cwd, agentDir),
		item.path,
		relativePattern(baseDir, item.path),
	]);
	if (item.metadata.baseDir) patterns.add(relativePattern(item.metadata.baseDir, item.path));
	return patterns;
}

/** Whether a package source string is a filesystem path rather than npm/git. */
export function isLocalPath(source: string): boolean {
	return source.startsWith(".") || source.startsWith("/") || source.startsWith("~") || /^[A-Za-z]:[\\/]/.test(source);
}

/** Absolute path of a local package source, relative to its settings scope. */
export function resolveLocalSource(source: string, baseDir: string): string {
	const expanded = source.startsWith("~") ? join(homedir(), source.slice(1)) : source;
	return resolve(baseDir, expanded);
}

/** Display path for a group header: the home directory becomes `~`. */
function formatBaseDir(baseDir: string): string {
	const home = homedir();
	const homePrefix = home.endsWith(sep) ? home : `${home}${sep}`;
	const display =
		baseDir === home
			? "~"
			: baseDir.startsWith(homePrefix)
				? `~${posixPath(baseDir.slice(home.length))}`
				: posixPath(baseDir);
	return display.endsWith(posix.sep) ? display : `${display}${posix.sep}`;
}

/** Header label for a source group, mirroring Pi's config selector. */
export function getGroupLabel(metadata: PathMetadata, agentDir: string): string {
	if (metadata.origin === "package") return `${metadata.source} (${metadata.scope})`;
	if (metadata.source === "builtin") {
		return metadata.scope === "user" ? "Built-in" : "Built-in (project override)";
	}
	if (metadata.source === "auto") {
		if (metadata.baseDir) {
			return metadata.scope === "user"
				? `User (${formatBaseDir(metadata.baseDir)})`
				: `Project (${formatBaseDir(metadata.baseDir)})`;
		}
		return metadata.scope === "user" ? `User (${formatBaseDir(agentDir)})` : `Project (${CONFIG_DIR_NAME}/)`;
	}
	return metadata.scope === "user" ? "User settings" : "Project settings";
}

/**
 * Directory name of the host extension, excluded from its own list. The picker
 * lives in `bytefly`, so `bytefly` is the one entry it does not list: the tool
 * that manages the list is never a row.
 */
const SELF_EXTENSION_DIR = "bytefly";

/** Whether `item` is the picker host's own entrypoint. */
export function isSelf(item: ResourceItem): boolean {
	return basename(dirname(item.path)) === SELF_EXTENSION_DIR;
}

/** The file name that makes a directory a skill root. */
const SKILL_FILE = "SKILL.md";

/**
 * Short name for one resource: `folder/file.ts` for a subfolder extension, the
 * frontmatter-free folder name for a skill, and a standalone skill's file stem.
 */
export function getDisplayName(item: ResourceItem, kind: ResourceKind = "extensions"): string {
	const fileName = basename(item.path);
	const parentFolder = basename(dirname(item.path));
	if (item.metadata.source === "builtin") return fileName;
	if (kind === "skills") return fileName === SKILL_FILE ? parentFolder : fileName.replace(/\.md$/i, "");
	return parentFolder === "extensions" ? fileName : `${parentFolder}/${fileName}`;
}

/**
 * Stable identity for one resource, independent of the directory it sits in: a
 * row key for the cursor, a merge key for the panel, and `report:<name>` for a
 * report with no resolved item.
 */
export function resourceKey(item: ResourceItem): string {
	return `${item.metadata.source}:${item.path}`;
}

/** A source group the flat list is built from. */
interface Group {
	key: string;
	label: string;
	origin: PathMetadata["origin"];
	scope: PathMetadata["scope"];
	source: string;
	/** The pack's position in `PACKS`; absent for a source that names no pack. */
	rank?: number;
	items: ResourceItem[];
}

/**
 * Flatten resources into group headers and item rows, sorted packages-first,
 * then user-before-project, then by pack (Code · Team · WeChat · Base) and by
 * source; items sort by display name.
 *
 * A package's group is the pack it belongs to, so a facet install and the
 * all-in-one read the same four headings. A source that names no pack keeps the
 * header Pi's config selector draws, and ranks after every pack.
 */
export function buildEntries(items: ResourceItem[], agentDir: string, kind: ResourceKind = "extensions"): Entry[] {
	const groups = new Map<string, Group>();
	for (const item of items) {
		const { metadata } = item;
		// Only a package belongs to a pack: a top-level directory is the session's own.
		const pack = metadata.origin === "package" ? packOf(metadata.source, item.path) : undefined;
		const key = `${metadata.origin}:${metadata.scope}:${metadata.source}:${pack?.name ?? metadata.baseDir ?? ""}`;
		let group = groups.get(key);
		if (!group) {
			group = {
				key,
				label: pack?.word ?? getGroupLabel(metadata, agentDir),
				origin: metadata.origin,
				scope: metadata.scope,
				source: metadata.source,
				...(pack ? { rank: PACKS.indexOf(pack) } : {}),
				items: [],
			};
			groups.set(key, group);
		}
		group.items.push(item);
	}

	/** A pack's place in the table; a source that names none ranks after every pack. */
	const rank = (group: Group): number => group.rank ?? Number.POSITIVE_INFINITY;
	const sorted = [...groups.values()].sort((a, b) => {
		if (a.origin !== b.origin) return a.origin === "package" ? -1 : 1;
		if (a.scope !== b.scope) return a.scope === "user" ? -1 : 1;
		if (rank(a) !== rank(b)) return rank(a) < rank(b) ? -1 : 1;
		return a.source.localeCompare(b.source);
	});

	const entries: Entry[] = [];
	for (const group of sorted) {
		const items = [...group.items].sort((a, b) => getDisplayName(a, kind).localeCompare(getDisplayName(b, kind)));
		entries.push({ kind: "group", key: group.key, label: group.label, count: items.length });
		for (const item of items)
			entries.push({ kind: "item", key: resourceKey(item), item, label: getDisplayName(item, kind) });
	}
	return entries;
}

/**
 * The next item row from `from` in `direction`, skipping group headers.
 * Returns `undefined` when there is no further item.
 */
export function nextSelectable(entries: Entry[], from: number, direction: -1 | 1): number | undefined {
	for (let index = from + direction; index >= 0 && index < entries.length; index += direction) {
		if (entries[index].kind === "item") return index;
	}
	return undefined;
}

/** The first item row at or after `from`, or `undefined` when there is none. */
export function firstSelectable(entries: Entry[], from = 0): number | undefined {
	for (let index = Math.max(0, from); index < entries.length; index++) {
		if (entries[index].kind === "item") return index;
	}
	return undefined;
}
