/**
 * The merge behind the unified panel: one row per resolved resource, carrying
 * what describes it — the loaded `SKILL.md` metadata on a skill row.
 *
 * A directory name is only usable as a label when it maps to exactly one unique
 * resource path: two unrelated extensions can share a directory name (a user
 * `plan` beside the package's `plan`) and every flat file has the shared directory
 * `extensions`, so a colliding name keeps the picker's `folder/file.ts`.
 *
 * Row keys are the unique resource identity (`source:path`) so the cursor
 * survives a rebuild even when two rows share a directory name. Items keep the
 * picker's grouping and order, and a row invents nothing: it is the item. Skills
 * take their label and detail text from the skill index instead.
 */

import { basename, dirname } from "node:path";
import { buildEntries, resourceKey } from "../resources/catalog.ts";
import type { ResourceItem, ResourceKind } from "../resources/types.ts";
import type { PanelGroup, PanelModel, PanelRow, SkillInfo } from "./types.ts";

/** The extension directory name a row is filtered by. */
export function extensionName(path: string): string {
	return basename(dirname(path));
}

/**
 * The extension directories this install resolved, read from every view it is shown from.
 *
 * A row's origin decides it: only a package row is an extension the install *has* — a
 * `~/.pi/extensions/team/index.ts` is the reader's own file, not the facet a heading is
 * about. Both views count for the reason `/bytefly <name>` reads both: a facet configured
 * in Project is installed at Global too, and the directory is the one identity a facet row,
 * an all-in-one row and a checkout's row share. An off extension is installed: presence is
 * about the row existing, never about the enable box.
 */
export function installedExtensions(views: readonly (readonly ResourceItem[])[]): Set<string> {
	const installed = new Set<string>();
	for (const view of views) {
		for (const item of view) {
			if (item.metadata.origin === "package") installed.add(extensionName(item.path));
		}
	}
	return installed;
}

/**
 * The name a resource is called by on screen: the directory for an entry file
 * (`…/worktree/index.ts`, `…/pdf/SKILL.md`), and the file's own stem otherwise, so
 * a flat `extensions/auto.ts` is `auto` rather than the directory every flat file
 * shares.
 */
export function resourceName(path: string): string {
	const stem = basename(path).replace(/\.(ts|js|mjs|cjs|md)$/u, "");
	return stem === "index" || stem === "SKILL" ? basename(dirname(path)) : stem;
}

/** Options for the Extensions model. */
export interface PanelJoinOptions {
	items: readonly ResourceItem[];
	agentDir: string;
	/** Narrow to one extension directory name, or `undefined` for the full list. */
	filter?: string;
	/** Keep only the rows this accepts; a group's count follows what survives. */
	where?: (row: PanelRow) => boolean;
	/** Which resource kind the list is, for labels and grouping. */
	kind?: ResourceKind;
}

/**
 * The rows one group list produces, group headings included. The screen measures
 * a section's height from this rather than from a built model, so a section it is
 * not showing costs no `SKILL.md` read.
 */
export function groupedEntryCount(items: readonly ResourceItem[], agentDir: string, kind: ResourceKind): number {
	return buildEntries([...items], agentDir, kind).length;
}

/** Build the model for the current items. */
export function buildPanelModel(options: PanelJoinOptions): PanelModel {
	const { items, agentDir, filter, where, kind = "extensions" } = options;

	// A directory name is only usable as a label when exactly one unique resource
	// path uses it. A shared name is ambiguous, so the picker's `folder/file.ts`
	// stays and two rows do not read alike.
	const pathsByName = new Map<string, Set<string>>();
	for (const item of items) {
		const name = resourceName(item.path);
		const paths = pathsByName.get(name) ?? new Set<string>();
		paths.add(resourceKey(item));
		pathsByName.set(name, paths);
	}
	const unambiguous = (name: string): boolean => pathsByName.get(name)?.size === 1;

	const groups: PanelGroup[] = [];
	const rows: PanelRow[] = [];
	let current: PanelGroup | undefined;

	for (const entry of buildEntries([...items], agentDir, kind)) {
		if (entry.kind === "group") {
			current = { key: entry.key, label: entry.label, count: 0 };
			groups.push(current);
			continue;
		}
		const item = entry.item;
		const name = extensionName(item.path);
		if (filter !== undefined && name !== filter) continue;
		// The row is named for the resource, not for its file: a name is only unique
		// enough to be a name when one resource uses it. Otherwise the picker's
		// `folder/file.ts` stays, because two rows would otherwise read alike.
		const label = unambiguous(name) ? resourceName(item.path) : entry.label;
		const row: PanelRow = { key: resourceKey(item), item, label, group: current?.key ?? "" };
		if (where !== undefined && !where(row)) continue;
		rows.push(row);
		if (current) current.count += 1;
	}

	return { groups: groups.filter((group) => group.count > 0), rows };
}

/**
 * The model with each row's `pending` mark set from the writes waiting for a reload.
 *
 * Derived on every build, never stored: a row rebuilt after the reload carries nothing,
 * so the rows and the list cannot disagree about what is still waiting.
 */
export function markPending(model: PanelModel, writes: readonly { key: string }[]): PanelModel {
	if (writes.length === 0) return model;
	const keys = new Set(writes.map((write) => write.key));
	return { ...model, rows: model.rows.map((row) => (keys.has(row.key) ? { ...row, pending: true } : row)) };
}

/**
 * The Skills model: the grouped list an extension screen shows, labelled by the
 * skill's declared name and carrying what its detail pane needs. A file Pi
 * refused keeps the name its path gives it and carries the reason.
 */
export function buildSkillModel(options: {
	items: readonly ResourceItem[];
	index: ReadonlyMap<string, SkillInfo>;
	agentDir: string;
	where?: (row: PanelRow) => boolean;
}): PanelModel {
	// The filter runs after the join: a skill's name and its `SKILL.md` facts are
	// what a reader searches and what decides whether it needs attention.
	const model = buildPanelModel({
		items: options.items,
		agentDir: options.agentDir,
		kind: "skills",
	});
	const joined = model.rows.map((row) => {
		const skill = row.item ? options.index.get(row.item.path) : undefined;
		if (skill === undefined) return row;
		return { ...row, label: skill.name ?? row.label, skill };
	});
	const rows = options.where === undefined ? joined : joined.filter(options.where);
	const groups = model.groups
		.map((group) => ({ ...group, count: rows.filter((row) => row.group === group.key).length }))
		.filter((group) => group.count > 0);
	return { groups, rows };
}
