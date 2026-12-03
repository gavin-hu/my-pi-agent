/**
 * A plan's ledger (pure): the machine's half of the file, and only that.
 *
 * A schema-2 plan is markdown a person reads, then one HTML comment a machine writes. The
 * comment is where a digest, a revision, an approval and a close can live without a renderer
 * showing them and without a reviewer reading YAML: it sits last, so an edit to the plan's
 * words never rewrites it, and it holds nothing a person reads as prose.
 *
 * The encoding is plain JSON with a fixed key order rather than the schema-1 YAML subset,
 * because nothing here is hand-edited — every write regenerates the comment whole. So the only
 * reader that matters is `readLedger` and the only writer is `renderLedger`, and `renderLedger`
 * emits only what `readLedger` reads: the round trip is a test, not a hope.
 *
 * This is not `record.ts`. That module is the schema-1 block, kept so a plan already on disk
 * still opens; this one is written for every plan a build from here on saves.
 */

import type { PlanComment } from "./record.ts";

/** The one schema whose plan file this build writes. */
export const LEDGER_SCHEMA = 2;
/** Hex characters a section digest keeps: enough to name a revision's change, small enough to read. */
export const DIGEST_LENGTH = 7;
/** The line that announces the ledger, so a person reading raw text knows not to touch it. */
export const LEDGER_MARKER = "<!-- plan-ledger: machine-written, do not edit -->";

/** What an approval covers: the digest of every signed section, and who took it when. */
export interface LedgerApproval {
	/** ISO instant the signature was taken. */
	at: string;
	/** The session that signed, when it had a name. Absent: the record did not say. */
	by?: string;
	/** Section key to digest, as the plan read when it was approved. */
	sections: Record<string, string>;
}

/** What a close answered: which checks a person left unproven, and when. */
export interface LedgerClose {
	at: string;
	by?: string;
	/** 1-based numbers of the `## Verification` items left unproven. */
	unproven: number[];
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
	 * The field notes written from the review page, in the order they were made.
	 *
	 * A note is prose a person reads, in a block that holds nothing a person reads as prose: the
	 * exception is deliberate and it is not the first — a deviation's `did` and `because` are prose
	 * too. The alternative was the schema-1 record's list, which this build no longer writes.
	 */
	comments?: PlanComment[];
}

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
	"comments",
] as const;

/** Whether this text ends in a ledger at all: the marker is the only promise a plan makes. */
export function hasLedger(text: string): boolean {
	return text.includes(LEDGER_MARKER);
}

/** A digest as this format writes one. */
const DIGEST = new RegExp(`^[0-9a-f]{${DIGEST_LENGTH}}$`);

/**
 * The ledger's lines of a plan file: from the marker's line to the last `-->` it closes with.
 *
 * The last occurrence, not the first: `did` and `because` hold prose, and prose may contain
 * `-->`. Nothing follows the real closer, so the last one is it.
 */
/**
 * The ledger's JSON of a plan file: from the marker's line to the `-->` that closes it.
 *
 * The last `-->`, not the first: `did` and `because` hold prose, and prose may contain `-->`.
 * Nothing follows the real closer, so the last one is it.
 */
