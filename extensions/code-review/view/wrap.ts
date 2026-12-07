/**
 * The wrap control the review's two reading pages carry.
 *
 * One body for the button, so the page and the file view cannot disagree about its label, its
 * title, or the id the page's script binds. Only the markup is here, and the two scripts behind it
 * are two mechanisms on purpose: the review page flips `data-wrap` on its `.rv-diff` sections, and
 * the file route flips the kit's `bf-code--wrap`/`bf-code--nowrap` on its panel, because the kit
 * already wraps a code block at the phone width without being asked. Its `pressed` is the answer
 * the server drew; a client that can read the window corrects it on load.
 */

import { button } from "../../../lib/surface/page/atoms.ts";

/** The wrap button, its pressed state saying whether the page's lines wrap. */
export function wrapButton(options: { pressed: boolean }): string {
	return button({ label: "wrap", id: "rv-wrap", pressed: options.pressed, title: "Toggle line wrapping" });
}
