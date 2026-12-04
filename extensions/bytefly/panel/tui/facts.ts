/**
 * What the focused row's block shows beyond its own facts: the page its extension
 * ships, and the `bytefly.json` section folded in when the row grows.
 *
 * The component decides *when* a block grows (`expanded`); this module answers *what*
 * a grown block holds, so one place owns the two lookups — the packed docs directory,
 * resolved once from this file's own depth the way `themes.ts` resolves its themes, and
 * the section names, which are a closed set a row asks for only by its own name.
 */

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extensionName } from "../join.ts";
import { CONFIG_SECTIONS, type ConfigSectionName, type SettingView } from "../settings.ts";
import type { PanelRow } from "../types.ts";

/** The pages this pack ships beside its extensions, resolved once from this module's depth. */
const PACK_DOCS = resolve(fileURLToPath(new URL("../../../../docs/extensions", import.meta.url)));

/** Whether this pack ships a page for `name`. */
export function shipsDoc(name: string): boolean {
	return existsSync(join(PACK_DOCS, `${name}.md`));
}

/** The `bytefly.json` section a row's own extension name stands for, or `undefined`. */
export function sectionFor(name: string): ConfigSectionName | undefined {
	return CONFIG_SECTIONS.find((section) => section === name);
}

/** The section reads a block needs from the Settings section that owns the surface. */
export interface SectionReads {
	/** The stored document for one named section. */
	section(name: ConfigSectionName): { section: ConfigSectionName; document: unknown };
	/** The stored document behind a setting, when it has one. */
	sectionDocument(view: SettingView): { section: ConfigSectionName; document: unknown } | undefined;
}

/** What a grown block adds: a shipped page, and the section the focused thing owns. */
export interface BlockFacts {
	/** The page the row's extension ships, when the pack ships one. */
	doc?: string;
	/** The `bytefly.json` section folded into the block. */
	json?: { section: string; document: unknown };
}

/**
 * The page and section a focused block adds when it grows.
 *
 * A setting's own section comes first — that is the row's subject — and a resource
 * row's section is its extension's, so `board` folds in its `board` section and a row
 * whose name is no section folds in nothing.
 */
export function blockFacts(input: {
	row: PanelRow | undefined;
	setting: SettingView | undefined;
	expanded: boolean;
	reads: SectionReads;
}): BlockFacts {
	const { row, setting, expanded, reads } = input;
	const facts: BlockFacts = {};
	if (row !== undefined) {
		const name = extensionName(row.item.path);
		const page = shipsDoc(name) ? `docs/extensions/${name}.md` : undefined;
		if (page !== undefined) facts.doc = page;
		const section = expanded ? sectionFor(name) : undefined;
		if (section !== undefined) facts.json = reads.section(section);
		return facts;
	}
	if (setting !== undefined && expanded) {
		const document = reads.sectionDocument(setting);
		if (document !== undefined) facts.json = document;
	}
	return facts;
}
