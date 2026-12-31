/**
 * What the hidden `[MEMORY]` context carries: kind-ordered notes, bounded by a byte cap, with
 * a tail naming what did not fit. Kept apart from the terminal/report text in `format.ts`.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ageOf, bytes, daysUntil, isExpired, kindOf, noteHandle, plainClip } from "./record.ts";
import {
	MEMORY_KINDS,
	type ChangedBelief,
	type MemoryEntries,
	type MemoryKind,
	type MemoryNote,
	type MemoryScope,
} from "./types.ts";

/** Marker heading the hidden injected context message. */
export const MEMORY_CONTEXT_MARKER = "[MEMORY]";

const INTRO =
	"Durable notes saved in earlier sessions: rules, facts and statuses, in that order. A bracketed id is the handle for update, forget and merge; a parenthesized kind marks a policy or status, `key:` names a belief that changes, an attributed note is a session's assertion, and the user's current words win.";

/** Notes named in an omitted or expired tail before the count takes over. */
const TAIL_NAMES = 3;
/** Columns of an omitted note's opening the tail quotes. */
const TAIL_NAME_WIDTH = 28;
/** Beliefs named in the changed-since line before a count takes over. */
const CHANGE_NAMES = 3;
/** Name counts tried in order as the tail has to fit a small budget. */
const NAME_LIMITS = [TAIL_NAMES, 1, 0] as const;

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
 * `overBudget` whether the fixed header and policies alone are past `maxBytes`; `buildInjection`
 * only needs the lines. The rules, in order: expired statuses are never emitted; policies are
 * emitted whole and first, and a policy is never the note a cap drops; facts then fill the rest,
 * newest assertion first, then statuses, soonest expiry first. Non-policy lines are dropped from
 * the tail of recall order until the whole body fits the cap, then the tail's names are shortened
 * if needed.
 */
export interface InjectionPlan {
	lines: string[];
	/** Notes that did not fit, per scope. */
	omitted: Record<MemoryScope, number>;
	/** Statuses past their expiry, per scope, left out and counted. */
	expired: Record<MemoryScope, number>;
	/** Bytes the fixed header and policy lines alone need. */
	policyBytes: number;
	/** Whether the fixed header and policy lines alone are past the cap. */
	overBudget: boolean;
}

