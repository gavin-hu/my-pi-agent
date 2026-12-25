/**
 * A page's stylesheet: the kit's four blocks, then the page's own rules, in five declared layers.
 *
 * Every served document ships one sheet, and the sheet is the same blocks in the same order before
 * the page adds anything. That order is a contract rather than a preference: a page overrides a kit
 * class at equal specificity, which only a rule that comes later can do — and now the order is
 * *stated* as `@layer tokens, reset, shell, components, page` instead of implied by concatenation,
 * so a rule's precedence is readable from the sheet's first line.
 *
 * A layer is also where a later split can land without moving a rule: the tokens, the reset and its
 * device answers, the shell and the components are one block each, and a family that becomes its own
 * module still has the same name to sit in.
 *
 * One cascade fact this arrangement had to pay for: `[hidden]`'s rule is served outside the layers.
 * An important declaration in a layer beats an unlayered one and beats every normal declaration,
 * an inline `style.display` included, which is what hiding needs; keeping it unlayered is what
 * leaves a page's printed un-hide — an important rule in the page layer — the one thing that can
 * still beat it. `reset.ts` owns the rule.
 */

import { type Html, raw } from "../../base/html.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_MEDIA_CSS } from "./media.ts";
import { WEB_HIDDEN_CSS, WEB_RESET_CSS } from "./reset.ts";
import { WEB_SHELL_CSS } from "./shell.ts";
import { WEB_THEME_CSS } from "./tokens.ts";

/** The sheet's layers, most distant first: a later layer wins at equal specificity. */
export const SHEET_LAYERS = ["tokens", "reset", "shell", "components", "page"] as const;

/** One layer's block, both on their own lines so a page's first rule starts where a rule should. */
function layer(name: string, css: string): string {
	return `@layer ${name}{\n${css}\n}`;
}

/**
 * One page's whole stylesheet.
 *
 * `own` is the page layer and is trusted CSS the page assembles, and the router serves it as the
 * page's same-origin stylesheet link; a page that wants a blank line between the kit and its first
 * rule starts its own sheet with one, which is how the board keeps its separator. An empty page
 * sheet still states the layer, so a page cannot be the one whose sheet has four.
 */
export function pageSheet(own: string): Html {
	return raw(
		[
			`@layer ${SHEET_LAYERS.join(", ")};`,
			WEB_HIDDEN_CSS,
			layer("tokens", WEB_THEME_CSS),
			layer("reset", `${WEB_RESET_CSS}\n${WEB_MEDIA_CSS}`),
			layer("shell", WEB_SHELL_CSS),
			layer("components", WEB_COMPONENTS_CSS),
			layer("page", own),
		].join("\n"),
	);
}
