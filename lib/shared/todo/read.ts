/**
 * The boundary a stored or sent todo list passes: one read, and one refusal per way
 * it can be wrong.
 *
 * Three of the four callers are not the tool — `plan` merges into a list it replayed,
 * `goal` counts one, and `replay` folds the branch — and none of them can act on a
 * throw, which is why a bad list is answered rather than raised. The sentences the
 * model reads are {@link refusalText}'s, one per reason, so the tool prints what it
 * always printed and a reader that has to report a refusal prints the same words.
 *
 * A refusal is whole: the caller keeps the list it had, and no item of a refused list
 * is ever applied. Content and `activeForm` are sanitized to a single safe line
 * before anything is compared, because branch data can be tampered with, migrated, or
 * written by an older build.
 *
 * One field is the exception: a row's `planStep` marker is dropped when it cannot be read,
 * and the row is kept. The rule above protects what a reader sees; a marker only says which
 * row a plan's tick reaches, so its absence is already legal and an unreadable one must not
 * cost the list its readability.
 *
 * Value-only: no module state, no host access.
 */

import { sanitizeLine } from "../../kernel/core/text.ts";
import { overLimit } from "../../kernel/core/copy.ts";
import { itemKey, MAX_CONTENT, MAX_TODOS, planStepOf, readStatus, TODO_STATUSES, type TodoItem } from "./item.ts";

/** One way a list can fail to be a list. */
export type ListRefusal =
	| { reason: "not-a-list" }
	| { reason: "too-many"; max: number }
	| { reason: "empty-content"; index: number }
	| { reason: "content-too-long"; index: number; length: number; max: number }
	| { reason: "duplicate-content"; index: number; content: string }
	| { reason: "unknown-status"; index: number }
	| { reason: "active-form-too-long"; index: number; length: number; max: number }
	| { reason: "two-in-progress" };

/** The list, or the one reason it is not one. */
export type ListRead = { ok: true; items: TodoItem[] } | { ok: false; refusal: ListRefusal };

/**
 * Validate and normalize a todo list, answering a refusal instead of throwing.
 *
 * `cap` is the most items this caller will take; the tool passes its own `maxItems`
 * view of the same number, so the refusal and the schema cannot disagree about it.
 * A missing list reads as empty, which is what a clear looks like.
 *
 * The checks run in the order a caller would fix them — the list's shape, then each
 * item's text, then its status, then the one rule that spans items — so the reason
 * reported is the first thing wrong rather than an arbitrary one.
 */
export function readList(raw: unknown, cap = MAX_TODOS): ListRead {
	if (raw === undefined || raw === null) return { ok: true, items: [] };
	if (!Array.isArray(raw)) return { ok: false, refusal: { reason: "not-a-list" } };
	if (raw.length > cap) return { ok: false, refusal: { reason: "too-many", max: cap } };

	const items: TodoItem[] = [];
	const seen = new Set<string>();
	let inProgress = 0;

	for (let index = 0; index < raw.length; index++) {
		const item = (raw[index] ?? {}) as Partial<TodoItem>;
		const content = typeof item.content === "string" ? sanitizeLine(item.content) : "";
		if (!content) return { ok: false, refusal: { reason: "empty-content", index } };
		if (content.length > MAX_CONTENT) {
			return { ok: false, refusal: { reason: "content-too-long", index, length: content.length, max: MAX_CONTENT } };
		}

		const key = itemKey(content);
		if (seen.has(key)) return { ok: false, refusal: { reason: "duplicate-content", index, content } };
		seen.add(key);

		const status = readStatus(item.status);
		if (status === undefined) return { ok: false, refusal: { reason: "unknown-status", index } };
		if (status === "in_progress") inProgress++;

		const activeForm = typeof item.activeForm === "string" ? sanitizeLine(item.activeForm) : "";
		if (activeForm.length > MAX_CONTENT) {
			return {
				ok: false,
				refusal: { reason: "active-form-too-long", index, length: activeForm.length, max: MAX_CONTENT },
			};
		}
		const planStep = planStepOf(item.planStep);
		const row: TodoItem = activeForm ? { content, status, activeForm } : { content, status };
		if (planStep !== undefined) row.planStep = planStep;
		items.push(row);
	}

	if (inProgress > 1) return { ok: false, refusal: { reason: "two-in-progress" } };
	return { ok: true, items };
}

/**
 * The sentence one refusal prints.
 *
 * This is the model-facing wording, and it is pinned by a test: a caller that reports
 * a refusal must not acquire a second way to say it.
 */
export function refusalText(refusal: ListRefusal): string {
	switch (refusal.reason) {
		case "not-a-list":
			return "todos must be an array.";
		case "too-many":
			return `At most ${refusal.max} todos are allowed.`;
		case "empty-content":
			return `Todo ${refusal.index + 1}: content is required.`;
		case "content-too-long":
			return overLimit(`Todo ${refusal.index + 1}: content`, refusal.length, refusal.max);
		case "duplicate-content":
			return `Todo ${refusal.index + 1}: duplicate content "${refusal.content}".`;
		case "unknown-status":
			return `Todo ${refusal.index + 1}: status must be one of ${TODO_STATUSES.join(", ")}.`;
		case "active-form-too-long":
			return overLimit(`Todo ${refusal.index + 1}: activeForm`, refusal.length, refusal.max);
		case "two-in-progress":
			return "At most one todo may be in_progress; mark the rest pending or completed.";
	}
}
