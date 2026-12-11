/**
 * `## Done` as one grammar: the opener, the claims, and every other line named as a fault.
 *
 * The section has two readers and three questions — what the plan preserves (the opener's
 * `now → after`), what proves it (the claims), and what else the body says — and one pass answers
 * all three. Before this, three parsers answered at three strictness levels: `firstLineOf` read the
 * opener only on line 1 and only one of them, so a buried opener vanished and five of six lost;
 * `itemsOf` counted top-level bullets, so a keeps line, a fence, a table or an `—`-led sentence was
 * silently no claim; and neither reported what it had not read. The refusals that followed named the
 * suffix rule (`ending — run:/— judged`) the gate did not enforce, so a writer repaired the keeps
 * line three times over.
 *
 * A line is the opener, a claim, or a fault the writer can act on. The opener is the section's first
 * content line; a claim is a top-level checkbox naming its proof; everything else — prose, a fence,
 * a table, a `—`-led sentence, a plain bullet, a nested bullet, a `###` — is named with its number
 * and the shape it owes. A claim may wrap: the continuation folds into the item it belongs to, which
 * is why a fault names a line and a claim names its whole words.
 *
 * Two readers, on purpose. The write path owns the whole grammar; the review reports only the
 * classes it reported before the grammar was written down — a signed plan is a document, not a
 * draft, and `bandRows` runs this on every stored plan.
 *
 * Value-only: the caller brings the body.
 */

import { clipText } from "../../../lib/base/text.ts";
import { attributeOf, FENCE, type DocItem, lineAttributeOf, scanDoc, sectionRange, topLevel } from "./scan.ts";
import { sectionHeadings, sectionTitle } from "./sections.ts";
import type { ShapeReader } from "./shape.ts";

/** The keys a plan's opener may carry, and what each declares. */
export const KIND_KEYS = ["keeps", "reproduces"] as const;

/** The work a plan declares, or undefined for a plan that declares nothing — a feature. */
export type PlanKind = (typeof KIND_KEYS)[number];

/** A claimed reading and the reading it must become: the pair a reviewer compares. */
export interface Readings {
	/** What the command or the case shows now. */
	before: string;
	/** What it must show once the plan has landed. */
	after: string;
}

/**
 * The two readings an opener carries, split on the arrow a person types.
 *
 * `→` is the frame's, and `->` is what a keyboard produces when the habit wins; both are read, and
 * a side that is blank is not a reading. This is the whole of what is checked in an opener's value:
 * whether the reading is honest is the reviewer's question, never a parser's.
 */
export function readingsOf(value: string | undefined): Readings | undefined {
	if (value === undefined) return undefined;
	const at = value.search(/→|->/);
	if (at < 0) return undefined;
	const before = value.slice(0, at).trim();
	const after = value
		.slice(at)
		.replace(/^(→|->)/, "")
		.trim();
	return before === "" || after === "" ? undefined : { before, after };
}

/** The opener a body writes, and the line it sits on. */
export interface DoneOpener {
	/** The word the opener declares: `keeps` or `reproduces`. */
	key: PlanKind;
	/** The pair a reviewer compares. */
	readings: Readings;
	/** 0-based source line of the opener. */
	line: number;
}

/** One claim: the item its words belong to, and the proof it names. */
export interface DoneClaim {
	/** The item, with its checkbox and continuation resolved. */
	item: DocItem;
	/** The claim's words, the proof suffix removed. */
	claim: string;
	/** The command that shows it, when it carries a `— run:`. */
	run?: string;
	/** The reason a person judges it, when it carries a `— judged:` and said why. */
	judged?: string;
	/** 1-based place among the claims, which is the number a close and a tick name. */
	index: number;
}

/**
 * One line the grammar refuses.
 *
 * `line` is the body's 0-based source line; `reader` names the reader the fault belongs to, and an
 * absent reader means both — the two classes a plan written before this grammar could earn.
 */
export interface DoneFault {
	line: number;
	/** The typed words, clipped, so the writer finds the line without counting. */
	text: string;
	/** One sentence naming the shape the line owes. */
	why: string;
	reader?: ShapeReader;
}

/** Everything one pass over `## Done` yields. */
export interface DoneScan {
	opener?: DoneOpener;
	claims: DoneClaim[];
	faults: DoneFault[];
}

/** The title every fault names, so one section is spelled one way. */
const TITLE = sectionTitle("verification");

/** The claim a fault asks for, printed once so the faults that ask for it agree. */
const CLAIM_SHAPE = "`- [ ] <words> — run: `command`` or `— judged`";