/** Every note in the order recall emits it: policies by belief, facts newest, statuses soonest. */
export function recallOrder(notes: readonly MemoryNote[]): MemoryNote[] {
	return MEMORY_KINDS.flatMap((kind) => orderedOf(notes, kind));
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

/** What recall adds after a note's text: who asserted it, its age, or the days it has left. */
export function noteFacts(note: MemoryNote, now: number): string[] {
	const parts: string[] = [];
	const kind = kindOf(note);
	if (note.by !== undefined) parts.push(note.by);
	if (kind === "status") {
		const days = daysUntil(note, now);
		parts.push(days === undefined ? "no expiry" : `expires in ${days}d`);
	} else if (kind === "fact") {
		const age = ageOf(note, now);
		if (age !== undefined) parts.push(age);
	}
	return parts;
}

/** One note with what recall says about it: its handle, its kind when not a fact, its key when it has
 * one, its author, its age or its remaining days. */
function recallLine(note: MemoryNote, now: number): string {
	const kind = kindOf(note);
	const parts = [noteHandle(note)];
	if (kind !== "fact") parts.push(`(${kind})`);
	if (note.key !== undefined) parts.push(`key: ${note.key}`);
	parts.push(...noteFacts(note, now));
	return `- ${parts.join(" · ")}`;
}

/** The tail's quote of a note, with control characters and quotes taken out. */
function quote(note: MemoryNote): string {
	return `"${plainClip(sanitizeLine(note.text).replaceAll('"', ""), TAIL_NAME_WIDTH)}"`;
}

/** `"a", "b", "c"` plus `(+N more)` — a tail that names what it can and counts the rest. */
function named(notes: readonly MemoryNote[], missing: number, nameLimit: number): string {
	const shown = notes.slice(0, Math.min(nameLimit, TAIL_NAMES)).map(quote);
	const rest = missing - shown.length;
	return rest > 0 ? `${shown.join(", ")}, +${rest} more` : shown.join(", ");
}

/** The line that says what the cap hid. */
function omittedLine(hidden: readonly MemoryNote[], missing: number, nameLimit: number): string {
	const noun = `${missing} note${missing === 1 ? "" : "s"} not shown`;
	if (nameLimit <= 0 || hidden.length === 0) return `- ${noun} — call list`;
	return `- ${noun}: ${named(hidden, missing, nameLimit)} — call list`;
}

/** The line that says a status is past its expiry: still in the store, no longer recalled. */
function expiredLine(hidden: readonly MemoryNote[], total: number, nameLimit: number): string {
	if (nameLimit <= 0) return `- ${total} expired — no longer recalled`;
	return `- ${total} expired: ${named(hidden, total, nameLimit)} — no longer recalled`;
}

/** The one line that says a belief moved under this session, newest changes first. */
export function changedLine(
	changes: readonly ChangedBelief[],
	now: number,
	nameLimit = CHANGE_NAMES,
): string | undefined {
	if (changes.length === 0) return undefined;
	if (nameLimit <= 0) {
		const noun = `${changes.length} belief${changes.length === 1 ? "" : "s"}`;
		return `- ${noun} changed since this session loaded`;
	}
	const newest = [...changes].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
	const shown = newest.slice(0, Math.min(nameLimit, CHANGE_NAMES)).map((change) => {
		const age = change.at === undefined ? undefined : ageOf({ text: change.key, at: change.at }, now);
		const who = [change.by, age].filter((part) => part !== undefined).join(", ");
		return who === "" ? change.key : `${change.key} (${who})`;
	});
	const rest = changes.length - shown.length;
	return `- changed since this session loaded: ${shown.join(", ")}${rest > 0 ? `, +${rest} more` : ""}`;
}

interface Candidate {
	scope: MemoryScope;
	note: MemoryNote;
}

interface Built {
	lines: string[];
	bytes: number;
	omitted: Record<MemoryScope, number>;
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
	const anyLive = live.project.length + live.global.length > 0;
	const anyExpired = expiredCount.project + expiredCount.global > 0;
	const changes = options.changes ?? [];
	if (!anyLive && !anyExpired && changes.length === 0) return undefined;

	const policyHeaderLines: string[] = [MEMORY_CONTEXT_MARKER, INTRO];
	for (const scope of ["project", "global"] as const) {
		const policies = orderedOf(live[scope], "policy");
		if (policies.length > 0) policyHeaderLines.push(`${scope}:`, ...policies.map((note) => recallLine(note, now)));
	}
	const policyBytes = bytes(policyHeaderLines.join("\n"));
	const overBudget = policyBytes > options.maxBytes;

	const candidates: Candidate[] = [];
	for (const kind of ["fact", "status"] as const) {
		for (const scope of ["project", "global"] as const) {
			for (const note of orderedOf(live[scope], kind)) candidates.push({ scope, note });
		}
	}

	const assemble = (
		admitted: readonly Candidate[],
		omitted: readonly Candidate[],
		nameLimit: number,
		tail: boolean,
	): Built => {
		const lines = [MEMORY_CONTEXT_MARKER, INTRO];
		const emitted: Record<MemoryScope, string[]> = { project: [], global: [] };
		for (const scope of ["project", "global"] as const) {
			for (const note of orderedOf(live[scope], "policy")) emitted[scope].push(recallLine(note, now));
		}
		for (const candidate of admitted) emitted[candidate.scope].push(recallLine(candidate.note, now));
		for (const scope of ["project", "global"] as const) {
			if (emitted[scope].length > 0) lines.push(`${scope}:`, ...emitted[scope]);
		}
		const omittedCounts: Record<MemoryScope, number> = { project: 0, global: 0 };
		for (const candidate of omitted) omittedCounts[candidate.scope] += 1;
		if (overBudget) {
			lines.push(
				`- the header and policy block alone is ${policyBytes} B, past the ${options.maxBytes} B cap — forget a policy or raise memory.maxInjectBytes`,
			);
		}
		const missing = omittedCounts.project + omittedCounts.global;
		if (tail) {
			if (missing > 0) {
				const hidden = omitted
					.map((candidate) => candidate.note)
					.sort((a, b) => (a.at ?? "~").localeCompare(b.at ?? "~"));
				lines.push(omittedLine(hidden, missing, nameLimit));
			}
			if (anyExpired) {
				const all = [...expired.project, ...expired.global];
				lines.push(expiredLine(all, all.length, nameLimit));
			}
			const moved = changedLine(changes, now, nameLimit);
			if (moved !== undefined) lines.push(moved);
		}
		const text = lines.join("\n");
		return { lines, bytes: bytes(text), omitted: omittedCounts };
	};

	if (overBudget) {
		const built = assemble([], candidates, TAIL_NAMES, true);
		return {
			lines: built.lines,
			omitted: built.omitted,
			expired: expiredCount,
			policyBytes,
			overBudget,
		};
	}

	let admitted = [...candidates];
	let omitted: Candidate[] = [];
	let built: Built | undefined;

	for (const nameLimit of NAME_LIMITS) {
		for (;;) {
			const attempt = assemble(admitted, omitted, nameLimit, true);
			if (attempt.bytes <= options.maxBytes) {
				built = attempt;
				break;
			}
			const dropped = admitted.pop();
			if (dropped === undefined) break;
			omitted = [...omitted, dropped];
		}
		if (built !== undefined) break;
	}
	// An extreme cap can leave no room for the tail even in compact form; the mandatory header
	// and policies still fit here, so keep them alone rather than exceed the cap.
	built ??= assemble([], omitted, 0, false);

	return {
		lines: built.lines,
		omitted: built.omitted,
		expired: expiredCount,
		policyBytes,
		overBudget,
	};
}

/** The hidden `[MEMORY]` context body, or `undefined` when nothing is stored. */
export function buildInjection(entries: MemoryEntries, options: RecallOptions): string | undefined {
	return injectionPlan(entries, options)?.lines.join("\n");
}
