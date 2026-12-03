/**
 * The plan record's codec (pure): the promise block at the top of a plan file.
 *
 * A plan is a YAML block above a markdown body. The block holds the four things a
 * person agrees to — `outcome`, `checks`, `not_doing`, `alternatives` — plus the
 * bookkeeping of an approval (`revision`, `approved`, `deviations`) and the field
 * comments YAML cannot carry as blockquotes. Everything a person reads at length
 * stays in the body, where the model writes best and where a heading is
 * navigation rather than meaning.
 *
 * The subset is deliberate, not a YAML implementation: top-level scalars, lists of
 * scalars, lists of block or flow maps, and nothing else. A line the codec cannot
 * place is refused with its source line and field, because a plan whose promise is
 * half-read is worse than one that will not load. `renderRecord` writes only what
 * `parseRecord` reads, so a round trip is the test that keeps the pair honest.
 */

import { createHash } from "node:crypto";

/** The format this build writes; an unknown one is refused rather than guessed. */
export const RECORD_VERSION = 1;
/** Hex characters kept from the promise digest: short enough to read beside a revision. */
export const PROMISE_HASH_LENGTH = 7;

/** One thing that must be true when the change is done. */
export interface PlanCheck {
	/** The claim, in the words a person would check it by. */
	claim: string;
	/** The command that shows it, when one can. Absent means the person judges it. */
	run?: string;
}

/** One approach that was not taken, and what was taken instead. */
export interface PlanAlternative {
	chose: string;
	over?: string;
	because: string;
}

/** A note on a promise field, which YAML cannot hold as a blockquote. */
export interface PlanComment {
	/** The field it is about, e.g. `outcome` or `checks`. */
	field: string;
	/** The 0-based item, for a field that holds a list. */
	index?: number;
	author: string;
	text: string;
	resolved?: boolean;
}

/** Something that changed after approval, and why: a step, or a check the close left unproven. */
export interface PlanDeviation {
	/** The 1-based step it is about. Absent when the note is about a check. */
	step?: number;
	did: string;
	because: string;
}

/** What an approval covers: the promise's digest, and when it was taken. */
export interface PlanApproval {
	at: string;
	promises: string;
}

/** The part of a record a person agrees to, and the only part the digest covers. */
export interface PlanPromise {
	outcome: string;
	checks: PlanCheck[];
	not_doing: string[];
	alternatives: PlanAlternative[];
}

/** One plan file's promise block. */
export interface PlanRecord extends PlanPromise {
	plan: number;
	revision: number;
	approved?: PlanApproval;
	deviations: PlanDeviation[];
	comments: PlanComment[];
}

/** Where a block could not be read: a source line, the field it was under, and why. */
export interface RecordError {
	/** 1-based line in the file the caller was given. */
	line: number;
	field?: string;
	message: string;
}

/** The result of reading a file: its record and body, or the line to fix. */
export type RecordRead = { ok: true; record: PlanRecord; body: string } | { ok: false; error: RecordError };

/** Every key the block may hold, so an unknown one is named against this list. */
export const RECORD_KEYS = [
	"plan",
	"outcome",
	"checks",
	"not_doing",
	"alternatives",
	"revision",
	"approved",
	"deviations",
	"comments",
] as const;

/** A rendered band line: the text, and what kind of prompt it came from. */
export interface BandLine {
	kind: "outcome" | "check" | "run" | "exclusion" | "alternative" | "over" | "because" | "gap";
	text: string;
	/** The 0-based item, for the kinds that have one. */
	index?: number;
}

/** A block line with what it held, before the field's own reader runs. */
interface BlockKey {
	key: string;
	line: number;
	scalar?: string;
	items?: BlockItem[];
}

/** One list item: a bare scalar, or the keys of a map item. */
interface BlockItem {
	line: number;
	scalar?: string;
	values?: Map<string, { value: string; line: number }>;
}

/** The block's first line, and the line that closes it. */
const BLOCK_OPEN = /^---\s*$/;

/**
 * Whether a file opens with the schema-1 promise block's fence.
 *
 * Exported because a reader deciding which schema a file is in asks the same question this
 * module answers when it parses one: two answers would be two rules for one file.
 */
export function opensPromiseBlock(content: string): boolean {
	return BLOCK_OPEN.test(content.split("\n")[0] ?? "");
}
/** A `key: value` at the block's own indentation. */
const KEY_LINE = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/;
/** An indented list item, scalar (`- x`) or the first key of a map (`- claim: x`). */
const ITEM_LINE = /^\s+-(?:\s+(.*))?$/;
/** A map item's later keys. */
const VALUE_LINE = /^\s+([A-Za-z_][\w-]*):(?:\s+(.*))?$/;

