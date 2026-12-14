/**
 * `## Verification` as one grammar: the opener, the claims, and every other line named as a fault.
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

import { clipText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { attributeOf, FENCE, type DocItem, lineAttributeOf, scanDoc, sectionRange, topLevel } from "./scan.ts";
import { sectionHeadings } from "./sections.ts";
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

/** What an opener's value is missing, when it names no pair: the one fact a refusal has to say. */
export type ReadingFault = "no-arrow" | "empty-before" | "empty-after";

/** An opener's pair, or the one reason its value carries none — a value is never just `undefined`. */
export type ReadingsResult = { ok: true; readings: Readings } | { ok: false; reason: ReadingFault };

/**
 * The two readings an opener carries, split on the arrow a person types, or the reason it carries none.
 *
 * `→` is the frame's, and `->` is what a keyboard produces when the habit wins; both are read, and
 * a side that is blank is not a reading. This is the whole of what is checked in an opener's value:
 * whether the reading is honest is the reviewer's question, never a parser's. The *reason* is part of
 * the answer because a refusal that only says "names both readings" leaves a writer whose value has
 * an arrow to guess whether the arrow or a side is what it refused (#1743).
 */
export function readingsOf(value: string | undefined): ReadingsResult {
	if (value === undefined) return { ok: false, reason: "no-arrow" };
	const at = value.search(/→|->/);
	if (at < 0) return { ok: false, reason: "no-arrow" };
	const before = value.slice(0, at).trim();
	const after = value
		.slice(at)
		.replace(/^(→|->)/, "")
		.trim();
	if (before === "") return { ok: false, reason: "empty-before" };
	if (after === "") return { ok: false, reason: "empty-after" };
	return { ok: true, readings: { before, after } };
}

/** The opener a body writes, and the line it sits on. */
export interface VerificationOpener {
	/** The word the opener declares: `keeps` or `reproduces`. */
	key: PlanKind;
	/** The pair a reviewer compares. */
	readings: Readings;
	/** 0-based source line of the opener. */
	line: number;
}

