/**
 * Handing part of the work to another agent (dev tooling).
 *
 * One capability in one window: the delegation itself — one call, its steps drawn side by side, and
 * the failure named on the rail of the step that raised it. A delegated run that is never reported
 * back is the failure a notice exists for; `chrome` is the frame that shows that notice, so this
 * picture spends its rows on the block a reader has to recognise.
 */

import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

export const HAND_PART_OF_IT_OFF: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	input: "take the renames too, in the same pass",
	ask: "split the retry work: one agent for the call paths, one for the tests, and tell me when both land",
	answer:
		"Two agents on the same fixture, one plan each, and the long run that checks both landed in the " +
		"background. The notice is what I owe you now: the jobs that finished, the handoff still open, and " +
		"the mail nobody has read — counted per source, so nothing waits on me silently.",
	calls: ["subagent"],
	turn: { number: 4, durationMs: 96_000 },
};