function refuse(line: number, message: string, field?: string): { ok: false; error: RecordError } {
	return { ok: false, error: field === undefined ? { line, message } : { line, field, message } };
}

/** The text a scalar carries: a JSON string when quoted, else the raw trimmed text. */
function scalarOf(raw: string | undefined, line: number, field?: string): string | RecordError {
	const text = (raw ?? "").trim();
	if (text.startsWith('"')) {
		try {
			return JSON.parse(text);
		} catch {
			return { line, field, message: "unterminated or malformed quoted value" };
		}
	}
	return text;
}

function isError(value: string | RecordError): value is RecordError {
	return typeof value !== "string";
}

/** A map item's keys, from `k: v` pairs, with flow-map syntax (`{ a: x, b: y }`) accepted. */
function flowValues(text: string): Array<[string, string]> {
	const inner = text.trim().replace(/^\{/, "").replace(/\}$/, "").trim();
	if (inner === "") return [];
	return inner.split(",").map((part) => {
		const at = part.indexOf(":");
		if (at < 0) return [part.trim(), ""] as [string, string];
		return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as [string, string];
	});
}

/** Read one block into its keys and items, or the first line that would not place. */
function readBlock(lines: readonly string[]): { ok: true; keys: BlockKey[] } | { ok: false; error: RecordError } {
	const keys: BlockKey[] = [];
	const seen = new Set<string>();
	let index = 0;

	while (index < lines.length) {
		const line = lines[index];
		const lineNumber = index + 2;
		if (line.trim() === "") {
			index++;
			continue;
		}
		if (line.startsWith(" ") || line.startsWith("\t")) {
			return refuse(lineNumber, "expected a top-level `key: value`; this line is indented");
		}
		const match = line.match(KEY_LINE);
		if (!match) return refuse(lineNumber, "expected `key: value`, or `key:` for a list");
		const [, key, rest] = match;
		if (seen.has(key)) return refuse(lineNumber, `\`${key}\` appears twice in the block`, key);
		seen.add(key);
		index++;

		if (rest !== undefined && rest.trim() !== "") {
			const scalar = scalarOf(rest, lineNumber, key);
			if (isError(scalar)) return { ok: false, error: scalar };
			keys.push({ key, line: lineNumber, scalar });
			continue;
		}

		const items: BlockItem[] = [];
		let item: BlockItem | undefined;
		// `[]` is how an empty list is spelled, so a renderer and its reader agree on one form.
		if ((lines[index] ?? "").trim() === "[]") {
			index++;
			keys.push({ key, line: lineNumber, items });
			continue;
		}
		while (index < lines.length) {
			const next = lines[index];
			if (next.trim() === "" || (!next.startsWith(" ") && !next.startsWith("\t"))) break;
			const itemNumber = index + 2;
			const itemMatch = next.match(ITEM_LINE);
			if (itemMatch) {
				const body = (itemMatch[1] ?? "").trim();
				// A quoted item is one value, never a `key: value`: the writer quotes any value
				// containing `:`, so a colon inside the quotes is text rather than a split.
				const isQuoted = body.startsWith('"');
				if (body.startsWith("{")) {
					const values = new Map<string, { value: string; line: number }>();
					for (const [name, value] of flowValues(body)) {
						const scalar = scalarOf(value, itemNumber, key);
						if (isError(scalar)) return { ok: false, error: scalar };
						values.set(name, { value: scalar, line: itemNumber });
					}
					items.push({ line: itemNumber, values });
					item = undefined;
				} else if (!isQuoted && /:(\s|$)/.test(body)) {
					const at = body.indexOf(":");
					const name = body.slice(0, at).trim();
					const scalar = scalarOf(body.slice(at + 1), itemNumber, key);
					if (isError(scalar)) return { ok: false, error: scalar };
					const values = new Map([[name, { value: scalar, line: itemNumber }]]);
					item = { line: itemNumber, values };
					items.push(item);
				} else {
					const scalar = scalarOf(body, itemNumber, key);
					if (isError(scalar)) return { ok: false, error: scalar };
					items.push({ line: itemNumber, scalar });
					item = undefined;
				}
				index++;
				continue;
			}
			const valueMatch = next.match(VALUE_LINE);
			if (!valueMatch || item?.values === undefined) {
				return refuse(itemNumber, "expected `- value` or `- key: value` under the list", key);
			}
			const scalar = scalarOf(valueMatch[2], itemNumber, key);
			if (isError(scalar)) return { ok: false, error: scalar };
			item.values.set(valueMatch[1], { value: scalar, line: itemNumber });
			index++;
		}
		keys.push({ key, line: lineNumber, items });
	}
	return { ok: true, keys };
}

