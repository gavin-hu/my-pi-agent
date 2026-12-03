/**
 * A page's stylesheet: the kit's five layers, then the page's own rules.
 *
 * Every served document ships one sheet, and the sheet is the same blocks in the same order
 * before the page adds anything. That order is a contract rather than a preference: a page
 * overrides a kit class at equal specificity, which only a rule that comes later can do. Written
 * here once, a sixth layer is one edit; written in each page, it was three, and the join was three
 * copies of a newline that decides where a page's own sheet begins.
 *
 * The reset and the media answers stand together at the head, where the base layer always was:
 * print and forced colours are what every page inherits, and a page's own sheet — last — is the
 * one place a rule may answer them differently.
 */

import { type Html, raw } from "../core/html.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_MEDIA_CSS } from "./media.ts";
import { WEB_RESET_CSS } from "./reset.ts";
import { WEB_SHELL_CSS } from "./shell.ts";
import { WEB_THEME_CSS } from "./tokens.ts";

/**
 * One page's whole stylesheet.
 *
 * The layers go down in the order a page needs them — the reset and the device answers, the
 * palette it paints with, the app shell, then the components — and `own` follows, so a page's
 * rule can override any of them. `own` is trusted CSS the page assembles, the same way `docHead` trusts its `css`; a page
 * that needs a blank line between the kit and its first rule starts its own sheet with one.
 */
export function pageSheet(own: string): Html {
	return raw(`${WEB_RESET_CSS}\n${WEB_MEDIA_CSS}\n${WEB_THEME_CSS}\n${WEB_SHELL_CSS}\n${WEB_COMPONENTS_CSS}\n${own}`);
}
