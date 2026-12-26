/**
 * The focused row's block: exactly two lines, at every width.
 *
 * A list row already carries the name, the verdict and the value, so the block holds only what it
 * cannot: for a resource, where it lives and what `Space` writes; for a setting, the file whose value
 * is on screen and what the setting does; for the scope row, the directory a change lands under. Two
 * lines because a third has to earn itself — the screen is the list, and `lib/surface/tui/README.md` is
 * the rule that a row which restates the row above it is noise.
 *
 * A write waiting for the reload replaces the second line: the change is the more urgent fact than
 * the explanation it displaces. So does a shadowed Global leaf, because a reader whose edit in
 * Global changed nothing needs the file it lost to more than they need the row described.
 *
 * One ink per line, the way every other board's footnote block is drawn: the frame paints the line and
 * this module names only the one role a line earns — `warn` for a problem or a pending write. The
 * label column is padding, not a second colour, so the block reads as the frame's voice rather than
 * as a table of its own.
 *
 * Pure: the width and the row come in, lines come out — a path too long for the row is clipped in the
 * middle, where the file's own name still lives.
 */

import { join } from "node:path";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { BODY_INDENT, clipLine, padTo } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { pendingTransition, type PendingWrite } from "../../settings/pending.ts";
import type { ResourceKind } from "../../resources/types.ts";
import type { WriteScope } from "../../settings/store.ts";
import type { SettingView } from "../../settings/catalogue.ts";
import { configPath } from "../../settings/runtime.ts";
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

/** One fact line: a padded label and its value, in the one role the line earns. */
function fact(label: string, value: string, role: "meta" | "warn" = "meta"): ScreenHint {
	const text = `${padTo(label, FACT_LABEL_WIDTH)}${value}`;
	return role === "meta" ? text : { text, color: role };
}

/** One fact line whose value is a path: the file's own name is what identifies it, so the middle goes first. */
function pathFact(width: number, label: string, value: string): ScreenHint {
	// Sanitize first, then clip: the frame clips the line again, but only the middle clip keeps the
	// file's own name when the value is longer than the row.
	const room = Math.max(8, width - BODY_INDENT - FACT_LABEL_WIDTH);
	return fact(label, clipLine(sanitizeLine(value), room, "middle"));
}

/** The transition a pending write makes, in the place of the line it displaces. */
function pendingFact(pending: PendingWrite): ScreenHint {
	return fact("Pending", pendingTransition(pending), "warn");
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
function resourceRows(input: FactInput): ScreenHint[] {
	const { width, row } = input;
	if (row === undefined) return [];
	const kind: ResourceKind = input.section === "skills" ? "skills" : "extensions";
	const write = resourceWrite(row.item, kind, row.item.enabled, input.paths);
	const problem = row.skill?.problem;
	const second =
		input.pending !== undefined
			? pendingFact(input.pending)
			: problem !== undefined
				? fact("Problem", problem, "warn")
				: fact("Writes", `${write.entry} · ${write.file}`);
	return [pathFact(width, "Path", row.item.path), second];
}

/**
 * The second line's shadow claimant: the other document, and what it lost.
 *
 * The label carries the kind rather than the sentence doing it in prose: a plain leaf stated in
 * both documents is `Shadowed`, and a list is `Replaced` because a stated list replaces the other
 * whole instead of being outranked name by name. The global file is the one path here — the
 * project file above comes from the same `configPath` the loader reads, so a worktree session
 * names the checkout's while this one is untouched by it.
 */
function shadowFact(width: number, view: SettingView, paths: FactPaths): ScreenHint {
	const file = configPath("global", paths.cwd, paths.agentDir);
	const list = view.json === "list";
	return pathFact(width, list ? "Replaced" : "Shadowed", `Global \u00b7 ${file}${list ? " (whole list)" : ""}`);
}

/** The focused setting's file and the sentence the row has no room for. */
function settingRows(input: FactInput): ScreenHint[] {
	const { width, setting } = input;
	if (setting === undefined) return [];
	const second =
		input.pending !== undefined
			? pendingFact(input.pending)
			: setting.shadow
				? shadowFact(width, setting, input.paths)
				: fact("About", setting.description);
	return [pathFact(width, "Stored in", originLine(setting, input.paths)), second];
}

/**
 * The scope row's own facts: the file a change lands in, and the rule that makes the
 * choice mean something.
 *
 * Both documents a change can reach sit in that file's directory — the lock is the
 * scope, not the file — so the sentence names them rather than promising one.
 */
function scopeRows(input: FactInput): ScreenHint[] {
	const { width, paths } = input;
	const file = configPath(paths.scope, paths.cwd, paths.agentDir, paths.settingsRoot);
	return [
		pathFact(width, "Writes", file),
		fact("About", "Settings rows and resource toggles both land in this scope."),
	];
}

/** The two lines the focused entry gets. Empty when nothing is focused. */
export function factRows(input: FactInput): ScreenHint[] {
	if (input.scopeRow === true) return scopeRows(input);
	if (input.section === "settings") return settingRows(input);
	return resourceRows(input);
}
