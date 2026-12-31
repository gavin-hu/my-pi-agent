/**
 * Pure report text for the memory tool, the `/memory` command, and the picker.
 *
 * No terminal access and no theme; callers apply colors. Recall planning lives in `recall.ts` so
 * the byte-budget rules and the presentation stay separate.
 */

import { ARROW, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { isExpired, kindOf, noteHandle, plainClip, type NoteProblem } from "./record.ts";
import { noteFacts, recallOrder, type InjectionPlan } from "./recall.ts";
import type { MemoryDetails } from "./schema.ts";
import type { MemoryEntries, MemoryNote, MemoryScope } from "./types.ts";

/** Notes listed per scope in an unexpanded result or the command notice. */
const LIST_CAP = 12;

export function scopeLabel(scope: MemoryScope): string {
	return scope === "global" ? "global" : "project";
}

/**
 * One-line body for the transcript call renderer; the renderer owns the styled
 * `memory ` title and the streaming marker. Returns an empty body for a call
 * with no known action, while the arguments are still streaming.
 */
export function formatCallText(args: {
	action?: unknown;
	text?: unknown;
	note?: unknown;
	to?: unknown;
	first?: unknown;
	second?: unknown;
	merged?: unknown;
	key?: unknown;
	kind?: unknown;
	scope?: unknown;
}): string {
	const action = typeof args.action === "string" ? args.action.toLowerCase() : "";
	if (action === "list") return `${ARROW} list`;
	if (action !== "add" && action !== "forget" && action !== "update" && action !== "merge") return "";
	const scope = scopeLabel(args.scope === "global" ? "global" : "project");
	if (action === "merge") {
		const first = typeof args.first === "string" ? args.first.trim() : "";
		const second = typeof args.second === "string" ? args.second.trim() : "";
		const merged = typeof args.merged === "string" ? args.merged.trim() : "";
		if (!first) return `${ARROW} merge (${scope})`;
		if (!second || !merged) return `${ARROW} merge (${scope}): ${first}`;
		return `${ARROW} merge (${scope}): ${first} + ${second}${SEPARATORS.arrow}${merged}`;
	}
	// `add` writes a note; the other verbs name a stored note by its text, so the role picks the field.
	const body = action === "add" ? args.note : args.text;
	const text = typeof body === "string" ? body.trim() : "";
	const key = typeof args.key === "string" ? args.key.trim() : "";
	if (action === "add" && key !== "") return `${ARROW} add (${scope}) ${key}: ${text}`;
	if (action === "update") {
		const to = typeof args.to === "string" ? args.to.trim() : "";
		if (!text) return `${ARROW} update (${scope})`;
		return to ? `${ARROW} update (${scope}): ${text}${SEPARATORS.arrow}${to}` : `${ARROW} update (${scope}): ${text}`;
	}
	return text ? `${ARROW} ${action} (${scope}): ${text}` : `${ARROW} ${action} (${scope})`;
}

/** One note as a listing line: its handle, its text, and where recall puts it. */
export function noteRow(note: MemoryNote): string {
	const kind = kindOf(note);
	const parts = [noteHandle(note)];
	if (kind !== "fact") parts.push(`(${kind})`);
	if (note.key !== undefined) parts.push(`key: ${note.key}`);
	return parts.join(" · ");
}

function listLines(label: string, list: readonly string[], expanded: boolean): string[] {
	if (list.length === 0) return [`${label}: none`];
	const shown = expanded ? list : list.slice(0, LIST_CAP);
	const lines = [`${label} (${list.length}):`, ...shown.map((row) => `- ${row}`)];
	if (shown.length < list.length) lines.push(`- (+${list.length - shown.length} more)`);
	return lines;
}

/** What the picker says after a merge, an update or a forget, once the store has answered. */
export function mutationNotice(verb: "merge" | "update" | "forget", changed: boolean, scope: MemoryScope): string {
	const label = scopeLabel(scope);
	if (verb === "merge") return changed ? `Merged 2 ${label} notes.` : "Those notes are no longer both here.";
	if (verb === "forget") return changed ? `Forgot ${label} note.` : "That note was already gone.";
	return changed ? `Updated ${label} note.` : "That note is no longer here.";
}

/** Model-facing result text; `hint` is the rendered expand affordance for a capped collapsed list. */
export function formatResultText(details: MemoryDetails, expanded = false, hint = ""): string {
	if (details.error) return `Error: ${details.error}`;
	switch (details.action) {
		case "list": {
			const lines = [
				`Memory (${details.project.length} project, ${details.global.length} global).`,
				...listLines("project", details.project, expanded),
				...listLines("global", details.global, expanded),
			];
			if (hint !== "" && !expanded) {
				const more = lines.findLastIndex((line) => line.startsWith("- (+"));
				if (more >= 0) lines[more] += ` ${hint}`;
			}
			return lines.join("\n");
		}
		case "add":
			if (details.superseded !== undefined) return supersededText(details);
			if (details.changed) {
				// The call line already names the note, so the result confirms the write and names
				// the handle the next call can use — the counts are a stat nobody acts on.
				return `Added to ${scopeLabel(details.scope)} memory${handleSuffix(details)}`;
			}
			if (details.existing !== undefined && details.existing !== details.entry) {
				return `Already in ${scopeLabel(details.scope)} memory (near-duplicate)`;
			}
			return `Already in ${scopeLabel(details.scope)} memory`;
		case "update":
			if (details.changed) {
				// A write confirms itself and names the handle the next call can use — the counts are
				// the stat nobody acts on here, exactly as in `add` above.
				return `Updated ${scopeLabel(details.scope)} memory${handleSuffix(details)}`;
			}
			return `Already set in ${scopeLabel(details.scope)} memory: ${details.entry ?? ""}`;
		case "forget":
			return `Removed from ${scopeLabel(details.scope)} memory`;
		case "merge":
			// A merge that changed nothing is refused before this is built — the tool answers with
			// an error carrying the notes, and `error` is read above the switch.
			return `Merged 2 ${scopeLabel(details.scope)} notes${handleSuffix(details)}`;
	}
}

/** What an `add` that landed on a live key says: the record, and the value it replaced. */
function supersededText(details: MemoryDetails): string {
	const replaced = details.superseded;
	const head = `Superseded ${scopeLabel(details.scope)} memory${details.key === undefined ? "" : ` "${details.key}"`}${handleSuffix(details)}`;
	if (replaced === undefined) return head;
	const who = replaced.by === undefined ? "" : ` (${replaced.by})`;
	return `${head}\nReplaced${who}: ${replaced.text}`;
}

/** ` [a1b2c3]`, when the call landed on a record with a handle. */
function handleSuffix(details: MemoryDetails): string {
	return details.id === undefined ? "" : ` [${details.id}]`;
}

/** Width the kind owns at the head of a listing line, so the kinds scan down a column. */
const KIND_COLUMN = 7;

/** Longest note text a listing line shows before what recall says about it. */
const LISTING_TEXT_WIDTH = 62;

/** What a listing needs besides the notes: the clock, the recall plan, and the two switches. */
export interface ListingOptions {
	/** The moment ages and expiries are read against. */
	now: number;
	/** What recall would carry, so the tail can name what it would not. */
	plan?: InjectionPlan;
	/** Whether recall is switched on for this session (`memory.inject`). */
	inject: boolean;
	/** Whether the project store may be read at all. */
	trusted: boolean;
}

/**
 * The `/memory` listing: the store in recall's own order, then what recall did not carry.
 *
 * This text is the one place a person sees that a store failed to re-read, that a note will
 * never reach the model, or that a status has expired — so the tail is not optional, and a
 * store this session may not read is named rather than counted as empty.
 */
export function formatListing(entries: MemoryEntries, options: ListingOptions): string {
	const lines = ["Memory"];
	let shown = 0;
	for (const scope of ["project", "global"] as const) {
		if (scope === "project" && !options.trusted) continue;
		const notes = recallOrder(entries[scope]);
		if (notes.length === 0) continue;
		lines.push(`  ${scopeLabel(scope)}`);
		for (const note of notes) lines.push(listingLine(note, options));
		shown += notes.length;
	}
	if (shown === 0) {
		return options.trusted
			? "No durable memory stored yet."
			: "No global memory stored yet. Project memory is unavailable for an untrusted project.";
	}
	const tail = listingTail(options);
	if (tail !== undefined) lines.push(tail);
	return lines.join("\n");
}

/** One listing row: the kind in its column, the text, what recall says about it, and its handle. */
function listingLine(note: MemoryNote, options: ListingOptions): string {
	const kind = kindOf(note);
	const facts = kind === "status" && isExpired(note, options.now) ? ["expired"] : noteFacts(note, options.now);
	const handle = note.id === undefined ? "" : `  [${note.id}]`;
	const tail = facts.length === 0 ? "" : ` · ${facts.join(" · ")}`;
	return `    ${kind.padEnd(KIND_COLUMN)}${plainClip(sanitizeLine(note.text), LISTING_TEXT_WIDTH)}${tail}${handle}`;
}

/** The last line: every reason a stored note is not in the model's context, and the switch. */
function listingTail(options: ListingOptions): string | undefined {
	const parts: string[] = [];
	const expired = (options.plan?.expired.project ?? 0) + (options.plan?.expired.global ?? 0);
	const omitted = (options.plan?.omitted.project ?? 0) + (options.plan?.omitted.global ?? 0);
	if (!options.trusted) parts.push("project memory is unavailable for an untrusted project");
	if (options.plan?.overBudget) parts.push("the header and policy block are past the inject cap");
	else if (omitted > 0) parts.push(`${omitted} note${omitted === 1 ? "" : "s"} over the cap, not recalled`);
	if (expired > 0) parts.push(`${expired} expired, no longer recalled`);
	if (!options.inject) parts.push("recall is off (memory.inject)");
	return parts.length === 0 ? undefined : `— ${parts.join(" · ")}`;
}

/** `1539` as `1,539`, so a cap breach reads at a glance and one report uses one style. */
export function groupDigits(value: number): string {
	return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * One over-cap note as the load warning says it: the store, the line, the length,
 * the cap it broke, and the two commands that fix it without losing the note.
 */
export function noteProblemText(scope: MemoryScope, problem: NoteProblem, cap: number): string {
	return `${scopeLabel(scope)} line ${problem.line} is ${groupDigits(problem.length)} characters; the limit is ${groupDigits(cap)} — shorten it in /memory`;
}
