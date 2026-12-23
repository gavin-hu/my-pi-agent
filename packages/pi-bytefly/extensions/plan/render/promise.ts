/**
 * The promise block: the plan's own claims, drawn above its words (pure).
 *
 * One labelled group per field, every fact wrapped and hanging under its own column. The rows come from
 * `bandRows()`, which the browser page draws too, so the two surfaces cannot word a plan differently —
 * this module chooses only the columns and the marks, and holds no screen state.
 *
 * Value-only: the caller brings the theme, the rows and the width.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { clipLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { BandLine } from "../doc/contract.ts";

/** Columns the promise block hangs its groups, marks, and text in. */
const PROMISE_LABEL_COLUMN = "  "; /** Where a promise row's text starts, and where its continuations hang. */
const PROMISE_TEXT_COLUMN = "    ";
/** Where a command sits: under the claim it would prove. */
const PROMISE_RUN_COLUMN = "       ";
/** Where an alternative's `over:` and `because:` sit. */
const PROMISE_SUB_COLUMN = "      ";

/**
 * The gaps, above the body: one labelled group per field, every fact wrapped and hanging under its
 * own column. It replaces a block that clipped every field to one line, which cut the outcome
 * mid-sentence.
 */
export function promiseLines(theme: Theme, rows: readonly BandLine[], width: number): string[] {
	const out: string[] = [];
	// Wrap the styled text and hang the continuation under the row's own column, so a wrapped
	// claim reads as one fact rather than as a second row of the block.
	const add = (prefix: string, styled: string): void => {
		const room = Math.max(1, width - visibleWidth(prefix));
		for (const [at, line] of wrapTextWithAnsi(styled, room).entries()) {
			out.push(at === 0 ? `${prefix}${line}` : `${" ".repeat(visibleWidth(prefix))}${line}`);
		}
	};
	const groups: ReadonlyArray<{ label: string; kinds: readonly BandLine["kind"][] }> = [
		{ label: "PROMISE", kinds: ["outcome", "readings"] },
		{ label: "CHECKS", kinds: ["check"] },
		{ label: "SURFACES", kinds: ["surface"] },
		{ label: "NOT DOING", kinds: ["exclusion"] },
		{ label: "CONSIDERED", kinds: ["alternative"] },
		// A well-formed plan leaves no gap; it can still leave a section the review expects.
		{ label: "GAPS", kinds: ["gap"] },
	];
	const all = rows;
	let printed = false;
	let numbered = 0;
	for (const group of groups) {
		const held = all.filter((line) => group.kinds.includes(line.kind));
		if (held.length === 0) continue;
		// A blank row between groups, so one can be skipped without counting marks.
		if (printed) out.push("");
		printed = true;
		out.push(truncateToWidth(`${PROMISE_LABEL_COLUMN}${paint(theme, "faint", group.label)}`, width));
		for (const line of held) {
			if (line.kind === "outcome" || line.kind === "readings" || line.kind === "surface") {
				add(PROMISE_TEXT_COLUMN, paint(theme, "label", sanitizeLine(line.text)));
			} else if (line.kind === "exclusion" || line.kind === "gap") {
				// A gap draws where an exclusion does, with `?`: a section expected and not found.
				add(
					`${PROMISE_LABEL_COLUMN}${paint(theme, "meta", line.kind === "gap" ? GLYPHS.unknown : GLYPHS.cross)} `,
					paint(theme, "label", sanitizeLine(line.text)),
				);
			} else if (line.kind === "alternative") {
				add(PROMISE_TEXT_COLUMN, paint(theme, "label", sanitizeLine(line.text)));
				for (const sub of all) {
					if (sub.index !== line.index || (sub.kind !== "over" && sub.kind !== "because")) continue;
					add(
						`${PROMISE_SUB_COLUMN}${paint(theme, "meta", `${sub.kind}:`)} `,
						paint(theme, "faint", sanitizeLine(sub.text)),
					);
				}
			} else {
				numbered += 1;
				// A check with no command is the person's to judge at the close, so it is marked `?`
				// rather than `✓`: the command is what the plan promises to show.
				const proven = all.some((entry) => entry.kind === "run" && entry.index === line.index);
				const mark = proven ? GLYPHS.check : GLYPHS.unknown;
				add(
					`${PROMISE_LABEL_COLUMN}${paint(theme, proven ? "ok" : "warn", mark)} ${paint(theme, "meta", `${numbered}.`)} `,
					paint(theme, "label", sanitizeLine(line.text)),
				);
				const command = all.find((entry) => entry.kind === "run" && entry.index === line.index);
				if (command !== undefined) {
					const room = Math.max(1, width - visibleWidth(`${PROMISE_RUN_COLUMN}$ `));
					out.push(
						`${PROMISE_RUN_COLUMN}${paint(theme, "faint", "$")} ${paint(theme, "meta", clipLine(sanitizeLine(command.text), room, "middle"))}`,
					);
				}
			}
		}
	}
	return out.length === 0 ? [] : [...out, ""];
}
