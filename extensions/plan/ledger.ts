/**
 * A plan's ledger (pure): the machine's half of the file, and only that.
 *
 * A plan is markdown a person reads, then one HTML comment a machine writes. The comment is where a
 * digest, a revision, an approval, a close and the notes a review filed can live without a renderer
 * showing them and without a reviewer reading YAML: it sits last, so an edit to the plan's words never
 * rewrites it, and it holds nothing a person reads as prose but a note — the one record a person wrote
 * and a machine keeps.
 *
 * The encoding is plain JSON with a fixed key order rather than the schema-1 YAML subset,
 * because nothing here is hand-edited — every write regenerates the comment whole. So the only
 * reader that matters is `readLedger` and the only writer is `renderLedger`, and `renderLedger`
 * emits only what `readLedger` reads: the round trip is a test, not a hope.
 *
 * This is not a dialect reader. A schema-1 promise block and a ledger of any schema but the one below
 * are refused by name (`plan-file.ts` and this module's schema check): this build writes schema 4 and
 * reads it.
 *
 * The frame has two openers for one record: the sentinel this build writes, and the one a previous
 * build wrote, which every stored plan still carries. A body may spell neither — the writer refuses
 * it — so the first opener in a stored file is always the frame's.
 */

import { PLAN_SECTIONS, type SectionId, sectionById } from "./doc/sections.ts";

/**
 * The one schema whose plan file this build writes.
 *
 * 4 holds a note as the person's own words — `{ at, section, quote?, text, resolved? }` — where 3 keyed
 * one by a promise row (`field`, `index`) and 2 by `"<occurrence>\u0000<Title>"`, and 4 signs the body
 * as it reads where 3 signed it with the reviewer's marker lines stripped out. Nothing reads 3 or
 * below: a signature taken over text somebody else's comments were removed from cannot be re-derived
 * once a note lives in this block, so a stored plan is written again by `plan write` and the refusal
 * says so.
 */
export const LEDGER_SCHEMA = 4;
/** Hex characters a section digest keeps: enough to name a revision's change, small enough to read. */
export const DIGEST_LENGTH = 7;
/**
 * The token the frame opens with: the hole shape `pageSource` refuses in a body, so one rule names
 * both a page's template hole and a plan's machine half. A body may not spell it (#1298).
 */
export const LEDGER_SENTINEL = "__PLAN_LEDGER__";
/** The line that announces the ledger, so a person reading raw text knows not to touch it. */
export const LEDGER_MARKER = `<!-- ${LEDGER_SENTINEL}`;
/**
 * The opener a previous build wrote, kept readable so no stored plan is orphaned by the new frame.
 *
 * Nothing writes it any more; every plan on disk still carries it, and the next save of one writes
 * the sentinel instead. A file holding both openers is refused rather than resolved.
 */
export const LEGACY_LEDGER_MARKER = "<!-- plan-ledger: machine-written, do not edit -->";

/** Most characters a note's quote keeps: the words it names, never the paragraph they sat in. */
export const MAX_QUOTE_LENGTH = 500;
/** Most notes one save may carry: a page can hold more than a plan may carry. */
export const MAX_NOTES = 200;
/** Longest note, after collapsing it to one line: a note, not a second plan. */
export const MAX_NOTE_LENGTH = 2000;

/**
 * One note a person filed against a section of the plan.
 *
 * A note names a section and quotes the words it is about, so it survives every rewrite the plan can
 * take: a section's id outlives its heading, and a line number and a promise row do not. The quote is
 * what the reader was looking at, kept so a card can say what it was about after the words changed;
 * where it is *drawn* is derived on every read (`doc/notes.ts`) and never stored, so a rewrite can
 * never leave a placement behind that nothing can check.
 */
export interface PlanNote {
	/** ISO instant the note was made: what orders a section's notes, and the page's to stamp. */
	at: string;
	/** The section it is filed under, as `PLAN_SECTIONS` names it — the key a signature uses too. */
	section: string;
	/** The words the reader had selected, when they had any. */
	quote?: string;
	text: string;
	resolved?: boolean;
}

