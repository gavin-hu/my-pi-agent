/**
 * The transcript block for one `board` result: the collapsed line a reader sees
 * without expanding, and the rows the expanded block draws.
 *
 * Both come from `details` alone, so a replayed session renders the same block it
 * rendered live — nothing is remembered between frames beyond the component the
 * transcript hands back.
 */

import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { plural, sanitizeLine } from "../../lib/base/text.ts";
import { BOARD_TOOL, CARD_TOOL } from "../../lib/host/tool-names.ts";
import { type Card, cardRef, cardRefOf } from "../../lib/record/board/card.ts";
import {
	type BoardAction,
	type CardAction,
	normalizeBoardAction,
	normalizeCardAction,
} from "../../lib/record/workflow/actions.ts";
import { cells, padTo } from "../../lib/surface/tui/fit.ts";
import { SEPARATORS } from "../../lib/surface/tui/glyphs.ts";
import { paint } from "../../lib/surface/tui/tokens.ts";
import {
	callLine,
	detailsOrLine,
	isTailResult,
	reuseBuilding,
	reuseText,
	TailResult,
	type TailResultInput,
	type TailRowLine,
	type TailSection,
	toolDetails,
} from "../../lib/surface/tui/tool.ts";
import type { ArchiveOutcome, BoardDetails } from "./card/answer.ts";
import { BoardParams, CardParams } from "./card/params.ts";
import type { RoundSummary } from "../../lib/record/board/round.ts";
import { type RoundTally as BoardTally, roundTally } from "../../lib/record/team/round-text.ts";
import { DECISION_TONE, type DecisionKind, LANE_WORDS } from "./card/tone.ts";
import { boardRowLineFor } from "./rows.ts";
import { TONE_ROLE } from "./tone.ts";

/** One section of the listing, drawn as the session that asked for it. */
function section(label: string | undefined, cards: readonly Card[], rowLine: TailRowLine<Card>): TailSection<Card> {
	return { label, rows: cards, more: 0, rowLine };
}

/**
 * How many rows a body section draws, and how many ids an index line names.
 *
 * The two numbers differ because the two costs do: an id is a few characters on a line that already
 * exists, while a row is a screen line of its own. So the index — the decision surface, and the part
 * a lead reads first — can afford a dozen ids, and the body below it stops at eight rows and names the
 * rest the same way, because the twelfth id is where either line stops being read.
 */
const INDEX_IDS = 12;
const SECTION_ROWS = 8;

/**
 * The ids a block names, capped.
 *
 * An id is a few characters on a line that already exists, which is why a line may carry a dozen where
 * a section draws eight rows — but a thousand of them is a paragraph, and this board's `done` group is
 * the whole pile. So the twelfth is where naming stops and counting takes over: `+341` says there are
 * more, and the next `board read` is how a reader sees them.
 */
function namedIds(cards: readonly Card[]): string {
	const ids = cards.map((card) => cardRef(card.id));
	if (ids.length <= INDEX_IDS) return ids.join(" ");
	return `${ids.slice(0, INDEX_IDS).join(" ")} +${ids.length - INDEX_IDS}`;
}

/**
 * One section of a body: counted, and capped.
 *
 * The heading carries the count because no card is drawn under every group it belongs to any more, so
 * "how many await review" is a number in a heading rather than a number of rows.
 */
function capped(label: string, cards: readonly Card[], rowLine: TailRowLine<Card>): TailSection<Card>[] {
	const head: TailSection<Card> = {
		label: `${label} · ${cards.length}`,
		rows: cards.slice(0, SECTION_ROWS),
		more: 0,
		rowLine,
	};
	if (cards.length <= SECTION_ROWS) return [head];
	const rest = cards.slice(SECTION_ROWS);
	return [head, { label: `… ${rest.length} more: ${namedIds(rest)}`, rows: [], more: 0, rowLine }];
}

/**
 * One index line: a group's name and the ids it holds, and deliberately no rows.
 *
 * The id is what the next command takes, and the card's title is one section below, in the hands of
 * whoever holds it — so the index answers "what do I sign" without scrolling and without drawing a
 * card twice. A later reader who "fixes" the repetition by drawing the row here puts that duplicate
 * back and unbounds the block, which is the one thing this shape is for.
 */
function indexLine(entry: BoardTally, rowLine: TailRowLine<Card>): TailSection<Card> {
	return { label: `${entry.label} · ${namedIds(entry.cards)}`, rows: [], more: 0, rowLine };
}

