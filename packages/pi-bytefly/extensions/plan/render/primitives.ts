/**
 * What a plan section is *drawn* as, and the cells a line already spells.
 *
 * The plan file is one fact per line and every reader is `itemsOf`; a table an author types is
 * refused (`doc/contract.ts`), so a visual is a projection of the lines and never a second syntax.
 * Two surfaces draw the same plan — the terminal's review and the browser page — and they cannot
 * share code the way two modules do: the page is a `String.raw` bundle body, not an importer. So the
 * decision lives here, once, and travels to the page as *data*: `web-payload.ts` annotates each block
 * with its section's primitive and each row with its cells, and the page draws the fields it is given.
 *
 * Two rules the rest of the design leans on:
 *
 * - **One row per source block.** `rowOf` takes a single line and returns that line's cells, never a
 *   group, because the page anchors a review comment to the block's source range (`blocks.ts`,
 *   `feedback.ts`). Two bullets drawn as one row would move a comment onto the wrong text.
 * - **The grammars are the file's own.** The cells come from `attributeOf` and `isFileLine`, the two
 *   readers the rest of the extension uses, so a claim's `— run:` and a file's `- ~ path` cannot be
 *   spelled one way here and another way in the close.
 *
 * Value-only and dependency-light: the section table and two readers, nothing else.
 */

import { isFileLine } from "../doc/files.ts";
import { attributeOf, lineAttributeOf } from "../doc/scan.ts";

/** How a section is drawn. One per required section, and no section without one. */
export type Primitive =
	/** The claim, at heading weight. */
	| "standfirst"
	/** Prose, then the `chose over … — because` lines as a quiet list. */
	| "decision-list"
	/** The boundary, as a list that reads as closed. */
	| "register"
	/** The one section that may hold a sketch, unchanged. */
	| "diagram"
	/** The falsifier above the risks it bounds. */
	| "falsifier"
	/** A claim per row, with its proof beside it. */
	| "claim-rows"
	/** Steps as progress, read-only: the todo list is the authority. */
	| "rail"
	/** One marked line per file, grouped by mark. */
	| "by-mark";

/** How a primitive collapses when the width cannot hold its columns. */
export type Narrow = "stack" | "inline";

/** One section's drawing: what it is, and how it folds. */
export interface PrimitiveRule {
	readonly kind: Primitive;
	readonly narrow: Narrow;
}

import { sectionIdOf } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { PLAN_SECTIONS } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import type { SectionId } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";

/**
 * The table, keyed by `PLAN_SECTIONS`' ids.
 *
 * A record rather than a list so a reader asks by the identity a section keeps across a rename, and
 * `primitives.test.ts` asserts the two directions — every section has a row, every row names a
 * section. `primitiveFor` still takes the heading a surface was given, so a caller that walks a
 * document asks with the words it has.
 */
export const SECTION_PRIMITIVES: Readonly<Record<SectionId, PrimitiveRule>> = {
	outcome: { kind: "standfirst", narrow: "inline" },
	context: { kind: "decision-list", narrow: "stack" },
	alternatives: { kind: "decision-list", narrow: "stack" },
	rules: { kind: "register", narrow: "stack" },
	contracts: { kind: "register", narrow: "stack" },
	risks: { kind: "falsifier", narrow: "stack" },
	verification: { kind: "claim-rows", narrow: "stack" },
	steps: { kind: "rail", narrow: "stack" },
	// A mark and its path are one fact on one line — `+ path` is how the close reads it — so this
	// section never splits into columns, whatever the width.
	files: { kind: "by-mark", narrow: "inline" },
};

/** One section's rule by identity, or nothing for an id the table does not hold. */
export function primitiveForId(id: SectionId): PrimitiveRule | undefined {
	return SECTION_PRIMITIVES[id];
}

/** One section's rule, asked with the heading a plan uses, or nothing for a heading it does not hold. */
export function primitiveFor(title: string): PrimitiveRule | undefined {
	const id = sectionIdOf(title);
	return id === undefined ? undefined : SECTION_PRIMITIVES[id];
}

/** The sections that carry rows, in the document's own order. */
export const ROW_SECTIONS: readonly string[] = PLAN_SECTIONS.map((rule) => rule.title).filter(
	(title) => primitiveFor(title)?.kind === "claim-rows" || primitiveFor(title)?.kind === "by-mark",
);

/** One group of a `## File changes` section: the mark its rows carry, and the word the group is named. */
export interface FileGroup {
	readonly mark: string;
	readonly label: string;
}

/**
 * The marks a file row can carry, in the order the section reads in.
 *
 * The grammar accepts these and no others (`isFileLine`, `doc/files.ts`), so this is the whole set, and
 * it is one table rather than a list the page keeps beside it: a group whose word disagreed with the
 * mark's own would be two answers to what a row says. A hand-written plan reaches for the ASCII `-`
 * where the composer writes `−`; both mean removed, and `groupOf` answers with the one mark.
 */
