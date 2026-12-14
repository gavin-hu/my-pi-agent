/**
 * The badge's three shapes, for a footer chip.
 *
 * A badge is one fact — a glyph and its state — and the bar draws it one way: `glyph`, one space, the
 * state at rest (`✗ 1`, `≡ plan`), and no space the moment the line tightens (`✗1`). A count tightens
 * by {@link tightenStatus}; a word keeps its label until {@link compactStatus} takes it.
 *
 * Statuses arrive as themed strings from `ctx.ui.setStatus`, so each shape parses the surrounding SGR
 * sequences instead of stripping them: a red `✗1` stays red exactly when the bar tightens. None of
 * them touches the terminal or the theme; the generic number and path formatters live in
 * `./format.ts`.
 *
 * One shape and no more, whichever way a hand wrote the chip: a count written tight (`⏳3`) and a word
 * written tight (`≡plan`) are both drawn spaced at rest.
 */

import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

/** A chip's text, split into the escapes around it and the words between them. */
function partsOf(status: string): { prefix: string; text: string; suffix: string } {
	const prefix = status.match(/^(?:\x1b\[[0-9;]*m)*/)?.[0] ?? "";
	const suffix = status.match(/(?:\x1b\[[0-9;]*m)+$/)?.[0] ?? "";
	const body = status.slice(prefix.length, status.length - suffix.length);
	return { prefix, text: stripTerminalSequences(body).trim(), suffix };
}

/**
 * The mark and the count a badge carries, read from either shape a hand wrote it.
 *
 * A count is exact rather than generous: at most two non-digit columns before an all-digit tail, so
 * `✉2` and `✗12` are badges while `↑42k` and `R96k` are measurements that bind tight for ever, and a
 * bare `2024` is a number with no glyph. A spaced chip (`◉ 4780`) is the same badge already at rest.
 * The one test, read by all three shapes, so a word (`≡ plan`) never passes it.
 */
function badgeOf(text: string): { icon: string; count: string } | undefined {
	const tokens = text.split(/\s+/).filter(Boolean);
	const [icon, count] = tokens;
	if (tokens.length === 2 && icon !== undefined && count !== undefined && /^\d+$/u.test(count)) {
		return { icon, count };
	}
	const tight = /^([^\d\s]{1,2})(\d+)$/u.exec(text);
	return tight === null ? undefined : { icon: tight[1] ?? "", count: tight[2] ?? "" };
}

/**
 * The badge at rest: `↺ 8` from a count, `≡ plan` from a word — whichever way a hand wrote it.
 *
 * A count arrives in either shape and the bar draws the rest one. A word gives its mark a space too,
 * so the bar has one badge shape whatever an extension handed `setStatus`: `⑂smoke` is drawn
 * `⑂ smoke`, and the label survives the reader that follows. The mark is `[^\p{L}\p{N}\s]`, so a
 * chip that opens with a letter (`smoke`) is not split after its first column, and it is lazy, so
 * `≡plan` splits as `≡` + `plan` rather than `≡p` + `lan`. A tail that opens with a digit is never a
 * word: `R96k` and `◉ 4780` are untouched. Anything else is returned unchanged.
 */
export function spacedStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const badge = badgeOf(text);
	if (badge !== undefined) return `${prefix}${badge.icon} ${badge.count}${suffix}`;
	const word = /^([^\p{L}\p{N}\s]{1,2}?)([^\d\s].*)$/u.exec(text);
	if (word === null) return status;
	return `${prefix}${word[1]} ${word[2]}${suffix}`;
}

/**
 * The badge tightened: `✗ 1` becomes `✗1`, and its colour comes with it.
 *
 * A badge only — the test {@link badgeOf} makes — so a word chip passes through whole and keeps its
 * space until {@link compactStatus} takes its word. This is the step a line takes when it tightens,
 * and every badge on the row takes it at one rung, together: a mixed row draws `✗1 · ≡ plan`, the
 * count tightened and the word still whole.
 */
export function tightenStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const badge = badgeOf(text);
	if (badge === undefined) return status;
	return `${prefix}${badge.icon}${badge.count}${suffix}`;
}

/**
 * Compact a status to its icon form for a narrow bar, keeping its own colour.
 *
 * An icon plus a label (`≡ plan`) keeps only the icon. An icon plus a bare
 * count (`↺ 2`) is a badge: it keeps the count and drops the space (`↺2`),
 * because the number is the state. The leading open and trailing reset SGR
 * sequences are reattached around the compacted text, so a red `✗1` stays red
 * instead of losing its colour exactly when the bar tightens. The same badge
 * test keeps a numeric label like `≡ plan · 2024` from being mistaken for a
 * count.
 */
export function compactStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const badge = badgeOf(text);
	const compact = badge === undefined ? (text.split(/\s+/).filter(Boolean)[0] ?? "") : `${badge.icon}${badge.count}`;
	return `${prefix}${compact}${suffix}`;
}

/**
 * The label part of a themed status chip: its text at rest, sanitized to one safe line, minus its mark.
 *
 * Respacing first is the order a caller used to own: `chipLabel` used to receive an already-spaced chip
 * and strip the mark itself, which ate the whole word of a chip written tight (`⑂smoke`). Here the two
 * steps are one function that cannot be called out of order.
 */
export function chipLabel(raw: string): string {
	const { text } = partsOf(spacedStatus(raw));
	return sanitizeLine(text)
		.replace(/^\S+\s*/, "")
		.trim();
}
