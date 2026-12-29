/**
 * A plan's markdown, read once (pure).
 *
 * One pass over the source line by line, and everything the extension knows about the shape of
 * a plan comes out of it: the fences, the headings, the sections between them, the list items
 * with their continuations and checkboxes, and the trailing attributes a promise line carries.
 * The projections that give those pieces meaning — the promise, the steps, the checks, the gaps,
 * the digests — ask this module and nothing else, so two surfaces cannot read one plan two ways.
 *
 * The rules it holds are the ones the five modules it replaces held, each written once here
 * instead of once per reader:
 *
 * - **A fence closes only on a run at least as long as its opener**, in the same character. The
 *   three toggles this replaces closed on any same-character fence, so a four-backtick fence
 *   wrapping a three-backtick example split a section at one place and a block at another.
 * - **A heading** is up to three leading spaces, one to six hashes, a space, and an optional
 *   closing run. Inside a fence nothing is a heading.
 * - **A section** is the heading line plus everything after it. Two callers ask where one ends
 *   and they mean different things, so the difference is one parameter rather than two scans:
 *   `throughDeeper` runs on to the next heading of the same or a higher level (the step list,
 *   which reads through `###` groups), and its absence stops at the next heading of any level
 *   (prose and the verification list, which must not swallow a `###` example).
 * - **A list item** is a numbered or bulleted marker at the start of a line with non-blank text
 *   after it; a deeper, marker-less, non-heading line continues it, folded with one space, so a
 *   wrapped step reads whole. The shallowest level of a text is its top level, and a deeper item
 *   is a note rather than an item.
 * - **A checkbox** (`[ ]`, `[x]`) sets an item's status, and is stripped from the text a surface
 *   shows. A `[DONE:n]` a build of another age wrote into the words is not a status here: it is the
 *   line's text, and a writer who wants it gone deletes it.
 * - **An attribute** is a trailing `— key: value` or `— key` on one dash class, so `— run:`,
 *   `— judged` and `— because` are one grammar rather than three regexes.
 *
 * Value-only: no host, no store, no theme.
 */

import { FENCE, HEADING } from "@gavin-hu/pi-bytefly/lib/base/markdown/scan.ts";
import { sectionHeadings, type SectionId } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { plainInline } from "./words.ts";

/** The block scan's shared heading and fence patterns, re-exported for the plan doc readers. */
export { FENCE, HEADING };

/** The dash a person types before an attribute: em, en, or the keyboard's hyphen. */
const DASH = "[—–-]";

/** The colon a person types after an attribute's key: ASCII or the fullwidth one a CJK keyboard makes. */
const COLON = "[:：]";

/** A dash separating an attribute from its words: ASCII needs spaces; em/en dashes may sit against CJK text. */
const DASH_GAP = `(?:\\s+-\\s+|\\s*(?<!—)(?:—{1,2}|–)(?!—)\\s*)`;

/** A word character in the keyword's own alphabet, used to bound `over` in mixed CJK prose. */
const WORD = "[A-Za-z0-9_]";

/** A top-level numbered or bulleted list item, capturing its parts. */
const LIST_ITEM = /^([ \t]*)((?:\d+[.)]|[-*+])\s+)(.*\S)\s*$/;

/** A plan checkbox at the start of an item's text. */
const CHECKBOX = /^\[([ xX])\]\s*(.*)$/;

/** The attribute's own reader below: a trailing `— key` or `— key: value` on one line. */

/**
 * An attribute's name: lowercase words, hyphenated. One charset for the two readers below, so a
 * key a plan declares and a key an item carries cannot be spelled differently.
 */
const ATTRIBUTE_KEY = "[a-z][a-z-]*";

/**
 * A trailing attribute: `— key: value`, `— key value`, or `— key` alone, in any dash a person
 * types. One expression rather than three, so `— run:`, `— because` and `— judged` cannot drift
 * on the spacing a person types between them.
 */
const ATTRIBUTE = new RegExp(`^(.*\\S)${DASH_GAP}(${ATTRIBUTE_KEY})(?:${COLON}\\s*(.+)|\\s+(.+)|([（(].*))?\\s*$`, "i");

/**
 * An attribute that opens its line, with no words before it: `— keeps: …`.
 *
 * A plan's kind line is the whole line, where an item's attribute follows its words — so the
 * dash comes first, and the reader below asks this shape before it asks the trailing one.
 */
const LEADING_ATTRIBUTE = new RegExp(
	`^${DASH}\\s+(${ATTRIBUTE_KEY})(?:${COLON}\\s*(.*)|\\s+(.+)|([（(].*))?\\s*$`,
	"i",
);