/**
 * Every card a round names, in a stable order.
 *
 * The groups overlap by design, so this repeats cards and the body dedupes by id. That is the point:
 * a card filed in a group no section draws as a row still reaches the block, so the block cannot
 * drop a card the board it just read holds.
 */
function roundCards(round: RoundSummary): readonly Card[] {
	return [
		...round.owners.flatMap((group) => [...group.cards, ...group.done]),
		...round.ready,
		...round.unassigned,
		...round.shelved,
		...round.unplanned,
		...round.unapproved,
		...round.unreviewed,
		...round.untold,
		...round.blocked,
		...round.untouched,
		...round.done,
		...round.archivable,
	];
}

/**
 * What the expanded block draws, or undefined when the action has nothing to list.
 *
 * A `list` is the board (or the one card it was asked for). A `list --round` is that listing — when a
 * filter made it a slice — then an index of the ids that need a decision, then one section per body
 * group, each card drawn once. Every other action produced one card, which the collapsed line already
 * names, so it has no rows.
 */
export function resultInput(details: BoardDetails): TailResultInput<Card> | undefined {
	if (details.action !== "read" && details.action !== "show") return undefined;
	// Only a read narrowed to this session's own cards marks them, and it marks them with
	// the rule the filter used: the rows and the filter agree about what "mine" means.
	const rowLine = boardRowLineFor(details.mine === true ? details.me : undefined);
	// The rollup is the whole board, so its rows are nobody's in particular: the accent means
	// "this row is yours" and a group holding a peer's card is not.
	const rollupLine = boardRowLineFor();
	if (details.card) return { kind: "list", rows: [details.card], more: 0, rowLine };
	const round = details.round;
	if (!round) {
		const cards = details.cards ?? [];
		return cards.length === 0 ? undefined : { kind: "list", rows: cards, more: 0, rowLine };
	}
	const sections: TailSection<Card>[] = [];
	// The slice the call asked for, unlabelled because it is the listing rather than a group
	// of one, and only when a filter made it a slice: a bare `round` already draws every one
	// of those cards in the body below.
	const slice = details.narrowed === true ? (details.cards ?? []) : [];
	if (slice.length > 0) sections.push(section(undefined, slice, rowLine));
	// The decision first, as ids, in the order the model's own first line prints the counts: a lead
	// answers "what do I sign" before scrolling the board, and reads which card each count is made of.
	for (const entry of roundTally(details.cards ?? [], round)) {
		if (entry.kind !== undefined && entry.count > 0) sections.push(indexLine(entry, rollupLine));
	}
	// Then the board, once per card: each owner's live cards, the pool's ready part, the rest of the
	// pool, the shelf, and the history. A card the round found and no section draws — one whose owner
	// the rollup lost, say — lands in `Unassigned` rather than vanishing, because the block has to show
	// what it just read.
	const drawn = new Set<string>();
	const draw = (label: string, cards: readonly Card[]): void => {
		const fresh = cards.filter((card) => !drawn.has(card.id));
		if (fresh.length === 0) return;
		for (const card of fresh) drawn.add(card.id);
		sections.push(...capped(label, fresh, rollupLine));
	};
	// An owner whose last card is done keeps its group in the text, because the headline counts what
	// it finished — but it draws no heading here, and its finished cards are in `Done`.
	for (const group of round.owners) draw(group.label, group.cards);
	const shelved = new Set(round.shelved.map((card) => card.id));
	const unheld = roundCards(round).filter(
		(card) => card.lane !== "done" && card.owner === undefined && !shelved.has(card.id),
	);
	draw("Ready", round.ready);
	draw("Unassigned", unheld);
	draw("Shelved", round.shelved);
	draw("Done", round.done);
	return sections.length === 0 ? undefined : { kind: "sections", sections };
}

/**
 * The one line a reader sees without expanding.
 *
 * It states the outcome of the call — what happened, to which card, in which lane —
 * so the transcript is readable as a log. A refusal never reaches here: the shared
 * `detailsOrLine` draws that instead.
 *
 * `width` is the width it is drawn at: the block passes the one it was given, so a narrow terminal
 * drops a whole clause rather than cutting one. The unbounded default is for a reader with no width
 * to spend — a test asserting what the line says — and never for a block.
 */
export function collapsedLine(theme: Theme, details: BoardDetails, width = Number.POSITIVE_INFINITY): string {
	// The rollup line has always drawn its dots in `meta`, and a captured screen pins that ink: one
	// cell list, but the dot keeps the role its own branch gave it.
	const rollup = details.round !== undefined && details.card === undefined && !details.dropped && !details.archive;
	const dot = ` ${SEPARATORS.item} `;
	return cells(collapsedParts(theme, details), width, {
		align: "drop",
		separator: rollup ? ` ${paint(theme, "meta", SEPARATORS.item)} ` : dot,
	});
}

