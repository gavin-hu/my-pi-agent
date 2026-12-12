/**
 * The comparison control: the one comparison this page draws, and the list of the others.
 *
 * The six presets used to be six tabs beside the view switch, so the control row read as one strip of
 * eight items with two "currents" — and the comparison a reader was on could only be named by a word
 * (`uncommitted`) that nobody parses as a sentence. A comparison is a route, not a tab: the row states
 * the one being drawn in words, and a reader who wants another opens the list.
 *
 * A panel of links rather than a menu of buttons: every preset is an address this page serves, so a
 * mid-click still lands on the page, and nothing here needs a script.
 *
 * A pair a reader typed — `from`/`to` on the address, which only the tool and the command spell — has
 * no entry of its own: the row names it by its own sides (`main...HEAD`), and minting a form to type
 * another pair is a control this page does not have rather than a link to nowhere.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { raw, type Html } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { presetTitle, REVIEW_PRESETS, scopeLabel, type ReviewPreset, type ReviewScope } from "../../diff/scope.ts";
import { presetHref } from "../../transport/review/links.ts";

/**
 * What a comparison is called in the row: a preset's name as a person reads it, or the pair itself.
 *
 * The preset's own word (`change`, `worktree`) still rides beside it, so the row and `/review <word>`
 * are one vocabulary without making the word the thing a reader has to parse.
 */
const NAMES: Record<ReviewPreset, string> = {
	change: "whole change",
	branch: "commits only",
	last: "last commit",
	uncommitted: "not committed",
	staged: "staged only",
	worktree: "not staged",
};

/** The words the row prints for a comparison. */
export function compareName(scope: ReviewScope, preset?: ReviewPreset): string {
	return preset === undefined ? scopeLabel(scope) : NAMES[preset];
}

/** The comparison a page is drawing: the sides, and the preset when one names them. */
export interface CompareControl {
	scope: ReviewScope;
	preset?: ReviewPreset;
}

/** The row's one control: the comparison now, and a list of the comparisons this page serves. */
export function compareControl(current: CompareControl): Html {
	const items = REVIEW_PRESETS.map((preset) => {
		const on = preset === current.preset;
		return `<a class="bf-btn rv-compare__item" href="${escapeHtml(presetHref(preset))}" title="${escapeHtml(presetTitle(preset))}"${
			on ? ' aria-current="page"' : ""
		}>${escapeHtml(NAMES[preset])}<span class="rv-compare__word">${escapeHtml(preset)}</span></a>`;
	}).join("\n");
	return raw(`<details class="rv-compare" id="rv-compare">
<summary class="bf-btn rv-compare__trigger" id="rv-compare-trigger" title="What the diff compares"><span class="rv-compare__label">compare</span> <span class="rv-compare__name">${escapeHtml(compareName(current.scope, current.preset))}</span> <span class="rv-compare__caret" aria-hidden="true">▾</span></summary>
<div class="rv-compare__list">${items}</div>
</details>`);
}
