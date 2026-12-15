/**
 * What an element says, as opposed to where it sits.
 *
 * The cheapest reads in the layer, and the ones a string assertion most often stands in for: a page
 * rendered by the shipped client can be asked what its words are, where the test's own copy of those
 * words can only be asked what it thinks they should be. Both are one serialized predicate with no
 * free variables, and both return a plain value.
 */

import type { Page } from "playwright-core";

/** The element's text, trimmed of the whitespace a template adds around a line. */
export async function textOf(page: Page, selector: string): Promise<string> {
	return page.$eval(selector, (node) => (node.textContent ?? "").trim());
}