/** The specimen an absent or malformed opener is told to copy. */
const OPENER_SHAPE = "`— keeps: <what it shows now> → <what it must show after>`, or `— reproduces:`";

/** Where a body's `## Done` sits, and how far each reader may look. */
interface DoneRange {
	/** The heading's own line. */
	start: number;
	/** The first line past the claims: the next heading of any level ends the claim list. */
	stop: number;
	/** One past the last line this reader looks at, `###` subsections included so they are refusable. */
	end: number;
}

/**
 * The section's range under the spelling this build writes or one a stored plan kept.
 *
 * Two ends, because two readers disagree: the claims stop at the next heading of any level (a `###`
 * is an explanation, not more claims), and the fault walk runs through it so the `###` itself is
 * named instead of swallowing the lines under it.
 */
function doneRange(body: string): DoneRange | undefined {
	for (const title of sectionHeadings("verification")) {
		const stop = sectionRange(body, title);
		if (stop === undefined) continue;
		const deeper = sectionRange(body, title, { throughDeeper: true });
		return { start: stop.start, stop: stop.end, end: deeper?.end ?? stop.end };
	}
	return undefined;
}

/** An opener's fault: the specimen to copy, the value this body carried, and the same-reading escape. */
function kindRefusal(key: PlanKind, value: string | undefined): string {
	const said = value === undefined ? "" : `; this line reads \`${clipText(value, 60)}\``;
	const same = key === "keeps" ? ", and a plan that changes nothing writes the same reading twice" : "";
	return `\`— ${key}:\` names both readings, \`— ${key}: <what it shows now> → <what it must show after>\`${said}${same}`;
}

/** The claim a body's `## Done` lists, in order, with the proof each names. */
function claimsOf(items: readonly DocItem[]): DoneClaim[] {
	return topLevel(items).map((item, at) => {
		const attribute = attributeOf(item.text);
		const proof =
			attribute !== undefined && (attribute.key === "run" || attribute.key === "judged") ? attribute : undefined;
		return {
			item,
			claim: proof === undefined ? item.text : proof.text,
			...(proof?.key === "run" && proof.value !== undefined ? { run: proof.value } : {}),
			...(proof?.key === "judged" ? { judged: proof.value ?? "" } : {}),
			index: at + 1,
		};
	});
}

/** Whether an item is the checkbox a claim is written as, rather than a plain bullet. */
function hasCheckbox(item: DocItem): boolean {
	return /^\[[ xX]\]/.test(item.raw);
}

/**
 * The claim's own faults: the checkbox it must be written as, and the proof it must name.
 *
 * A `run` with no command is as unprovable as no suffix at all, so both earn the one sentence: the
 * close reads a command or a person, and an empty `— run:` is neither.
 */
function claimFaults(claim: DoneClaim): DoneFault[] {
	const faults: DoneFault[] = [];
	const where = `\`## ${TITLE}\` line ${String(claim.item.line + 1)}`;
	const text = clipText(claim.item.raw, 60);
	if (!hasCheckbox(claim.item)) {
		faults.push({
			line: claim.item.line,
			text,
			reader: "write",
			why: `${where}: a claim is a checkbox, ${CLAIM_SHAPE}`,
		});
	}
	if (claim.run === undefined && claim.judged === undefined) {
		faults.push({
			line: claim.item.line,
			text,
			reader: "write",
			why: `${where}: a claim names its proof, \`— run: \`command\`\` or \`— judged\``,
		});
	}
	return faults;
}

/**
 * Every fault a `## Done` body has, in the order a reader meets them, and the opener it holds.
 *
 * The opener is the section's first content line, so one below prose is a fault rather than the line
 * a reader silently keeps. The walk stops at the first `###`, because that heading already says the
 * section has no subsections and the lines under it belong to nobody.
 */
