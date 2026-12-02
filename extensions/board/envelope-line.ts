/**
 * What a short set is told: the cause, and the one write or door that widens it.
 *
 * The envelope hides by effect class (`lib/host/policy.ts`), so what it takes is not a list this
 * module could name: `process` (`bash`, `powershell`, `job`, `watch`), `tree` (`write`, `edit`,
 * `worktree`), `remote` (`send_wechat`), the three the seat denies by name (`memory`, `open_path`,
 * `code_review`), and any tool with no row in the table at all. One write brings every one of them
 * back, so the sentence names the cause and the write — a list of the verbs is a list that drifts
 * from the policy (#1157).
 *
 * The fourth state is not a narrowing at all: `Tools` is a set that came back short because the
 * process that hid a name is gone, and no card write can help — the host's `defaultTools` setting
 * is the only door that adds a tool no extension remembers hiding (#1156, #1171). It is one case
 * here rather than a second line, because a session reads one sentence about its set and not two.
 *
 * It has to be a line rather than a refusal: pi answers a call to a tool outside the active set
 * with `Tool <name> not found` before anything spawns, and `tool_call` never sees that call, so no
 * extension can reword the miss. The injected turn line is the only channel that reaches the model
 * before it calls — the one `context.ts` already uses for the cards.
 *
 * The worst case is measured, not quoted: a roster name is capped at 20 characters
 * (`team.teammates`) and a card id grows a digit at a time, so `envelope-line.test.ts` builds the
 * longest of each and holds the constant to it. `context.ts` fits the line to that ceiling with an
 * ellipsis, so a longer name shortens rather than breaking the message's own budget.
 */

import { cardRef } from "../../lib/board/card.ts";

/**
 * What would widen the envelope: the one write the line names.
 *
 * Three states of a narrow and one that is not: a card of this session's to move, another
 * session's `execute` card to free, nothing to take yet, or a set that came back short with the
 * card already held — where the door is the host's `defaultTools` setting rather than any card
 * write. Anything else — plan mode engaged beside it, the seat — is not a write a member can make,
 * and a line that named one would be advice the gates refuse.
 */
export type EnvelopeNotice =
	| { readonly kind: "move"; readonly id: string }
	| { readonly kind: "release"; readonly id: string; readonly owner: string }
	| { readonly kind: "take" }
	| { readonly kind: "tools" };

/**
 * The longest a notice may be, measured rather than chosen: `envelopeLine({ kind: "release", id:
 * "12345", owner: "w".repeat(20) })` is 130 — a five-digit ref and the roster's 20-character cap
 * — and `envelope-line.test.ts` holds this number to that sentence, so a longer clause moves it.
 */
export const MAX_ENVELOPE_CHARS = 130;

/** One line: the cause, then the write that widens it. */
export function envelopeLine(notice: EnvelopeNotice): string {
	switch (notice.kind) {
		case "move":
			return `narrowed: no \`execute\` card of yours — \`card move ${notice.id} lane: execute\` widens it.`;
		case "release":
			return `narrowed: ${cardRef(notice.id)} is in \`execute\` but held by ${notice.owner} — \`card release ${notice.id} from: ${notice.owner}\`, then take it.`;
		case "take":
			return "narrowed: no `execute` card of yours — `card take <id>` then `card move <id> lane: execute` widens it.";
		case "tools":
			// The one state that is not a narrow: the card is held and the set came back short, so the write
			// this session owes is none — the host's door is what adds a name no extension remembers hiding.
			return "short: `bash` is not active though you hold an `execute` card — Pi's `defaultTools` setting adds it back.";
	}
}
