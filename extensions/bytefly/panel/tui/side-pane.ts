/**
 * The focused row's block: what the list row cannot say.
 *
 * One function, because the block is the same thing in both layouts — beside the
 * list on a wide terminal, under it on a narrow one — and one owner is what keeps
 * the two from drifting. It also draws the key table `?` swaps in, so help needs
 * no layout of its own.
 *
 * Pure: the theme, the row and the paths come in, lines come out, already clipped
 * to the width they were given.
 */

import { join } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeLine } from "../../../../lib/core/text.ts";
import { BODY_INDENT, clip, clipLine } from "../../../../lib/tui/fit.ts";
import { keyValueRow } from "../../../../lib/tui/rows.ts";
import { paint, type TuiRole } from "../../../../lib/tui/tokens.ts";
import { rowBadge } from "../format.ts";
import type { SettingView } from "../settings.ts";
import { configPath } from "../settings-runtime.ts";
import type { PanelRow, PanelSection } from "../types.ts";
import type { PendingWrite } from "../../picker/pending.ts";
import { INDENT, savedLine } from "./frame.ts";
import { helpRows } from "./keys.ts";
import { clipRows } from "./panes.ts";
import { PI_SETTINGS_FILE, resourceWrite } from "./writes.ts";
import { GLYPHS } from "../../../../lib/tui/glyphs.ts";
import type { ResourceKind } from "../../picker/types.ts";

/** Columns the fact labels take before their value. */
const FACT_LABEL_WIDTH = 11;

/** Where a value is written, and which file supplied the one on screen. */
export interface SidePaths {
	scope: "global" | "project";
	cwd: string;
	agentDir: string;
	/** Where the project document lives — the checkout, not a worktree. */
	settingsRoot?: string;
}

/** What the block needs to know. */
export interface SideInput {
	theme: Theme;
	width: number;
	section: PanelSection;
	/** The focused resource row, on a list section. */
	row?: PanelRow;
	/** The group heading the row sits under, as the list named it. */
	groupLabel?: string;
	/** The focused setting, on Settings. */
	setting?: SettingView;
	/** Draw the key table instead of the focused row's facts. */
	help: boolean;
	/** The focused row's findings are expanded. */
	expanded: boolean;
	/**
	 * The block is drawn under the list, in the space of a few rows, instead of
	 * beside it: the row directly above already carries the name, the verdict and
	 * the value, so only what it cannot say is worth the rows.
	 */
	compact?: boolean;
	/** Something was changed this session. */
	/** The write waiting for the focused row, when it has one. */
	pending?: PendingWrite;
	paths: SidePaths;
	/** The stored `bytefly.json` section, when the JSON pane is open. */
	json?: { section: string; document: unknown };
	/** The page the focused resource's extension ships, when the pack ships one. */
	doc?: string;
}

/**
 * One fact line whose value is a path: the file's own name is what identifies it,
 * so the middle goes first and both ends stay.
 */
function pathFact(theme: Theme, width: number, label: string, value: string): string {
	// Sanitize first, then clip: the clipper inserts its own reset sequence, and
	// running a sanitizer over that would leave half of it on screen.
	const room = Math.max(8, width - BODY_INDENT - FACT_LABEL_WIDTH);
	return factCell(theme, width, label, clipLine(sanitizeLine(value), room, "middle"), "meta");
}

/** One fact line: a label column and its value. */
function fact(theme: Theme, width: number, label: string, value: string, role: TuiRole = "label"): string {
	return factCell(theme, width, label, sanitizeLine(value), role);
}

/** The fact line itself, for a value that is already sanitized and clipped. */
function factCell(theme: Theme, width: number, label: string, value: string, role: TuiRole): string {
	return keyValueRow(theme, width, {
		label,
		value,
		labelWidth: FACT_LABEL_WIDTH,
		labelRole: "faint",
		valueRole: role,
	});
}

/** A faint `── label ─────` divider inside the block. */
function blockRule(theme: Theme, width: number, label: string): string {
	const text = ` ${label} `;
	const room = Math.max(0, width - BODY_INDENT - text.length);
	return clip(
		`${" ".repeat(BODY_INDENT)}${paint(theme, "faint", `${GLYPHS.ruleFill.repeat(Math.min(2, room))}${text}${GLYPHS.ruleFill.repeat(Math.max(0, room - 2))}`)}`,
		width,
	);
}

/**
 * A description, wrapped and indented under a label of its own.
 *
 * A description that does not fit says so, with the block's own `… N more lines`
 * convention — the last line that fitted is not the end of the sentence.
 */
function description(theme: Theme, width: number, label: string, text: string, rows: number): string[] {
	const room = Math.max(1, width - BODY_INDENT);
	const wrapped = wrapTextWithAnsi(sanitizeLine(text), room);
	const body = wrapped.map((line) => clip(`${INDENT}${paint(theme, "meta", line)}`, width));
	return [clip(`${INDENT}${paint(theme, "faint", label)}`, width), ...clipRows(body, Math.max(1, rows), width)];
}