/** What an approval covers: the digest of every signed section, and who took it when. */
export interface LedgerApproval {
	/** ISO instant the signature was taken. */
	at: string;
	/** The session that signed, when it had a name. Absent: the record did not say. */
	by?: string;
	/** Section key to digest, as the plan read when it was approved. */
	sections: Record<string, string>;
}

/** What a close answered: which checks a landing left unproven, and when. */
export interface LedgerClose {
	at: string;
	by?: string;
	/**
	 * The `## Verification` items a landing left unproven, as digests of their words.
	 *
	 * A digest and not a number: renumbering the list — reordering it, or inserting a claim above
	 * one — would re-point a number at another check, where a digest that matches nothing simply
	 * names a claim the plan no longer holds.
	 *
	 * A positive integer is still read and carried through untouched, because a close written
	 * before this format named positions and a plan holding one must stay readable; nothing writes
	 * one any more.
	 */
	unproven: Array<string | number>;
	/** The merge the close was stamped by, when a card's landing stamped it. */
	merge?: string;
}

/** One thing that changed after approval, and why: a step, or a check the close left open. */
export interface LedgerDeviation {
	/** The section key it is about, when it names one. */
	section?: string;
	/** The 1-based step it is about. Absent when the note is about a check. */
	step?: number;
	did: string;
	because: string;
}

/** One plan file's machine half. */
export interface PlanLedger {
	/** The format this block is written in; a reader refuses one it does not know. */
	schema: number;
	/** The plan's number in the repository's store, when the store assigned one. */
	id?: number;
	/** The card this plan was written for, when one asked for it. */
	card?: string;
	/** How many times the file has been written; a refinement moves it, an approval does not. */
	revision: number;
	/** Section key to digest, as the file reads now. */
	sections: Record<string, string>;
	approved?: LedgerApproval;
	closed?: LedgerClose;
	deviations: LedgerDeviation[];
	/**
	 * The notes a review filed against the plan's sections, in the order they were made.
	 *
	 * A note is prose a person reads, in a block that holds nothing a person reads as prose: the
	 * exception is deliberate, and a deviation's `did` and `because` are the other one. Both are the
	 * record of a question rather than the plan's words, which is why neither is in the body — a body
	 * that carried a comment read as a plan with a comment in it, and every digest had to strip it.
	 */
	notes?: PlanNote[];
}

/**
 * The state a plan file's own record puts it in: what `/plans` groups the store by.
 *
 * `unrecorded` is the one state that is a refusal rather than a history: the file carries no record
 * the store can act on — no ledger, no schema-1 promise block, or a block that will not read — so no
 * approval can ever cover it. The state is here, beside the fields it is read from, rather than in
 * the module that answers it: a caller that buckets plans imports this type and nothing else.
 */
export type PlanState = "unsigned" | "approved" | "closed" | "unrecorded";

/** Where a ledger could not be read: a source line in the file, the field it was under, and why. */
export interface LedgerError {
	/** 1-based line in the file the caller was given. */
	line: number;
	field?: string;
	message: string;
}

/** The result of reading a file: its ledger and where it starts, or the line to fix. */
export type LedgerRead =
	| { ok: true; ledger: PlanLedger /** 0-based line of the marker: the body is everything above it. */; marker: number }
	| { ok: false; error: LedgerError };

/** Every key the block may hold, in the order it is written, so an unknown one is named. */
export const LEDGER_KEYS = [
	"schema",
	"id",
	"card",
	"revision",
	"sections",
	"approved",
	"closed",
	"deviations",
	"notes",
] as const;

/** Whether this text holds a ledger's frame at all, in either opener. */
export function hasLedger(text: string): boolean {
	return spellsOpener(text);
}

/**
 * Whether this text spells either opener.
 *
 * One predicate for two questions — "is this a ledger file" and "may this body be written" — because
 * they are the same string test, and a body that spells one would answer the first question wrongly.
 */
export function spellsOpener(text: string): boolean {
	return text.includes(LEDGER_MARKER) || text.includes(LEGACY_LEDGER_MARKER);
}

/** A digest as this format writes one. */
const DIGEST = new RegExp(`^[0-9a-f]{${DIGEST_LENGTH}}$`);

