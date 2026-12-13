/**
 * What outlives the turn, and the phone that asks (dev tooling).
 *
 * Two errands about a session's reach outside the window: the checkout the work happened in, shown
 * as the trees it holds, and a note written to survive the session. Each is one block of the turn
 * that makes it true, which is why neither needs a poster of its own.
 */

import { DEMO_HOME, DEMO_PROJECT } from "../index.ts";
import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

/** The checkout the worktree block and the footer both name. */
const OUTLIVES_SNAPSHOT = { ...CHROME_SNAPSHOT, cwd: DEMO_PROJECT, home: DEMO_HOME };

export const THE_REPO_WAITS: SessionFrame = {
	snapshot: OUTLIVES_SNAPSHOT,
	input: "and note why the lockfile stays bun's, not npm's",
	ask: "remember that I prefer bun over npm, and show me what the checkout looks like",
	answer:
		"Noted, and it is recalled in the next session: the note names the scope it settles. The " +
		"worktree is the one this session made, so `main` is untouched while the work happens — and " +
		"`/rewind` undoes the turn rather than the file.",
	calls: ["worktree-list", "memory"],
	turn: { number: 7, durationMs: 54_000 },
};

export const MY_PHONE_ASKS: SessionFrame = {
	snapshot: OUTLIVES_SNAPSHOT,
	input: "answer the next one with the table, not the summary",
	ask: "the matrix failed on the phone — send me the run and the report",
	answer:
		"The check that failed and the report as one file: the account is the owner's and the bridge " +
		"answers nobody else.",
	calls: ["job", "send_wechat-file", "read_doc"],
	turn: { number: 9, durationMs: 22_000 },
};
