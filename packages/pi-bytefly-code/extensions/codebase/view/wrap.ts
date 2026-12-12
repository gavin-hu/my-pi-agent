/**
 * The wrap control: one button, one body, for every page that draws a line to read.
 *
 * Three pages carried the same behaviour three times — the browse file page, the review's file
 * view, and the review's diff — with two spellings of the state (the kit's `bf-code--wrap` classes
 * on one, a `data-wrap` attribute on the other), two seeds and one store. What wrapping *is* was
 * never the page's: `lib/surface/web/components/code.ts` draws the classes and wraps without being
 * asked below a phone's width. What each page re-wrote was the control that speaks it.
 *
 * The one state that is not a boolean is the review's. Its page wraps below its own fold without
 * being asked, so "the reader has not pressed anything" means *follow the width* — which is what
 * `narrow` is here: a media query that seeds the control and keeps seeding it until a press, and
 * whose absence is the two-state control the file pages have always had. `bf-code--nowrap` is the
 * off state rather than the absence of a class, because below the fold nothing wraps a line that
 * asked not to.
 *
 * The button is the kit's own (`lib/surface/page/atoms.ts`), so its face, its title and its
 * `aria-pressed` are the same three facts every page's control has.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { button } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";

/** What the drawn button says: the id a page's script binds, and the state the server drew. */
export interface WrapButtonOptions {
	/** The id the page's script binds it by. */
	id: string;
	/** The mode the page was rendered in, so the control and the lines cannot disagree. */
	pressed: boolean;
	/** The two words a pressed and an idle button wear; absent is one word for both. */
	label?: { pressed: string; idle: string };
}

/** The wrap button, its pressed state saying whether this page's lines wrap. */
export function wrapButton(options: WrapButtonOptions): string {
	const label = options.label === undefined ? "wrap" : options.pressed ? options.label.pressed : options.label.idle;
	return button({ label, id: options.id, pressed: options.pressed, title: "Toggle line wrapping" });
}

/** The bit of an element these lines touch; a page has a document, this module has no DOM lib. */
export interface WrapClassList {
	toggle(name: string, on: boolean): void;
	contains(name: string): boolean;
}

/** The toggle, as far as the control reads and writes it. */
export interface WrapButtonElement {
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	addEventListener(type: string, run: () => void): void;
	textContent: string | null;
	classList: WrapClassList;
}

/** The panel a line is drawn in. */
export interface WrapPanel {
	classList: WrapClassList;
}

/** A width the page follows until the reader presses: `window.matchMedia`. */
export interface WrapQuery {
	readonly matches: boolean;
	addEventListener?: (type: string, run: () => void) => void;
}

/** What a page hands {@link codeWrap}: the control, the lines, and where a chosen mode lives. */
export interface CodeWrapOptions {
	/** The toggle, or nothing when the page drew none. */
	button: WrapButtonElement | null;
	/** The elements whose lines wrap — one panel on a file page, one per file on a diff. */
	panels: ArrayLike<WrapPanel> | undefined;
	/** The reader's stored choice; absent leaves it this tab's. */
	store?: { get(key: string): string | null; set(key: string, value: string): void };
	/** The key that choice is stored under. */
	key?: string;
	/** The width below which the page wraps unasked; absent is a two-state control. */
	narrow?: WrapQuery;
	/** The two words a toggled button wears; absent leaves the drawn label alone. */
	label?: { pressed: string; idle: string };
}

/**
 * Bind the toggle to its lines, starting from the state the page drew.
 *
 * The seed is the reader's stored choice if there is one, then — for a page with a fold — the
 * width, and otherwise the panel's own drawn class. A press is the reader speaking, so it stops the
 * width from speaking for them.
 */
export function codeWrap(options: CodeWrapOptions): void {
	const toggle = options.button;
	const panels = options.panels === undefined ? [] : Array.prototype.slice.call(options.panels);
	if (toggle === null || panels.length === 0) return;
	const labels = options.label;
	const store = options.store;
	const key = options.key;

	const apply = (on: boolean): void => {
		for (let index = 0; index < panels.length; index += 1) {
			panels[index].classList.toggle("bf-code--wrap", on);
			panels[index].classList.toggle("bf-code--nowrap", !on);
		}
		toggle.setAttribute("aria-pressed", String(on));
		if (labels !== undefined) toggle.textContent = on ? labels.pressed : labels.idle;
	};

	const saved = store === undefined || key === undefined ? null : store.get(key);
	const drawn = options.narrow === undefined ? panels[0].classList.contains("bf-code--wrap") : options.narrow.matches;
	apply(saved === null ? drawn : saved === "1");

	let chosen = false;
	toggle.addEventListener("click", () => {
		chosen = true;
		const on = toggle.getAttribute("aria-pressed") !== "true";
		apply(on);
		if (store !== undefined && key !== undefined) store.set(key, on ? "1" : "0");
	});

	const narrow = options.narrow;
	if (narrow !== undefined && narrow.addEventListener) {
		narrow.addEventListener("change", () => {
			if (!chosen) apply(narrow.matches);
		});
	}
}

/** The control's behaviour, as a page bundle receives it. */
export const CODE_WRAP_JS = pageSource(codeWrap);
