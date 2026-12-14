/**
 * The front door's picture: one session wearing the whole pack (dev tooling).
 *
 * The README used to lead with the chrome — the header, a diff, the rails — which proves the base
 * and says nothing about the three packs beside it. This frame proves all four at once, and every
 * part of it is something the product prints: the round's line for the seat that read it, the card
 * that was taken, the review page `codebase` served at the port in the footer, the message that
 * left to the phone, and the goal and todo rails above the composer. It is shot in `HERO_WINDOW` —
 * the set's 120 columns, four rows taller — so it is the same width as every other picture on a page
 * and the one frame that is not 32 rows.
 *
 * Nothing here is a version and nothing is a real checkout: the header prints the package's current
 * version on its own, and every path, name, and port is invented.
 */

import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { StatusSnapshot } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import type { Goal } from "@gavin-hu/pi-bytefly/extensions/goal/types.ts";
import type { Todo } from "@gavin-hu/pi-bytefly/extensions/todo/types.ts";
import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

/**
 * The footer's chips: the seat, the port a page is served on, the bridge, and the mail waiting.
 *
 * Each string is the one its own extension sets — `serve` posts the glyph and the port, `wechat`
 * the glyph and its word — so the bar draws a session that really has all four up.
 */
export const WHOLE_PACK_STATUSES: ReadonlyMap<string, string> = new Map([
	[STATUS_KEYS.leadMode, `${GLYPHS.lead} lead`],
	[STATUS_KEYS.http, `${GLYPHS.http} 4781`],
	[STATUS_KEYS.wechat, `${GLYPHS.wechat} wechat`],
]);

/** The session's own state: a worktree branch, one message waiting, four chips in the footer. */
export const WHOLE_PACK_SNAPSHOT: StatusSnapshot = {
	...CHROME_SNAPSHOT,
	// The task is isolated, so the branch is the worktree's and the footer's branch cell says where.
	branch: "worktree-1767",
	tracking: { ahead: 1, behind: 0 },
	mail: 1,
	statuses: WHOLE_PACK_STATUSES,
};

/** The rail above the composer: the one objective this session is pursuing. */
export const WHOLE_PACK_GOAL: Goal = { objective: "Ship #5's review page", status: "active" };

/** The rail below it: the two steps the turn finished, and the one it is on. */
export const WHOLE_PACK_TODOS: Todo[] = [
	{ content: "Plan the card", status: "completed" },
	{ content: "Take it", status: "completed" },
	{ content: "Read the diff", status: "in_progress", activeForm: "Reading the diff" },
];

/** What is half-typed: the request that follows from the diff on the page. */
export const WHOLE_PACK_INPUT = "land it once the review is quiet";

/** The frame the registry draws for the `pack` shot. */
export const THE_WHOLE_PACK: SessionFrame = {
	snapshot: WHOLE_PACK_SNAPSHOT,
	input: WHOLE_PACK_INPUT,
	ask: "finish #5 — plan it, take it, then open the diff for me",
	answer:
		"The plan is approved and the card is mine. The diff is on the page the footer's port serves: " +
		"comment on a line and I read it, and the bridge chip beside it is the phone this session answers.",
	// The round's line, the card taken, and the page opened: three blocks, each drawn by the renderer
	// that ships with it. The two chips the footer carries complete the picture — the port `serve`
	// holds, and the `wechat` bridge.
	calls: ["session", "card-take", "code_review-open"],
	turn: { number: 4, durationMs: 96_000 },
	goal: WHOLE_PACK_GOAL,
	todos: WHOLE_PACK_TODOS,
};
