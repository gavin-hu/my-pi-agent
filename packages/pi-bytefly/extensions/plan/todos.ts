/**
 * The plan↔todo bridge (pure).
 *
 * `todo` is whole-list replacement, so seeding an approved plan straight over
 * the list would discard whatever the user was already tracking. This module
 * merges the plan's steps into the list `lib/record/todo/replay.ts` replays from the
 * session branch: existing items keep their place and status, a step whose text
 * is already present is skipped, and the tool's item cap is respected without
 * dropping anything the user had. Progress after approval is the todo list's: the plan file's boxes
 * are a projection of it, written when a row completes, never the other way round.
 */

import { MAX_TODOS, type PlanStepRef, type TodoItem } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import { normalizeStepText, elideStep, type PlanStep } from "./doc/projections.ts";

/**
 * A step as the bridge seeds it: the plan's own words, and the marker its row should carry.
 *
 * The marker travels with the step rather than through another parameter, so nothing between
 * an approval and the list has to remember which plan it was working on.
 */
export interface SeededStep extends PlanStep {
	/** What the row this step seeds records about where it came from. */
	planStep?: PlanStepRef;
	/**
	 * The closing verification row an approval appends after the steps.
	 *
	 * Not a plan step: it carries no `planStep`, so ticking it never reaches a plan box; it is
	 * recorded among the plan's seeded rows like a step, so a re-approval replaces it.
	 */
	seal?: true;
}

/** Whether a row carries exactly this plan step. */
function samePlanStep(at: PlanStepRef | undefined, want: PlanStepRef): boolean {
	return at !== undefined && at.path === want.path && at.step === want.step;
}

/** The merged list plus the counts the approval message reports. */
export interface TodoMerge {
	todos: TodoItem[];
	/** Rows appended to the list: the plan's steps and its closing verification row. */
	added: number;
	/** How many of {@link added} are the closing verification row rather than a plan step. */
	seals: number;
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
}

/**
 * Merge the plan's steps into an existing list. Existing items come first and
 * keep their status, and the appended steps stop at `max` items — the rest are
 * counted as deferred, never dropped.
 */
export function mergeTodos(
	existing: TodoItem[],
	steps: readonly SeededStep[],
	max: number,
	/** What an earlier approval of this plan seeded, when there was one. */
	previous?: readonly string[],
): TodoMerge {
	const limit = Number.isInteger(max) && max > 0 ? max : MAX_TODOS;
	// A plan refined after approval is approved again over the list its first approval
	// made. An item this plan seeded that is no longer one of its steps is a leftover, and
	// only an item *this plan seeded* is a candidate: a user's own item is never touched.
	const ours = new Set((previous ?? []).map(normalizeStepText));
	const current = new Set(steps.map((step) => normalizeStepText(step.content)));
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
	let seals = 0;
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
		if (step.seal === true) seals += 1;
		added += 1;
	}

	return {
		todos,
		added,
		seals,
		skipped,
		kept: existing.length - replaced,
		replaced,
		stale,
		seeded,
		deferred,
	};
}

/**
 * The step numbers of `path` whose todo rows are completed, in step order.
 *
 * A row records the plan step it came from, so a surface joins the plan's steps to these numbers —
 * and the store writes the file's boxes from the same list, so a later session reads them without a
 * branch. A row in progress is not done, and a row another plan seeded is not this plan's: the
 * marker is compared as the store key `plan` wrote.
 */
export function completedStepNumbers(path: string, todos: readonly TodoItem[]): number[] {
	const numbers = new Set<number>();
	for (const todo of todos) {
		if (todo.status !== "completed" || todo.planStep?.path !== path) continue;
		numbers.add(todo.planStep.step);
	}
	return [...numbers].sort((a, b) => a - b);
}

/** A step the plan file does not yet show as done, and the row's words that asked for it. */
export interface StepMarkToWrite {
	step: number;
	/** The row's text as the list reads it, so the write can guard the number it ticks. */
	expected: string;
}

/**
 * The steps a list reports done that the plan file does not yet show, in step order.
 *
 * Two filters, both about not writing a tick nobody asked for. The row's words guard the number: a
 * plan refined under the list may have moved a step, and ticking the sentence that moved into that
 * number is the wrong write, so a disagreement is left to a person rather than guessed at. And a
 * step the file already shows is left alone, which is what makes a whole-list write idempotent —
 * the list is replaced whole on every call, so the same completed row arrives again and again.
 */
export function unmarkedSteps(path: string, steps: readonly PlanStep[], todos: readonly TodoItem[]): StepMarkToWrite[] {
	const asked = new Map<number, string>();
	for (const todo of todos) {
		if (todo.status !== "completed" || todo.planStep?.path !== path) continue;
		asked.set(todo.planStep.step, elideStep(todo.content));
	}
	const marks: StepMarkToWrite[] = [];
	for (const [step, expected] of [...asked].sort(([left], [right]) => left - right)) {
		const listed = steps[step - 1];
		if (listed === undefined || listed.status === "completed") continue;
		if (normalizeStepText(elideStep(listed.content)) !== normalizeStepText(expected)) continue;
		marks.push({ step, expected });
	}
	return marks;
}

/**
 * The todo list a branch published, through this entry's one deferral of the fold.
 *
 * `lib/record/todo/replay.ts` is deferred rather than registered: a session that never approves a
 * plan should not pay for it, and a second `import()` of it in another module of this entry could
 * read a half-initialised namespace. So every caller awaits this.
 */
export async function branchTodos(entries: Iterable<unknown>): Promise<TodoItem[]> {
	const { lastList } = await import("@gavin-hu/pi-bytefly/lib/record/todo/replay.ts");
	return lastList(entries);
}