export function scanDone(body: string): DoneScan {
	const range = doneRange(body);
	if (range === undefined) return { claims: [], faults: [] };
	const scan = scanDoc(body);
	const lines = scan.lines;
	const inSection = scan.items.filter((item) => item.line > range.start && item.line < range.end);
	const claims = claimsOf(inSection.filter((item) => item.line < range.stop));
	const claimLines = new Set(claims.map((claim) => claim.item.line));
	const owned = new Map<number, DocItem>();
	for (const item of inSection) {
		for (let at = item.line; at <= item.end; at += 1) owned.set(at, item);
	}
	const headings = new Set(
		scan.headings.filter((heading) => heading.line > range.start && heading.line < range.end).map((h) => h.line),
	);

	const faults: DoneFault[] = [];
	const fault = (at: number, text: string, detail: string): DoneFault => ({
		line: at,
		text: clipText(text, 60),
		reader: "write",
		why: `\`## ${TITLE}\` line ${String(at + 1)} ${detail}`,
	});
	/** The kind a line declares, when it is the opener's own shape and not a claim's trailing attribute. */
	const kindOfLine = (
		trimmed: string,
	): { declared: NonNullable<ReturnType<typeof lineAttributeOf>>; kind: PlanKind } | undefined => {
		if (!/^[—–-]\s+\S/.test(trimmed)) return undefined;
		const declared = lineAttributeOf(trimmed);
		if (declared === undefined) return undefined;
		return (KIND_KEYS as readonly string[]).includes(declared.key)
			? { declared, kind: declared.key as PlanKind }
			: undefined;
	};

	let opener: DoneOpener | undefined;
	let fenced = false;
	let tableNamed = false;
	let firstAt: number | undefined;
	for (let at = range.start + 1; at < range.end; at += 1) {
		const line = lines[at] ?? "";
		const trimmed = line.trim();
		if (FENCE.test(line)) {
			if (!fenced)
				faults.push(
					fault(at, trimmed, "starts a fenced block: a claim is one line, and a sketch belongs under `## Context`"),
				);
			fenced = !fenced;
			if (firstAt === undefined) firstAt = at;
			continue;
		}
		if (fenced) continue;
		if (trimmed === "") continue;
		const first = firstAt === undefined;
		if (first) firstAt = at;
		if (headings.has(at)) {
			faults.push(
				fault(at, trimmed, "is a heading: the section has no subsections, and the detail belongs in `## Steps`"),
			);
			break;
		}
		if (first) {
			const openerShape = kindOfLine(trimmed);
			if (openerShape === undefined) {
				faults.push(fault(at, trimmed, `is not the opener: line 1 is ${OPENER_SHAPE}`));
				continue;
			}
			const readings = readingsOf(openerShape.declared.value);
			if (readings === undefined) {
				faults.push({
					line: at,
					text: clipText(trimmed, 60),
					why: kindRefusal(openerShape.kind, openerShape.declared.value),
				});
			} else {
				opener = { key: openerShape.kind, readings, line: at };
			}
			continue;
		}
		const openerShape = kindOfLine(trimmed);
		if (openerShape !== undefined) {
			faults.push(fault(at, trimmed, `is a second \`— ${openerShape.kind}:\`: one opener per plan, on line 1`));
			continue;
		}
		const item = owned.get(at);
		if (item !== undefined) {
			if (!claimLines.has(item.line)) {
				faults.push(
					fault(at, item.raw, "is a nested bullet: one claim per item, and the detail belongs in `## Steps`"),
				);
			}
			continue;
		}
		if (trimmed.startsWith("|")) {
			if (!tableNamed) {
				faults.push({
					line: at,
					text: clipText(trimmed, 60),
					why: `\`## ${TITLE}\` holds a table at line ${String(at + 1)}: the readers read bullets, not rows — write one bullet per line, or a row once the projection lands`,
				});
			}
			tableNamed = true;
			continue;
		}
		if (/^[—–-]\s+\S/.test(trimmed)) {
			faults.push(fault(at, trimmed, `opens with a dash: a claim is ${CLAIM_SHAPE}, and the opener is line 1`));
			continue;
		}
		faults.push(fault(at, trimmed, "is prose: the section holds the opener and claims, nothing else"));
	}

	if (firstAt === undefined) {
		faults.push({
			line: range.start + 1,
			text: "",
			reader: "write",
			why: `\`## ${TITLE}\` is empty: line 1 is ${OPENER_SHAPE}`,
		});
	}
	for (const claim of claims) faults.push(...claimFaults(claim));
	if (claims.length === 0) {
		faults.push({
			line: range.start + 1,
			text: "",
			reader: "write",
			why: `\`## ${TITLE}\` holds no claim: the opener is not a claim — write at least one ${CLAIM_SHAPE} line`,
		});
	}
	faults.sort((a, b) => a.line - b.line);
	return { ...(opener === undefined ? {} : { opener }), claims, faults };
}

/** The kind a body declares, and the pair it compares, or undefined for a plan that declares nothing. */
export function kindOf(body: string): { key: PlanKind; readings: Readings } | undefined {
	const opener = scanDone(body).opener;
	return opener === undefined ? undefined : { key: opener.key, readings: opener.readings };
}
