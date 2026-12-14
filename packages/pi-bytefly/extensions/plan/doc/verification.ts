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
 * is why a fault names a line and a claim names its whole words. The pass decides each line once, and
 * the opener, the claims and the faults are three projections of that one list, so no line can be
 * refused twice.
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

/**
 * The one thing a line of `## Verification` is.
 *
 * Eight shapes, because eight sentences the pass can say: the opener, the claim it numbers, a line
 * that nearly opens the section, an item nested under one, a fence, a table run, prose, and the
 * heading that ends the walk. A claim's two fixes are `claim`'s own; every other kind owes its one
 * sentence instead, which is why one line cannot be refused once by each reader.
 */
type SlotKind = "opener" | "near" | "claim" | "nested" | "fence" | "table" | "prose" | "heading";

/** One line of `## Verification`, the lines it owns, and what its kind owes. */
interface Slot {
	/** What the line is, decided once by the pass. */
	kind: SlotKind;
	/** The body's 0-based source line the slot starts at. */
	line: number;
	/**
	 * The top-level item the line holds, when it holds one.
	 *
	 * A claim is a number in a list rather than a kind of line: a `- keeps:` bullet typed where the
	 * opener's dash belongs is still claim #1, so the projection counts the items the slots carry.
	 */
	item?: DocItem;
	/** The opener the line declares, when its kind is `opener` and its value names both readings. */
	opener?: VerificationOpener;
	/** The sentences this line owes, in the order a writer fixes them. */
	faults: VerificationFault[];
}

/** The claim a fault asks for, printed once so the faults that ask for it agree. */
const CLAIM_SHAPE = "`- [ ] <words> — run: `command`` or `— judged`";

/** The specimen an absent or malformed opener is told to copy. */
const OPENER_SHAPE = "`— keeps: <what it shows now> → <what it must show after>`, or `— reproduces:`";

/** The one sentence a kind line earns when the list marker was typed where the opener's dash belongs. */
const LIST_MARKER = `is a kind line with a list marker: the dash comes first — ${OPENER_SHAPE}`;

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

/** A claim's words and the proof it names: the one read its faults and the projection share. */
function proofOf(item: DocItem): { claim: string; run?: string; judged?: string } {
	const attribute = attributeOf(item.text);
	const proof =
		attribute !== undefined && (attribute.key === "run" || attribute.key === "judged") ? attribute : undefined;
	return {
		claim: proof === undefined ? item.text : proof.text,
		...(proof?.key === "run" && proof.value !== undefined ? { run: proof.value } : {}),
		...(proof?.key === "judged" ? { judged: proof.value ?? "" } : {}),
	};
}