/** The block's scalar keys as text, refusing a list where a scalar belongs. */
function scalarField(keys: readonly BlockKey[], name: string): string | undefined | RecordError {
	const found = keys.find((entry) => entry.key === name);
	if (found === undefined) return undefined;
	if (found.scalar === undefined)
		return { line: found.line, field: name, message: `\`${name}\` is a list; it takes one value` };
	return found.scalar;
}

/** One list field's items, refusing a scalar where a list belongs. */
function listField(keys: readonly BlockKey[], name: string): BlockItem[] | undefined | RecordError {
	const found = keys.find((entry) => entry.key === name);
	if (found === undefined) return undefined;
	if (found.items === undefined) return { line: found.line, field: name, message: `\`${name}\` takes a list` };
	return found.items;
}

/** A key every item of a list owes; absent or empty is a refusal at the item's line. */
function requireString(item: BlockItem, name: string, field: string): string | RecordError {
	const held = item.values?.get(name);
	if (held === undefined) return { line: item.line, field, message: `an item of \`${field}\` has no \`${name}\`` };
	if (held.value === "") return { line: held.line, field, message: `\`${field}.${name}\` is empty` };
	return held.value;
}

/** A key an item may carry. */
function maybeKey(item: BlockItem, name: string, field: string): string | undefined | RecordError {
	const held = item.values?.get(name);
	if (held === undefined) return undefined;
	if (held.value === "") return { line: held.line, field, message: `\`${field}.${name}\` is empty` };
	return held.value;
}

/** Numbers are read as text in the block, so a non-integer is refused where it was written. */
function numberAt(text: string, line: number, field: string): number | RecordError {
	if (!/^\d+$/.test(text.trim())) return { line, field, message: `\`${field}\` takes a whole number` };
	return Number(text.trim());
}

/** The keys each list item may carry, so a stray one is refused where it was written. */
const ITEM_KEYS: Readonly<Record<string, readonly string[]>> = {
	checks: ["claim", "run"],
	alternatives: ["chose", "over", "because"],
	deviations: ["step", "did", "because"],
	comments: ["field", "index", "author", "text", "resolved"],
};

/** The first key an item carries that its field does not take. */
function strayKey(item: BlockItem, field: string): RecordError | undefined {
	const allowed = ITEM_KEYS[field] ?? [];
	for (const [name, held] of item.values ?? []) {
		if (allowed.includes(name)) continue;
		return { line: held.line, field, message: `\`${field}\` takes ${allowed.join(", ")}; \`${name}\` is not one` };
	}
	return undefined;
}

function checksOf(items: readonly BlockItem[]): PlanCheck[] | RecordError {
	const checks: PlanCheck[] = [];
	for (const item of items) {
		const stray = strayKey(item, "checks");
		if (stray !== undefined) return stray;
		const claim = requireString(item, "claim", "checks");
		if (typeof claim !== "string") return claim;
		const run = maybeKey(item, "run", "checks");
		if (run !== undefined && typeof run !== "string") return run;
		checks.push(run === undefined ? { claim } : { claim, run });
	}
	return checks;
}

function alternativesOf(items: readonly BlockItem[]): PlanAlternative[] | RecordError {
	const alternatives: PlanAlternative[] = [];
	for (const item of items) {
		const stray = strayKey(item, "alternatives");
		if (stray !== undefined) return stray;
		const chose = requireString(item, "chose", "alternatives");
		if (typeof chose !== "string") return chose;
		const because = requireString(item, "because", "alternatives");
		if (typeof because !== "string") return because;
		const over = maybeKey(item, "over", "alternatives");
		if (over !== undefined && typeof over !== "string") return over;
		alternatives.push(over === undefined ? { chose, because } : { chose, over, because });
	}
	return alternatives;
}

function deviationsOf(items: readonly BlockItem[]): PlanDeviation[] | RecordError {
	const deviations: PlanDeviation[] = [];
	for (const item of items) {
		const stray = strayKey(item, "deviations");
		if (stray !== undefined) return stray;
		const step = item.values?.get("step");
		let number: number | undefined;
		if (step !== undefined) {
			const read = numberAt(step.value, step.line, "deviations.step");
			if (typeof read !== "number") return read;
			number = read;
		}
		const did = requireString(item, "did", "deviations");
		if (typeof did !== "string") return did;
		const because = requireString(item, "because", "deviations");
		if (typeof because !== "string") return because;
		deviations.push(number === undefined ? { did, because } : { step: number, did, because });
	}
	return deviations;
}

