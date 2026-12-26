/**
 * The focused setting's block: exactly two lines, at every width.
 *
 * The rows already carry both layer values, so the block holds only what they cannot:
 * the description in readable prose — wrapped to the available width, with the second
 * line marking an overflow — or the pending writes that displace it. No file path and no
 * origin line sit here: the header owns the write targets, the cells own the layers, and
 * the Enter pane carries the full values, origin words and paths.
 *
 * A write waiting for the reload replaces the two lines: one line per scope (`Global`
 * first, `Project` second) and the unused slot blank, so focus moves never change the
 * block's height. One ink per line: the frame paints the line and this module names only
 * the one role a line earns — `warn` for a pending write.
 *
 * Pure: the width and the pair come in, lines come out.
 */

import { join } from "node:path";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { BODY_INDENT, clip, padTo } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { pendingTransition, type PendingWrite, writeFileLabel } from "../../settings/pending.ts";
import { configPath } from "../../settings/runtime.ts";
import { PI_SETTINGS_FILE } from "../../settings/store.ts";
import { globalCell, projectCell, type SettingPair } from "./entries.ts";

/** Columns the fact labels take before their value. */
const FACT_LABEL_WIDTH = 11;

/** Columns the Enter pane's layer labels take before their value. */
const PANE_LABEL_WIDTH = 10;

/** Where a value is written, and which file supplied the one on screen. */
export interface FactPaths {
	scope: "global" | "project";
	cwd: string;
	agentDir: string;
	/** Where the project document lives — the checkout, not a worktree. */
	settingsRoot?: string;
}

/** What the block needs to know. */
export interface FactInput {
	width: number;
	/** The focused setting, in both layers. */
	setting: SettingPair;
	/** The writes waiting for this setting, one per scope at most. */
	pending: readonly PendingWrite[];
	/** Whether the Project layer can be written in this session. */
	projectAvailable: boolean;
	paths: FactPaths;
}

/** One fact line: a padded label and its value, in the one role the line earns. */
function fact(label: string, value: string, role: "meta" | "warn" = "meta"): ScreenHint {
	const text = `${padTo(label, FACT_LABEL_WIDTH)}${value}`;
	return role === "meta" ? text : { text, color: role };
}

/** The wrapped description, capped at two lines, with the second line marking an overflow. */
function aboutLines(width: number, description: string): ScreenHint[] {
	const room = Math.max(8, width - BODY_INDENT - FACT_LABEL_WIDTH);
	const lines = wrapTextWithAnsi(sanitizeLine(description), room);
	const first = lines[0] ?? "";
	let second = lines[1] ?? "";
	if (lines.length > 2) second = clip(`${second}…`, room);
	const continuation = `${" ".repeat(FACT_LABEL_WIDTH)}${second}`;
	return [fact("About", first), continuation];
}

/** The two lines the focused setting gets: its About or its pending writes, never both. */
export function factRows(input: FactInput): ScreenHint[] {
	if (input.pending.length > 0) {
		const ordered = [...input.pending].sort((left, right) =>
			left.scope === right.scope ? 0 : left.scope === "global" ? -1 : 1,
		);
		const lines: ScreenHint[] = ordered.slice(0, 2).map((write) => fact("Pending", pendingTransition(write), "warn"));
		while (lines.length < 2) lines.push("");
		return lines;
	}
	return aboutLines(input.width, input.setting.global.description);
}

/** The file a layer's value lives in, as the Enter pane reads it: `~`-shortened or project-relative. */
function layerFile(pair: SettingPair, scope: "global" | "project", paths: FactPaths): string {
	const root = paths.settingsRoot ?? paths.cwd;
	const file =
		pair.global.source === "app"
			? join(paths.agentDir, PI_SETTINGS_FILE)
			: configPath(scope, paths.cwd, paths.agentDir, paths.settingsRoot);
	return writeFileLabel(scope, file, root);
}

/** The Enter pane's facts: each layer's value, origin word and file. */
export function layerFacts(pair: SettingPair, projectAvailable: boolean, paths: FactPaths): readonly string[] {
	const globalWord = pair.global.origin === "global" ? "set" : "default";
	const globalLine = `${padTo("Global", PANE_LABEL_WIDTH)}${globalCell(pair).text} · ${globalWord} · ${layerFile(pair, "global", paths)}`;
	let projectLine: string;
	if (!projectAvailable) {
		projectLine = `${padTo("Project", PANE_LABEL_WIDTH)}not trusted`;
	} else if (pair.project.readOnly) {
		projectLine = `${padTo("Project", PANE_LABEL_WIDTH)}— · global only`;
	} else {
		const cell = projectCell(pair, true);
		const word =
			pair.project.origin === "project"
				? "set"
				: pair.project.origin === "inherited"
					? "inherited from Global"
					: "default";
		const value = cell.state === "project" ? cell.text : "—";
		projectLine = `${padTo("Project", PANE_LABEL_WIDTH)}${value} · ${word} · ${layerFile(pair, "project", paths)}`;
	}
	return [globalLine, projectLine];
}