/** One top-level item as the claim a close names: the item, its words, its proof, and its place. */
function claimOf(item: DocItem, index: number): VerificationClaim {
	return { item, index, ...proofOf(item) };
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
 * Only a slot whose kind is `claim` asks this: a line the pass named as something else owes that one
 * sentence instead, which is what "one line, one fault" means now that it is the kind's property
 * rather than a Set reconciled after the walk.
 */
function slotFaults(item: DocItem): VerificationFault[] {
	const faults: VerificationFault[] = [];
	const text = clipText(item.raw, 60);
	if (!hasCheckbox(item)) {
		faults.push({
			line: item.line,
			text,
			reader: "write",
			words: `a claim is a checkbox, ${CLAIM_SHAPE}`,
		});
	}
	const proof = proofOf(item);
	if (proof.run === undefined && proof.judged === undefined) {
		faults.push({
			line: item.line,
			text,
			reader: "write",
			words: "a claim names its proof, `— run: `command`` or `— judged`",
		});
	}
	return faults;
}

/**
 * `## Verification` read once: the opener, the claims, and every line the grammar refuses.
 *
 * Three projections of one classify pass — the opener the `opener` slot carries, the claims the
 * items the slots hold, and the faults each slot owes — so the two readers cannot disagree about a
 * line: there is one place a line is decided, and a claim's own checks run only for a claim.
 */
export function scanVerification(body: string): VerificationScan {
	const slots = classify(body);
	if (slots === undefined) return { claims: [], faults: [] };
	const opener = slots.find((slot) => slot.kind === "opener")?.opener;
	const claims: VerificationClaim[] = [];
	for (const slot of slots) {
		if (slot.item !== undefined) claims.push(claimOf(slot.item, claims.length + 1));
	}
	const faults = slots.flatMap((slot) => slot.faults);
	if (slots.length === 0) {
		faults.push({
			text: "",
			reader: "write",
			words: `is empty: line 1 is ${OPENER_SHAPE}`,
		});
	}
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

/**
 * Every line of `## Verification`, decided once, in the order a reader meets them.
 *
 * The pass is the section's only reader of shape: a fence is taken as a block, an item with its
 * continuation, and the first non-blank line is the opener's candidate — so a line belongs to
 * exactly one slot, and what that slot's kind owes is the whole of what is said about it.
 * `undefined` for a body holding no `## Verification`, which the missing-section fault owns.
 */
function classify(body: string): Slot[] | undefined {
	const range = verificationRange(body);
	if (range === undefined) return undefined;
	const scan = scanDoc(body);
	const lines = scan.lines;
	const items = scan.items.filter((item) => item.line > range.start && item.line < range.end);
	// A claim is a top-level item, wherever the list happens to begin: an indented list is still a
	// list, and its shallowest items are the ones a close and a tick number.
	const claims = topLevel(items.filter((item) => item.line < range.stop));
	const itemAt = new Map(items.map((item) => [item.line, item]));
	const headings = new Set(
		scan.headings.filter((heading) => heading.line > range.start && heading.line < range.end).map((h) => h.line),
	);

	const slots: Slot[] = [];
	/** A line's fault: the typed words, the sentence it owes, and the reader that owes it. */
	const fault = (at: number, text: string, detail: string): VerificationFault => ({
		line: at,
		text: clipText(text, 60),
		reader: "write",
		words: detail,
	});
	/** The claim a line holds, when the line holds one of the section's own top-level items. */
	const claimIn = (item: DocItem | undefined): DocItem | undefined =>
		item !== undefined && claims.includes(item) ? item : undefined;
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

	/** The one slot an item's lines make: the claim it numbers, and what its kind owes. */
	const slotOf = (item: DocItem): Slot => {
		const claim = claimIn(item);
		if (kindBulletOf(item) !== undefined) {
			return {
				kind: "near",
				line: item.line,
				...(claim === undefined ? {} : { item: claim }),
				faults: [fault(item.line, item.raw, LIST_MARKER)],
			};
		}
		if (claim !== undefined) return { kind: "claim", line: item.line, item: claim, faults: slotFaults(claim) };
		return {
			kind: "nested",
			line: item.line,
			faults: [
				fault(item.line, item.raw, "is a nested bullet: one claim per item, and the detail belongs in `## Steps`"),
			],
		};
	};

	let tableNamed = false;
	/** Whether the section's first content line has been met: only it may open, and it must. */
	let opened = false;
	for (let at = range.start + 1; at < range.end; at += 1) {
		const line = lines[at] ?? "";
		const trimmed = line.trim();
		if (trimmed === "") continue;
		const first = !opened;
		opened = true;
		if (FENCE.test(line)) {
			// A fence is one sketch: the rows inside it say what its opening already refused, and the
			// closing run is the same typo's other half.
			slots.push({
				kind: "fence",
				line: at,
				faults: [
					fault(at, trimmed, "starts a fenced block: a claim is one line, and a sketch belongs under `## Context`"),
				],
			});
			const close = lines.findIndex((candidate, index) => index > at && index < range.end && FENCE.test(candidate));
			at = close < 0 ? range.end : close;
			continue;
		}
		if (headings.has(at)) {
			slots.push({
				kind: "heading",
				line: at,
				faults: [
					fault(at, trimmed, "is a heading: the section has no subsections, and the detail belongs in `## Steps`"),
				],
			});
			break;
		}
		const item = itemAt.get(at);
		if (first) {
			const openerShape = kindOfLine(trimmed);
			if (openerShape === undefined) {
				const claim = claimIn(item);
				slots.push({
					kind: "near",
					line: at,
					...(claim === undefined ? {} : { item: claim }),
					faults: [
						fault(
							at,
							trimmed,
							kindBulletOf(item) === undefined
								? `is not the opener: the section's first line is ${OPENER_SHAPE}, and a claim's box goes below it`
								: LIST_MARKER,
						),
					],
				});
			} else {
				const read = readingsOf(openerShape.declared.value);
				slots.push(
					read.ok
						? {
								kind: "opener",
								line: at,
								opener: { key: openerShape.kind, readings: read.readings, line: at },
								faults: [],
							}
						: {
								kind: "near",
								line: at,
								faults: [
									{
										line: at,
										text: clipText(trimmed, 60),
										words: kindRefusal(openerShape.kind, openerShape.declared.value, read.reason),
									},
								],
							},
				);
			}
			// The section's first line owns its continuation too: a wrapped opener is one fact.
			if (item !== undefined) at = item.end;
			continue;
		}
		const openerShape = kindOfLine(trimmed);
		if (openerShape !== undefined) {
			slots.push({
				kind: "near",
				line: at,
				faults: [
					fault(at, trimmed, `is a second \`— ${openerShape.kind}:\`: the section has one opener, on its first line`),
				],
			});
			continue;
		}
		if (item !== undefined) {
			slots.push(slotOf(item));
			at = item.end;
			continue;
		}
		if (trimmed.startsWith("|")) {
			slots.push({
				kind: "table",
				line: at,
				faults: tableNamed
					? []
					: [
							{
								line: at,
								text: clipText(trimmed, 60),
								words:
									"holds a table: the readers read bullets, not rows — write one bullet per line, or a row once the projection lands",
							},
						],
			});
			tableNamed = true;
			continue;
		}
		if (/^[—–-]\s+\S/.test(trimmed)) {
			slots.push({
				kind: "near",
				line: at,
				faults: [fault(at, trimmed, `opens with a dash: a claim is ${CLAIM_SHAPE}, and the opener is line 1`)],
			});
			continue;
		}
		slots.push({
			kind: "prose",
			line: at,
			faults: [fault(at, trimmed, "is prose: the section holds the opener and claims, nothing else")],
		});
	}
	return slots;
}

/** The kind a body declares, and the pair it compares, or undefined for a plan that declares nothing. */
export function kindOf(body: string): { key: PlanKind; readings: Readings } | undefined {
	const opener = scanVerification(body).opener;
	return opener === undefined ? undefined : { key: opener.key, readings: opener.readings };
}
