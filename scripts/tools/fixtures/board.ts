/**
 * The two nouns in the gallery: the board read as a collection, and one card through its life.
 *
 * The `details` here are the extensions' own types, so a change to them breaks this
 * file's build rather than the gallery's picture. The cards are `lib/workflow`'s own
 * records, which is also what the page's screenshot is built from, so the transcript
 * and the page describe the same board.
 */

import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { shortenPath } from "../../../lib/kernel/core/text.ts";
import type { Card } from "../../../lib/shared/board/card.ts";
import { buildRound } from "../../../extensions/board/domain/round.ts";
import { formatRound } from "../../../extensions/board/domain/round-text.ts";
import { missingSign } from "../../../extensions/board/domain/lead.ts";
import { CLAIM_NEXT, formatBoard, formatCard } from "../../../extensions/board/domain/row.ts";
import { plansDirFor } from "../../../lib/shared/plans/paths.ts";
import type { BoardDetails } from "../../../extensions/board/domain/answer.ts";
import type { ToolFixture } from "./types.ts";

const NOW = 1_760_000_000_000;

/**
 * The store the fixture's plans live in: the default agent directory, and this repository's key.
 *
 * The `plan` tool's `write` action saves into `<agent-dir>/plans/<repo-key>`; the board's `contract` records only
 * a file there, so this is the one spelling both halves of the fixture use — a path outside it
 * is one the shipped tool refuses. It is derived from the shipped rule rather than written
 * out, so an agent directory that is not the default still names the store the gate proves.
 */
const FIXTURE_REPO_KEY = "8872d3adda0e";

/** The plan store the fixture proves against, on this machine's agent directory. */
export function fixturePlanDir(): string {
	return plansDirFor(getAgentDir(), { key: FIXTURE_REPO_KEY, fromGit: true });
}

/**
 * One plan the fixture's cards are executed against, one file directly in `planDir`.
 *
 * Shortened only when the real home prefixes it: the record and the stat then name one store,
 * and a plan dir outside the home prints as itself instead of as a `~` that would not resolve back.
 */
export function fixturePlanPath(planDir: string, slug: string): string {
	return shortenPath(join(planDir, `${slug}.md`));
}

/** One card, built the way the store would hold it. */
function card(overrides: Partial<Card> & Pick<Card, "id" | "title">): Card {
	return {
		v: 3,
		lane: "backlog",
		paths: [],
		notes: [],
		notesDropped: 0,
		rev: 1,
		createdAt: NOW - 900_000,
		updatedAt: NOW - 600_000,
		by: "billing-lead",
		...overrides,
	};
}

const CONTRACT = {
	goal: "A webhook order is stored once, whatever the gateway retries",
	acceptance: "A retried delivery leaves one order, and a test says so",
	scopeOut: "Refunds and partial captures",
	verify: "bun run check",
};

const PLANNED = card({
	id: "1",
	title: "Billing webhook accepts orders",
	lane: "execute",
	owner: { id: "s-core", label: "billing-core" },
	paths: ["src/billing", "src/api"],
	planPath: fixturePlanPath(fixturePlanDir(), "billing-webhook"),
	contract: { ...CONTRACT, approved: { by: "billing-lead", at: NOW - 200_000 } },
	review: { by: "billing-lead", at: NOW - 90_000 },
	notes: [{ by: "billing-core", at: NOW - 120_000, text: "routes wired; tests next" }],
	rev: 6,
	by: "billing-core",
});

const UNPLANNED = card({
	id: "2",
	title: "Retry branches merge cleanly into main",
	lane: "execute",
	owner: { id: "s-core", label: "billing-core" },
	paths: ["src/billing/retry"],
	rev: 3,
	by: "billing-core",
});

/** A card whose contract is complete and nobody has read: the lead's queue. */
const AWAITING = card({
	id: "6",
	title: "Round invoice totals at the boundary",
	lane: "plan",
	owner: { id: "s-core", label: "billing-core" },
	paths: ["src/billing/totals"],
	planPath: fixturePlanPath(fixturePlanDir(), "totals-rounding"),
	contract: CONTRACT,
	rev: 4,
	by: "billing-core",
});

