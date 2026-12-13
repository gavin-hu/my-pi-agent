/**
 * One card, taken and then presented (dev tooling).
 *
 * The team pack's story, and the one frame that shows the board's own tool rather than the
 * board: a card taken (so it is the session's until something moves it), then the presentation
 * that asks the seat for the signature. The two blocks are the two halves of the promise the
 * card makes — a lane nobody chose, and a pen nobody else holds — and the round's own line above
 * them says which card is which.
 */

import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

export const FINISH_ONE_CARD: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	input: "and then take #5, or hand it to jack",
	ask: "take #5 and finish it",
	answer:
		"#5 is mine until the run is presented: the contract names what it will not do, and the " +
		"verify it owes is the gate's own command. #6 is the same work one step on, so `present` " +
		"asks for the pen there — the seat signs, and `land` merges it for me.",
	calls: ["board-round-line", "card-take", "card-present"],
	turn: { number: 5, durationMs: 128_000 },
};