/** One claim: the item its words belong to, and the proof it names. */
export interface VerificationClaim {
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
export interface VerificationFault {
	/** The body's 0-based source line, absent on a fault about the section rather than a line. */
	line?: number;
	/** The typed words, clipped, so the writer finds the line without counting. */
	text: string;
	/** One sentence naming the shape the line owes — never its section or number: the renderer names those. */
	words: string;
	reader?: ShapeReader;
}

/** Everything one pass over `## Verification` yields. */
export interface VerificationScan {
	opener?: VerificationOpener;
	claims: VerificationClaim[];
	faults: VerificationFault[];
}

/** The claim a fault asks for, printed once so the faults that ask for it agree. */
const CLAIM_SHAPE = "`- [ ] <words> — run: `command`` or `— judged`";

/** The specimen an absent or malformed opener is told to copy. */
const OPENER_SHAPE = "`— keeps: <what it shows now> → <what it must show after>`, or `— reproduces:`";

/** Where a body's `## Verification` sits, and how far each reader may look. */
interface VerificationRange {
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
function verificationRange(body: string): VerificationRange | undefined {
	for (const title of sectionHeadings("verification")) {
		const stop = sectionRange(body, title);
		if (stop === undefined) continue;
		const deeper = sectionRange(body, title, { throughDeeper: true });
		return { start: stop.start, stop: stop.end, end: deeper?.end ?? stop.end };
	}
	return undefined;
}

/** What each reason is, in the words that name the one thing to fix rather than the shape again. */
const READING_REASON: Record<ReadingFault, string> = {
	"no-arrow": "it carries no `→` between the reading it shows now and the one it must show after",
	"empty-before": "the reading before `→` is empty",
	"empty-after": "the reading after `→` is empty",
};

/**
 * An opener's fault: the specimen to copy, the value this body carried, why it was refused, and the
 * same-reading escape.
 */
function kindRefusal(key: PlanKind, value: string | undefined, reason: ReadingFault): string {
	const said = value === undefined ? "" : `; this line reads \`${clipText(value, 60)}\``;
	const same = key === "keeps" ? ", and a plan that changes nothing writes the same reading twice" : "";
	return `\`— ${key}:\` names both readings, \`— ${key}: <what it shows now> → <what it must show after>\`${said}: ${READING_REASON[reason]}${same}`;
}

/** The claim a body's `## Verification` lists, in order, with the proof each names. */
function claimsOf(items: readonly DocItem[]): VerificationClaim[] {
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
 *
 * A line the walk already named is skipped: one line earns one fault, and the claim faults a
 * refused line also carries are the consequences of the fault the walk reported, not new ones.
 */
function claimFaults(claim: VerificationClaim, faulted: ReadonlySet<number>): VerificationFault[] {
	if (faulted.has(claim.item.line)) return [];
	const faults: VerificationFault[] = [];
	const text = clipText(claim.item.raw, 60);
	if (!hasCheckbox(claim.item)) {
		faults.push({
			line: claim.item.line,
			text,
			reader: "write",
			words: `a claim is a checkbox, ${CLAIM_SHAPE}`,
		});
	}
	if (claim.run === undefined && claim.judged === undefined) {
		faults.push({
			line: claim.item.line,
			text,
			reader: "write",
			words: "a claim names its proof, `— run: `command`` or `— judged`",
		});
	}
	return faults;
}

/**
 * Every fault a `## Verification` body has, in the order a reader meets them, and the opener it holds.
 *
 * The opener is the section's first content line, so one below prose is a fault rather than the line
 * a reader silently keeps. The walk stops at the first `###`, because that heading already says the
 * section has no subsections and the lines under it belong to nobody.
 */
export function scanVerification(body: string): VerificationScan {
	const range = verificationRange(body);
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

	const faults: VerificationFault[] = [];
	/** The lines the walk named, so `claimFaults` never names one a second time. */
	const faulted = new Set<number>();
	const fault = (at: number, text: string, detail: string): VerificationFault => {
		faulted.add(at);
		return { line: at, text: clipText(text, 60), reader: "write", words: detail };
	};
	/**
	 * The kind a line declares, when the line is the opener's own shape.
	 *
	 * The declaration opens the line: `lineAttributeOf` answers a leading attribute with no words
	 * before it, and a *trailing* one carrying the words it followed — so a claim whose prose happens
	 * to name `— keeps:` is a claim, never the section's opener. A plain `- ` bullet is a list marker,
	 * not a dash a declaration can open with, for the same reason. Before this, one claim line whose
	 * words mentioned a kind line earned three faults and none of them named its own defect (#1743).
	 */
	const kindOfLine = (
		trimmed: string,
	): { declared: NonNullable<ReturnType<typeof lineAttributeOf>>; kind: PlanKind } | undefined => {
		if (!/^[—–]\s+\S/.test(trimmed)) return undefined;
		const declared = lineAttributeOf(trimmed);
		if (declared === undefined || declared.text !== "") return undefined;
		return (KIND_KEYS as readonly string[]).includes(declared.key)
			? { declared, kind: declared.key as PlanKind }
			: undefined;
	};
	/**
	 * The kind a plain bullet declares when the bullet marker was typed where the opener's dash belongs.
	 *
	 * `- ` is a list marker, so the walk cannot read the line as a declaration and the claim reader
	 * counts it as a claim written without its box — one typo, and three sentences. Only an item whose
	 * own text opens the key answers: a claim that merely mentions a kind line, and a checkbox that
	 * opens one, stay claims.
	 */
	const kindBulletOf = (item: DocItem | undefined): PlanKind | undefined => {
		if (item === undefined || hasCheckbox(item)) return undefined;
		const opened = /^([a-z][a-z-]*)\s*:/i.exec(item.raw.trim());
		if (opened === null) return undefined;
		const key = opened[1].toLowerCase();
		return (KIND_KEYS as readonly string[]).includes(key) ? (key as PlanKind) : undefined;
	};

	let opener: VerificationOpener | undefined;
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
				faults.push(
					fault(
						at,
						trimmed,
						kindBulletOf(owned.get(at)) === undefined
							? `is not the opener: the section's first line is ${OPENER_SHAPE}, and a claim's box goes below it`
							: `is a kind line with a list marker: the dash comes first — ${OPENER_SHAPE}`,
					),
				);
				continue;
			}
			const read = readingsOf(openerShape.declared.value);
			if (!read.ok) {
				faults.push({
					line: at,
					text: clipText(trimmed, 60),
					words: kindRefusal(openerShape.kind, openerShape.declared.value, read.reason),
				});
			} else {
				opener = { key: openerShape.kind, readings: read.readings, line: at };
			}
			continue;
		}
		const openerShape = kindOfLine(trimmed);
		if (openerShape !== undefined) {
			faults.push(
				fault(at, trimmed, `is a second \`— ${openerShape.kind}:\`: the section has one opener, on its first line`),
			);
			continue;
		}
		const item = owned.get(at);
		if (item !== undefined) {
			if (at === item.line && kindBulletOf(item) !== undefined) {
				faults.push(fault(at, item.raw, `is a kind line with a list marker: the dash comes first — ${OPENER_SHAPE}`));
				continue;
			}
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
					words:
						"holds a table: the readers read bullets, not rows — write one bullet per line, or a row once the projection lands",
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
			text: "",
			reader: "write",
			words: `is empty: line 1 is ${OPENER_SHAPE}`,
		});
	}
	for (const claim of claims) faults.push(...claimFaults(claim, faulted));
	if (claims.length === 0) {
		faults.push({
			text: "",
			reader: "write",
			words: `holds no claim: the opener is not a claim — write at least one ${CLAIM_SHAPE} line`,
		});
	}
	faults.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
	return { ...(opener === undefined ? {} : { opener }), claims, faults };
}

/** The kind a body declares, and the pair it compares, or undefined for a plan that declares nothing. */
export function kindOf(body: string): { key: PlanKind; readings: Readings } | undefined {
	const opener = scanVerification(body).opener;
	return opener === undefined ? undefined : { key: opener.key, readings: opener.readings };
}