/** A `chose over other — because reason` line, and its `chose — because reason` sibling. */
const BECAUSE_TAIL = `(?:because(?:\\s*${COLON}\\s*|\\s+)|(?:因为|由于)(?:${COLON}\\s*|\\s*))(.*)`;
const OVER_WORD = `(?:(?<!${WORD})over(?!${WORD})|而不是|而非|优于|胜过)`;
const OVER_BECAUSE = new RegExp(`^(.*?)${OVER_WORD}\\s*(.*?)${DASH_GAP}${BECAUSE_TAIL}$`, "i");
const BECAUSE = new RegExp(`^(.*?)${DASH_GAP}${BECAUSE_TAIL}$`, "i");

/** One heading, as the outline reads it. */
export interface DocHeading {
	/** Plain heading text, with inline markup removed. */
	title: string;
	/** 0-based source line of the heading. */
	line: number;
	/** How many hashes the heading carries. */
	level: number;
}

/** A section as navigation and comparison name it: where it starts, what it is called, what it holds. */
export interface PlanSection extends DocHeading {
	text: string;
}

/** One heading and the lines it governs. */
export interface DocSection extends PlanSection {
	/** The section's markdown, including its heading line. */
	text: string;
	/** The same lines without the heading line. */
	body: string;
}

/** One list item, as the plan words it and as the surfaces show it. */
export interface DocItem {
	/** 0-based source line of the item's first line. */
	line: number;
	/**
	 * 0-based source line of the item's last line, its continuation folded in.
	 *
	 * A grammar that walks lines has to know which ones an item owns: `## Verification`'s scanner reports
	 * every other line as a fault, and a wrapped claim is one fact rather than the prose it wrapped.
	 */
	end: number;
	/** Indent width as written: a tab counts as the one character it is. */
	indent: number;
	/** The list marker with its trailing whitespace, e.g. `1. ` or `- `. */
	lead: string;
	/** The item's own first line after the marker, which is what an edit rewrites. */
	raw: string;
	/** The item's text with continuation, checkbox and markers removed. */
	text: string;
	/** Whether the item's checkbox says it is done. */
	status: "pending" | "completed";
}

/** Everything one scan of a plan's markdown yields. */
export interface DocScan {
	/** The source lines, as the file splits them. */
	lines: string[];
	/** Every heading outside a fence, in document order. */
	headings: DocHeading[];
	/** The sections between them: the same split `## Any heading` gives, with the preamble first. */
	sections: DocSection[];
	/** Every list item outside a fence, nested ones included, in document order. */
	items: DocItem[];
}

/**
 * A heading or step label as the review surfaces compare it: inline emphasis and code removed,
 * whitespace collapsed. A renderer labels an outline entry the same way this labels a section,
 * which is what lets the browser mark a changed section.
 */
export function normalizeHeadingText(text: string): string {
	return plainInline(text);
}

/**
 * Whether `line` closes the fence `open`, and the fence state after it.
 *
 * The one rule the old toggles disagreed about: a close is a run of the same character at
 * least as long as the opener, and anything shorter is content inside the block.
 */
function fenceAfter(line: string, open: string | undefined): { close: boolean } | undefined {
	const match = line.match(FENCE);
	if (match === null) return undefined;
	const run = match[1];
	if (open === undefined) return { close: false };
	if (run[0] !== open[0] || run.length < open.length) return { close: false };
	return { close: true };
}

/** Leading whitespace width of a line, for continuation indent checks. */
function leadingSpaces(line: string): number {
	return line.length - line.trimStart().length;
}

/** A label with its inline markers and any done marker removed. */
function cleanLabel(text: string): string {
	return normalizeHeadingText(text);
}

/** Strip a leading checkbox (and any done marker) and report completion. */
function statusOf(raw: string): { text: string; status: DocItem["status"] } {
	let text = raw.trim();
	let done = false;
	const checkbox = text.match(CHECKBOX);
	if (checkbox !== null) {
		done = checkbox[1].toLowerCase() === "x";
		text = checkbox[2];
	}
	return { text: cleanLabel(text), status: done ? "completed" : "pending" };
}

/** The sections between a plan's headings, preamble first, derived from one heading list. */
function sectionsBetween(lines: readonly string[], headings: readonly DocHeading[]): DocSection[] {
	const sections: DocSection[] = [];
	const first = headings[0];
	// The content before the first heading is a section titled `""`, and an empty one is not a
	// section at all — a plan with a title and nothing before it has no preamble to show.
	const preamble = first === undefined ? lines.length : first.line;
	if (preamble > 0 && lines.slice(0, preamble).join("\n").trim() !== "") {
		const text = lines.slice(0, preamble).join("\n");
		sections.push({ title: "", line: 0, level: 0, text, body: text });
	}
	headings.forEach((heading, at) => {
		const end = headings[at + 1]?.line ?? lines.length;
		const chunk = lines.slice(heading.line, end);
		sections.push({ ...heading, text: chunk.join("\n"), body: chunk.slice(1).join("\n") });
	});
	return sections;
}

