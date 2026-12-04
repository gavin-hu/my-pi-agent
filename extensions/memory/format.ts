/**
 * Pure text for the memory tool, the `/memory` command, and the injected
 * context body.
 *
 * No terminal access and no theme; callers apply colors. Recall is the interesting half: a
 * block is built from a store by kind — every `policy`, then `fact`, then `status` — bounded
 * by a byte cap, with what did not fit named rather than dropped in silence.
 */

import { ARROW, SEPARATORS } from "../../lib/tui/glyphs.ts";
import { sanitizeLine } from "../../lib/core/text.ts";
import { clip } from "../../lib/tui/fit.ts";
import { ageOf, daysUntil, isExpired, kindOf, noteHandle, type NoteProblem } from "./record.ts";
import {
	noteLabel,
	type ChangedBelief,
	type MemoryDetails,
	type MemoryKind,
	type MemoryNote,
	type MemoryScope,
} from "./types.ts";

/** Marker heading the hidden injected context message. */
export const MEMORY_CONTEXT_MARKER = "[MEMORY]";

const INTRO =
	"Durable notes saved in earlier sessions: rules, facts and statuses. A bracketed id is the handle for update, forget and merge; an attributed note is a session's assertion, and the user's current words win.";

/** Byte reserve held back so the last lines — names or a count — always have room. */
const TAIL_RESERVE = 192;
/** Notes named in an omitted or expired tail before the count takes over. */
const TAIL_NAMES = 3;
/** Columns of an omitted note's opening the tail quotes. */
const TAIL_NAME_WIDTH = 28;
/** Beliefs named in the changed-since line before a count takes over. */
const CHANGE_NAMES = 3;
/** Notes listed per scope in an unexpanded result or the command notice. */
const LIST_CAP = 12;

export interface MemoryEntries {
	project: MemoryNote[];
	global: MemoryNote[];
}

/** UTF-8 bytes, which is the unit every cap and byte count here speaks. */
export function bytes(text: string): number {
	return Buffer.byteLength(text, "utf-8");
}

export function scopeLabel(scope: MemoryScope): string {
	return scope === "global" ? "global" : "project";
}

/**
 * One-line body for the transcript call renderer; the renderer owns the styled
 * `memory ` title. Returns an empty body for an incomplete call with no known
 * action, and `→ …` while the arguments are still streaming.
 */
export function formatCallText(
	args: {
		action?: unknown;
		text?: unknown;
		to?: unknown;
		first?: unknown;
		second?: unknown;
		merged?: unknown;
		key?: unknown;
		kind?: unknown;
		scope?: unknown;
	},
	argsComplete = true,
): string {
	const action = typeof args.action === "string" ? args.action.toLowerCase() : "";
	if (action === "list") return `${ARROW} list`;
	if (action !== "add" && action !== "forget" && action !== "update" && action !== "merge") {
		return argsComplete ? "" : `${ARROW} …`;
	}
	const scope = scopeLabel(args.scope === "global" ? "global" : "project");
	if (action === "merge") {
		const first = typeof args.first === "string" ? args.first.trim() : "";
		const second = typeof args.second === "string" ? args.second.trim() : "";
		const merged = typeof args.merged === "string" ? args.merged.trim() : "";
		if (!first) return `${ARROW} merge (${scope})`;
		if (!second || !merged) return `${ARROW} merge (${scope}): ${first}`;
		return `${ARROW} merge (${scope}): ${first} + ${second}${SEPARATORS.arrow}${merged}`;
	}
	const text = typeof args.text === "string" ? args.text.trim() : "";
	const key = typeof args.key === "string" ? args.key.trim() : "";
	if (action === "add" && key !== "") return `${ARROW} add (${scope}) ${key}: ${text}`;
	if (action === "update") {
		const to = typeof args.to === "string" ? args.to.trim() : "";
		if (!text) return `${ARROW} update (${scope})`;
		return to ? `${ARROW} update (${scope}): ${text}${SEPARATORS.arrow}${to}` : `${ARROW} update (${scope}): ${text}`;
	}
	return text ? `${ARROW} ${action} (${scope}): ${text}` : `${ARROW} ${action} (${scope})`;
}

