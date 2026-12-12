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
		"Four doors and one gate. `read_doc` for a document, `open_path` for the app that owns a " +
		"file, `web_fetch` for a page — and a *program* in `bash` is refused before it runs: `sed -i`, " +
		"a `-c` fragment, a heredoc, `curl | sh`, an unpinned `npx`. Not bash itself, so `bun test` " +
		"and `git log` pass. `/capability snippets` lets one fragment through for the rest of the " +
		"session, and `/capability off` stops the gate until it ends.",
	calls: ["bash-refused", "read_doc", "open_path", "web_fetch"],
	turn: { number: 2, durationMs: 41_000 },
};
