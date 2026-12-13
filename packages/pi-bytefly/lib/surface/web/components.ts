/**
 * The kit's component styles (`bf-*`), as the families the sheet serves them in.
 *
 * One string constant, no state, and the order is the sheet's: `identity`, `turn`, `control`,
 * `panel`, `outline`, `listing`, `code`, `diff`, `prose`, `comment`, `thinking`. A family is one file
 * and one question — what a page is called, what a round wears while it runs, what a reader acts
 * with, what a thing sits in, how a document's sections are listed, how a list is drawn, how code is
 * read, how a comparison is read, how a document reads, how a comment is written, and the reasoning
 * scale — and a rule that needs another family's selector is the drift this split exists to make
 * visible.
 *
 * Components read tokens only, never literal colours and never a literal shadow: elevation is
 * `--shadow-2`, the step a dialog takes, so a page cannot fork the depth into a second. A card is a
 * tint and a hairline on the page's own plane — a flat sheet, not a raised one. `--shadow-1` outlives
 * the cards it was drawn for as the docs site's one overlay step (its search results and its phone
 * nav drawer); no component here takes it, and the site's copy is pinned to it because a stylesheet
 * served by Pages cannot import these files.
 *
 * The face is the kit's rule as much as the colour is: `--font-ui` carries every label, control and
 * heading, and `--font-mono` is kept for what *is* code — a command, a card id, a file path —
 * because a reader recognises those by their even spacing. A monospace button reads as a terminal
 * key, which this kit is not.
 */

import { WEB_COMMENT_CSS } from "./components/comment.ts";
import { WEB_CODE_CSS } from "./components/code.ts";
import { WEB_DIFF_CSS } from "./components/diff.ts";
import { WEB_CONTROL_CSS } from "./components/control.ts";
import { WEB_IDENTITY_CSS } from "./components/identity.ts";
import { WEB_LISTING_CSS } from "./components/listing.ts";
import { WEB_OUTLINE_CSS } from "./components/outline.ts";
import { WEB_PANEL_CSS } from "./components/panel.ts";
import { WEB_PROSE_CSS } from "./components/prose.ts";
import { WEB_THINKING_CSS } from "./components/thinking.ts";
import { WEB_TURN_CSS } from "./components/turn.ts";

/** The families, in the order the sheet serves them; the order is the cascade's. */
const COMPONENT_FAMILIES = [
	WEB_IDENTITY_CSS,
	WEB_TURN_CSS,
	WEB_CONTROL_CSS,
	WEB_PANEL_CSS,
	WEB_OUTLINE_CSS,
	WEB_LISTING_CSS,
	WEB_CODE_CSS,
	WEB_DIFF_CSS,
	WEB_PROSE_CSS,
	WEB_COMMENT_CSS,
	WEB_THINKING_CSS,
];

/** The whole kit, as a page receives it. */
export const WEB_COMPONENTS_CSS = COMPONENT_FAMILIES.join("\n");
