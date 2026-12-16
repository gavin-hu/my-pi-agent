/**
 * `/board sign <id> [--why <sentence>]` — the person's pen, and the one word that writes a signature.
 *
 * The gate is the card's, not the person's to name: `signWord` answers `approve` in `plan` and `review`
 * everywhere else, so a person learns one word and the record still says which rule it answered. What
 * follows is the op the two old words each built — the plan proof an approval covers, the state machine's
 * refusals, and the notice a sign owes the owner — so this module spells no gate rule of its own; the one
 * rule it does write is that `--why` is the spot-check's. Its own module because `commands.ts` is the
 * surface, and this is one word's body, loaded by that word.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { createDeliver } from "./session/client.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { landedClause, ranClause } from "./round/round-text.ts";
import { personActor, type SignKind, signMark, signWord } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { ArtifactProof, CardOp } from "./card/answer.ts";
import type { BoardStore, MutateResult } from "./card/door.ts";
import { type Door, type Line, WHY_FLAG, type WordParse } from "./commands.ts";

/**
 * Sign the one gate the card owes, as the person whose keyboard typed the line.
 *
 * The write is the same `mutate` the tool uses, so the rules are the state machine's: a card nobody
 * presented, a presentation the card has outgrown, a card already signed and a plan file that is gone
 * are each refused with the sentence the tool would give. What this door adds is the session, the one
 * identity a keyboard has: the pen is the person's and nobody else's, so the label the board names is
 * what the sign *records* and never what admits one. The message that follows is the tool's too — a
 * command cannot call a tool, so `settleNotice` sends by the request the bus answers.
 */
export async function signLine(door: Door, ctx: ExtensionCommandContext, parsed: WordParse): Promise<Line> {
	const why = parsed.flags.get(WHY_FLAG.name);
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: "board: sign needs a card id — e.g. /board sign 4", tone: "info" };
	let result: MutateResult;
	let store: BoardStore;
	let sign: SignKind;
	// The pen is the person's and nobody else's: a `/` word is a keystroke, which is the one fact this
	// system can read as attendance, so a session typing this line signs as the person it cannot be.
	const actor = personActor();
	try {
		// The gate is the record's, and it is read in the one order that costs nothing first: the store
		// names the card, and the plan is proved only for the word that covers one.
		store = await door.session.store(ctx.cwd);
		const card = await store.read(id);
		if (card === undefined) return { text: `board: ${cardRef(id)} is not on this board`, tone: "info" };
		sign = signWord(card);
		// `--why` is the spot-check's, because a contract is signed as read: a flag that reached the other
		// gate would be a reason recorded for a judgement nobody made.
		if (why !== undefined && sign === "approve") {
			return {
				text: `board: ${cardRef(id)} owes a contract, which is signed as read — ${WHY_FLAG.name} is the spot-check's`,
				tone: "warning",
			};
		}
		// An approval covers the plan the card names as well as its wording, so it is proved before the
		// write — the same proof the tool hands in, from the one module that reads it. A spot-check needs
		// none: the run is the presentation's, and the `done` move proves the plan then.
		const proof = sign === "approve" ? await door.defer.proof.get() : undefined;
		const artifact = proof === undefined ? undefined : await proof.provedPlan(door.session, ctx.cwd, store, id);
		result = await store.mutate(id, signOp(sign, why, artifact), actor, door.session.now());
	} catch (error) {
		return { text: `board: sign ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
	if (!result.ok) return { text: `board: ${result.error}`, tone: "info" };
	// The write path's crossing decides from the result: an approval is the lane change into `execute`,
	// and every changed write asks the same rule rather than a verb remembering which one crosses.
	if (result.changed) await door.session.cross(ctx, result).catch(() => undefined);
	// The gate's own word, because the lane is what decided which signature the person just wrote: the
	// signer at the keyboard is always the person, so the line names the card and the gate and leaves
	// `by the person` to the record.
	const gate =
		sign === "approve"
			? result.changed
				? "contract approved"
				: "contract is already approved"
			: result.changed
				? "spot-checked"
				: "is already spot-checked";
	// The close is a review's fact and never an approval's, so the word decides whether the card is
	// asked at all: a card in plan that carries a review — a hand-edited file, since no path writes
	// one — must not put its reason on the line an approval prints.
	const reason = sign === "review" ? result.card.review?.byInstruction : undefined;
	const how = reason === undefined ? "" : " · closed by instruction";
	// What ran is the one fact a person at a keyboard cannot see in the card: the sign's own words,
	// in the one sentence the tool's card and the page's dialog print.
	const evidence = ranClause(result.card.review?.verified) + landedClause(result.card.landed);
	// The word the sign records: the person's own, because that is the one author a card file can name
	// without a session.
	const by = signMark(actor).by;
	const text = `board: ${cardRef(id)} "${result.card.title}" ${gate}${how}${evidence}`;
	// A spot-check opens the landing, and the person at the keyboard is the hand that does it: the line
	// ends with the one move left. A card closed by instruction is already done, and a landed card has
	// made the move, so neither names one.
	const next =
		sign === "review" && reason === undefined && result.card.landed === undefined ? ` · next: /board land ${id}` : "";
	// The message is the tool's rule as well as its transport — `announce` on the result is what a
	// fresh stamp and an untold repeat both set, so this door re-sends a sign the owner never heard
	// exactly as the tool does. The sign's own signer may record it, which is why the actor the line
	// was written with is the one handed on: `announced` compares with `signedAs`.
	if (result.notice !== sign) return { text: text + next, tone: "info" };
	const { settleNotice } = await door.defer.notices.get();
	// The message and the record are one body, shared with the tool's door, settled on the store this
	// line already opened: `announced` compares with the mark that sign carries.
	const settled = await settleNotice({
		store,
		card: result.card,
		kind: result.notice,
		by,
		actor,
		ctx,
		deliver: door.notify ?? createDeliver(door.pi),
		at: door.session.now(),
		audience: { roster: () => door.session.roster(ctx.cwd), now: () => door.session.now() },
	});
	const clause = settled.line?.trim();
	return { text: (clause === undefined ? text : `${text} · ${clause}`) + next, tone: "info" };
}

/**
 * The operation one `/board sign` line makes: the gate the card owes, the reason a spot-check may
 * carry, and the plan it proved.
 *
 * No run rides a sign any more: the run is the one a session presented, and the person's word answers
 * that ask rather than starting a command of its own — `requestRefusal` refuses a card nobody presented.
 */
function signOp(sign: SignKind, why: string | undefined, artifact: ArtifactProof | undefined): CardOp {
	if (sign === "review") return why === undefined ? { kind: "review" } : { kind: "review", override: why };
	return { kind: "approve", ...(artifact === undefined ? {} : { artifact }) };
}
