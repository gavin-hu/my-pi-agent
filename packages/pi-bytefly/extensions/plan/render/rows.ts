/**
 * How a plan section is drawn: a row's cells in columns, and every other block as its markdown.
 *
 * The table that decides *which* sections carry rows is `primitives.ts`' (`SECTION_PRIMITIVES`, a
 * projection of `SECTION_RULES`); this module is the terminal's half of the drawing, and the page's
 * half is the payload it is handed. Both come from one line, so the screen is a projection of the
 * file rather than a second syntax over it.
 *
 * Two rules, and the reason `sectionLines` renders block by block:
 *
 * - **One row per source block.** A block of two lines is never drawn as one row: a review comment
 *   is anchored to a block's source range (`blocks.ts`), so a merged row would move a comment onto
 *   text the writer did not write it under.
 * - **A line is never truncated.** A claim that does not fit its column wraps inside it, and a
 *   proof that does not fit its share wraps under itself, so the drawing hides no words.
 */

import { Markdown, truncateToWidth, visibleWidth, wrapTextWithAnsi, type MarkdownTheme } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { paintCell } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import type { TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { codeBody, fenceInfo, planBlocks, type PlanBlock } from "../blocks.ts";
import { primitiveFor, ROW_GAP, rowColumns, rowOf, type PrimitiveRule, type Row } from "./primitives.ts";

/** Columns a stacked row's second cell hangs under its first, and how far a path hangs under its mark. */
const ROW_INDENT = 2;

/** The two sections this module draws rows for, asked once so a reader sees the whole list here. */
const ROW_KINDS: ReadonlySet<PrimitiveRule["kind"]> = new Set(["claim-rows", "by-mark"]);

/** Whether this section's lines are drawn as a matrix: the rule that says so, or nothing. */
export function rowRuleFor(title: string): PrimitiveRule | undefined {
	const rule = primitiveFor(title);
	return rule !== undefined && ROW_KINDS.has(rule.kind) ? rule : undefined;
}

/** A wireframe fence opener anywhere in the text: the one kind drawn without folding its rows. */
const WIREFRAME_FENCE = /^ {0,3}(?:`{3,}|~{3,})\s*wireframe(?:\s|$)/m;

/** One block's markdown through the host renderer, width-safe and without the padding it adds. */
function hostMarkdown(text: string, width: number, padding: number, theme: MarkdownTheme): string[] {
	return new Markdown(text, padding, 0, theme).render(width).map((line) => truncateToWidth(line.trimEnd(), width));
}

/**
 * One block's, or one section's, markdown: width-safe, and without the padding Markdown adds for
 * backgrounds this screen does not draw.
 *
 * A `wireframe` fence is drawn line by line as written rather than through the host renderer, because
 * folding a box at a space breaks its columns: a row wider than the terminal is truncated, with one
 * hint under the drawing that the browser page shows it whole. Every other line keeps the renderer's
 * own wrapping.
 */
export function markdownLines(text: string, width: number, padding: number, theme: MarkdownTheme): string[] {
	if (!WIREFRAME_FENCE.test(text)) return hostMarkdown(text, width, padding, theme);
	const out: string[] = [];
	const lead = " ".repeat(Math.min(padding, Math.max(0, width - 1)));
	const room = Math.max(1, width - lead.length);
	let clipped = false;
	let previous: PlanBlock["kind"] | undefined;
	for (const block of planBlocks(text)) {
		if (block.kind === "blank") {
			if (out.length > 0 && out[out.length - 1] !== "") out.push("");
			previous = "blank";
			continue;
		}
		const separated = previous !== undefined && previous !== "blank" && !(previous === "list" && block.kind === "list");
		if (separated && out[out.length - 1] !== "") out.push("");
		const info = block.kind === "code" ? (fenceInfo(block.lines[0] ?? "").split(/\s+/)[0] ?? "").toLowerCase() : "";
		if (block.kind === "code" && info === "wireframe") {
			for (const line of codeBody(block)) {
				if (visibleWidth(line) > room) clipped = true;
				out.push(`${lead}${truncateToWidth(line, room)}`);
			}
		} else {
			out.push(...hostMarkdown(block.lines.join("\n"), width, padding, theme));
		}
		previous = block.kind;
	}
	if (clipped) out.push(truncateToWidth(`${lead}… wider than the terminal — open the browser page`, width));
	return out;
}

/** The role a cell is painted in, by what it says rather than by the section it sits in. */
function cellRole(row: Row, side: 0 | 1): TuiRole {
	// A file row's first cell is the mark the file carries: the same `+ ~ −` the close reads.
	if (row.from === "file" && side === 0) {
		const mark = row.cells[0];
		return mark === "+" ? "ok" : mark === "−" ? "warn" : "accent";
	}
	return side === 0 ? "label" : "meta";
}

/**
 * A row drawn: its two cells in columns, or — when the width cannot hold the claim at a readable
 * width — collapsed the way the section's primitive says, a stack by default.
 *
 * `rowOf` drops only the marker and the `— run:` label the columns stand in for, so a reader still
 * reads every word the file spells, in the order the file spells it.
 */
export function rowLines(theme: Theme, row: Row, rule: PrimitiveRule, width: number, padding: number): string[] {
	const lead = " ".repeat(Math.min(padding, Math.max(0, width - 1)));
	const body = Math.max(1, width - lead.length);
	const cells: readonly [string, string] = [
		paintCell(theme, row.cells[0], cellRole(row, 0)),
		paintCell(theme, row.cells[1], cellRole(row, 1)),
	];
	// A mark watches a path rather than heading a column: `+ path` is one fact, and a reader scans
	// the marks down the left edge. Two columns would strand a `+` a line's width away from the file
	// it adds, which is why this row is drawn inline at every width.
	if (row.from === "file") {
		const mark = `${cells[0]}${" ".repeat(ROW_INDENT)}`;
		const hang = " ".repeat(visibleWidth(mark));
		// A wrapped path hangs under itself rather than under the mark, so a reader sees one row per
		// file however narrow the terminal is.
		return wrapTextWithAnsi(cells[1], Math.max(1, body - hang.length)).map((line, index) =>
			truncateToWidth(`${lead}${index === 0 ? mark : hang}${line}`, width),
		);
	}
	const columns = rowColumns(visibleWidth(row.cells[0]), visibleWidth(row.cells[1]), body);
	if (columns !== undefined) {
		const first = wrapTextWithAnsi(cells[0], columns.left);
		const second = wrapTextWithAnsi(cells[1], columns.right);
		const out: string[] = [];
		for (let index = 0; index < Math.max(first.length, second.length); index += 1) {
			const left = first[index] ?? "";
			const proof = second[index] ?? "";
			if (proof === "") {
				out.push(truncateToWidth(`${lead}${left}`, width));
				continue;
			}
			const gap = " ".repeat(ROW_GAP + Math.max(0, columns.left - visibleWidth(left)));
			out.push(truncateToWidth(`${lead}${left}${gap}${proof}`, width));
		}
		return out;
	}
	// Too narrow for columns: an `inline` primitive keeps the two cells on one line, a `stack` puts
	// the proof under its claim, where it hangs at the indent rather than reading as a second claim.
	if (rule.narrow === "inline") {
		return wrapTextWithAnsi(`${cells[0]} ${cells[1]}`, body).map((line) => truncateToWidth(`${lead}${line}`, width));
	}
	const hang = " ".repeat(Math.min(ROW_INDENT, Math.max(0, body - 1)));
	return [
		...wrapTextWithAnsi(cells[0], body).map((line) => truncateToWidth(`${lead}${line}`, width)),
		...wrapTextWithAnsi(cells[1], Math.max(1, body - hang.length)).map((line) =>
			truncateToWidth(`${lead}${hang}${line}`, width),
		),
	];
}

/**
 * A row section, drawn block by block.
 *
 * Only a block of one line can be a row (a block of two lines drawn as one row would move a review
 * comment off the line it was written on), and only a line the grammars already recognise is one
 * (`rowOf`). Everything else — the heading, prose, a fence, a note — is the markdown it was. The
 * blank line between two blocks is Markdown's own spacing, reproduced here because each block is
 * now rendered alone: one between blocks, except between two items of a run, which is how a tight
 * list stays tight and a spaced one stays spaced.
 */
export function sectionLines(
	ui: Theme,
	markdownTheme: MarkdownTheme,
	text: string,
	width: number,
	padding: number,
	rule: PrimitiveRule,
): string[] {
	const out: string[] = [];
	let previous: PlanBlock["kind"] | undefined;
	for (const block of planBlocks(text)) {
		if (block.kind === "blank") {
			if (out.length > 0 && out[out.length - 1] !== "") out.push("");
			previous = "blank";
			continue;
		}
		const separated = previous !== undefined && previous !== "blank" && !(previous === "list" && block.kind === "list");
		if (separated && out[out.length - 1] !== "") out.push("");
		const row = block.lines.length === 1 ? rowOf(block.lines[0] ?? "") : undefined;
		out.push(
			...(row === undefined
				? markdownLines(block.lines.join("\n"), width, padding, markdownTheme)
				: rowLines(ui, row, rule, width, padding)),
		);
		previous = block.kind;
	}
	return out;
}
