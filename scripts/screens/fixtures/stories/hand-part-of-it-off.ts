/**
 * Handing part of the work to another agent (dev tooling).
 *
 * Two capabilities in one window: the delegation itself, and the notice that keeps the session
 * honest about what is still owed — one count per source, which is what `pending` is for. A
 * delegated run that is never reported back is the failure the notice exists to prevent, so the
 * picture shows the call and the accounting in the same frame.
 */

import type { NoticeDetails } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

/** What the session owes once the delegation returns: three sources, counted. */
const HAND_OFF_NOTICE: NoticeDetails = {
	source: "pending",
	title: "3 things wait on you",
	items: [
		{ label: "2 jobs finished", detail: "job", severity: "ok" },
		{ label: "1 handoff", detail: "subagent", severity: "warn" },
		{ label: "1 mail", detail: "session-bus", severity: "warn" },
	],
};

export const HAND_PART_OF_IT_OFF: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	input: "take the renames too, in the same pass",
	ask: "split the retry work: one agent for the call paths, one for the tests, and tell me when both land",
	answer:
		"Two agents on the same fixture, one plan each, and the long run that checks both landed in the " +
		"background. The notice is what I owe you now: the jobs that finished, the handoff still open, and " +
		"the mail nobody has read — counted per source, so nothing waits on me silently.",
	calls: ["subagent", "job", "watch"],
	notice: HAND_OFF_NOTICE,
	turn: { number: 4, durationMs: 96_000 },
};
