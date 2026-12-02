/**
 * Writing a record back into its block (pure).
 *
 * The writer lives apart from the reader for the same reason `feedback-write.ts` does:
 * the codec is what two callers read with, and this is the one module a caller that
 * saves a plan reaches. It writes only what `parseRecord` reads — a value is left bare
 * when the reader would read it back unchanged, and quoted otherwise — so the round
 * trip is the test that keeps the pair honest.
 */

import type { PlanRecord } from "./record.ts";

/** A value as the block writes it: bare when the parser would read it back unchanged. */
function quoted(value: string): string {
	const safe = value !== "" && value === value.trim() && !/[:#{}[\],]|^["'&*!|>%@`-]/.test(value);
	return safe ? value : JSON.stringify(value);
}

/** The block's text for one record: the same order and shape `parseRecord` reads. */
export function renderBlock(record: PlanRecord): string {
	const lines = ["---", `plan: ${record.plan}`, `outcome: ${quoted(record.outcome)}`];
	lines.push("checks:");
	for (const check of record.checks) {
		lines.push(`  - claim: ${quoted(check.claim)}`);
		if (check.run !== undefined) lines.push(`    run: ${quoted(check.run)}`);
	}
	lines.push("not_doing:");
	if (record.not_doing.length === 0) lines.push("  []");
	for (const item of record.not_doing) lines.push(`  - ${quoted(item)}`);
	lines.push("alternatives:");
	if (record.alternatives.length === 0) lines.push("  []");
	for (const alternative of record.alternatives) {
		lines.push(`  - chose: ${quoted(alternative.chose)}`);
		if (alternative.over !== undefined) lines.push(`    over: ${quoted(alternative.over)}`);
		lines.push(`    because: ${quoted(alternative.because)}`);
	}
	lines.push(`revision: ${record.revision}`);
	if (record.approved !== undefined) {
		lines.push(`approved: { at: ${quoted(record.approved.at)}, promises: ${quoted(record.approved.promises)} }`);
	}
	lines.push("deviations:");
	if (record.deviations.length === 0) lines.push("  []");
	for (const deviation of record.deviations) {
		// A step-less deviation is about a check: the close writes it that way, and a `step: 0`
		// would enter the numbering the `steps` action indexes.
		if (deviation.step === undefined) lines.push(`  - did: ${quoted(deviation.did)}`);
		else lines.push(`  - step: ${deviation.step}`, `    did: ${quoted(deviation.did)}`);
		lines.push(`    because: ${quoted(deviation.because)}`);
	}
	lines.push("comments:");
	if (record.comments.length === 0) lines.push("  []");
	for (const comment of record.comments) {
		lines.push(`  - field: ${quoted(comment.field)}`);
		if (comment.index !== undefined) lines.push(`    index: ${comment.index}`);
		lines.push(`    author: ${quoted(comment.author)}`);
		lines.push(`    text: ${quoted(comment.text)}`);
		if (comment.resolved !== undefined) lines.push(`    resolved: ${comment.resolved}`);
	}
	lines.push("---", "");
	return lines.join("\n");
}

/** A whole plan file: the block and the body beneath it. */
export function renderRecord(record: PlanRecord, body: string): string {
	const block = renderBlock(record);
	const trimmed = body.replace(/^\n+/, "");
	return trimmed === "" ? block : `${block}${trimmed}`;
}
