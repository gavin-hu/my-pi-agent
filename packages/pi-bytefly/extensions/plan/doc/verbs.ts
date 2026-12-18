/**
 * The plan tool's verbs and fields, and the sentences every model-facing surface derives from them.
 *
 * `runtime.ts` re-exports the two tables so the schema, the stray-field gate, and every prompt read
 * one list; a rename reaches all of them or the drift suite fails. No prose here names a verb or a
 * field spelled somewhere else.
 */

/** The one tool's verbs, in the order the schema publishes them. */
export const PLAN_ACTIONS = ["enter", "write", "present", "exit"] as const;

/** One verb of the `plan` tool. */
export type PlanAction = (typeof PLAN_ACTIONS)[number];

/**
 * The fields each action reads.
 *
 * The parameters are one flat object, so every field reaches every action and only this table stops
 * one from reaching a verb that would drop it; `stray-field.ts` words the refusal and
 * `stray-field.test.ts` holds the other direction.
 */
export const PLAN_FIELDS: Record<PlanAction, readonly string[]> = {
	enter: [],
	write: ["title", "body", "file", "answers"],
	present: ["file"],
	exit: [],
};

/** The two fields the first write carries: `file` refines one, `answers` reports the review's notes. */
export const PLAN_WRITE_INPUTS = {
	title: PLAN_FIELDS.write[0] ?? "title",
	body: PLAN_FIELDS.write[1] ?? "body",
} as const;

/** The one sentence the planning prompts use for the approval door, with no separate sign verb. */
export const PLAN_APPROVAL_SENTENCE =
	"`plan` action `write` saves it, then `plan` action `present` shows it and records the person's approval — no separate sign call; a card's `contract` records that approved plan, distinct from `card present`";
