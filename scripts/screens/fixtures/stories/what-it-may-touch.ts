/**
 * What the model may touch, and where it stops (dev tooling).
 *
 * One window proving the gate and the doors it names instead: a program-shaped `bash` call refused
 * with the rail that says what the call was and where to go, then the door a reader meets most —
 * `open_path` revealing a file in the app that owns it. A reader who sees only one of these blocks
 * learns half of what the gate is for: the refusal is what makes the other blocks a policy rather
 * than a list.
 */

import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

/**
 * The checkout this frame works in.
 *
 * `open_path` echoes the directory it resolved against, and relative paths resolve against the
 * session's own cwd — so the footer and the block have to name one checkout. The tool gallery
 * draws the same block against `repo/project`, which is why this frame's cwd is that one rather
 * than the front door's.
 */
const REACH_SNAPSHOT = { ...CHROME_SNAPSHOT, cwd: "/home/u/repo/project" };

export const WHAT_IT_MAY_TOUCH: SessionFrame = {
	snapshot: REACH_SNAPSHOT,
	input: "and if I allow one snippet for this session?",
	ask: "what can you reach from here?",
	answer:
		"Four doors and one gate: a *program* in `bash` is refused before it runs — `sed -i`, a `-c` " +
		"fragment, a heredoc, `curl | sh`, an unpinned `npx` — while `read_doc`, `open_path` and " +
		"`web_fetch` are the doors it names instead.",
	calls: ["bash-refused", "open_path"],
	turn: { number: 2, durationMs: 41_000 },
};
