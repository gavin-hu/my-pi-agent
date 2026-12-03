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
 * The channels are the contract between the `pending` extension and any source
 * (`job`, `watch`, `session-bus`, `code-review`), because Pi loads each extension
 * with its own module cache. `PENDING_COLLECT_CHANNEL` is the one door every source
 * answers synchronously; it carries a function, the exception `events.ts` states,
 * because the drain wants *every* listener's answer rather than the first claim
 * `bus-request.ts` would settle on. `PENDING_SETTLE_CHANNEL` echoes back the ids a
 * send settled, as plain data, so one source's ack cannot reach another's marks.
 * `PENDING_NUDGE_CHANNEL` asks for a turn and carries nothing: the drain collects.
 *
 * Value-only, as `lib/` must be: the notice is a pure function of the bursts.
 *
 * The lines are punctuation rather than `lib/tui/glyphs.ts`'s `SEPARATORS`: the
 * platform is below the surfaces and reaches none of them (`test/layering.test.ts`),
 * so a shared glyph is not this module's to borrow.
 */

import { clipText, plural, sanitizeLine } from "../core/text.ts";
import { noticeMessage, type NoticeDetails, type NoticeItem, type NoticeMessage } from "./notice.ts";

/** The marker the merged notice opens with; `[BOARD]`'s and `[MEMORY]`'s sibling. */
export const PENDING_CONTEXT_MARKER = "[PENDING]";

/** EventBus channel: a source owes the model something and is asking for a turn. */
export const PENDING_NUDGE_CHANNEL = "my-pi-agent/pending-nudge";

/** EventBus channel: the drain asking every source what it still owes. */
export const PENDING_COLLECT_CHANNEL = "my-pi-agent/pending-collect";

/** EventBus channel: what a send settled, so the source can stop reporting it. */
export const PENDING_SETTLE_CHANNEL = "my-pi-agent/pending-settle";

/** How many source lines the model reads before the notice summarises the rest. */
const SOURCE_LINES = 6;

/** How many bodies one notice carries, and how long each may be. */
const BODY_LINES = 3;
const BODY_CHARS = 200;

/**
 * One source's whole answer: what it owes right now, as one counted line for the
 * model and the rows the drawer draws.
 *
 * `count` is the number of outcomes, which is not `rows.length` — a source may cap
 * its rows (`watch` at 20, `code-review` at 5) and still owe more. `ids` is what
 * `PENDING_SETTLE_CHANNEL` echoes back, so a source marks exactly what a send said
 * and nothing it did not.
 */
export interface PendingBurst {
	/** The extension name the line and every row are prefixed with, e.g. `job`. */
	source: string;
	/** How many outcomes this burst reports, which may exceed `rows.length`. */
	count: number;
	/** The source's own counted sentence, e.g. `24 background jobs finished`. */
	headline: string;
	/** The command that expands it, e.g. `` `job logs <id>` ``. */
	expand: string;
	/** The ids this burst settles, echoed back in {@link PendingSettleEvent}. */
	ids: readonly string[];
	/** The drawer's rows, already sanitized by the source. */
	rows: readonly NoticeItem[];
	/** Text the model should read, present only where it changes the next action. */
	bodies?: readonly string[];
	/** Epoch ms of the oldest outcome in the burst; the model's lines are ordered by it. */
	at: number;
}

/**
 * Payload on {@link PENDING_COLLECT_CHANNEL}: the one door a source answers
 * through. Called at most once per source per collect, synchronously — a source
 * that answers later is reporting into a notice already built, so the drain
 * defers it to the next turn rather than reordering one it has sent.
 */
export interface PendingCollectEvent {
	/** Add one source's answer; the drain merges, orders and caps them. */
	add(bursts: readonly PendingBurst[]): void;
}

/** Payload on {@link PENDING_SETTLE_CHANNEL}: the ids a send has reported. */
export interface PendingSettleEvent {
	/** The source the ids belong to; a source ignores every other name. */
	source: string;
	/** The ids that notice settled. */
	ids: readonly string[];
	/** Whether the send raised a turn, which is when a source announces externally. */
	woke: boolean;
}

/** The bursts oldest first. The sort is stable, so two stamped alike keep their order. */
function orderedBursts(bursts: readonly PendingBurst[]): PendingBurst[] {
	return [...bursts].sort((left, right) => left.at - right.at);
}

/** One count line: source, its own headline, and the command that expands it. */
function countLine(burst: PendingBurst): string {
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
	const bodies = ordered
		.flatMap((burst) => burst.bodies ?? [])
		.slice(0, BODY_LINES)
		.map((body) => `> ${clipText(sanitizeLine(body), BODY_CHARS)}`);
	return [
		PENDING_CONTEXT_MARKER,
		...shown.map(countLine),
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