/**
 * Where the frame opens, and which opener it is: the sentinel this build writes, or the one a
 * previous build did. A file holding both is refused rather than resolved — nothing writes two.
 */
function frameOf(text: string): { at: number; open: string } | { error: LedgerError } | undefined {
	const modern = text.indexOf(LEDGER_MARKER);
	const legacy = text.indexOf(LEGACY_LEDGER_MARKER);
	if (modern >= 0 && legacy >= 0) {
		return {
			error: {
				line: text.slice(0, Math.min(modern, legacy)).split("\n").length,
				message: "this plan carries two ledger frames; a plan's frame opens once",
			},
		};
	}
	if (modern >= 0) return { at: modern, open: LEDGER_MARKER };
	if (legacy >= 0) return { at: legacy, open: LEGACY_LEDGER_MARKER };
	return undefined;
}

/** A 1-based line for a field, by finding where its name is written in the JSON we just read. */
function lineOfField(start: number, json: string, field: string): number {
	const at = json.indexOf(`"${field}"`);
	if (at < 0) return start;
	return start + json.slice(0, at).split("\n").length - 1;
}

/** A top-level key that is not one of {@link LEDGER_KEYS}, named with the line it sits on. */
function unknownKey(start: number, json: string, value: object): LedgerError | undefined {
	for (const key of Object.keys(value)) {
		if ((LEDGER_KEYS as readonly string[]).includes(key)) continue;
		return { line: lineOfField(start, json, key), field: key, message: `the ledger has no \`${key}\`` };
	}
	return undefined;
}

/**
 * A map of section id to digest, or the field whose value is not one.
 *
 * A key that is not a section is refused rather than carried: the ids are what an approval and a
 * comparison both name a section by, so an unknown one would be a signature nothing can compare.
 */
function digestsOf(value: unknown): Record<string, string> | string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "`sections` must be a map";
	const found: Record<string, string> = {};
	for (const [key, digest] of Object.entries(value)) {
		if (sectionById(key as SectionId) === undefined)
			return `\`sections.${key}\` is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`;
		if (typeof digest !== "string" || !DIGEST.test(digest))
			return `\`sections.${key}\` is not a ${DIGEST_LENGTH}-hex digest`;
		found[key] = digest;
	}
	return found;
}

/** A count or index the format writes as a positive integer, or the message saying why not. */
function countAt(value: unknown, field: string): number | string {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1)
		return `\`${field}\` must be a positive integer`;
	return value;
}

/** One optional name a record may carry: absent, or a non-empty string. */
function nameAt(value: unknown, field: string): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || value.trim() === "") throw new Error(`\`${field}\` must be a name`);
	return value;
}

/** The approval, when the file carries one: who signed, when, and over which digests. */
function approvalOf(value: unknown): LedgerApproval | string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "`approved` must be a map";
	const fields = value as Record<string, unknown>;
	if (typeof fields.at !== "string" || fields.at.trim() === "") return "`approved.at` must be an ISO instant";
	const sections = digestsOf(fields.sections);
	if (typeof sections === "string" || sections === undefined) return sections ?? "`approved.sections` is required";
	const by = nameAt(fields.by, "approved.by");
	return { at: fields.at, sections, ...(by === undefined ? {} : { by }) };
}

/** The close, when the file carries one: when, by whom, which checks stayed open, and the merge. */
function closeOf(value: unknown): LedgerClose | string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "`closed` must be a map";
	const fields = value as Record<string, unknown>;
	if (typeof fields.at !== "string" || fields.at.trim() === "") return "`closed.at` must be an ISO instant";
	const unproven = fields.unproven;
	if (!Array.isArray(unproven)) return "`closed.unproven` must be a list";
	const entries: Array<string | number> = [];
	for (const [at, item] of unproven.entries()) {
		// A digest names a claim by its words; a count is what a close written before digests holds.
		if (typeof item === "string") {
			if (!DIGEST.test(item)) return `\`closed.unproven[${at}]\` is not a ${DIGEST_LENGTH}-hex digest`;
			entries.push(item);
			continue;
		}
		const counted = countAt(item, `closed.unproven[${at}]`);
		if (typeof counted === "string") return counted;
		entries.push(counted);
	}
	const by = nameAt(fields.by, "closed.by");
	const merge = nameAt(fields.merge, "closed.merge");
	return {
		at: fields.at,
		unproven: entries,
		...(by === undefined ? {} : { by }),
		...(merge === undefined ? {} : { merge }),
	};
}

