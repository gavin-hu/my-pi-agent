/**
 * What the model may touch, and where it stops (dev tooling).
 *
 * One window proving four capabilities, which is why this frame exists instead of four: the
 * gate refusing a program-shaped `bash` call, then the three doors it names instead — a
 * document read as text, a file revealed in the app that owns it, a page fetched as text. A
 * reader who sees only one of these blocks learns half of what the gate is for: the refusal is
 * what makes the other three a policy rather than a list.
 */

import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

export const WHAT_IT_MAY_TOUCH: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	input: "and if I allow one snippet for this session?",
	ask: "what can you reach from here?",
	answer:
		"Four doors, and a fifth that stays shut: `read_doc` for a document, `open_path` for the app " +
		"that owns a file, `web_fetch` for a page, and a script in `bash` is refused before it runs — " +
		"the refusal names the reader it would rather be. `/capability snippets` allows one form for " +
		"one session, and `/capability off` opens the gate for good.",
	calls: ["bash", "read_doc", "open_path", "web_fetch"],
	turn: { number: 2, durationMs: 41_000 },
};
