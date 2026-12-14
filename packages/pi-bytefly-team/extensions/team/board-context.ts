/**
 * What a session is told about the cards it holds, once, before its first turn.
 *
 * The failure this answers is a session that resumes mid-card and does the work without ever
 * reading the board: the lane is the record, and a model that has not been told which lane its
 * card is in will work in the wrong one. So the first turn carries one small message — the
 * cards this session holds, and what each owes next — and nothing after it, because every
 * later turn already has the claim, the move, or the sign in its own transcript.
 *
 * The sentences come from `lib/record/workflow/reason.ts`, the page's own "what happens next" rule, so
 * the line a session reads and the line a lead reads on a card face cannot disagree. The cap
 * is a context budget, not a screen: three cards and one "more" line, which
 * `test/prompt-budget.test.ts` holds.
 *
 * Injection is `display: false`, the way `goal` restates its objective: the transcript stays
 * the work, and this is the state the work is in. The `context` handler keeps the newest copy
 * so a `/resume` cannot stack them.
 *
 * The seat's own block is the other message a session may be sent, and it is `lead-context.ts`:
 * two messages, two modules, because they share nothing but `fitLine` (#1285).
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type Card, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { ROUND_CLOSED } from "./round/round.ts";
import { laneFacts } from "./card/view.ts";
import { reasonFor } from "./card/reason.ts";
import { actorOf, type BoardSession } from "./card/session.ts";

/** The marker the model reads, and the custom type the session stores. */
export const BOARD_CONTEXT_MARKER = "[BOARD]";
export const BOARD_CONTEXT_TYPE = "board-context";

/** How many held cards the line names before it counts the rest. */
export const MAX_CONTEXT_CARDS = 3;

/** The whole message's ceiling, in characters. */
export const MAX_CONTEXT_CHARS = 320;

/** The longest one bullet may be: a `blocked` note is up to 200 characters, and one card should not spend the line. */
export const MAX_BULLET_CHARS = 200;

/** Room kept for the `and N more` line, so a bullet never pushes it past the ceiling. */
const MORE_RESERVE = "\n- and 99 more".length;

/**
 * What a turn says while this session is on no team.
 *
 * The tools are registered in every session (#1621), so this line is not what tells a model the
 * surface exists — the description does, in the same words. What it adds is the fact the description
 * cannot know: *this* session is on no team, on *this* turn. Without it a model reads a refusal as a
 * broken tool, and a reader who never looks at `/team` never learns there is a round at all.
 *
 * It prints `ROUND_CLOSED` verbatim — the sentence the description opens with and the refusal
 * answers with — so a closed surface cannot be described one way where a model plans and another
 * where it is refused. One line, inside the message's own ceiling.
 */
export function doorContext(): string {
	return `${BOARD_CONTEXT_MARKER} ${ROUND_CLOSED}`;
}

/** The cards this session holds and has not finished, in lane order and then by id. */
export async function heldCards(
	session: Pick<BoardSession, "store" | "who">,
	ctx: ExtensionContext,
): Promise<Card[] | undefined> {
	return (await ownedCards(session, ctx))?.filter((card) => card.lane !== "done");
}

/**
 * Every card this session holds, finished ones included, in lane order and then by id: the one scan
 * behind both readers, because a turn start frees a `done` card's claims and `heldCards` never
 * returns one. The line and the write gate take the same walk, filtered.
 */
export async function ownedCards(
	session: Pick<BoardSession, "store" | "who">,
	ctx: ExtensionContext,
): Promise<Card[] | undefined> {
	try {
		const me = actorOf(await session.who(ctx, ctx.cwd));
		const store = await session.store(ctx.cwd);
		const { cards } = await store.scan();
		return cards
			.filter((card) => holds(card, me))
			.sort(
				(left, right) => laneFacts(left.lane).order - laneFacts(right.lane).order || Number(left.id) - Number(right.id),
			);
	} catch {
		// A board that cannot be read is not a reason to fail the turn it was read for.
		return undefined;
	}
}

