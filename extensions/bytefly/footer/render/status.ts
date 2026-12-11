/**
 * The count badge's three shapes, for a footer chip.
 *
 * A count is one fact — a glyph and how many of it — and the bar draws it one way: `glyph`, one
 * space, the digits at rest (`✗ 1`), and the space gone the moment the line tightens (`✗1`). A chip
 * that carries a word as well (`≡ plan`) is not a count: it gives the word up before it gives the
 * count, and {@link compactStatus} is that step.
 *
 * Statuses arrive as themed strings from `ctx.ui.setStatus`, so each shape parses the surrounding SGR
 * sequences instead of stripping them: a red `✗1` stays red exactly when the bar tightens. None of
 * them touches the terminal or the theme; the generic number and path formatters live in
 * `./format.ts`.
 *
 * Three shapes and no more, because an extension may publish either form: a chip written tight
 * (`⏳3`) is drawn spaced at rest, so the bar has one badge shape whatever hand wrote the chip.
 */

import { stripTerminalSequences } from "@earendil-works/pi-tui";

/** A chip's text, split into the escapes around it and the words between them. */
function partsOf(status: string): { prefix: string; text: string; suffix: string } {
	const prefix = status.match(/^(?:\x1b\[[0-9;]*m)*/)?.[0] ?? "";
	const suffix = status.match(/(?:\x1b\[[0-9;]*m)+$/)?.[0] ?? "";
	const body = status.slice(prefix.length, status.length - suffix.length);
	return { prefix, text: stripTerminalSequences(body).trim(), suffix };
}

/**
 * The badge at rest: `↺ 8`, from a chip an extension wrote tight.
 *
 * A count arrives in either shape and the bar draws the rest one. The test is exact rather than
 * generous: one token, at most two non-digit columns before an all-digit tail, so `✉2` and `✗12` are
 * badges while `↑42k` and `R96k` are measurements that bind tight for ever, `◉ 4780` already carries
 * its space, and a bare `2024` is a number with no glyph. Anything else is returned unchanged.
 */
export function spacedStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const badge = /^([^\d\s]{1,2})(\d+)$/u.exec(text);
	if (badge === null) return status;
	return `${prefix}${badge[1]} ${badge[2]}${suffix}`;
}

/**
 * The badge tightened: `✗ 1` becomes `✗1`, and its colour comes with it.
 *
 * Exactly two tokens, the second all digits — the test {@link compactStatus} makes — so a word chip
 * passes through whole. This is the step a line takes when it tightens, and every badge on the row
 * takes it at one rung, together, so two shapes never meet on one line.
 */
export function tightenStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const tokens = text.split(/\s+/).filter(Boolean);
	const icon = tokens[0] ?? "";
	const count = tokens[1] ?? "";
	if (tokens.length !== 2 || !/^\d+$/u.test(count)) return status;
	return `${prefix}${icon}${count}${suffix}`;
}

/**
 * Compact a status to its icon form for a narrow bar, keeping its own colour.
 *
 * An icon plus a label (`≡ plan`) keeps only the icon. An icon plus a bare
 * count (`↺ 2`) is a badge: it keeps the count and drops the space (`↺2`),
 * because the number is the state. The leading open and trailing reset SGR
 * sequences are reattached around the compacted text, so a red `✗1` stays red
 * instead of losing its colour exactly when the bar tightens. Requiring exactly
 * two tokens (rather than "the last token is numeric") keeps a numeric label
 * like `≡ plan · 2024` from being mistaken for a count.
 */
export function compactStatus(status: string): string {
	const { prefix, text, suffix } = partsOf(status);
	const tokens = text.split(/\s+/).filter(Boolean);
	const icon = tokens[0] ?? "";
	const compact = tokens.length === 2 && /^\d+$/.test(tokens[1]) ? `${icon}${tokens[1]}` : icon;
	return `${prefix}${compact}${suffix}`;
}
