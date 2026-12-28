/**
 * The lanes and the narrow rail: a column's head, its count, its cards and its fold.
 *
 * The three splice bindings a lane reads sit at the top — `rank` (`__MATCH_RANK__`), `reasonFor`
 * (`__REASON__`) and `heldSentence` (`__HELD__`) — because a lane asks one of them per card and
 * they are the rules `lib/` owns. Then the lane's own vocabulary: its count and the same count
 * spoken, the section it is built as, the frame that draws it card by card, the picker the narrow
 * layout shows instead of five columns, and the focus a fold puts back where the reader had it.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined after the chrome and before the
 * frame, inside the same IIFE.
 */
import { browserSource } from "./browser-source.ts";

export const LANES_JS = browserSource("lanes.js");
