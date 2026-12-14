/**
 * The front door's picture: one session wearing the whole pack (dev tooling).
 *
 * The README used to lead with the chrome — the header, a diff, the rails — which proves the base
 * and says nothing about the three packs beside it. This frame proves all four at once, and every
 * part of it is something the product prints: the round's line for the seat that read it, the card
 * that was taken, the review page `codebase` served at the port in the footer, the message that
 * left to the phone, and the goal and todo rails above the composer. Its window is the hero's own
 * (`HERO_WINDOW`), because four packs need more rows than one window's worth of spare.
 *
 * Nothing here is a version and nothing is a real checkout: the header prints the package's current
 * version on its own, and every path, name, and port is invented.
 */

import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { StatusSnapshot } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import type { Goal } from "@gavin-hu/pi-bytefly/extensions/goal/types.ts";
import type { Todo } from "@gavin-hu/pi-bytefly/extensions/todo/types.ts";
import { TRANSCRIPT_NOTICE } from "../../../transcript-fixture.ts";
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
		"The plan is approved and the card is mine, with its contract naming what it will not do and the " +
		"check it owes. The diff is on the page at the port in the footer, so comment on a line and I read " +
		"it; the reviewer already sent one back, and the last block is the message that left to your phone. " +
		"The notice above them is the two checks that finished, one green and one not.",
	// The round's line, the card taken, the page opened, and the message that reached the phone:
	// four blocks, each drawn by the renderer that ships with it.
	calls: ["session", "card-take", "code_review-open", "send_wechat"],
	// The checks that ran before the turn drew its answer: the two runs the pack's own notice counts.
	notice: TRANSCRIPT_NOTICE,
	turn: { number: 4, durationMs: 96_000 },
	goal: WHOLE_PACK_GOAL,
	todos: WHOLE_PACK_TODOS,
};