/** The deviations, when the file carries ones: what changed after approval, and why. */
function deviationsOf(value: unknown): LedgerDeviation[] | string | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) return "`deviations` must be a list";
	const found: LedgerDeviation[] = [];
	for (const [at, item] of value.entries()) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return `\`deviations[${at}]\` must be a map`;
		const fields = item as Record<string, unknown>;
		if (typeof fields.did !== "string" || fields.did.trim() === "")
			return `\`deviations[${at}].did\` must say what changed`;
		if (typeof fields.because !== "string" || fields.because.trim() === "")
			return `\`deviations[${at}].because\` must say why`;
		const section = nameAt(fields.section, `deviations[${at}].section`);
		const step = fields.step === undefined ? undefined : countAt(fields.step, `deviations[${at}].step`);
		if (typeof step === "string") return step;
		found.push({
			did: fields.did,
			because: fields.because,
			...(section === undefined ? {} : { section }),
			...(step === undefined ? {} : { step }),
		});
	}
	return found;
}

/**
 * The notes a request body carried, or nothing when one of them is malformed.
 *
 * A page posts the list it holds on every save, so an absent `notes` key is a page that wrote none.
 * The bounds are the request's: how many notes one save may carry and how long one may be. An empty
 * quote is a note on the section rather than on words, so it is dropped rather than stored as a value
 * nothing draws. Whether the *plan* holds a note's section is the write's question (`plan-note.ts`).
 */
export function coerceNotes(value: unknown): PlanNote[] | undefined {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.length > MAX_NOTES) return undefined;
	const notes: PlanNote[] = [];
	for (const item of value) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
		const held = item as Record<string, unknown>;
		if (typeof held.at !== "string" || Number.isNaN(Date.parse(held.at))) return undefined;
		if (typeof held.section !== "string" || held.section === "") return undefined;
		if (typeof held.text !== "string" || held.text.trim() === "" || held.text.length > MAX_NOTE_LENGTH)
			return undefined;
		if (held.quote !== undefined) {
			if (typeof held.quote !== "string" || held.quote.length > MAX_QUOTE_LENGTH) return undefined;
		}
		if (held.resolved !== undefined && typeof held.resolved !== "boolean") return undefined;
		notes.push({
			at: held.at,
			section: held.section,
			text: held.text,
			...(typeof held.quote !== "string" || held.quote === "" ? {} : { quote: held.quote }),
			...(held.resolved === undefined ? {} : { resolved: held.resolved }),
		});
	}
	return notes;
}

/**
 * The notes, when the file carries ones: what each is about, and what it says.
 *
 * `at` is the instant the note was made and orders it among its section's notes; `section` is an
 * identity a signature and a digest key by, so a value that is not one of the plan's sections is
 * refused rather than carried — a note nothing can place is a note nothing can draw. `quote` is
 * optional because a note on a whole section has no words to name. The ledger checks the shape of a
 * note and nothing about the body: whether the plan still holds that section, and whether the quote
 * still lands on a block, is each reader's question (`plan-note.ts`, `doc/notes.ts`).
 */
