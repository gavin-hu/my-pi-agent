/**
 * A key's three surfaces as one table: what a row offers, what it asks, and what it says when it
 * will not touch the row at all.
 *
 * A screen that acts on a row has to keep one key in three places — its hint, its question, its
 * answer — and the bug is always the same shape: a key offered where it does nothing, or an act no
 * hint mentions. One table over the three, generic over the row and the context the verbs read, so
 * a screen's keys cannot disagree with themselves and two screens cannot end up holding two copies
 * of one key. The row and the context are both parameters on purpose: what a verb may reach is the
 * screen's vocabulary, and a table that learned one screen's would not be shared.
 *
 * Nothing here knows a screen. `run`, `ask` and `compose` hand the work back to whoever pressed, and
 * `say` is the sentence a refusal prints, so every one of these is a shape rather than a function.
 * The module is types only, which is what makes adopting it free: an `import type` is erased, so no
 * entry's static graph moves.
 */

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
