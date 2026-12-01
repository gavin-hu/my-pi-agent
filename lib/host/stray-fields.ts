/**
 * A field a tool call carries but its action does not act on.
 *
 * An action-shaped tool publishes one flat parameter object, so every field is
 * offered to every action at once; that is harmless only while each action reads
 * its own. A field that reaches an action which never reads it used to be dropped
 * in silence — `board add` with `dependsOn` wrote the card without the link and
 * answered success, and `team offer` with `to` broadcast to every live session
 * while the caller believed it had named one. The caller could not tell what was
 * recorded from what was ignored, and nothing in the result said which.
 *
 * So the table of what each action reads lives with the tool (`ACTION_FIELDS`),
 * and this is the sentence a call is refused with: it names every stray field and
 * the action that does take it, which makes the retry one call away. The table is
 * keyed in the order the actions are documented, because that order is how the
 * message lists the verbs that take a field.
 *
 * Value-only, as `lib/` must be: the tables are the callers'.
 */

import { listOf } from "../core/format.ts";

/** The fields each action reads, keyed in the order the actions are documented. */
export type ActionFields = Readonly<Record<string, readonly string[]>>;

/**
 * A tool's table, for the field its own verbs do not read but another tool's do.
 *
 * Since the surface became two tools, a field can be a stranger to the one called and still be
 * somebody's: `board`'s `add` has no `goal`, and `card`'s `contract` writes one. A sentence saying
 * "belongs to no action" would be false, and the caller would have no retry — so the sibling table is
 * asked before the refusal gives up.
 */
export interface SiblingFields {
	/** The tool that owns the table, as the sentence addresses it. */
	tool: string;
	fields: ActionFields;
}

/**
 * Why a call carries a field its action does not act on, or nothing when it is clean.
 *
 * `undefined` is not a stray: an optional field the caller left out was never passed,
 * and a schema makes every unset one `undefined`.
 */
export function strayField(
	action: string,
	args: Record<string, unknown>,
	fields: ActionFields,
	siblings: readonly SiblingFields[] = [],
): string | undefined {
	const mine = fields[action] ?? [];
	const stray = Object.entries(args)
		.filter(([field, value]) => value !== undefined && field !== "action" && !mine.includes(field))
		.map(([field]) => field);
	if (stray.length === 0) return undefined;
	// One stray reads as "takes it"; several need their names, or the sentence stops
	// saying which field goes where.
	const named = (field: string): string => {
		const taking = Object.keys(fields).filter((candidate) => fields[candidate]?.includes(field));
		if (taking.length === 0) {
			// The other tool's verbs are addressed with it: a bare `contract` beside `add` reads as one of
			// this tool's own, and the retry would be a call that does not exist here.
			const elsewhere = siblings
				.map((sibling) => ({
					tool: sibling.tool,
					verbs: Object.keys(sibling.fields).filter((candidate) => sibling.fields[candidate]?.includes(field)),
				}))
				.filter((found) => found.verbs.length > 0);
			if (elsewhere.length === 0) return `${field} belongs to no action`;
			return elsewhere
				.map(({ tool, verbs }) => {
					const quoted = verbs.map((verb) => `\`${verb}\``);
					const list = quoted.length === 2 ? quoted.join(" and ") : listOf(quoted, "and");
					return `${tool} ${list} ${verbs.length === 1 ? "takes" : "take"} ${stray.length === 1 ? "it" : field}`;
				})
				.join("; ");
		}
		const verbs = taking.map((one) => `\`${one}\``);
		// Two read as "a and b"; three or more take the serial comma, or the list stops saying
		// where one verb ends and the next begins.
		const list = verbs.length === 2 ? verbs.join(" and ") : listOf(verbs, "and");
		return `${list} ${taking.length === 1 ? "takes" : "take"} ${stray.length === 1 ? "it" : field}`;
	};
	return `${action} does not act on ${stray.join(", ")}: ${stray.map(named).join("; ")}.`;
}