/**
 * Read a plan's markdown once.
 *
 * The items are collected in the same pass as the headings, because a continuation line is
 * decided by the same facts the sections are: the fence state and whether the line is a heading.
 */
export function scanDoc(markdown: string): DocScan {
	const lines = markdown.split("\n");
	const headings: DocHeading[] = [];
	const items: DocItem[] = [];
	let fence: string | undefined;
	/** The item still collecting continuation lines, and what it has so far. */
	let open: { item: DocItem; continuation: string[] } | undefined;

	const finish = (): void => {
		if (open === undefined) return;
		if (open.continuation.length > 0) {
			const folded = statusOf(`${open.item.raw} ${open.continuation.join(" ")}`);
			open.item.text = folded.text;
			open.item.status = folded.status;
		}
		open = undefined;
	};

	lines.forEach((line, index) => {
		const fenceStep = fenceAfter(line, fence);
		if (fenceStep !== undefined) {
			finish();
			if (fence === undefined) fence = line.match(FENCE)?.[1];
			else if (fenceStep.close) fence = undefined;
			return;
		}
		if (fence !== undefined) return;

		const heading = line.match(HEADING);
		if (heading !== null) {
			finish();
			headings.push({ title: normalizeHeadingText(heading[2]), line: index, level: heading[1].length });
			return;
		}

		if (line.trim() === "") {
			finish();
			return;
		}

		const item = line.match(LIST_ITEM);
		if (item !== null) {
			finish();
			const parsed = statusOf(item[3]);
			// An item whose text is only a checkbox and a done marker is not an item: it asks
			// nobody to do anything, and every caller indexes the list they are given.
			if (parsed.text === "") return;
			const entry: DocItem = {
				line: index,
				end: index,
				indent: item[1].length,
				lead: item[2],
				raw: item[3],
				text: parsed.text,
				status: parsed.status,
			};
			items.push(entry);
			open = { item: entry, continuation: [] };
			return;
		}

		// A deeper, marker-less line continues the item's paragraph; a heading, a shallow line,
		// or a blank line ends it. `raw` stays the first line so an edit rewrites only that line.
		if (open !== undefined && leadingSpaces(line) > open.item.indent) {
			const text = line.trim();
			if (text !== "") {
				open.continuation.push(text);
				open.item.end = index;
			}
			return;
		}

		finish();
	});

	finish();
	return { lines, headings, sections: sectionsBetween(lines, headings), items };
}

/** The item's first line with its checkbox rewritten to `status`, preserving the rest verbatim. */
export function withItemStatus(item: DocItem, status: DocItem["status"]): string {
	const marker = status === "completed" ? "[x]" : "[ ]";
	const match = CHECKBOX.exec(item.raw);
	const text = match === null ? item.raw : (match[2] ?? "");
	return `${" ".repeat(item.indent)}${item.lead}${marker} ${text}`;
}

/** One key per section that tells two identically titled headings apart, in document order. */
export function sectionKeys(sections: readonly { title: string }[]): string[] {
	const seen = new Map<string, number>();
	return sections.map((section) => {
		const occurrence = seen.get(section.title) ?? 0;
		seen.set(section.title, occurrence + 1);
		return `${occurrence}\u0000${section.title}`;
	});
}

/** The first section whose title reads as `title`, matched the way every reader matches one. */
export function findSection(sections: readonly DocSection[], title: string): DocSection | undefined {
	const wanted = normalizeHeadingText(title).toLowerCase();
	return sections.find((section) => section.title.toLowerCase() === wanted);
}

/**
 * One named section's body, or undefined when the plan holds none.
 *
 * `throughDeeper` decides the end: the step list reads through `###` groups, and prose and the
 * verification list stop at the next heading of any level. Both answers are today's, and both
 * come from one scan.
 */
/**
 * A section's body, held under the title this build writes or under a spelling a stored plan kept.
 *
 * The one read every shape rule makes: a plan another tool wrote is still a plan this build checks,
 * and a lookup by the current title alone would find nothing there and report nothing — a plan that
 * silently stops being checked is worse than one that is refused.
 */
export function sectionBodyOf(
	markdown: string,
	id: SectionId,
	options: { throughDeeper?: boolean } = {},
): string | undefined {
	for (const heading of sectionHeadings(id)) {
		const body = sectionText(markdown, heading, options);
		if (body !== undefined) return body;
	}
	return undefined;
}

