/**
 * The mail burst: what the drain counts for the model, and the rows bytefly draws
 * from the same facts.
 *
 * The message bodies came from another session, so they are sanitized here before
 * they reach either audience.
 */

import { clipText, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { PendingBurst } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { HANDOFF_PREVIEW, messageMeta, messagePaths, metaField } from "./format.ts";
import type { BusMessage } from "./types.ts";

/** A message body is clipped to this many characters in a preview. */
const MAX_PREVIEW = 200;

/** The command that expands the mail, on the count line and on a failure's line alike. */
export const MAIL_EXPAND = "`team read`";

/**
 * What a handoff's turn is told: work it, not acknowledge it. A body rather than a
 * trailing hint, because it is one of the three lines the model reads first — and the last
 * of this source's bodies, because the source owns their order and the head of the handoff
 * changes what the model does next while this sentence only explains it.
 */
const HANDOFF_HINT =
	"A handoff is work you now own: read it with `team read`, record the plan, and start it — do not just acknowledge it.";

/** `1 handoff`, `2 new messages` — a burst of handoffs is named as the work it is. */
function headlineOf(messages: readonly BusMessage[]): string {
	const count = messages.length;
	const handoffs = messages.filter((message) => message.kind === "handoff").length;
	if (handoffs === 0 || handoffs !== count) return plural(count, "new message");
	return plural(count, "handoff");
}

/** One message as a preview line: sender, kind, and the head of its text. */
function previewOf(message: BusMessage): string {
	const head = clipText(sanitizeLine(message.text), message.kind === "handoff" ? HANDOFF_PREVIEW : MAX_PREVIEW);
	const paths = messagePaths(message);
	return `${messageMeta(message)}${SEPARATORS.item}${head}${paths === "" ? "" : ` (${paths})`}`;
}

/**
 * The pending mail as one burst: a counted line for the model, a row per message for
 * the drawer.
 *
 * A `handoff` is the one kind that assigns work, so it is the one kind whose text the
 * model reads: the headline counts handoffs, and each handoff's preview is a body, kept
 * long enough to be actionable. Every other message is one command away — `team read`
 * — and its text is peer prose, which is the last thing to spend a turn's context on.
 * A handoff still does not block or wait for a reply.
 */
export function mailBurst(messages: BusMessage[], wake = false): PendingBurst {
	const headline = headlineOf(messages);
	const handoffs = messages.filter((message) => message.kind === "handoff");
	return {
		source: "session-bus",
		count: messages.length,
		headline,
		expand: MAIL_EXPAND,
		ids: messages.map((message) => message.id),
		rows: messages.map((message) => ({
			label: `${metaField(message.fromLabel)}${SEPARATORS.item}${sanitizeLine(message.kind)}`,
			detail: sanitizeLine(message.text).slice(0, MAX_PREVIEW),
			severity: message.kind === "event" ? "warn" : "info",
		})),
		// The handoff's own head first: a source states which of its bodies the model should read,
		// and the instruction that explains it needs no slot the work itself is owed.
		...(handoffs.length === 0 ? {} : { bodies: [...handoffs.map((message) => previewOf(message)), HANDOFF_HINT] }),
		wake,
		at: Math.min(...messages.map((message) => message.at)),
	};
}
