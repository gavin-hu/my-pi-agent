/**
 * One card's face: the title, the facts a reader acts on, and the three marks that say
 * where they have been, where they are, and what a peer just moved.
 *
 * It is a fragment of the client bundle like `team.ts` and `dialog.ts`, and it reads the
 * helpers the renderer publishes — the element builder, the chip, the age, the count's
 * wording, and the reason rule spliced in from `extensions/team/card/reason.ts` — so no rule about a
 * card is stated twice.
 *
 * Two of the face's facts are longer than it can draw: the title in its two-line clamp and
 * the hints past its third path. Each is on a hover title for the pointer, and each is named
 * by the title button's `aria-describedby` for the keyboard, because `j`/`k` walks cards by
 * focusing that button and never hovers anything.
 *
 * The reason is two facts in one node, and the node is on every card: a *state* — what the card
 * owes somebody, or the dependency it has stopped waiting on — is drawn on the row above the
 * footer, and a *note* is not, because a note is prose; it stays in that row as text only a
 * description reads. Either way the whole sentence is
 * the row's hover and the title button's description, so the keyboard and a screen reader reach it,
 * and the dialog prints it in full.
 *
 * Every value arrives as `textContent`, never as markup: a title is model-written and a
 * note is anything a person typed.
 */

import { browserSource } from "./browser-source.ts";

export const BOARD_CARD_JS = browserSource("card.js");