/**
 * The line, or `undefined` when this session holds nothing and has nothing to report.
 *
 * Nothing is the ordinary answer, and the one that keeps the message out of every session
 * that never touches the board: a line saying "you hold no cards" would be noise in a turn
 * that has nothing to do with the board.
 *
 * The budget is spent on whole bullets rather than on a slice: a card whose block note is long
 * is clipped with an ellipsis, and the cards that no longer fit are counted instead of being
 * cut off mid-sentence by the message's ceiling. `notes` are the things a turn start has to say
 * — a path it could not take, the cards it released — one bullet each inside the same ceiling,
 * so one sentence cannot push the line past it.
 *
 * Nothing is hidden any more (#1173), so the line has no narrow to explain: it names the cards this
 * session holds and the writes a turn start made, and the gate says the rest when a call asks.
 */
export function buildBoardContext(held: readonly Card[], notes: readonly string[] = []): string | undefined {
	// Nothing held and nothing swept is no message at all.
	if (held.length === 0) return notes.length === 0 ? undefined : releasedLine(notes);
	const lines = [`${BOARD_CONTEXT_MARKER} ${plural(held.length, "card")} ${held.length === 1 ? "is" : "are"} yours:`];
	const tail = notes.map((note) => `\n- ${fitLine(note)}`).join("");
	let shown = 0;
	for (const card of held.slice(0, MAX_CONTEXT_CARDS)) {
		const bullet = bulletOf(card);
		const rest = held.length - shown - 1;
		const fits =
			lines.join("\n").length + bullet.length + 1 + (rest > 0 ? MORE_RESERVE : 0) + tail.length <= MAX_CONTEXT_CHARS;
		if (!fits) break;
		lines.push(bullet);
		shown += 1;
	}
	if (held.length > shown) lines.push(`- and ${held.length - shown} more`);
	return `${lines.join("\n")}${tail}`;
}

/**
 * The line for a turn that holds nothing but did release cards: the sweep's sentence alone.
 *
 * Its ceiling is the message's own, less the marker that tells the model this message from the
 * transcript: there are no card bullets to spend it on, so a long list of released cards shortens
 * with an ellipsis and the turn is told who else it freed by the round.
 */
function releasedLine(notes: readonly string[]): string {
	const room = MAX_CONTEXT_CHARS - BOARD_CONTEXT_MARKER.length - 1;
	return `${BOARD_CONTEXT_MARKER} ${fitLine(notes.join("; "), room)}`;
}

/**
 * One line inside a bullet's ceiling: whole words where it can, an ellipsis where the tail was
 * cut. Not the terminal's `clip`, which is column arithmetic and re-emits the reset codes a
 * themed string carries — this line is read by the model, not drawn.
 *
 * The text is flattened to one line first: a stored block's reason is a paragraph somebody typed, so
 * a break inside it would draw a fifth line where `MAX_LEAD_LINES` is a contract, and every static
 * check is green either way (#1749). `sanitizeLine` is the boundary for the same reason it is
 * everywhere else — the reason is model-authored, and an escape in it must not reach the transcript.
 */
export function fitLine(text: string, max = MAX_BULLET_CHARS): string {
	const flat = sanitizeLine(text);
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max - 1);
	const at = cut.lastIndexOf(" ");
	// A line with no space to break on — one long path, say — is cut at the ceiling instead.
	return `${(at > max / 2 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

/** One card's bullet, fitted to {@link MAX_BULLET_CHARS} so a long reason cannot crowd the rest out. */
function bulletOf(card: Card): string {
	// No age is read for the lanes this names: `plan`, `execute` and `blocked` all answer without
	// one, and the formatter is the parameter `reason.ts` asks for.
	const reason = reasonFor(card, () => "now");
	return fitLine(`- ${cardRef(card.id)} (${card.lane})${reason === undefined ? "" : ` ${reason.text}`}`);
}

/** Whether a stored message is the line this module injected. */
export function isBoardContext(value: unknown): boolean {
	return (
		typeof value === "object" && value !== null && (value as { customType?: unknown }).customType === BOARD_CONTEXT_TYPE
	);
}
