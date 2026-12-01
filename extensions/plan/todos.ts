/**
 * The plan↔todo bridge (pure).
 *
 * `todo` is whole-list replacement, so seeding an approved plan straight over
 * the list would discard whatever the user was already tracking. This module
 * merges the plan's steps into the list `lib/todo/replay.ts` replays from the
 * session branch: existing items keep their place and status, a step whose text
 * is already present is skipped, and the tool's item cap is respected without
 * dropping anything the user had. It also mirrors a step's new state back onto
 * the item it seeded, so ticking the plan file keeps the list honest.
 */

import { MAX_TODOS, type PlanStepRef, type TodoItem } from "../../lib/todo/item.ts";
import { elideStep, matchesStepText, normalizeStepText, type PlanStep, type StepUpdate } from "./steps.ts";

/**
 * A step as the bridge seeds it: the plan's own words, and the marker its row should carry.
 *
 * The marker travels with the step rather than through another parameter, so nothing between
 * an approval and the list has to remember which plan it was working on.
 */
export interface SeededStep extends PlanStep {
	/** What the row this step seeds records about where it came from. */
	planStep?: PlanStepRef;
}

/** Whether a row carries exactly this plan step. */
function samePlanStep(at: PlanStepRef | undefined, want: PlanStepRef): boolean {
	return at !== undefined && at.path === want.path && at.step === want.step;
}

/** The merged list plus the counts the approval message reports. */
export interface TodoMerge {
	todos: TodoItem[];
	/** Plan steps appended to the list. */
	added: number;
	/** Plan steps already in the list (same normalized text). */
	skipped: number;
	/** Existing items kept as they were. */
	kept: number;
	/**
	 * Untouched items dropped because they were seeded by an earlier approval of this
	 * plan and are no longer one of its steps: the plan was renamed or rewritten.
	 */
	replaced: number;
	/**
	 * Older seeds kept because someone had already started or finished them. Deleting one
	 * would erase work a reader did, so they are reported instead of replaced.
	 */
	stale: number;
	/**
	 * The items this plan owns after the merge: every item an earlier approval seeded that is
	 * still in the list, plus what this one appended. The next approval may replace exactly
	 * these — never an item the reader wrote, whose text a step only happened to match.
	 */
	seeded: string[];
	/** Plan steps left out because the list reached its cap. */
	deferred: number;
	/**
	 * What happened to the trailing checklist item (the plan's verification
	 * summary): appended after the steps, already present, or left out by the cap.
	 */
	trailing?: "added" | "skipped" | "deferred";
}

/** What the tick-time mirror did for one `steps` batch. */
export interface TodoMirror {
	/** The list after the matching items were brought in line with the plan. */
	todos: TodoItem[];
	/** Items whose status the batch changed. */
	updated: number;
	/** Steps in the batch with no matching item, so nothing was written for them. */
	unmatched: number;
}

/**
 * Bring the todo items seeded at approval in line with the plan's new step
 * statuses.
 *
 * A row is found by the marker it carries — `(plan, step)` — because the caller's
 * `expected` has already proved that number still means that step, so the row is known by
 * what it came from rather than by its words: reword a step and its row is still ticked.
 * Only a row nobody claimed may match by text, which keeps the rule that an item the reader
 * already had and that names the same task is that task. Only `status` changes, and the last
 * update for a step number wins, the same rule the plan file's own edit follows. An update
 * that changes nothing is not counted, so a refused or repeated call does not churn the
 * widget.
 */
export function mirrorStepStatuses(existing: TodoItem[], updates: readonly StepUpdate[], path: string): TodoMirror {
	const byStep = new Map<number, StepUpdate>();
	for (const update of updates) byStep.set(update.step, update);
	const todos = existing.map((todo) => ({ ...todo }));
	let updated = 0;
	let unmatched = 0;
	for (const update of byStep.values()) {
		const at = { path, step: update.step };
		let index = todos.findIndex((todo) => samePlanStep(todo.planStep, at));
		if (index === -1) {
			// A todo item is the step shortened to one line, so the step the caller named is
			// compared in that same form: the item holds the elision, the caller holds the
			// file's line, and both are this step. Only an unclaimed row may match this way.
			const want = elideStep(update.expected);
			index = todos.findIndex((todo) => todo.planStep === undefined && matchesStepText(todo.content, want));
		}
		if (index === -1) {
			unmatched += 1;
			continue;
		}
		const todo = todos[index];
		if (todo === undefined || todo.status === update.status) continue;
		todos[index] = { ...todo, status: update.status };
		updated += 1;
	}
	return { todos, updated, unmatched };
}