const BLOCKED = card({
	id: "3",
	title: "Webhook signature drift on the gateway",
	lane: "blocked",
	owner: { id: "s-core", label: "billing-core" },
	paths: ["src/api/gateway"],
	waiting: { why: "the gateway owner has to confirm the algorithm", by: "billing-core", at: NOW - 60_000 },
	notes: [{ by: "billing-core", at: NOW - 60_000, text: "waiting on the gateway owner" }],
	rev: 5,
	by: "billing-core",
});

const DONE = card({
	id: "4",
	title: "Export orders as CSV",
	lane: "done",
	owner: { id: "s-other", label: "billing-other" },
	paths: ["src/reports"],
	planPath: fixturePlanPath(fixturePlanDir(), "export-orders"),
	contract: { ...CONTRACT, approved: { by: "billing-lead", at: NOW - 4_000_000 } },
	review: { by: "billing-lead", at: NOW - 3_700_000 },
	notes: [{ by: "billing-other", at: NOW - 3_600_000, text: "shipped behind a flag" }],
	rev: 6,
	by: "billing-other",
});

const UNASSIGNED = card({ id: "5", title: "Invoice totals round the wrong way", paths: ["src/billing/totals"] });

/** The pool's card once a session takes it: the same card, in `plan`, with an owner. */
const TAKEN = card({
	...UNASSIGNED,
	lane: "plan",
	owner: { id: "s-lead", label: "billing-lead" },
	rev: 2,
	by: "billing-lead",
	updatedAt: NOW - 30_000,
});

/** The board the listing and the rollup share. */
const CARDS = [UNASSIGNED, AWAITING, PLANNED, UNPLANNED, BLOCKED, DONE];

const ME = { id: "s-lead", label: "billing-lead" };

/** A read: the lanes in order, oldest first. */
const LISTED: BoardDetails = { action: "read", me: ME, cards: CARDS };

/** The lead's rollup of the same board. */
const ROUNDED: BoardDetails = { action: "read", me: ME, cards: CARDS, round: buildRound(CARDS, NOW) };

/**
 * The result text a read and a rollup carry, which is the shipped formatter's and not a count.
 *
 * No renderer draws `content` — the block draws `details` — so a hand-typed line here is a claim
 * nothing reads, and the three that used to sit here disagreed with each other about one board.
 * One body answers both, so the fixtures cannot word the board a second way.
 */
const LISTED_TEXT = formatBoard(CARDS, { hiddenDone: 0, archived: 0, skipped: [] });
const ROUNDED_TEXT = formatRound(CARDS, buildRound(CARDS, NOW));

/** One offer, as the card tool reports it. */
const OFFERED: BoardDetails = {
	action: "hand",
	me: ME,
	card: { ...UNASSIGNED, offeredAt: NOW },
	delivered: ["billing-core"],
};

/**
 * The lines `formatOffer` writes for that offer, which are the result's own text.
 *
 * The transcript draws them when the block is expanded, so the fixture carries the real
 * wording rather than a stand-in: a gallery entry that abbreviated it would show a block the
 * shipped renderer never produces.
 */
const OFFER_TEXT = [
	"#5 offered to billing-core.",
	"  Invoice totals round the wrong way",
	"  paths: src/billing/totals",
	"  The card stays unowned: it was told first, and claiming it is what takes it.",
].join("\n");

/** One `present`: the ask the two lines below it are the result's own text for. */
const PRESENTED: BoardDetails = { action: "present", sign: "approve", me: ME, card: AWAITING };

/** The line the `present` call's result adds under the card: where the person's word is typed. */
const PRESENT_NEXT = "presented · a person signs it: `/board sign 6`";

/** One finished card set aside, as the tool reports it. */
const ARCHIVED: BoardDetails = {
	action: "archive",
	me: ME,
	archive: { moved: [DONE.id], kept: [], held: [], failed: [] },
};