/** The labels a reader sees for one scope's notes: `[jack] text`, or the bare text. */
export function noteLabels(notes: MemoryNote[]): string[] {
	return notes.map(noteLabel);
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

/** Model-facing result text. */
export function formatResultText(details: MemoryDetails, expanded = false): string {
	if (details.error) return `Error: ${details.error}`;
	switch (details.action) {
		case "list":
			return [
				`Memory (${details.project.length} project, ${details.global.length} global).`,
				...listLines("project", details.project, expanded),
				...listLines("global", details.global, expanded),
			].join("\n");
		case "add":
			if (details.superseded !== undefined) return supersededText(details);
			if (details.changed) {
				// The call line already names the note, so the result confirms the write and names
				// the handle the next call can use — the counts are a stat nobody acts on.
				return `Added to ${scopeLabel(details.scope)} memory${handleSuffix(details)}`;
			}
			if (details.existing !== undefined && details.existing !== details.entry) {
				return `Already in ${scopeLabel(details.scope)} memory (near-duplicate): ${details.existing}`;
			}
			return `Already in ${scopeLabel(details.scope)} memory: ${details.existing ?? details.entry ?? ""}`;
		case "update":
			if (details.changed) {
				return `Updated ${scopeLabel(details.scope)} memory${handleSuffix(details)}\nNow ${details.project.length} project, ${details.global.length} global.`;
			}
			return `Already set in ${scopeLabel(details.scope)} memory: ${details.entry ?? ""}`;
		case "forget":
			return `Removed from ${scopeLabel(details.scope)} memory\nNow ${details.project.length} project, ${details.global.length} global.`;
		case "merge":
			// A merge that changed nothing is refused before this is built — the tool answers with
			// an error carrying the notes, and `error` is read above the switch.
			return `Merged 2 ${scopeLabel(details.scope)} notes${handleSuffix(details)}\nNow ${details.project.length} project, ${details.global.length} global.`;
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

/** Multi-line text for the `/memory` command. */
export function formatNotice(entries: MemoryEntries): string {
	if (entries.project.length + entries.global.length === 0) return "No durable memory stored yet.";
	return [
		"Memory:",
		...listLines("project", entries.project.map(noteRow), true),
		...listLines("global", entries.global.map(noteRow), true),
	].join("\n");
}

/** One note with what recall says about it: its handle, its author, its age or its remaining days. */
function recallLine(note: MemoryNote, now: number): string {
	const parts: string[] = [noteHandle(note)];
	const kind = kindOf(note);
	if (note.by !== undefined) parts.push(note.by);
	if (kind === "status") {
		const days = daysUntil(note, now);
		parts.push(days === undefined ? "no expiry" : `expires in ${days}d`);
	} else if (kind === "fact") {
		const age = ageOf(note, now);
		if (age !== undefined) parts.push(age);
	}
	return `- ${parts.join(" · ")}`;
}

/** What recall emits for one kind: policies by key, facts by age, statuses by what expires first. */
function orderedOf(notes: readonly MemoryNote[], kind: MemoryKind): MemoryNote[] {
	const ofKind = notes.filter((note) => kindOf(note) === kind);
	if (kind === "policy") {
		return ofKind.sort((a, b) => (a.key ?? a.text).localeCompare(b.key ?? b.text));
	}
	if (kind === "status") {
		return ofKind.sort((a, b) => (a.expires ?? "~").localeCompare(b.expires ?? "~"));
	}
	return ofKind.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

export interface RecallOptions {
	maxBytes: number;
	/** The moment ages and expiries are read against. */
	now: number;
	/** Beliefs a peer reasserted since this session last looked. */
	changes?: readonly ChangedBelief[];
}

/**
 * The hidden `[MEMORY]` context body split into its lines, plus what did not fit.
 *
 * `omitted` says how many notes the cap hid, `expired` how many are past their expiry and
 * `overBudget` whether the policy block alone is past `maxBytes`; `buildInjection` only needs
 * the lines. The rules, in order: expired statuses are never emitted; policies are emitted
 * whole and first, and a policy is never the note a cap drops; facts then fill the rest,
 * newest assertion first, then statuses, soonest expiry first.
 */
export interface InjectionPlan {
	lines: string[];
	/** Notes that did not fit, per scope. */
	omitted: Record<MemoryScope, number>;
	/** Statuses past their expiry, per scope, left out and counted. */
	expired: Record<MemoryScope, number>;
	/** Bytes the policy lines alone need. */
	policyBytes: number;
	/** Whether the policy lines alone are past the cap. */
	overBudget: boolean;
}

/** A line's cost as the block pays it: its bytes and the newline that ends it. */
function cost(line: string): number {
	return bytes(line) + 1;
}

/**
 * Truncation for a prompt body, in code points and nothing else.
 *
 * Not `clip` from the TUI kit: that one carries terminal styling, and an escape code in a
 * header has no renderer to interpret it — the injected text would carry `\u001b[0m` into a
 * line a reader is meant to read.
 */
function plainClip(text: string, width: number): string {
	const glyphs = [...text];
	return glyphs.length <= width ? text : `${glyphs.slice(0, width - 1).join("")}…`;
}

/** The tail's quote of a note, with control characters and quotes taken out. */
function quote(note: MemoryNote): string {
	return `"${plainClip(sanitizeLine(note.text).replaceAll('"', ""), TAIL_NAME_WIDTH)}"`;
}

/** `"a", "b", "c"` plus `(+N more)` — a tail that names what it can and counts the rest. */
function named(notes: readonly MemoryNote[], missing: number): string {
	const shown = notes.slice(0, TAIL_NAMES).map(quote);
	const rest = missing - shown.length;
	return rest > 0 ? `${shown.join(", ")}, +${rest} more` : shown.join(", ");
}

/** The line that says what the cap hid. */
function omittedLine(hidden: readonly MemoryNote[], missing: number): string {
	const noun = `${missing} note${missing === 1 ? "" : "s"} not shown`;
	if (hidden.length === 0) return `- ${noun} — call list`;
	return `- ${noun}: ${named(hidden, missing)} — call list`;
}

/** The line that says a status is past its expiry: still in the store, no longer recalled. */
function expiredLine(hidden: readonly MemoryNote[], total: number): string {
	return `- ${total} expired: ${named(hidden, total)} — /memory prune`;
}

/** The one line that says a belief moved under this session. */
export function changedLine(changes: readonly ChangedBelief[], now: number): string | undefined {
	if (changes.length === 0) return undefined;
	const shown = changes.slice(-CHANGE_NAMES).map((change) => {
		const age = change.at === undefined ? undefined : ageOf({ text: change.key, at: change.at }, now);
		const who = [change.by, age].filter((part) => part !== undefined).join(", ");
		return who === "" ? change.key : `${change.key} (${who})`;
	});
	const rest = changes.length - shown.length;
	return `- changed since this session loaded: ${shown.join(", ")}${rest > 0 ? `, +${rest} more` : ""}`;
}

/** Plan the injected body, or `undefined` when nothing is worth injecting. */
export function injectionPlan(entries: MemoryEntries, options: RecallOptions): InjectionPlan | undefined {
	const now = options.now;
	const live: Record<MemoryScope, MemoryNote[]> = { project: [], global: [] };
	const expired: Record<MemoryScope, MemoryNote[]> = { project: [], global: [] };
	for (const scope of ["project", "global"] as const) {
		for (const note of entries[scope]) {
			if (kindOf(note) === "status" && isExpired(note, now)) expired[scope].push(note);
			else live[scope].push(note);
		}
	}
	const expiredCount = { project: expired.project.length, global: expired.global.length };
	const anyNotes = live.project.length + live.global.length > 0;
	const anyExpired = expiredCount.project + expiredCount.global > 0;
	const changes = options.changes ?? [];
	if (!anyNotes && !anyExpired && changes.length === 0) return undefined;

	const lines = [MEMORY_CONTEXT_MARKER, INTRO];
	let used = lines.reduce((total, line) => total + cost(line), 0);
	const limit = Math.max(0, options.maxBytes - TAIL_RESERVE);
	const omitted: Record<MemoryScope, number> = { project: 0, global: 0 };
	const hidden: MemoryNote[] = [];
	const emitted: Record<MemoryScope, string[]> = { project: [], global: [] };
	const headed = new Set<MemoryScope>();

	const headerFor = (scope: MemoryScope): number => (headed.has(scope) ? 0 : cost(`${scope}:`));
	const admit = (scope: MemoryScope, line: string): void => {
		used += headerFor(scope) + cost(line);
		headed.add(scope);
		emitted[scope].push(line);
	};

	// Policies first, across both stores: the notes a cap may never take.
	let policyBytes = 0;
	for (const scope of ["project", "global"] as const) {
		for (const note of orderedOf(live[scope], "policy")) {
			const line = recallLine(note, now);
			policyBytes += headerFor(scope) + cost(line);
			admit(scope, line);
		}
	}
	const overBudget = policyBytes > limit;
	if (!overBudget) {
		for (const kind of ["fact", "status"] as const) {
			for (const scope of ["project", "global"] as const) {
				for (const note of orderedOf(live[scope], kind)) {
					const line = recallLine(note, now);
					if (used + headerFor(scope) + cost(line) > limit) {
						omitted[scope] += 1;
						hidden.push(note);
						continue;
					}
					admit(scope, line);
				}
			}
		}
	} else {
		for (const scope of ["project", "global"] as const) {
			omitted[scope] += orderedOf(live[scope], "fact").length + orderedOf(live[scope], "status").length;
		}
	}

	for (const scope of ["project", "global"] as const) {
		if (emitted[scope].length > 0) lines.push(`${scope}:`, ...emitted[scope]);
	}
	if (overBudget) {
		lines.push(
			`- the policy block alone is ${policyBytes} B, past the ${options.maxBytes} B cap — forget a policy or raise memory.maxInjectBytes`,
		);
	}
	const missing = omitted.project + omitted.global;
	if (missing > 0) {
		// The tail names the oldest, and the admission loop met them newest first.
		hidden.sort((a, b) => (a.at ?? "~").localeCompare(b.at ?? "~"));
		lines.push(omittedLine(hidden, missing));
	}
	if (anyExpired) {
		const all = [...expired.project, ...expired.global];
		lines.push(expiredLine(all, all.length));
	}
	const moved = changedLine(changes, now);
	if (moved !== undefined) lines.push(moved);
	return { lines, omitted, expired: expiredCount, policyBytes, overBudget };
}

/**
 * The hidden `[MEMORY]` context body, or `undefined` when nothing is stored.
 * Bounded by `maxBytes`, with one tail naming what did not fit.
 */
export function buildInjection(entries: MemoryEntries, options: RecallOptions): string | undefined {
	return injectionPlan(entries, options)?.lines.join("\n");
}

/** `1539` as `1,539`, so a cap breach reads at a glance and one report uses one style. */
export function groupDigits(value: number): string {
	return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Columns of a note's opening the doctor quotes beside its line and length. */
const PROBLEM_NOTE_WIDTH = 40;

/**
 * One over-cap note as the load warning says it: the store, the line, the length,
 * the cap it broke, and the two commands that fix it without losing the note.
 */
export function noteProblemText(scope: MemoryScope, problem: NoteProblem, cap: number): string {
	return `${scopeLabel(scope)} line ${problem.line} is ${groupDigits(problem.length)} characters; the limit is ${groupDigits(cap)} — /memory edit or /memory forget`;
}

/** The doctor's line for that note: where it is, how long it is, and its opening words. */
export function noteProblemDetail(problem: NoteProblem): string {
	return `line ${problem.line} · ${groupDigits(problem.length)} characters · "${clip(problem.note.text, PROBLEM_NOTE_WIDTH)}"`;
}