export function sectionText(
	markdown: string,
	title: string,
	options: { throughDeeper?: boolean } = {},
): string | undefined {
	const scan = scanDoc(markdown);
	const heading = findSection(scan.sections, title);
	if (heading === undefined) return undefined;
	if (options.throughDeeper !== true) return heading.body;
	const end = scan.headings.find((candidate) => candidate.line > heading.line && candidate.level <= heading.level);
	const lines = scan.lines.slice(heading.line + 1, end?.line ?? scan.lines.length);
	return lines.join("\n");
}

/** The source range one named section covers, for a caller that indexes lines. */
export function sectionRange(
	markdown: string,
	title: string,
	options: { throughDeeper?: boolean } = {},
): { start: number; end: number } | undefined {
	const scan = scanDoc(markdown);
	const heading = findSection(scan.sections, title);
	if (heading === undefined) return undefined;
	if (options.throughDeeper !== true) {
		const next = scan.headings.find((candidate) => candidate.line > heading.line);
		return { start: heading.line, end: next?.line ?? scan.lines.length };
	}
	const end = scan.headings.find((candidate) => candidate.line > heading.line && candidate.level <= heading.level);
	return { start: heading.line, end: end?.line ?? scan.lines.length };
}

/** The shallowest list of a set of items: the text's top level, its deeper items being notes. */
export function topLevel(items: readonly DocItem[]): DocItem[] {
	let base = Number.POSITIVE_INFINITY;
	for (const item of items) base = Math.min(base, item.indent);
	return items.filter((item) => item.indent === base);
}

/** One text's top-level list items, in order: the grammar, for a caller reading a list of its own. */
export function itemsOf(text: string): DocItem[] {
	return topLevel(scanDoc(text).items);
}

/** A trailing attribute an item's text carries. */
export interface ItemAttribute {
	/** The words before the attribute. */
	text: string;
	/** The attribute's name, lowercased: `run`, `judged`, `because`. */
	key: string;
	/** Its value: the command of a `run`, or the reason of a `because`. */
	value?: string;
}

/**
 * The trailing attribute an item's text carries, or undefined when it carries none.
 *
 * One grammar for `— run: <command>`, `— judged` and `— because <reason>`: the dash class is
 * shared, the key is lowercased, and a value is required for the keys that take one.
 */
export function attributeOf(text: string): ItemAttribute | undefined {
	const match = ATTRIBUTE.exec(text);
	if (match === null) return undefined;
	const value = (match[3] ?? match[4] ?? match[5])?.trim();
	return {
		text: match[1].trim(),
		key: match[2].toLowerCase(),
		...(value === undefined || value === "" ? {} : { value }),
	};
}

/**
 * The attribute a whole line carries, whether it opens the line or follows its words.
 *
 * A plan's kind line is `— keeps: …` on a line of its own, which {@link attributeOf} cannot read:
 * that one wants words before the dash, because it is reading a list item. Two shapes, one
 * grammar — the same dash class and the same key charset — and the leading one is asked first.
 * A key with a colon and nothing after it answers with no value, which is how a caller tells a
 * declaration whose body is missing from a line that carries no attribute at all.
 */
export function lineAttributeOf(line: string): ItemAttribute | undefined {
	const trimmed = line.trim();
	const leading = LEADING_ATTRIBUTE.exec(trimmed);
	if (leading !== null) {
		const value = (leading[2] ?? leading[3] ?? leading[4] ?? "").trim();
		return { text: "", key: (leading[1] ?? "").toLowerCase(), ...(value === "" ? {} : { value }) };
	}
	return attributeOf(trimmed);
}

/** How one `## Considered` line splits into the three parts the review draws. */
export interface Considered {
	/** The approach the plan took. */
	chose: string;
	/** The one it was chosen over, when the line says. */
	over?: string;
	/** Why, when the line says. */
	because?: string;
}

/**
 * One `## Considered` line, split on the one grammar the review draws.
 *
 * A line that names no `because` is returned with the words it has, not with an empty reason:
 * the review can then say the plan never said why, rather than drawing a blank as if it had.
 */
export function consideredOf(line: string): Considered {
	const withOver = OVER_BECAUSE.exec(line);
	if (withOver !== null) return { chose: withOver[1].trim(), over: withOver[2].trim(), because: withOver[3].trim() };
	const alone = BECAUSE.exec(line);
	if (alone !== null) return { chose: alone[1].trim(), because: alone[2].trim() };
	return { chose: line.trim() };
}

/** Whether a body holds a section whose heading reads as `title`, case and emphasis ignored. */
export function hasSection(body: string, title: string): boolean {
	const wanted = normalizeHeadingText(title).toLowerCase();
	return scanDoc(body).sections.some((section) => section.title.toLowerCase() === wanted);
}