function notesOf(value: unknown): PlanNote[] | string | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) return "`notes` must be a list";
	const found: PlanNote[] = [];
	for (const [at, item] of value.entries()) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return `\`notes[${at}]\` must be a map`;
		const fields = item as Record<string, unknown>;
		if (typeof fields.at !== "string" || fields.at.trim() === "") return `\`notes[${at}].at\` must be an ISO instant`;
		if (Number.isNaN(Date.parse(fields.at))) return `\`notes[${at}].at\` is not an instant: ${fields.at}`;
		if (typeof fields.section !== "string" || sectionById(fields.section as SectionId) === undefined)
			return `\`notes[${at}].section\` is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`;
		if (typeof fields.text !== "string" || fields.text.trim() === "")
			return `\`notes[${at}].text\` must say what it says`;
		if (fields.quote !== undefined) {
			if (typeof fields.quote !== "string" || fields.quote.trim() === "")
				return `\`notes[${at}].quote\` must name the words the reader saw`;
			if (fields.quote.length > MAX_QUOTE_LENGTH)
				return `\`notes[${at}].quote\` is past ${MAX_QUOTE_LENGTH} characters`;
		}
		if (fields.resolved !== undefined && typeof fields.resolved !== "boolean")
			return `\`notes[${at}].resolved\` must be true or false`;
		found.push({
			at: fields.at,
			section: fields.section,
			text: fields.text,
			...(fields.quote === undefined ? {} : { quote: fields.quote }),
			...(fields.resolved === undefined ? {} : { resolved: fields.resolved }),
		});
	}
	return found;
}

/**
 * A plan file's ledger, or the line to fix.
 *
 * Refusals carry the line and the field, because the one person who reads this text is the one
 * fixing a plan by hand: "the block is unreadable" is not a repair. A file with no ledger is
 * refused, not guessed — the caller decides whether that means schema 1 or no plan at all.
 */
export function readLedger(text: string): LedgerRead {
	const frame = frameOf(text);
	if (frame === undefined) {
		return {
			ok: false,
			error: { line: 1, message: "the plan has no ledger: a plan ends in its machine block" },
		};
	}
	if ("error" in frame) return { ok: false, error: frame.error };
	const markerLine = text.slice(0, frame.at).split("\n").length;
	// The closer must come after the frame it opens: a file cut off mid-write still holds the
	// opener, and a `-->` in the prose above it must not be mistaken for the frame's.
	const end = text.lastIndexOf("-->");
	if (end < frame.at + frame.open.length) {
		return {
			ok: false,
			error: { line: markerLine, message: "the ledger is not closed: a plan ends its block with `-->`" },
		};
	}
	// The JSON is the slice between the opener and the closer. The sentinel opens the comment it
	// closes, so nothing sits between them; a frame a previous build wrote puts an inner `<!--` there,
	// and that one opener is skipped rather than searched for. No brace is hunted either way.
	const frameAt = frame.at + frame.open.length;
	const after = text.slice(frameAt, end);
	const nested = after.indexOf("<!--");
	const skips = nested >= 0 && after.slice(0, nested).trim() === "" ? nested + 4 : 0;
	const raw = after.slice(skips);
	const indent = raw.length - raw.trimStart().length;
	const marker = text.slice(0, frame.at).split("\n").length - 1;
	const start = text.slice(0, frameAt + skips + indent).split("\n").length;
	const json = raw.trim();
	if (json === "") {
		return { ok: false, error: { line: markerLine, message: "the ledger is not readable JSON: it holds no object" } };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { ok: false, error: { line: start, message: `the ledger is not readable JSON: ${message}` } };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { ok: false, error: { line: start, message: "the ledger must be one JSON object" } };
	}
	const fields = parsed as Record<string, unknown>;
	const unknown = unknownKey(start, json, fields);
	if (unknown !== undefined) return { ok: false, error: unknown };
	if (fields.schema !== LEDGER_SCHEMA) {
		return {
			ok: false,
			error: {
				line: lineOfField(start, json, "schema"),
				field: "schema",
				message: `this ledger is schema ${String(fields.schema)}; this build writes and reads schema ${LEDGER_SCHEMA} — write the plan again with \`plan write\` to record it in schema ${LEDGER_SCHEMA}`,
			},
		};
	}
	const revision = countAt(fields.revision, "revision");
	if (typeof revision === "string") {
		return { ok: false, error: { line: lineOfField(start, json, "revision"), field: "revision", message: revision } };
	}
	const sections = digestsOf(fields.sections);
	if (typeof sections === "string" || sections === undefined) {
		const message = sections ?? "`sections` is required";
		return { ok: false, error: { line: lineOfField(start, json, "sections"), field: "sections", message } };
	}
	let approved: LedgerApproval | undefined;
	let closed: LedgerClose | undefined;
	let deviations: LedgerDeviation[] | undefined;
	let notes: PlanNote[] | undefined;
	try {
		const readApproval = approvalOf(fields.approved);
		if (typeof readApproval === "string") throw new Error(readApproval);
		approved = readApproval;
		const readClose = closeOf(fields.closed);
		if (typeof readClose === "string") throw new Error(readClose);
		closed = readClose;
		const readDeviations = deviationsOf(fields.deviations);
		if (typeof readDeviations === "string") throw new Error(readDeviations);
		deviations = readDeviations;
		const readNotes = notesOf(fields.notes);
		if (typeof readNotes === "string") throw new Error(readNotes);
		notes = readNotes;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		// The field a name in the message starts with is the one to point at, e.g. `approved.by`.
		const field = LEDGER_KEYS.find((key) => message.includes(`\`${key}`));
		return {
			ok: false,
			error: { line: field === undefined ? start : lineOfField(start, json, field), field, message },
		};
	}
	const id = fields.id === undefined ? undefined : countAt(fields.id, "id");
	if (typeof id === "string")
		return { ok: false, error: { line: lineOfField(start, json, "id"), field: "id", message: id } };
	let card: string | undefined;
	try {
		card = nameAt(fields.card, "card");
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { ok: false, error: { line: lineOfField(start, json, "card"), field: "card", message } };
	}
	return {
		ok: true,
		marker,
		ledger: {
			schema: LEDGER_SCHEMA,
			revision,
			sections,
			deviations: deviations ?? [],
			...(id === undefined ? {} : { id }),
			...(card === undefined ? {} : { card }),
			...(approved === undefined ? {} : { approved }),
			...(closed === undefined ? {} : { closed }),
			...(notes === undefined ? {} : { notes }),
		},
	};
}

