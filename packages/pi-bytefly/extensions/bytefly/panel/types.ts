/**
 * Types for the unified bytefly panel: the merged row model the formatter and
 * the screen both read.
 *
 * A row is one picker item, joined to what its `SKILL.md` declares on a Skills
 * row. Every row is a resolved item: the Extensions list no longer merges a
 * doctor report, so a row always has a checkbox and a resource behind it.
 */

import type { ResourceItem } from "../resources/types.ts";

/** The control center's sections: the two resource lists and the settings list. */
export type PanelSection = "extensions" | "skills" | "settings";

/**
 * What a skill's `SKILL.md` declares, as Pi loaded it. A file Pi refused carries
 * `problem` and no name, so the row keeps the name its path gives it.
 */
export interface SkillInfo {
	/** Frontmatter name; absent when Pi did not load the file. */
	name?: string;
	/** Frontmatter description, empty when Pi did not load the file. */
	description: string;
	/** `disable-model-invocation`: reachable only through `/skill:<name>`. */
	modelHidden: boolean;
	/** Why Pi did not load the file, when it did not. */
	problem?: string;
}

/** One group header in the merged model. */
export interface PanelGroup {
	/** Group key from the picker's `buildEntries`. */
	key: string;
	/** Group label: a pack's word (`Code`), or `npm:pkg (user)` for a source that names no pack. */
	label: string;
	/** Number of rows under this group. */
	count: number;
}

/** One resource row: a resolved picker item, and what describes it on a skill row. */
export interface PanelRow {
	/** Unique row identity: `source:path`. Never the directory name, which two rows can share. */
	key: string;
	/** The resolved resource item. */
	item: ResourceItem;
	/** What the skill's `SKILL.md` declares, on a Skills row. */
	skill?: SkillInfo;
	/** Picker display name (`folder/file.ts`, a skill name). */
	label: string;
	/** Key of the group this row belongs to. */
	group: string;
	/**
	 * True when a write for this row landed in a file and is waiting for a reload.
	 * Derived on every build from the runtime's pending list, never stored.
	 */
	pending?: boolean;
}

/** The merged model: group headers and rows, both in display order. */
export interface PanelModel {
	groups: PanelGroup[];
	rows: PanelRow[];
}