function commentsOf(items: readonly BlockItem[]): PlanComment[] | RecordError {
	const comments: PlanComment[] = [];
	for (const item of items) {
		const stray = strayKey(item, "comments");
		if (stray !== undefined) return stray;
		const field = requireString(item, "field", "comments");
		if (typeof field !== "string") return field;
		const author = requireString(item, "author", "comments");
		if (typeof author !== "string") return author;
		const comment = requireString(item, "text", "comments");
		if (typeof comment !== "string") return comment;
		const indexAt = item.values?.get("index");
		let index: number | undefined;
		if (indexAt !== undefined) {
			const number = numberAt(indexAt.value, indexAt.line, "comments.index");
			if (typeof number !== "number") return number;
			index = number;
		}
		const resolvedAt = item.values?.get("resolved");
		let resolved: boolean | undefined;
		if (resolvedAt !== undefined) {
			if (resolvedAt.value !== "true" && resolvedAt.value !== "false") {
				return { line: resolvedAt.line, field: "comments", message: "`comments.resolved` is `true` or `false`" };
			}
			resolved = resolvedAt.value === "true";
		}
		comments.push({
			field,
			...(index === undefined ? {} : { index }),
			author,
			text: comment,
			...(resolved === undefined ? {} : { resolved }),
		});
	}
	return comments;
}

function stringsOf(items: readonly BlockItem[], field: string): string[] | RecordError {
	const values: string[] = [];
	for (const item of items) {
		if (item.scalar === undefined) return { line: item.line, field, message: `\`${field}\` takes one line per item` };
		if (item.scalar === "") return { line: item.line, field, message: `an item of \`${field}\` is empty` };
		values.push(item.scalar);
	}
	return values;
}

/** A block's approval, which is a map of two scalars. */
function approvalOf(keys: readonly BlockKey[]): PlanApproval | undefined | RecordError {
	const found = keys.find((entry) => entry.key === "approved");
	if (found === undefined) return undefined;
	if (found.items !== undefined || found.scalar === undefined) {
		return { line: found.line, field: "approved", message: "`approved` is `{ at: …, promises: … }`" };
	}
	const at = found.scalar;
	const flow = scalarOf(at, found.line, "approved");
	if (isError(flow)) return flow;
	if (!flow.trim().startsWith("{")) {
		return { line: found.line, field: "approved", message: "`approved` is `{ at: …, promises: … }`" };
	}
	const values = new Map<string, string>();
	for (const [name, value] of flowValues(flow)) {
		const scalar = scalarOf(value, found.line, "approved");
		if (isError(scalar)) return scalar;
		values.set(name, scalar);
	}
	const when = values.get("at");
	const promises = values.get("promises");
	if (when === undefined || promises === undefined) {
		return { line: found.line, field: "approved", message: "`approved` needs `at` and `promises`" };
	}
	return { at: when, promises };
}

/**
 * Read a plan file into its record and its body.
 *
 * A file whose first line is not `---` has no block, which is a refusal rather than
 * an empty promise: a plan an approval would cover has to say what it covers.
 */