function region(text: string, at: number, end: number): { marker: number; start: number; json: string } | undefined {
	const chunk = text.slice(at, end);
	const open = chunk.indexOf("{");
	const close = chunk.lastIndexOf("}");
	if (open < 0 || close < open) return undefined;
	const before = text.slice(0, at + open);
	return {
		marker: text.slice(0, at).split("\n").length - 1,
		start: before.split("\n").length,
		json: chunk.slice(open, close + 1),
	};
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

/** A map of section key to digest, or the field whose value is not one. */
function digestsOf(value: unknown): Record<string, string> | string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "`sections` must be a map";
	const found: Record<string, string> = {};
	for (const [key, digest] of Object.entries(value)) {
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

/** The close, when the file carries one: when, by whom, and which checks stayed open. */
function closeOf(value: unknown): LedgerClose | string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "`closed` must be a map";
	const fields = value as Record<string, unknown>;
	if (typeof fields.at !== "string" || fields.at.trim() === "") return "`closed.at` must be an ISO instant";
	const unproven = fields.unproven;
	if (!Array.isArray(unproven)) return "`closed.unproven` must be a list";
	for (const index of unproven) {
		const checked = countAt(index, "closed.unproven");
		if (typeof checked === "string") return checked;
	}
	const by = nameAt(fields.by, "closed.by");
	return {
		at: fields.at,
		unproven: unproven as number[],
		...(by === undefined ? {} : { by }),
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
 * The field notes, when the file carries ones: the record's list, read the same way.
 *
 * `field` names a promise band the page draws and `index` names which row of it, so a note sits
 * where a reader saw the row it is about. `author` is who wrote it and is never absent — an empty
 * one is the owner — and `resolved` is the settlement a reviewer can leave, kept as the record
 * keeps it.
 */
function commentsOf(value: unknown): PlanComment[] | string | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) return "`comments` must be a list";
	const found: PlanComment[] = [];
	for (const [at, item] of value.entries()) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return `\`comments[${at}]\` must be a map`;
		const fields = item as Record<string, unknown>;
		if (typeof fields.field !== "string" || fields.field.trim() === "")
			return `\`comments[${at}].field\` must name a field`;
		if (typeof fields.text !== "string" || fields.text.trim() === "")
			return `\`comments[${at}].text\` must say what it says`;
		if (typeof fields.author !== "string") return `\`comments[${at}].author\` must be a name`;
		if (
			fields.index !== undefined &&
			(typeof fields.index !== "number" || !Number.isInteger(fields.index) || fields.index < 0)
		)
			return `\`comments[${at}].index\` must be a whole number`;
		if (fields.resolved !== undefined && typeof fields.resolved !== "boolean")
			return `\`comments[${at}].resolved\` must be true or false`;
		found.push({
			field: fields.field,
			...(fields.index === undefined ? {} : { index: fields.index as number }),
			author: fields.author,
			text: fields.text,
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
	const at = text.indexOf(LEDGER_MARKER);
	if (at < 0) {
		return {
			ok: false,
			error: { line: 1, message: "the plan has no ledger: a schema-2 plan ends in its machine block" },
		};
	}
	const markerLine = text.slice(0, at).split("\n").length;
	// The closer must come after the block it closes: a file cut off mid-write still holds the
	// marker, and the marker's own `-->` must not be mistaken for the ledger's.
	const end = text.lastIndexOf("-->");
	const open = text.lastIndexOf("{");
	if (end < at || open < 0 || end < open) {
		return {
			ok: false,
			error: { line: markerLine, message: "the ledger is not closed: a schema-2 plan ends its block with `-->`" },
		};
	}
	const found = region(text, at, end);
	if (found === undefined) {
		return { ok: false, error: { line: markerLine, message: "the ledger is not readable JSON: it holds no `{ … }`" } };
	}
	const { marker, start, json } = found;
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
				message: `this ledger is schema ${String(fields.schema)}; this build writes and reads schema ${LEDGER_SCHEMA}`,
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
	let comments: PlanComment[] | undefined;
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
		const readComments = commentsOf(fields.comments);
		if (typeof readComments === "string") throw new Error(readComments);
		comments = readComments;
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
			...(comments === undefined ? {} : { comments }),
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
						unproven: ledger.closed.unproven,
					},
				}),
		deviations: ledger.deviations,
		// Only when a note exists: a plan without one keeps a key set every build knows, and the
		// version this build writes is unchanged. A file that carries a note is refused by an older
		// build *by name* (`unknownKey`), loudly and without stripping it — the cost stated in the card.
		...(ledger.comments === undefined || ledger.comments.length === 0
			? {}
			: {
					comments: ledger.comments.map((comment) => ({
						field: comment.field,
						...(comment.index === undefined ? {} : { index: comment.index }),
						author: comment.author,
						text: comment.text,
						...(comment.resolved === undefined ? {} : { resolved: comment.resolved }),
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
	return `${LEDGER_MARKER}\n<!--\n${json}\n-->\n`;
}
