/**
 * The trust wall: the one type a markup slot accepts, and the only two ways to make one.
 *
 * A page is a template of strings and values, and every hole in it is one of two things: text
 * somebody wrote — a card's title, a file's path, a plan's prose — or markup a page assembled.
 * Concatenating them is how an escape gets forgotten, and a page's own tests cannot see the hole
 * because the rendered `string` looks the same either way.
 *
 * So a slot that takes markup takes {@link Html}, and nothing produces one by accident: {@link text}
 * escapes a value and marks the result, {@link raw} marks source whose author is this repository
 * (a glyph, a constant's markup, a sheet). A plain `string` in one of those slots is a compile
 * error, which is the only place the mistake can be caught before a page is served.
 *
 * The brand is a phantom: at runtime an {@link Html} is the string it always was, so a page's
 * byte output cannot move because of this type.
 */

import { escapeHtml } from "./escape.ts";

declare const trusted: unique symbol;

/** Markup a slot may take. `string` is not one: say {@link text} or {@link raw}. */
export type Html = string & { readonly [trusted]: true };

/**
 * Markup this repository wrote: a glyph, a constant's body, an attribute list.
 *
 * The name is the guarantee. It is for source a person can read in the tree — never for a value
 * that arrived from a model, a file, or a request, which is {@link text}'s job.
 */
export function raw(source: string): Html {
	return source as Html;
}

/** A value as markup: escaped for a text node or a double-quoted attribute, then marked. */
export function escaped(value: string): Html {
	return raw(escapeHtml(value));
}

/** The grammar an HTML attribute name must satisfy; keys are not values and cannot be escaped. */
const ATTRIBUTE_NAME = /^[A-Za-z_:][-A-Za-z0-9_:.]*$/;

/**
 * Code-authored attributes as markup, in the order given: values escaped, absent values omitted, and a
 * key outside the attribute grammar refused rather than emitted.
 */
export function attributes(entries: readonly (readonly [name: string, value: string | undefined])[]): string {
	return entries
		.map(([name, value]) => {
			if (!ATTRIBUTE_NAME.test(name)) throw new Error(`not an HTML attribute name: ${name}`);
			return value === undefined ? "" : ` ${name}="${escapeHtml(value)}"`;
		})
		.join("");
}
