/**
 * A key's three surfaces as one table: what a row offers, what it asks, and what it says when it
 * will not touch the row at all — and the one line the footer prints from it.
 *
 * A screen that acts on a row has to keep one key in three places — its hint, its question, its
 * answer — and the bug is always the same shape: a key offered where it does nothing, or an act no
 * hint mentions. One table over the three, generic over the row and the context the verbs read, so
 * a screen's keys cannot disagree with themselves and two screens cannot end up holding two copies
 * of one key. The row and the context are both parameters on purpose: what a verb may reach is the
 * screen's vocabulary, and a table that learned one screen's would not be shared.
 *
 * The table is types; {@link verbHints} is the one value, because the footer's line is the table's own
 * reading and every screen would otherwise spell it the same way. A screen presses through
 * `DockListScreen.pressVerb`, which is the other half and stays with the screen that owns the
 * confirm layer and the field.
 */

import type { ScreenHint } from "./frame.ts";
import type { TuiRole } from "./tokens.ts";

/** A verb's work, answered with the line the footer shows. */
export type PressRun = () => Promise<string>;

/**
 * What one press does: act, ask first, ask for a line, say why not — or nothing, when the key is not
 * this row's.
 *
 * A verb owns its own sentence, so the screen never spells one. `compose` is `ask` with a body: the
 * screen supplies the field and hands back what was typed, and an empty body is the screen's to
 * treat as a dismissal rather than every verb's to guard.
 */
export type VerbPress =
	| { kind: "run"; run: PressRun }
	| { kind: "ask"; prompt: string; run: PressRun }
	| { kind: "compose"; prompt: string; run: (text: string) => Promise<string> }
	| { kind: "say"; text: string }
	| { kind: "none" };

/** One key, over one row type and the context its verbs read. */
export interface Verb<Row, Ctx> {
	readonly key: string;
	/** The words beside the key, or undefined when this row has no such act to offer. */
	hint(row: Row | undefined, ctx: Ctx): string | undefined;
	/** What pressing it does here, row and context included. */
	press(row: Row | undefined, ctx: Ctx): VerbPress;
}

/**
 * The footer's words for one row: a hint per verb that offers it, in the table's order.
 *
 * The map is here rather than in each screen because it is the table's own reading — `key` beside
 * `hint`, every verb that answered, nothing that refused — and a screen that spelled it again would
 * be the second copy of the one rule this module exists to keep.
 */
export function verbHints<Row, Ctx>(
	verbs: readonly Verb<Row, Ctx>[],
	row: Row | undefined,
	ctx: Ctx,
	color: TuiRole = "warn",
): ScreenHint[] {
	return verbs.flatMap((verb) => {
		const label = verb.hint(row, ctx);
		return label === undefined ? [] : [{ text: `${verb.key} ${label}`, color }];
	});
}
