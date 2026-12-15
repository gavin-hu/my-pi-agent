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
import { type LandNoticeDeps, landNotice } from "./card/land-notice.ts";
import type { Door, Line, WordParse } from "./commands.ts";

/**
 * The custom-message type a landing posts its record under.
 *
 * The team pack's own, spelled the way `board-context.ts` spells `board-context` (#1265): `display: true`
 * with no renderer registered means Pi draws the content with its built-in markdown box, which wraps.
 * A type that a renderer claimed would be a second place the landing's sentence is decided.
 */
export const LANDED_TYPE = "landed";

/**
 * Land the card this session's board holds in `execute`, as the person whose keyboard typed the line.
 *
 * A landing is minutes rather than a keystroke — it cuts an arena, merges, runs the repository's gate and
 * pushes — so it reports the phase it is in, once a second, on one chat status line that both doors
 * share: `board: landing #856 — merge 9s`. What it says is the phase the verb has reached and nothing it
 * has not, and the line ends on every path — published (`done`), refused or thrown (`stopped`). A refusal
 * writes nothing at all, because the verb states its first phase after the questions the door can
 * answer, so a card that cannot be landed costs one line and no status at all (#1805).
 *
 * What it says when it is done is the door's own answer, and it says it twice over: the whole record —
 * the merge, the proof, what the merge took out of the tree, the push, the close and the claims it freed —
 * goes to the transcript as a `landed` message, where a repaint cannot replace it and `/resume` still
 * reads it; the line the terminal gets is the glance, because a toast is a thing the person is looking
 * at and not a thing the session can read back.
 */
export async function landLine(
	door: Door,
	ctx: ExtensionCommandContext,
	parsed: WordParse,
	deps: LandNoticeDeps = {},
): Promise<Line> {
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: "board: land needs a card id — e.g. /board land 4", tone: "info" };
	// One chat status line for every phase the verb reaches, and no surface check: the line is the same in
	// a TUI pane, a print, JSON or RPC — a landing that never reaches a phase keeps the refusal's one line.
	const notice = landNotice(ctx, id, deps);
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
			seat: () => landSeatFrom(door.session, store, ctx.cwd),
			phase: notice.show,
			...(door.notify === undefined ? {} : { notify: door.notify }),
		});
		if (answer.kind === "refused") {
			notice.finish("stopped");
			return { text: `board: ${answer.error}`, tone: "info" };
		}
		notice.finish("done");
		// The record is the door's sentence and nothing else: a second summary here is the copy that drifts.
		const record = `board: ${answer.text}`;
		const recorded = send(door.pi, record);
		// A host with no transcript (a surface that cannot take a custom message) still owes the word its
		// answer, so the old behaviour is the fallback rather than a second channel: the toast carries it all.
		if (!recorded) return { text: record, tone: "info" };
		const resumed = answer.resumed ? ", resumed" : "";
		return { text: `board: ${cardRef(id)} landed — merge ${answer.merge.slice(0, 8)}${resumed}`, tone: "info" };
	} catch (error) {
		// A seam that threw is the door's failure, not a refusal: the notice says so rather than reading as
		// the board's judgement on the card, and the line that showed phases ends stopped.
		notice.finish("stopped");
		return { text: `board: land ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
}

/**
 * Put the landing's record in the transcript, and answer whether it went.
 *
 * `display: true` is what makes Pi draw it, and `LANDED_TYPE` has no renderer registered anywhere: Pi's
 * own markdown box draws the message, which wraps — the shared notice's renderer clips every row to the
 * terminal's width, and the one clause a landing must not cut is the `/reload` list (#1728). A refusal
 * from the host is a throw here and nothing more: the caller falls back to the line it was going to say.
 */
function send(pi: Door["pi"], content: string): boolean {
	try {
		pi.sendMessage({ customType: LANDED_TYPE, content, display: true });
		return true;
	} catch {
		return false;
	}
}
