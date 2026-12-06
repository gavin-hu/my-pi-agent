/**
 * What the page says about an element's state, rather than its pixels.
 *
 * Both reads exist because the state is invisible to a rendered box and unreliable to a string: a
 * dialog the page hid with the `hidden` attribute is still in the markup, and a keyboard trap that
 * moved focus leaves no trace in the document a `toContain` reads. Each is one serialized predicate
 * with no free variables, returning a plain value.
 */

import type { Page } from "playwright-core";

/** Whether the element the page hides with the `hidden` attribute is hidden. */
export async function hiddenOf(page: Page, selector: string): Promise<boolean> {
	return page.$eval(selector, (node) => (node as unknown as { hidden: boolean }).hidden);
}

/** The id of whatever has focus: the trap moves focus itself, so this is the only place it shows. */
export async function focusedId(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { activeElement: { getAttribute(name: string): string | null } | null } }
			).document.activeElement?.getAttribute("id") ?? "",
	);
}

/** The class list of whatever has focus, when the element has no id of its own. */
export async function focusedClass(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { activeElement: { getAttribute(name: string): string | null } | null } }
			).document.activeElement?.getAttribute("class") ?? "",
	);
}
