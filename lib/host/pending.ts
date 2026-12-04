/**
 * The pending drain's contract: what a source still owes the model, the three
 * channels it is asked over, and the one notice that answers for all of them.
 *
 * Pi merges nothing. Each `before_agent_start` handler that returns a message adds
 * one, so four sources reporting at the same turn boundary is four entries stacked
 * on the model's context — which is how a join's next prompt came to carry a
 * four-message burst under a twenty-four-row job block. This module is the other
 * half of that fact: one burst per source, merged into one notice whose
 * model-facing half is counts plus the command that expands each, and whose
 * details are the rows the drawer already knows how to draw.
 *
 * Bodies survive only where the text changes the next action — a handoff, a failed
 * `wake` job — because everything else is a tool call away and already file-backed.
 *
 * The channels themselves, and the burst they carry, live in `events.ts`: they
 * cross an extension boundary, and that is the module whose job it is to say so.
 * This one is the answer — the merge, the caps, and the one object both audiences
 * read.
 *
 * Value-only, as `lib/` must be: the notice is a pure function of the bursts.
 *
 * The lines are punctuation rather than `lib/tui/glyphs.ts`'s `SEPARATORS`: the
 * platform is below the surfaces and reaches none of them (`test/layering.test.ts`),
 * so a shared glyph is not this module's to borrow.
 */

import { clipText, plural, sanitizeLine } from "../core/text.ts";
import type { PendingBurst } from "./events.ts";
import { noticeMessage, type NoticeDetails, type NoticeMessage } from "./notice.ts";

/** The marker the merged notice opens with; `[BOARD]`'s and `[MEMORY]`'s sibling. */
export const PENDING_CONTEXT_MARKER = "[PENDING]";

/** How many source lines the model reads before the notice summarises the rest. */
const SOURCE_LINES = 6;

/**
 * How many bodies one notice carries, and how long each may be. `BODY_LINES` is slots per
 * notice, not per source: see {@link allotBodies}.
 */
const BODY_LINES = 3;
const BODY_CHARS = 200;

/** How long the sentence a failure gives for itself may be, in its row's detail. */
const REFUSAL_CHARS = 120;

/**
 * Statuses first, then oldest first.
 *
 * A burst with no outcomes is a source saying it could not report, which is the fact a reader
 * acts on before any count and which owes no slot to the ordering it arrived in. The sort is
 * stable, so two bursts stamped alike keep the order they answered in.
 */
function orderedBursts(bursts: readonly PendingBurst[]): PendingBurst[] {
	const rank = (burst: PendingBurst): number => (burst.count === 0 ? 0 : 1);
	return [...bursts].sort((left, right) => rank(left) - rank(right) || left.at - right.at);
}

/**
 * The body slots, one per source per pass.
 *
 * A source may owe more than one piece of text — three waking jobs, a handoff beside the hint
 * that explains it — so a flat `flatMap().slice(BODY_LINES)` let the oldest source take the
 * whole budget, which is how a handoff came to be evicted by job completions. The passes are
 * the rule: every source with a body spends its first before any source spends its second.
 */
function allotBodies(bursts: readonly PendingBurst[]): string[] {
	const queues = bursts.map((burst) => burst.bodies ?? []);
	const taken: string[] = [];
	for (let index = 0; taken.length < BODY_LINES; index += 1) {
		let added = false;
		for (const queue of queues) {
			if (taken.length === BODY_LINES) break;
			const body = queue[index];
			if (body === undefined) continue;
			taken.push(body);
			added = true;
		}
		if (!added) break;
	}
	return taken;
}

/** One count line: source, its own headline, and the command that expands it. */
function sourceLine(burst: PendingBurst): string {
	return `- ${sanitizeLine(burst.source)}: ${sanitizeLine(burst.headline)} — ${sanitizeLine(burst.expand)}`;
}

/**
 * What the model reads: the marker, one line per source, then the bodies that
 * earned their tokens. `undefined` when nothing is owed, so a `before_agent_start`
 * handler has nothing to return.
 *
 * The two caps are the model's only ones and they are here rather than with the
 * drawer: a source line is named even when the burst is bigger than the line, and
 * `… N more sources` says how many were left out.
 */
export function pendingText(bursts: readonly PendingBurst[]): string | undefined {
	const ordered = orderedBursts(bursts);
	if (ordered.length === 0) return undefined;
	const shown = ordered.slice(0, SOURCE_LINES);
	const more = ordered.length - shown.length;
	const bodies = allotBodies(ordered).map((body) => `> ${clipText(sanitizeLine(body), BODY_CHARS)}`);
	return [
		PENDING_CONTEXT_MARKER,
		...shown.map(sourceLine),
		...(more > 0 ? [`… ${plural(more, "more source")}`] : []),
		...bodies,
	].join("\n");
}

/**
 * What the drawer reads: the same rows, each prefixed with the source that raised
 * it, under a counted title.
 *
 * `details` never reaches the model, so there is no row cap here — the renderer caps
 * at the rows its height can hold and counts the rest from `items.length`, which a
 * cap here would make a lie. Every row is sanitized by the source that knew where it
 * came from; the prefix is the one thing the merge adds.
 */
export function pendingDetails(bursts: readonly PendingBurst[]): NoticeDetails | undefined {
	const ordered = orderedBursts(bursts);
	if (ordered.length === 0) return undefined;
	const total = ordered.reduce((sum, burst) => sum + burst.count, 0);
	const items = ordered.flatMap((burst) =>
		burst.rows.map((row) => ({
			...row,
			label: `${sanitizeLine(burst.source)}: ${sanitizeLine(row.label)}`,
		})),
	);
	return { source: "pending", title: `${plural(ordered.length, "source")}, ${total} pending`, items };
}

/**
 * What a source says when it cannot answer the drain.
 *
 * No outcomes, one row, and no turn: a source's own failure is reported at the next turn
 * boundary, never as an interruption, and it is the source's to stop repeating. `count` is what
 * the merge reads — a burst with none is a status, so it leads both audiences — while `source`
 * and `expand` are absent because `registerPendingChannel` alone knows which source and which
 * command this speaks for, and stamps them on.
 */
export function refusalBurst(at: number, reason?: string): Omit<PendingBurst, "source" | "expand"> {
	const detail = reason === undefined ? undefined : clipText(sanitizeLine(reason), REFUSAL_CHARS);
	return {
		count: 0,
		headline: "could not report what it owes",
		ids: [],
		rows: [{ label: "reporting failed", ...(detail === undefined ? {} : { detail }), severity: "bad" }],
		at,
		wake: false,
	};
}

/**
 * The notice both audiences get, or `undefined` when nothing is owed.
 *
 * One object, two halves: `content` is the counts the model reads and `details` is
 * every row, which is the split `notice.ts` already owns and the reason the drawer
 * needs no change to draw a merged notice.
 */
export function pendingNotice(bursts: readonly PendingBurst[]): NoticeMessage | undefined {
	const content = pendingText(bursts);
	const details = pendingDetails(bursts);
	if (content === undefined || details === undefined) return undefined;
	return noticeMessage({ content, details });
}
