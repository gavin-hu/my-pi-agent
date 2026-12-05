/**
 * The focused row's block: exactly two lines, at every width.
 *
 * A list row already carries the name, the verdict and the value, so the block
 * holds only what it cannot: for a resource, where it lives and what `Space`
 * writes; for a setting, the file whose value is on screen and what the setting
 * does; for the scope row, the directory a change lands under. Two lines because
 * a third has to earn itself — the screen is the list, and `docs/design-system.md`
 * is the rule that a row which restates the row above it is noise.
 *
 * A write waiting for the reload replaces the second line: the change is the more
 * urgent fact than the explanation it displaces.
 *
 * Pure: the theme, the row and the paths come in, lines come out, already clipped
 * to the width they were given.
 */

import { join } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../../../lib/kernel/core/text.ts";
import { BODY_INDENT, clipLine } from "../../../../lib/surface/tui/fit.ts";
import { keyValueRow } from "../../../../lib/surface/tui/rows.ts";
import type { TuiRole } from "../../../../lib/surface/tui/tokens.ts";
import { pendingTransition, type PendingWrite } from "../../picker/pending.ts";
import type { ResourceKind, WriteScope } from "../../picker/types.ts";
import type { SettingView } from "../settings.ts";
import { configPath } from "../settings-runtime.ts";
import type { PanelRow, PanelSection } from "../types.ts";
import { PI_SETTINGS_FILE, resourceWrite } from "./writes.ts";

/** Columns the fact labels take before their value. */
const FACT_LABEL_WIDTH = 11;

/** Where a value is written, and which file supplied the one on screen. */
export interface FactPaths {
	scope: WriteScope;
	cwd: string;
	agentDir: string;
	/** Where the project document lives — the checkout, not a worktree. */
	settingsRoot?: string;
}

/** What the block needs to know. */
export interface FactInput {
	theme: Theme;
	width: number;
	section: PanelSection;
	/** The focused resource row, on a list section. */
	row?: PanelRow;
	/** The focused setting, on Settings. */
	setting?: SettingView;
	/** The scope row is focused, so the block names the directory a change lands in. */
	scopeRow?: boolean;
	/** The write waiting for the focused row, when it has one. */
	pending?: PendingWrite;
	paths: FactPaths;
}

/** One fact line whose value is a path: the file's own name is what identifies it, so the middle goes first. */
function pathFact(theme: Theme, width: number, label: string, value: string): string {
	// Sanitize first, then clip: the clipper inserts its own reset sequence, and
	// running a sanitizer over that would leave half of it on screen.
	const room = Math.max(8, width - BODY_INDENT - FACT_LABEL_WIDTH);
	return fact(theme, width, label, clipLine(sanitizeLine(value), room, "middle"), "meta");
}

/** One fact line: a label column and its value. */
function fact(theme: Theme, width: number, label: string, value: string, role: TuiRole = "label"): string {
	return keyValueRow(theme, width, {
		label,
		value,
		labelWidth: FACT_LABEL_WIDTH,
		labelRole: "faint",
		valueRole: role,
	});
}

/** The transition a pending write makes, in the place of the line it displaces. */
function pendingFact(theme: Theme, width: number, pending: PendingWrite): string {
	return fact(theme, width, "Pending", pendingTransition(pending), "warn");
}

/** Where a setting's value is written, and which scope supplied the one shown. */
function originLine(view: SettingView, paths: FactPaths): string {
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

/**
 * The focused resource's path, and the line that says what to do about it.
 *
 * The second line has one slot and two claimants: a write waiting for the reload outranks
 * everything, and a skill Pi refused outranks the write, because a row that cannot load is
 * the reason the toggle will not help.
 */
function resourceRows(input: FactInput): string[] {
	const { theme, width, row } = input;
	if (row === undefined) return [];
	const kind: ResourceKind = input.section === "skills" ? "skills" : "extensions";
	const write = resourceWrite(row.item, kind, row.item.enabled, input.paths);
	const problem = row.skill?.problem;
	const second =
		input.pending !== undefined
			? pendingFact(theme, width, input.pending)
			: problem !== undefined
				? fact(theme, width, "Problem", problem, "warn")
				: fact(theme, width, "Writes", `${write.entry} · ${write.file}`, "meta");
	return [pathFact(theme, width, "Path", row.item.path), second];
}

/** The focused setting's file and the sentence the row has no room for. */
function settingRows(input: FactInput): string[] {
	const { theme, width, setting } = input;
	if (setting === undefined) return [];
	return [
		pathFact(theme, width, "Stored in", originLine(setting, input.paths)),
		input.pending === undefined
			? fact(theme, width, "About", setting.description, "meta")
			: pendingFact(theme, width, input.pending),
	];
}

/**
 * The scope row's own facts: the file a change lands in, and the rule that makes the
 * choice mean something.
 *
 * Both documents a change can reach sit in that file's directory — the lock is the
 * scope, not the file — so the sentence names them rather than promising one.
 */
function scopeRows(input: FactInput): string[] {
	const { theme, width, paths } = input;
	const file = configPath(paths.scope, paths.cwd, paths.agentDir, paths.settingsRoot);
	return [
		pathFact(theme, width, "Writes", file),
		fact(theme, width, "About", "Settings rows and resource toggles both land in this scope.", "meta"),
	];
}

/** The two lines the focused entry gets. Empty when nothing is focused. */
export function factRows(input: FactInput): string[] {
	if (input.scopeRow === true) return scopeRows(input);
	if (input.section === "settings") return settingRows(input);
	return resourceRows(input);
}