/**
 * Merge the plan's steps into an existing list. Existing items come first and
 * keep their status, and the appended steps stop at `max` items — the rest are
 * counted as deferred, never dropped.
 *
 * `trailing` is the plan's verification summary: it is appended after every step
 * (still subject to the same duplicate and cap rules) but is not counted as a
 * step, because it is not one.
 */
export function mergeTodos(
	existing: TodoItem[],
	steps: readonly SeededStep[],
	max: number,
	trailing?: PlanStep,
	/** What an earlier approval of this plan seeded, when there was one. */
	previous?: readonly string[],
): TodoMerge {
	const limit = Number.isInteger(max) && max > 0 ? max : MAX_TODOS;
	// A plan refined after approval is approved again over the list its first approval
	// made. An item this plan seeded that is no longer one of its steps is a leftover, and
	// only an item *this plan seeded* is a candidate: a user's own item is never touched.
	const ours = new Set((previous ?? []).map(normalizeStepText));
	const current = new Set(steps.map((step) => normalizeStepText(step.content)));
	if (trailing) current.add(normalizeStepText(trailing.content));
	let replaced = 0;
	let stale = 0;
	const kept: TodoItem[] = [];
	const seeded: string[] = [];
	for (const todo of existing) {
		const key = normalizeStepText(todo.content);
		if (ours.has(key) && !current.has(key)) {
			// An untouched leftover is bookkeeping and goes; one someone acted on is
			// evidence of work, and is named rather than deleted.
			if (todo.status === "pending") {
				replaced += 1;
				continue;
			}
			stale += 1;
		}
		// Ownership follows where the item came from, not whether it can go: an item this
		// plan seeded stays its own until it leaves the list, so a later refinement still
		// knows which leftovers it may replace.
		if (ours.has(key)) seeded.push(todo.content);
		kept.push(todo);
	}
	const todos: TodoItem[] = [...kept];
	const seen = new Set(todos.map((todo) => normalizeStepText(todo.content)));
	let added = 0;
	let skipped = 0;
	let deferred = 0;
	for (const step of steps) {
		const key = normalizeStepText(step.content);
		if (!key) continue;
		// The marker is the exact answer: this plan already put this step in the list, even
		// when the row's words have moved on since. The text rule below is for a row nobody
		// claimed, so a plan cannot append a second copy of its own step.
		if (
			step.planStep !== undefined &&
			todos.some((todo) => samePlanStep(todo.planStep, step.planStep as PlanStepRef))
		) {
			skipped += 1;
			continue;
		}
		if (seen.has(key)) {
			skipped += 1;
			continue;
		}
		if (todos.length >= limit) {
			deferred += 1;
			continue;
		}
		seen.add(key);
		todos.push(
			step.planStep === undefined
				? { content: step.content, status: step.status }
				: { content: step.content, status: step.status, planStep: step.planStep },
		);
		seeded.push(step.content);
		added += 1;
	}

	let trailingOutcome: TodoMerge["trailing"];
	if (trailing) {
		const key = normalizeStepText(trailing.content);
		if (!key) trailingOutcome = undefined;
		else if (seen.has(key)) trailingOutcome = "skipped";
		else if (todos.length >= limit) trailingOutcome = "deferred";
		else {
			todos.push({ content: trailing.content, status: trailing.status });
			seeded.push(trailing.content);
			trailingOutcome = "added";
		}
	}

	return {
		todos,
		added,
		skipped,
		kept: existing.length - replaced,
		replaced,
		stale,
		seeded,
		deferred,
		trailing: trailingOutcome,
	};
}
