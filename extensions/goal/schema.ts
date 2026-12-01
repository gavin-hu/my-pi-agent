/**
 * Parameter schema and validation for the `goal` tool.
 *
 * Pure: no host APIs, no terminal. The text boundary is here — sanitizing, the cap, and the
 * model's own status list — while the rules a write is held to are
 * `lib/goal/record.ts`'s `resolveGoal`, so the tool cannot accept a transition the record
 * would refuse. Invalid input throws a model-readable `Error` before any state changes, so
 * the model retries with a corrected objective instead of corrupting the goal.
 */

import { Type, type Static } from "typebox";
import { overLimit } from "../../lib/core/copy.ts";
import { sanitizeLine } from "../../lib/core/text.ts";
import { type Goal, MAX_OBJECTIVE, resolveGoal } from "../../lib/goal/record.ts";

export { MAX_OBJECTIVE } from "../../lib/goal/record.ts";
import { StringEnum } from "../../lib/host/tool-schema.ts";
import { GOAL_ACTIONS, GOAL_STATUSES, type GoalStatus, MODEL_STATUSES } from "./types.ts";

const GoalStatusEnum = StringEnum(MODEL_STATUSES, {
	description:
		'"achieved" completes the goal; an explicit "active" records a final objective. Omit it to let the goal workflow decide the phase, which asks once whether to plan first.',
});

export const GoalParams = Type.Object({
	objective: Type.String({
		maxLength: MAX_OBJECTIVE,
		description: "The complete session goal, as a single line. Pass an empty string to clear the goal.",
	}),
	status: Type.Optional(GoalStatusEnum),
});

/**
 * Structured result returned as `structuredContent`, mirroring the `details`
 * payload so codemode/scripts can read the goal as data. `goal` is `null` when
 * the goal was cleared.
 */
export const GoalResult = Type.Object({
	goal: Type.Union([
		Type.Object({
			objective: Type.String({ maxLength: MAX_OBJECTIVE }),
			status: StringEnum(GOAL_STATUSES),
		}),
		Type.Null(),
	]),
	action: StringEnum(GOAL_ACTIONS),
	error: Type.Optional(Type.String()),
});

export type GoalArgs = Static<typeof GoalParams>;

/** The sentence a refused write prints, so the model can correct it. */
const REFUSAL_TEXT: Record<string, string> = {
	"blank-achieve":
		'an empty objective clears the goal; to mark the goal achieved, resend the full objective with status "achieved".',
	"model-cannot-draft": `status must be one of ${MODEL_STATUSES.join(", ")}.`,
};

function normalizeStatus(raw: unknown): GoalStatus {
	if (raw === undefined) return "active";
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : undefined;
	if (value && (MODEL_STATUSES as readonly string[]).includes(value)) return value as GoalStatus;
	throw new Error(`status must be one of ${MODEL_STATUSES.join(", ")}.`);
}

/**
 * Validate and normalize the model's goal, or refuse it.
 *
 * Returns `null` for the clear signal, which `resolveGoal` allows only with a blank
 * objective — an `achieved` goal with none is refused, so completing a goal can never be
 * mistaken for clearing it. The status is validated first, so an unknown value is rejected
 * even when the objective is empty, matching the documented contract.
 */
export function normalizeGoal(raw: unknown): Goal | null {
	const args = (raw ?? {}) as Partial<GoalArgs>;
	const status = normalizeStatus(args.status);
	// `sanitizeLine` is the shared boundary for model text: control characters become
	// spaces and the result collapses to one line.
	const objective = typeof args.objective === "string" ? sanitizeLine(args.objective) : "";
	const resolved = resolveGoal({ objective, status }, "model");
	if ("refusal" in resolved) throw new Error(REFUSAL_TEXT[resolved.refusal] ?? "the goal was refused.");
	if (resolved.goal === null) return null;
	if (resolved.goal.objective.length > MAX_OBJECTIVE) {
		throw new Error(overLimit("objective", resolved.goal.objective.length, MAX_OBJECTIVE));
	}
	return resolved.goal;
}