export const BOARD_FIXTURES: ToolFixture[] = [
	{
		name: "board",
		group: "package",
		label: "a board in reading order, collapsed to one line",
		identity: "#1",
		args: { action: "read" },
		result: {
			content: [{ type: "text", text: LISTED_TEXT }],
			details: LISTED,
		},
	},
	{
		name: "board-round-line",
		tool: "board",
		group: "package",
		label: "the lead's rollup, collapsed to the counts a lead acts on",
		identity: "#2",
		args: { action: "read", round: true },
		result: {
			content: [{ type: "text", text: ROUNDED_TEXT }],
			details: ROUNDED,
		},
	},
	{
		name: "board-round",
		tool: "board",
		group: "package",
		label: "the lead's rollup, ids first and the board drawn once",
		identity: "#2",
		args: { action: "read", round: true },
		options: { expanded: true },
		result: {
			content: [{ type: "text", text: ROUNDED_TEXT }],
			details: ROUNDED,
		},
	},
	{
		name: "card",
		tool: "card",
		group: "package",
		label: "one card read: its lane, owner, contract and notes",
		identity: "#1",
		args: { action: "show", id: "1" },
		result: {
			content: [{ type: "text", text: formatCard(PLANNED) }],
			details: { action: "show", me: ME, card: PLANNED } as BoardDetails,
		},
	},
	{
		name: "card-take",
		tool: "card",
		group: "package",
		label: "a pool card taken into plan, with the next step the board enforces",
		identity: "#5",
		args: { action: "take", id: "5" },
		result: {
			content: [{ type: "text", text: [formatCard(TAKEN), CLAIM_NEXT].join("\n") }],
			details: { action: "take", me: ME, card: TAKEN } as BoardDetails,
		},
	},
	{
		name: "card-refused",
		tool: "card",
		group: "package",
		label: "a take another session already holds",
		args: { action: "take", id: "1" },
		result: {
			content: [{ type: "text", text: "Error: #1 is held by billing-core." }],
			details: { action: "take", me: ME, card: PLANNED, error: "#1 is held by billing-core." } as BoardDetails,
			isError: true,
		},
	},
	{
		name: "board-archived",
		tool: "board",
		group: "package",
		label: "a finished card set aside, out of the board and still readable",
		identity: "#4",
		args: { action: "archive", olderThan: "30d" },
		result: {
			content: [
				{
					type: "text",
					text: "1 card archived: #4 — out of the board, its notes and plan still readable with archived: true.",
				},
			],
			details: ARCHIVED,
		},
	},
	{
		name: "card-contract",
		tool: "card",
		group: "package",
		label: "a contract written, waiting for a session that does not hold the card",
		args: { action: "contract", id: "6", path: fixturePlanPath(fixturePlanDir(), "totals-rounding") },
		result: {
			content: [{ type: "text", text: "#6 plan · Round invoice totals at the boundary" }],
			details: { action: "contract", me: ME, card: AWAITING } as BoardDetails,
		},
	},
	{
		name: "board-gated",
		tool: "card",
		group: "package",
		label: "an advance to execute refused until the contract is approved",
		args: { action: "advance", id: "6" },
		result: {
			// The payload and the details carry the same sentence, as the tool's own refusal does:
			// the model is told the route, and the block draws the half a person needs. It is the
			// shipped refusal rather than a quote of one — the version quoted here named an `approve`
			// action and a `team-lead` role, and neither has existed for two folds.
			content: [{ type: "text", text: `Error: ${missingSign(AWAITING, "approve")}` }],
			details: {
				action: "advance",
				me: ME,
				card: AWAITING,
				error: missingSign(AWAITING, "approve"),
			} as BoardDetails,
			isError: true,
		},
	},
	{
		name: "card-present",
		tool: "card",
		group: "package",
		label: "a contract presented, waiting for a person's word",
		identity: "#6",
		args: { action: "present", id: "6" },
		result: {
			content: [{ type: "text", text: [formatCard(AWAITING), PRESENT_NEXT].join("\n") }],
			details: PRESENTED,
		},
	},
	{
		name: "card-hand",
		tool: "card",
		group: "package",
		label: "a card offered to a running session",
		args: { action: "hand", id: "5", to: "billing-core" },
		result: {
			content: [{ type: "text", text: OFFER_TEXT }],
			details: OFFERED,
		},
	},
	{
		name: "git",
		group: "package",
		label: "a seated session's read-only git log",
		args: { action: "log", limit: 5 },
		options: { expanded: true },
		result: {
			content: [{ type: "text", text: "$ git log --oneline -n5\nb931ff3 merge(board): a landed card\n" }],
			details: {
				action: "log",
				argv: ["log", "--oneline", "--no-textconv", "--no-ext-diff", "--no-color", "-n5", "HEAD"],
				exitCode: 0,
			},
		},
	},
];