export function parseRecord(content: string): RecordRead {
	const lines = content.split("\n");
	if (!BLOCK_OPEN.test(lines[0] ?? "")) {
		return refuse(1, "a plan starts with `---`, the promise block's first line");
	}
	let close = -1;
	for (let index = 1; index < lines.length; index++) {
		if (BLOCK_OPEN.test(lines[index])) {
			close = index;
			break;
		}
	}
	if (close < 0) return refuse(1, "the promise block is not closed: add a `---` line");

	const read = readBlock(lines.slice(1, close));
	if (!read.ok) return read;
	const { keys } = read;
	for (const entry of keys) {
		if (!(RECORD_KEYS as readonly string[]).includes(entry.key)) {
			return refuse(
				entry.line,
				`\`${entry.key}\` is not a promise key; the block takes ${RECORD_KEYS.join(", ")}`,
				entry.key,
			);
		}
	}

	const version = scalarField(keys, "plan");
	if (typeof version !== "string" && version !== undefined) return { ok: false, error: version };
	const plan = version === undefined ? 0 : numberAt(version, 2, "plan");
	if (typeof plan !== "number") return { ok: false, error: plan };
	if (plan !== RECORD_VERSION) {
		return refuse(2, `this plan is format ${plan}; this build reads format ${RECORD_VERSION}`, "plan");
	}

	const outcome = scalarField(keys, "outcome");
	if (typeof outcome !== "string") {
		if (outcome !== undefined) return { ok: false, error: outcome };
		return refuse(1, "a plan has no `outcome`: one sentence saying what the change delivers", "outcome");
	}

	const checkItems = listField(keys, "checks");
	if (!Array.isArray(checkItems))
		return { ok: false, error: checkItems ?? { line: 1, field: "checks", message: "a plan has no `checks`" } };
	const checks = checksOf(checkItems);
	if (!Array.isArray(checks)) return { ok: false, error: checks };

	const notDoingItems = listField(keys, "not_doing");
	if (notDoingItems === undefined)
		return { ok: false, error: { line: 1, field: "not_doing", message: "a plan has no `not_doing`" } };
	if (!Array.isArray(notDoingItems)) return { ok: false, error: notDoingItems };
	const notDoing = stringsOf(notDoingItems, "not_doing");
	if (!Array.isArray(notDoing)) return { ok: false, error: notDoing };

	const alternativeItems = listField(keys, "alternatives") ?? [];
	if (!Array.isArray(alternativeItems)) return { ok: false, error: alternativeItems };
	const alternatives = alternativesOf(alternativeItems);
	if (!Array.isArray(alternatives)) return { ok: false, error: alternatives };

	const revisionText = scalarField(keys, "revision");
	if (typeof revisionText !== "string") {
		if (revisionText !== undefined) return { ok: false, error: revisionText };
		return refuse(1, "a plan has no `revision`", "revision");
	}
	const revision = numberAt(revisionText, 1, "revision");
	if (typeof revision !== "number") return { ok: false, error: revision };

	const approved = approvalOf(keys);
	if (approved !== undefined && "message" in approved) return { ok: false, error: approved };

	const deviationItems = listField(keys, "deviations") ?? [];
	if (!Array.isArray(deviationItems)) return { ok: false, error: deviationItems };
	const deviations = deviationsOf(deviationItems);
	if (!Array.isArray(deviations)) return { ok: false, error: deviations };

	const commentItems = listField(keys, "comments") ?? [];
	if (!Array.isArray(commentItems)) return { ok: false, error: commentItems };
	const comments = commentsOf(commentItems);
	if (!Array.isArray(comments)) return { ok: false, error: comments };

	return {
		ok: true,
		record: {
			plan,
			outcome,
			checks,
			not_doing: notDoing,
			alternatives,
			revision,
			...(approved === undefined ? {} : { approved }),
			deviations,
			comments,
		},
		body: lines.slice(close + 1).join("\n"),
	};
}

/** The promise's text, in a fixed order, so the digest changes only when it changes. */
function promisesText(promise: PlanPromise): string {
	return [
		promise.outcome,
		...promise.checks.map((check) => `${check.claim}\u0000${check.run ?? ""}`),
		...promise.not_doing,
		...promise.alternatives.map((entry) => `${entry.chose}\u0000${entry.over ?? ""}\u0000${entry.because}`),
	].join("\u0001");
}

/**
 * The digest an approval covers: the promise and nothing else, so re-planning the
 * steps does not read as a different plan.
 */
export function promisesHash(promise: PlanPromise): string {
	return createHash("sha256").update(promisesText(promise)).digest("hex").slice(0, PROMISE_HASH_LENGTH);
}

/**
 * The bands a review shows, above the body: one line per promise item, in the order
 * a person judges them. Both surfaces draw these lines and only paint them, so the
 * terminal and the page cannot word the promise differently.
 *
 * A command is its own row under the claim it would prove, and an alternative is
 * three rows — the choice, the approach it was chosen over, and the reason — so a
 * reader meets each as its own fact rather than as one line a surface has to clip.
 */
export function bands(promise: PlanPromise): BandLine[] {
	const lines: BandLine[] = [{ kind: "outcome", text: promise.outcome }];
	promise.checks.forEach((check, index) => {
		lines.push({ kind: "check", text: check.claim, index });
		if (check.run !== undefined) lines.push({ kind: "run", text: check.run, index });
	});
	for (const item of promise.not_doing) lines.push({ kind: "exclusion", text: item });
	promise.alternatives.forEach((alternative, index) => {
		lines.push({ kind: "alternative", text: alternative.chose, index });
		// The rejected approach and its reason are rows of their own: one concatenated
		// string put the `because` past the end of whatever column a surface had left.
		if (alternative.over !== undefined) lines.push({ kind: "over", text: alternative.over, index });
		lines.push({ kind: "because", text: alternative.because, index });
	});
	return lines;
}