/**
 * The same line as cells, for the block that must drop one rather than cut one.
 *
 * A block builds its line before the width is known (`Text` wraps, and a second row without the
 * rail reads as part of the body), so the line is assembled here as whole clauses and spent where
 * the width is: the actor and the side clauses are what a narrow terminal gives up, and the card
 * keeps the columns — it is the answer.
 */
export function collapsedParts(theme: Theme, details: BoardDetails): string[] {
	const me = paint(theme, "faint", sanitizeLine(details.me.label));
	if (details.archive) return [archiveLine(theme, details.archive), me];
	// A dropped card is the one answer whose clause hangs off an id rather than a card, and it is
	// still the write's: a release the bus refused is the fact that keeps a peer off those paths.
	if (details.dropped)
		return [paint(theme, "label", `${cardRef(details.dropped)} dropped`), me, ...sideParts(theme, details.held)];
	const card = details.card;
	if (card) return [cardLine(theme, card), me, ...sideParts(theme, details.held), ...sideParts(theme, details.told)];
	const count = details.cards?.length ?? 0;
	const round = details.round;
	if (!round) return [paint(theme, "label", plural(count, "card")), me];
	// The rollup's own counts, minus the ones that are not an ask: the model reads these words on
	// the first line of its answer, so the block's one line and that text cannot count one board two
	// ways. A narrowed read passes its slice for the entries this does not print, and every kinded
	// entry is the round's — the whole board's — so a filter cannot put a slice's tally under it.
	const asks = roundTally(details.cards ?? [], round).filter(
		(entry): entry is BoardTally & { kind: DecisionKind } => entry.kind !== undefined && entry.count > 0,
	);
	if (asks.length > 0) {
		return [
			paint(theme, "label", plural(count, "card")),
			...asks.map((entry) => paint(theme, TONE_ROLE[DECISION_TONE[entry.kind]], entry.word)),
			me,
		];
	}
	return [paint(theme, "label", plural(count, "card")), plural(round.owners.length, "owner"), me];
}

/**
 * What an archive did, as the one line a reader sees.
 *
 * Every answer a call can give at once — cards folded away, cards an open card still waits
 * on, cards a bound left where they are, cards the store refused, and the card a second call
 * found already aside — so a sweep that failed on a card names it here instead of drawing a
 * count that reads as if it had not, and a bounded one says what it kept back rather than
 * reading as "that was all of it". The reasons stay in the text; the ids are what a reader
 * acts on.
 */
function archiveLine(theme: Theme, outcome: ArchiveOutcome): string {
	const parts: string[] = [];
	const moved = outcome.moved;
	if (moved.length === 1 && moved[0] !== undefined) {
		parts.push(paint(theme, "label", `${cardRef(moved[0])} archived`));
	} else if (moved.length > 1) {
		parts.push(paint(theme, "label", `${plural(moved.length, "card")} archived`));
	}
	if (outcome.already !== undefined) parts.push(paint(theme, "meta", `${cardRef(outcome.already)} already archived`));
	if (outcome.kept.length > 0)
		parts.push(paint(theme, "meta", `${plural(outcome.kept.length, "card")} kept: still waited on`));
	if (outcome.held.length > 0 && outcome.bound !== undefined)
		parts.push(paint(theme, "meta", `${plural(outcome.held.length, "card")} stayed: within ${outcome.bound}`));
	if (outcome.failed.length > 0) {
		const ids = outcome.failed.map((entry) => cardRef(entry.card)).join(", ");
		parts.push(paint(theme, "bad", `${ids} not archived`));
	}
	// A sweep with nothing to do is an answer: no move, no kept link, no held card, no refusal.
	if (parts.length === 0) parts.push(paint(theme, "label", "no finished cards to archive"));
	return parts.join(` ${SEPARATORS.item} `);
}

/**
 * One clause after the actor: the paths a lane crossing claimed or lost, or who was told of a
 * sign. Both are written by the write that produced them, so the block and the text carry the
 * same sentence; a call has at most one of them. A cell, so a narrow line drops it whole.
 */
function sideParts(theme: Theme, clause: string | undefined): string[] {
	return clause === undefined ? [] : [paint(theme, "meta", sanitizeLine(clause))];
}