export const FILE_GROUPS: readonly FileGroup[] = [
	{ mark: "+", label: "added" },
	{ mark: "~", label: "changed" },
	{ mark: "−", label: "removed" },
];

/** The group a file row's mark belongs to, or nothing for a mark the grammar never wrote. */
export function groupOf(mark: string): FileGroup | undefined {
	const wanted = mark === "-" ? "−" : mark;
	return FILE_GROUPS.find((group) => group.mark === wanted);
}

/** The gap between a row's two columns, in columns, so both surfaces leave the same breath. */
export const ROW_GAP = 3;

/** The narrowest a row's claim may be drawn before the cells stack instead of sitting beside it. */
const ROW_MIN_LEFT = 16;

/** The most of a row's width its proof may claim: a proof is a column, never the line. */
const ROW_RIGHT_SHARE = 0.42;

/** The two column widths a row is drawn in. */
export interface RowColumns {
	/** Columns the first cell is wrapped into. */
	readonly left: number;
	/** Columns the second cell is wrapped into, at the row's right edge. */
	readonly right: number;
}

/**
 * The columns a row's two cells may be drawn side by side in, or nothing when the width cannot.
 *
 * The widths come in measured rather than as text, because only the caller knows what a column is:
 * the terminal counts terminal cells, and a browser column is a style. What the table owns is the
 * *decision*, so the terminal and the page collapse a row at the same width — the left cell keeps a
 * readable floor, the right cell never takes more than its share, and `narrow` decides what happens
 * when both cannot hold: a `stack` primitive puts the proof under the claim, an `inline` one keeps
 * them on one line.
 */
export function rowColumns(left: number, right: number, width: number): RowColumns | undefined {
	const room = width - ROW_GAP;
	if (room < ROW_MIN_LEFT + 1 || right < 1) return undefined;
	// A proof that leaves its claim a readable line keeps its own width; one that would crowd it out
	// gives way to the claim and wraps inside its share.
	const held = Math.min(right, Math.max(1, Math.floor(width * ROW_RIGHT_SHARE)));
	const rightWidth = left + ROW_GAP + right <= width ? right : held;
	const leftWidth = room - rightWidth;
	if (leftWidth < ROW_MIN_LEFT) return undefined;
	return { left: leftWidth, right: rightWidth };
}

/** A line's cells, and which grammar they came from. */
export interface Row {
	/** The two cells, in the order a reader scans them. */
	readonly cells: readonly [string, string];
	/** The grammar the line spelled, so a surface can label a cell without guessing. */
	readonly from: "claim" | "file" | "falsifier";
}

/** A bullet's or a numbered item's marker, which a row does not carry into its first cell. */
const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** A marked file line: the marker's dash, then one of the three changes, then the path. */
const FILE_LINE = /^\s*(?:[-*+]|\d+[.)])\s+([+~−-])\s+(.+?)\s*$/;

/** The arrow a falsifier's fact and its test are split on, `→` or the keyboard's `->`. */
const ARROW = /\s*(?:→|->)\s*/;

/** A line with its marker removed, so a claim's trailing attribute is where `attributeOf` finds it. */
function body(line: string): string {
	return line.replace(MARKER, "");
}

/**
 * The cells a line already spells, or nothing.
 *
 * Three shapes, each one the file's own: a claim with `— run:` or `— judged` (one fact and its proof),
 * a marked file line (which change, to what), and a leading `— falsifier:` (what would show it wrong,
 * and the test that would). Everything else — a fence, a heading, prose, `— none: why` — answers
 * nothing and is drawn as the markdown it is.
 */
export function rowOf(line: string): Row | undefined {
	const text = line.trim();
	if (text === "" || text.startsWith("#") || text.startsWith("|")) return undefined;

	const marked = FILE_LINE.exec(line);
	// `isFileLine` reads an item's text after its marker, which is what `body` returns; the regex above
	// reads the whole line, so the two grammars cannot disagree about what a marked line is.
	if (marked !== null && isFileLine({ raw: body(line) })) {
		const mark = marked[1];
		const path = marked[2];
		if (mark !== undefined && path !== undefined) return { cells: [mark, path], from: "file" };
	}

	const falsifier = lineAttributeOf(line);
	if (falsifier?.key === "falsifier" && falsifier.value !== undefined) {
		const sides = falsifier.value.split(ARROW).filter((side) => side.trim() !== "");
		if (sides.length === 2) return { cells: [sides[0] ?? "", sides[1] ?? ""], from: "falsifier" };
		return { cells: ["falsifier", falsifier.value], from: "falsifier" };
	}

	const claim = body(line);
	const attribute = attributeOf(claim);
	if (attribute?.key !== "run" && attribute?.key !== "judged") return undefined;
	const proof = attribute.key === "run" ? (attribute.value ?? "") : "judged";
	if (proof.trim() === "") return undefined;
	return { cells: [attribute.text, proof], from: "claim" };
}
