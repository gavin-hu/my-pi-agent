/**
 * `/board land <id>` — the keyboard's landing: the pen that signed a card publishes it.
 *
 * The door is `landCardDoor`'s and nothing here re-decides it: the card, its lane, its sign, its tree,
 * the arena, the merge and the push are the same call `card land` makes, and the only difference is the
 * hand asking — `personActor()`, because a `/` word is a keystroke, which is the one fact this host reads
 * as attendance. Before #1736 the word did not exist, so a person who had signed a card had no way to
 * publish it, and a session holding a card in `execute` could never take the seat that was the only door;
 * the refusal those two met named a `/lead steal` the second is refused at too.
 *
 * Its own module because `commands.ts` is the surface, and this is one word's body, loaded by that word
 * through the entry's record — a session that never lands pays nothing for the arena or the gate.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { landCardDoor, landSeatFrom } from "./card/land-door.ts";
import type { Door, Line, WordParse } from "./commands.ts";

/**
 * Land the card this session's board holds in `execute`, as the person whose keyboard typed the line.
 *
 * A landing is minutes rather than a keystroke — it cuts an arena, merges, runs the repository's gate and
 * pushes — so the first thing it says is that it started: a word that prints nothing until the merge is
 * over reads like a word that did nothing. What it prints last is the door's own answer, which already
 * carries the merge, the push, the close and any clause that refused one of them.
 */
export async function landLine(door: Door, ctx: ExtensionCommandContext, parsed: WordParse): Promise<Line> {
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: "board: land needs a card id — e.g. /board land 4", tone: "info" };
	// No backticks in a `ui.notify` line: this one goes to the terminal directly, not through `say`, and
	// `plainDoor` is that door's.
	ctx.ui.notify(`board: landing ${id} — arena, merge, gate, push`, "info");
	try {
		// The store is opened twice on purpose: once here for the directory the lease lies beside, and once
		// by the door's own seam, which is the same open on the session's memo — one call, one directory.
		const store = await door.session.store(ctx.cwd);
		const answer = await landCardDoor({
			pi: door.pi,
			runtime: door.session,
			ctx,
			me: personActor(),
			card: id,
			seat: () => landSeatFrom(door.session, store.dir, ctx.cwd),
			...(door.notify === undefined ? {} : { notify: door.notify }),
		});
		return answer.kind === "landed"
			? { text: `board: ${answer.text}`, tone: "info" }
			: { text: `board: ${answer.error}`, tone: "info" };
	} catch (error) {
		// A seam that threw is the door's failure, not a refusal: the notice says so rather than reading as
		// the board's judgement on the card.
		return { text: `board: land ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
}