/**
 * `#4 execute · Billing webhook accepts orders`, clipped by the caller's row helper.
 *
 * The lane wears the colour the page gives it — `LANE_WORDS`' role, through the tone
 * bridge — rather than one accent for all five.
 */
function cardLine(theme: Theme, card: Card): string {
	const id = paint(theme, "meta", cardRef(card.id));
	const lane = paint(theme, TONE_ROLE[LANE_WORDS[card.lane].role], card.lane);
	const title = paint(theme, "label", sanitizeLine(card.title));
	return `${id} ${lane} ${SEPARATORS.item} ${title}`;
}

function callSubject(action: BoardAction, args: Record<string, unknown>): string {
	if (action === "add") {
		const title = typeof args.title === "string" ? args.title.trim() : "";
		return title === "" ? "add" : `add ${title}`;
	}
	if (action === "read") {
		const parts = ["read"];
		if (args.round === true) parts.push("round");
		if (args.archived === true) parts.push("archive");
		if (typeof args.lane === "string") parts.push(args.lane);
		if (typeof args.query === "string" && args.query.trim() !== "") parts.push(`"${args.query.trim()}"`);
		if (args.mine === true) parts.push("mine");
		return parts.join(" ");
	}
	if (action === "archive") {
		return typeof args.olderThan === "string" ? `archive ${args.olderThan}` : "archive";
	}
	return action;
}

/**
 * The card's call line: the verb, the card, and the one field that says what the call was about.
 *
 * A lane, a peer, or the holder a release names — each is the detail that distinguishes two calls of the
 * same verb, so it rides the subject rather than being left to the expanded block.
 */
function cardSubject(action: CardAction, args: Record<string, unknown>): string {
	const card = cardRefOf(args.id);
	if (card === "") return action;
	if (action === "hand" && typeof args.to === "string" && args.to.trim() !== "")
		return `${action} ${card} ${SEPARATORS.arrow}${args.to.trim()}`;
	if (action === "release" && typeof args.from === "string" && args.from.trim() !== "")
		return `${action} ${card} from ${args.from.trim()}`;
	return `${action} ${card}`;
}

/** The two transcript hooks the board's tool registers, typed from the definition they belong to. */
type BoardRenderers = Required<
	Pick<ToolDefinition<typeof BoardParams, BoardDetails, Card>, "renderCall" | "renderResult">
>;

/** The card's, on the same terms. */
type CardRenderers = Required<
	Pick<ToolDefinition<typeof CardParams, BoardDetails, Card>, "renderCall" | "renderResult">
>;

export const renderBoardCall: BoardRenderers["renderCall"] = (args, theme, context) => {
	const action = normalizeBoardAction(args.action) ?? "read";
	return callLine(theme, context.lastComponent, BOARD_TOOL, callSubject(action, args as Record<string, unknown>));
};

export const renderCardCall: CardRenderers["renderCall"] = (args, theme, context) => {
	const action = normalizeCardAction(args.action) ?? "show";
	return callLine(theme, context.lastComponent, CARD_TOOL, cardSubject(action, args as Record<string, unknown>));
};

export const renderBoardResult: BoardRenderers["renderResult"] = (result, options, theme, context) =>
	resultBlock({ result, expanded: options.expanded === true, theme, last: context?.lastComponent });

export const renderCardResult: CardRenderers["renderResult"] = (result, options, theme, context) =>
	resultBlock({ result, expanded: options.expanded === true, theme, last: context?.lastComponent });

/** What both tools' results draw, so the two surfaces cannot answer one result two ways. */
function resultBlock(input: { result: AgentToolResult<BoardDetails>; expanded: boolean; theme: Theme; last: unknown }) {
	const { result, expanded, theme } = input;
	const text = reuseText(input.last);
	const details = toolDetails<BoardDetails>(result.details);
	const outcome = detailsOrLine(theme, result, expanded, details);
	if ("line" in outcome) {
		text.setText(outcome.line);
		return text;
	}
	// A read is the one verb with rows, so a collapsed block is the line that counts them: the rows
	// are what expanding adds, not a second copy of the line's answer.
	const rows = expanded ? resultInput(outcome.details) : undefined;
	if (!rows) {
		// Padded to the width, which is what Pi’s `Text` did before this line was built here: the frame
		// draws the line it is handed, and a captured screen pins the columns a shorter one leaves.
		return reuseBuilding(input.last, (width) => [{ text: padTo(collapsedLine(theme, outcome.details, width), width) }]);
	}
	const previous = input.last;
	const view = isTailResult<Card>(previous) ? previous : new TailResult<Card>(rows, theme);
	view.setInput(rows, theme);
	return view;
}