/** One record as JSON, in the key order this format writes and reads. */
function ordered(ledger: PlanLedger): Record<string, unknown> {
	return {
		schema: LEDGER_SCHEMA,
		...(ledger.id === undefined ? {} : { id: ledger.id }),
		...(ledger.card === undefined ? {} : { card: ledger.card }),
		revision: ledger.revision,
		sections: Object.fromEntries(Object.entries(ledger.sections).sort(([left], [right]) => left.localeCompare(right))),
		...(ledger.approved === undefined
			? {}
			: {
					approved: {
						at: ledger.approved.at,
						...(ledger.approved.by === undefined ? {} : { by: ledger.approved.by }),
						sections: Object.fromEntries(
							Object.entries(ledger.approved.sections).sort(([left], [right]) => left.localeCompare(right)),
						),
					},
				}),
		...(ledger.closed === undefined
			? {}
			: {
					closed: {
						at: ledger.closed.at,
						...(ledger.closed.by === undefined ? {} : { by: ledger.closed.by }),
						...(ledger.closed.merge === undefined ? {} : { merge: ledger.closed.merge }),
						unproven: ledger.closed.unproven,
					},
				}),
		deviations: ledger.deviations,
		// Only when a note exists: a plan without one keeps a key set every build knows, and the
		// version this build writes is unchanged. A file that carries a note is refused by an older
		// build *by name* (`unknownKey`), loudly and without stripping it — the cost this card states.
		...(ledger.notes === undefined || ledger.notes.length === 0
			? {}
			: {
					notes: ledger.notes.map((note) => ({
						at: note.at,
						section: note.section,
						...(note.quote === undefined ? {} : { quote: note.quote }),
						text: note.text,
						...(note.resolved === undefined ? {} : { resolved: note.resolved }),
					})),
				}),
	};
}

/**
 * The ledger as the file carries it: the marker, then one JSON comment.
 *
 * Section keys are sorted, so the same ledger is the same bytes and a refinement's diff shows
 * the digests that moved rather than a reordering. Nothing else is sorted: an approval and a
 * close are facts in the order the format declares, and a deviation's order is the order it
 * happened.
 */
export function renderLedger(ledger: PlanLedger): string {
	const json = JSON.stringify(ordered(ledger), null, 2);
	return `${LEDGER_MARKER}\n${json}\n-->\n`;
}
