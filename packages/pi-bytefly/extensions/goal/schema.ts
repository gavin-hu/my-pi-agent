/**
 * Parameter schema and validation for the `goal` tool.
 *
 * Pure: no host APIs, no terminal. The text boundary is here — sanitizing, the cap, and the
 * model's own state list — while the rules a write is held to are
 * `lib/record/goal/record.ts`'s `resolveGoal`, so the tool cannot accept a write the record would
 * refuse. Invalid input throws a model-readable `Error` before any state changes, so the
 * model retries with a corrected objective instead of corrupting the goal.
 */

import { Type, type Static } from "typebox";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { type Goal, MAX_OBJECTIVE, resolveGoal } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";

export { MAX_OBJECTIVE } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { GOAL_ACTIONS, GOAL_STATUSES, type GoalStatus } from "./types.ts";

const GoalStatusEnum = StringEnum(GOAL_STATUSES, { description: '"done" finishes it; default "active".' });

export const GoalParams = Type.Object({
	objective: Type.String({
		maxLength: MAX_OBJECTIVE,
		description:
			"The complete session goal, as a single line; it replaces the previous goal on every call, and an empty string clears it.",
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
	openTodos: Type.Optional(Type.Integer()),
	error: Type.Optional(Type.String()),
});

export type GoalArgs = Static<typeof GoalParams>;

/** The sentence a refused write prints, so the model can correct it. */
const REFUSAL_TEXT: Record<string, string> = {
	"blank-done":
		'an empty objective clears the goal; to mark the goal done, resend the full objective with status "done".',
};

function normalizeStatus(raw: unknown): GoalStatus {
	if (raw === undefined) return "active";
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : undefined;
	if (value && (GOAL_STATUSES as readonly string[]).includes(value)) return value as GoalStatus;
	throw new Error(`status must be one of ${GOAL_STATUSES.join(", ")}.`);
}

/**
 * Validate and normalize the model's goal, or refuse it.
 *
 * Returns `null` for the clear signal, which `resolveGoal` allows only with a blank
 * objective — a `done` goal with none is refused, so finishing a goal can never be
 * mistaken for clearing it. The status is validated first, so an unknown value is rejected
 * even when the objective is empty, matching the documented contract.
 */
export function normalizeGoal(raw: unknown): Goal | null {
	const args = (raw ?? {}) as Partial<GoalArgs>;
	const status = normalizeStatus(args.status);
	if (typeof args.objective !== "string") {
		throw new Error("objective is required; pass an empty string to clear the goal.");
	}
	// `sanitizeLine` is the shared boundary for model text: control characters become
	// spaces and the result collapses to one line. `resolveGoal` applies the same
	// gate itself; this copy only lets the refusal name the sanitized length.
	const objective = sanitizeLine(args.objective);
	const resolved = resolveGoal({ objective, status });
	if ("refusal" in resolved) {
		if (resolved.refusal === "over-limit") throw new Error(overLimit("objective", objective.length, MAX_OBJECTIVE));
		throw new Error(REFUSAL_TEXT[resolved.refusal] ?? "the goal was refused.");
	}
	return resolved.goal;
}