/** The focused resource's name and verdict, then its facts. */
function resourceRows(input: SideInput): string[] {
	const { theme, width, row, groupLabel } = input;
	const lines: string[] = [];
	if (row === undefined) return lines;
	const compact = input.compact === true;
	const badge = rowBadge(row);
	if (!compact) {
		const head = paint(theme, "accent", sanitizeLine(row.label));
		const verdict = badge.text === undefined ? "" : ` ${paint(theme, badge.role, sanitizeLine(badge.text))}`;
		lines.push(clip(`${INDENT}${head}${verdict}`, width));
	}

	// A skill carries what its own file declares; an extension carries its path and
	// its enablement. Neither invents the other's facts.
	const path = row.item.path;
	// A list section's own name is the settings list a toggle writes.
	const kind: ResourceKind = input.section === "skills" ? "skills" : "extensions";
	const write = resourceWrite(row.item, kind, row.item.enabled, input.paths);

	lines.push(pathFact(theme, width, "Path", path));
	// The row directly above already carries the name, the source and the state when the
	// block is drawn under it, so those three belong to the layout that has room.
	if (!compact) {
		if (groupLabel !== undefined) lines.push(fact(theme, width, "Source", groupLabel, "meta"));
		lines.push(fact(theme, width, "State", row.item.enabled ? "enabled" : "off", "meta"));
	}
	// Two lines, not one: the fact pane is 36–56 columns, and a single line clipped the
	// entry to its package prefix. The file names the scope in its own path, the way a
	// setting's `Stored in` does — which is why the compact block can leave it to `Enter`.
	lines.push(fact(theme, width, "Writes", write.entry, "meta"));
	if (!compact || input.expanded) lines.push(pathFact(theme, width, "Stored in", write.file));

	// Everything below grows: a page, a skill's own file, and the lines it declares are
	// details, and `Enter` is the one state that shows them.
	if (input.expanded && input.doc !== undefined) lines.push(fact(theme, width, "Doc", input.doc, "meta"));
	// The extension's own `bytefly.json` section, when it has one: the same rule and the same
	// JSON the Settings rows draw, so a reader does not have to leave the row to see it.
	const json = input.json;
	if (json !== undefined) {
		lines.push(blockRule(theme, width, json.section));
		lines.push(...jsonLines(theme, width, json.document));
	}
	const skill = row.skill;
	if (skill !== undefined && (!compact || input.expanded)) {
		if (skill.name !== undefined) lines.push(fact(theme, width, "Call", `/skill:${skill.name}`, "meta"));
		if (skill.modelHidden) lines.push(fact(theme, width, "Model", "hidden from the model", "warn"));
		if (skill.problem !== undefined) lines.push(fact(theme, width, "Problem", skill.problem, "warn"));
		if (skill.description !== "") {
			lines.push(...description(theme, width, "About", skill.description, input.expanded ? 6 : 2));
		}
	}
	lines.push(...savedLine(theme, width, input.pending));
	return lines;
}

/** Where a setting's value is written, and which scope supplied the one shown. */
function originLine(view: SettingView, paths: SidePaths): string {
	// A row only Global writes names the personal file wherever the screen is, so the line
	// cannot promise a Project write the row refuses.
	const scope = view.readOnly || view.origin === "inherited" ? "global" : paths.scope;
	const file =
		view.source === "app"
			? join(paths.agentDir, PI_SETTINGS_FILE)
			: configPath(scope, paths.cwd, paths.agentDir, paths.settingsRoot);
	const origin = view.readOnly
		? "Global only"
		: view.origin === "inherited"
			? "Inherited from Global"
			: view.origin === "project"
				? "Project"
				: view.origin === "global"
					? "Global"
					: "Default";
	return `${origin} · ${file}`;
}

/** The focused setting's sentence, its origin, and the `bytefly.json` section behind it. */
function settingRows(input: SideInput): string[] {
	const { theme, width, setting } = input;
	const lines: string[] = [];
	if (setting === undefined) return lines;
	const compact = input.compact === true;
	if (!compact) {
		lines.push(clip(`${INDENT}${paint(theme, "accent", sanitizeLine(setting.label))}`, width));
		lines.push(fact(theme, width, "Now", setting.valueLabel, "label"));
	}
	lines.push(...description(theme, width, "About", setting.description, input.expanded ? 6 : compact ? 1 : 2));
	lines.push(pathFact(theme, width, "Stored in", originLine(setting, input.paths)));
	const json = input.json;
	if (json !== undefined && setting.config !== undefined) {
		lines.push(blockRule(theme, width, json.section));
		lines.push(...jsonLines(theme, width, json.document));
	}
	lines.push(...savedLine(theme, width, input.pending));
	return lines;
}

/** The stored section as JSON, clipped by the caller like any other block. */
function jsonLines(theme: Theme, width: number, document: unknown): string[] {
	if (document === undefined) return [clip(`${INDENT}${paint(theme, "faint", "Not set in this scope.")}`, width)];
	return JSON.stringify(document, null, 2)
		.split("\n")
		.map((line) => clip(`${INDENT}${paint(theme, "faint", sanitizeLine(line))}`, width));
}

/**
 * The block the focused row gets, in either layout. Empty when nothing is focused,
 * so a caller can compose rows without a special case.
 */
export function sideRows(input: SideInput): string[] {
	const { theme, width, section } = input;
	if (input.help) return helpRows(theme, width, section);
	if (section === "settings") return settingRows(input);
	return resourceRows(input);
}
