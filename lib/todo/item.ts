/**
 * One row of the todo list: the record, its caps, and the facts every reader needs.
 *
 * `todo` publishes the list in each tool result's `details`, and `plan` and `goal`
 * read it back from the branch, so the item's shape and the rules that name it live
 * here rather than in the extension that happens to write it.
 *
 * Two of those rules are answers that three modules would otherwise spell twice.
 * {@link itemKey} is when two rows are the same row — what the duplicate refusal,
 * and later any match against a stored row, compare. {@link labelOf} is what a row
 * reads as, and the rail, the `/todos` screen, the transcript block and the lag
 * reminder all draw it.
 *
 * Value-only: no module state, no host access, no terminal.
 */

/** Statuses an item may carry. */
export const TODO_STATUSES = ["pending", "in_progress", "completed"] as const;

/** One item's status. */
export type TodoStatus = (typeof TODO_STATUSES)[number];

/** Longest plan-store key a row may carry, matching the cap a card's plan path is held to. */
export const MAX_PLAN_PATH = 1024;

/** The plan step a row came from: the store key plan wrote, and its 1-based number. */
export interface PlanStepRef {
	/** The plan-store key, as `resolvePlanArg` returned it. Opaque here. */
	path: string;
	/** The 1-based step number in that plan. */
	step: number;
}

/** Maximum number of items in one list. */
export const MAX_TODOS = 50;
/** Maximum length of a single item's text. */
export const MAX_CONTENT = 500;

/** One item in a `todo` list, as the tool stores it. */
export interface TodoItem {
	/** Imperative description of the task. */
	content: string;
	/** Where the item sits in the list. */
	status: TodoStatus;
	/** Present-continuous label drawn in place of the content while in progress. */
	activeForm?: string;
	/**
	 * The plan step this row came from, when a plan seeded it.
	 *
	 * It selects the row a plan's tick updates — nothing else. Ownership stays with plan's
	 * own record of what it seeded, because any caller of the tool can set this field.
	 */
	planStep?: PlanStepRef;
}

const STATUS_SET: ReadonlySet<string> = new Set(TODO_STATUSES);

/**
 * The status a stored or sent value names, or `undefined` when it names none.
 *
 * A caller sends its own casing and padding, so the value is trimmed and folded
 * before the lookup, and the declared spelling is what comes back — every reader
 * then sees the same three words.
 */
export function readStatus(raw: unknown): TodoStatus | undefined {
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
	return STATUS_SET.has(value) ? (value as TodoStatus) : undefined;
}

/**
 * The identity of an item's text: two rows with the same key are the same row.
 *
 * Callers pass content that is already one sanitized line, so this folds case and
 * nothing else — the rule the duplicate refusal has always used.
 */
export function itemKey(content: string): string {
	return content.toLowerCase();
}

/**
 * The marker a stored row carries, or `undefined` when it carries none this build can read.
 *
 * A marker is dropped rather than refused: it selects which row a tick reaches and confers
 * nothing, so a malformed one costs the row its marker, never the list its readability. The
 * path is compared as the string `plan` wrote — this module never resolves or re-derives it.
 */
export function planStepOf(raw: unknown): PlanStepRef | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const ref = raw as { path?: unknown; step?: unknown };
	if (typeof ref.path !== "string") return undefined;
	const path = ref.path.trim();
	if (!path || path.length > MAX_PLAN_PATH) return undefined;
	if (/[\u0000-\u001F\u007F]/.test(path)) return undefined;
	if (typeof ref.step !== "number" || !Number.isInteger(ref.step) || ref.step < 1) return undefined;
	return { path, step: ref.step };
}

/** Whether a row is still to do. */
export function isOpen(item: TodoItem): boolean {
	return item.status !== "completed";
}

/**
 * What a row reads as: the active form while it is in progress, the content otherwise.
 *
 * The live label is the point of `activeForm`, and a row that carries one while it is
 * not in progress is showing its task, not its progress.
 */
export function labelOf(item: TodoItem): string {
	return item.status === "in_progress" ? (item.activeForm ?? item.content) : item.content;
}
