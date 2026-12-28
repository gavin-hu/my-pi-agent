/**
 * The workflow view: a DAG of steps drawn beside the records it runs.
 *
 * A workflow draws rows that are not processes — a group header, a predicate row, a contract row —
 * so the mark column would stop being unambiguous if every row wore one. `steps` names its
 * processes by index into `results` instead: a row with a `record` draws that record's verdict, and
 * a row without one draws `–`. "One process = one publish = one record" is then a fact the types
 * hold, not a rule a reader has to remember.
 *
 * Two units, two sources, and they never meet in a fraction: the rollup's denominator is
 * `steps.length` and the footer's count is `results.length`, which is why a six-step block can
 * close on fourteen runs. Everything here is pure over the details and a width — the collapsed
 * view is rows built at the width they are drawn at, the expanded view is the graph.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Container, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { asNumber, asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { ARROW, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	addFaintRow,
	addProseRow,
	builtBody,
	clip,
	collapsedFooter,
	renderError,
	resultStatus,
	rowBody,
	rowLine,
	statusIcon,
	taskRow,
	totalUsageLine,
} from "./format.ts";
import { COLLAPSED_ERROR_MAX } from "./schema.ts";
import type { RunRecord, StepView, SubagentDetails } from "./types.ts";

/** The columns a step's own name keeps before the row clips it, whatever the row has left. */
const ID_FLOOR = 8;

/** One step as the call requested it: the request's shape, not the details'. */
interface StepRequest {
	id: string;
	agent: string;
	from: string[];
	/** Whether a `when` predicate guards it, which is what makes its edge conditional. */
	conditional: boolean;
	/** A fan-out's source and cap, when this step runs one process per item. */
	items?: { over: string; max?: number };
}

/**
 * Read the requested workflow, defensively: a streamed call arrives field by field, so a step can
 * be missing its agent or its name when this first runs, and a throwing renderer falls back to
 * Pi's generic call line.
 */
function readWorkflow(raw: unknown): StepRequest[] | undefined {
	const steps = asRecord(raw)?.steps;
	if (!Array.isArray(steps) || steps.length === 0) return undefined;
	const read: StepRequest[] = [];
	for (const item of steps) {
		const step = asRecord(item);
		const id = typeof step?.id === "string" ? step.id.trim() : "";
		if (!id) continue;
		const from = Array.isArray(step?.from)
			? step.from.filter((value): value is string => typeof value === "string")
			: typeof step?.from === "string"
				? [step.from]
				: [];
		const items = asRecord(step?.items);
		const over = typeof items?.over === "string" ? items.over : undefined;
		read.push({
			id,
			agent: typeof step?.agent === "string" && step.agent.trim() ? step.agent.trim() : "…",
			from,
			conditional: asRecord(step?.when) !== undefined,
			...(over === undefined
				? {}
				: { items: { over, ...(asNumber(items?.max) === undefined ? {} : { max: asNumber(items?.max) }) } }),
		});
	}
	return read.length === 0 ? undefined : read;
}

/**
 * Whether two steps start from the same place, so the call draws them as siblings.
 *
 * No `from` at all is a place: a batch is a graph whose steps name no parent, and drawing a batch
 * as an arrow would claim an order it does not have.
 */
function sameFrom(left: StepRequest, right: StepRequest): boolean {
	return left.from.join(",") === right.from.join(",");
}

/** Whether the call declares steps, so its call line is the width-built workflow view. */
export function hasWorkflowCall(raw: unknown): boolean {
	return readWorkflow(raw) !== undefined;
}

/**
 * The steps on one row: `scan → fix-a ∥ fix-b +1`.
 *
 * The edge says whether the step is guarded — `→` unconditional, `⇢` conditional — and two steps
 * that start from the same place are joined by `∥` rather than repeating the edge, because a graph
 * read as a path is only useful if it is short. The row is built at the drawn width: whole step
 * names are kept while they fit, and the rest are counted; a graph no name fits is left to the
 * headline's counts, which already say how many steps and fan-outs the call declared.
 */
function graphRow(steps: readonly StepRequest[], width: number): string | undefined {
	const edge = (previous: StepRequest, step: StepRequest): string =>
		sameFrom(step, previous) ? ` ${GLYPHS.parallel} ` : step.conditional ? ` ${GLYPHS.conditional} ` : ` ${ARROW} `;
	const rowOf = (count: number): string => {
		const shown = steps.slice(0, count);
		let row = shown[0]?.id ?? "";
		for (let index = 1; index < shown.length; index++) {
			const step = shown[index];
			const previous = shown[index - 1];
			if (step && previous) row += `${edge(previous, step)}${step.id}`;
		}
		const rest = steps.length - shown.length;
		return rest > 0 ? `${row} +${rest}` : row;
	};
	const room = Math.max(1, Math.floor(width));
	for (let count = steps.length; count >= 1; count--) {
		const row = rowOf(count);
		if (visibleWidth(row) <= room) return row;
	}
	return undefined;
}

/**
 * The call's lines: a label for the row Pi headlines, then the graph and the fan-out's source —
 * the fan-out row exists only when the call has one, so a plain workflow is two rows. Both rows
 * are built to the width the call is drawn at.
 */
export function workflowCall(raw: unknown, theme: Theme, width: number): { label: string; rows: string[] } | undefined {
	const steps = readWorkflow(raw);
	if (!steps) return undefined;
	const fanOuts = steps.filter((step) => step.items !== undefined);
	const count = (n: number, one: string) => `${n} ${one}${n > 1 ? "s" : ""}`;
	const label = [
		"workflow",
		count(steps.length, "step"),
		...(fanOuts.length > 0 ? [count(fanOuts.length, "fan-out")] : []),
	].join(SEPARATORS.item);

	const rows: string[] = [];
	const graph = graphRow(steps, width);
	if (graph !== undefined) rows.push(paint(theme, "meta", graph));
	const fan = fanOuts[0];
	if (fan?.items) {
		const range = fan.items.max === undefined ? "…" : `1..${fan.items.max}`;
		rows.push(
			paint(
				theme,
				"faint",
				clip(
					`${GLYPHS.fanOut} ${oneLine(fan.agent)} ${GLYPHS.times}${fan.items.over}${SEPARATORS.item}${range}`,
					width,
				),
			),
		);
	}
	return { label, rows };
}

/** A step id, agent or field as a row draws it: one line, clipped, whatever a caller passed. */
function oneLine(value: string): string {
	return clip(sanitizeLine(value), 40);
}

/** One reason as the skipped row prints it: `clean=true`, without the quotes a boolean never needs. */
function reasonText(reason: { field: string; value: unknown }): string {
	const value = typeof reason.value === "string" ? reason.value : JSON.stringify(reason.value);
	return `${oneLine(reason.field)}=${oneLine(String(value))}`;
}

/** The records a step owns, in order. */
function recordsOf(step: StepView, results: readonly RunRecord[]): RunRecord[] {
	const indices = step.children ?? (step.record === undefined ? [] : [step.record]);
	return indices.flatMap((index) => {
		const record = results[index];
		return record === undefined ? [] : [record];
	});
}

/** The verdict a step's row wears: its own record's, its children's, or none at all. */
function stepStatus(step: StepView, results: readonly RunRecord[]) {
	const record = step.record === undefined ? undefined : results[step.record];
	if (record !== undefined) return resultStatus(record);
	const children = recordsOf(step, results);
	if (children.length === 0) return undefined;
	const statuses = children.map((child) => resultStatus(child));
	if (statuses.includes("running")) return "running" as const;
	if (statuses.includes("failed") || statuses.includes("aborted")) return "failed" as const;
	return "success" as const;
}

/**
 * One step's row: the mark, the number, the name the graph uses, then what ran it.
 *
 * A step with no process draws `–` in `meta`, and the words after it are what tell `skipped` from
 * `not reached` — the two share a mark because neither ran anything, and a reader who loses the
 * word loses the difference.
 */
function stepRow(
	step: StepView,
	number: string,
	results: readonly RunRecord[],
	theme: Theme,
	now: number,
	width: number,
): string {
	const status = stepStatus(step, results);
	// A fan-out's header is not a process, so it wears the group mark and none of the verdict's ink.
	const mark =
		step.kind === "fanout"
			? paint(theme, "meta", GLYPHS.fanOut)
			: status === undefined
				? paint(theme, "meta", GLYPHS.ranNothing)
				: statusIcon(status, theme, now);
	const name = clip(oneLine(step.id), Math.max(ID_FLOOR, Math.floor(width / 4)));
	const facts: string[] = [];
	if (step.kind === "fanout")
		facts.push(`${oneLine(step.agent)} ${GLYPHS.times}${step.children?.length ?? step.verdict?.total ?? 0}`);
	else if (status !== undefined || step.state === "skipped") facts.push(oneLine(step.agent));
	// A run step's own span: the fact a reader scans before opening the block, and the one a row
	// without it would be alone in lacking. A fan-out already carries its runs' span on its header.
	const own = step.record === undefined ? undefined : results[step.record];
	const span = own === undefined ? undefined : spanOf([own]);
	if (span) facts.push(span);
	if (step.state === "skipped") {
		facts.push("skipped");
		if (step.reason) facts.push(reasonText(step.reason));
	} else if (step.state === "not-reached") {
		facts.push("not reached");
		const waits = step.from?.join(", ");
		if (waits) facts.push(`waits on ${waits}`);
	}
	let row = `${mark} ${paint(theme, "meta", number)} ${paint(theme, "label", theme.bold(name))}`;
	const tail = facts.filter(Boolean).join(SEPARATORS.item);
	if (tail) row += paint(theme, "faint", `${SEPARATORS.item}${tail}`);
	return row;
}

/**
 * A fan-out's header: the group mark, its runs counted, and the span those runs took.
 *
 * The span belongs to the header rather than to its children, because the header is what a reader
 * scans before deciding whether eleven runs are worth opening.
 */
function fanOutHeader(
	step: StepView,
	number: string,
	results: readonly RunRecord[],
	theme: Theme,
	now: number,
	width: number,
): string {
	const row = stepRow(step, number, results, theme, now, width);
	const span = spanOf(recordsOf(step, results));
	return span ? `${row}${paint(theme, "faint", `${SEPARATORS.item}${span}`)}` : row;
}

/** The span a fan-out's runs took, from its first start to its last finish. */
function spanOf(records: readonly RunRecord[]): string | undefined {
	const starts = records.flatMap((record) => (record.startedAt === undefined ? [] : [record.startedAt]));
	const ends = records.flatMap((record) => (record.finishedAt === undefined ? [] : [record.finishedAt]));
	const start = Math.min(...starts);
	const end = Math.max(...ends);
	if (starts.length === 0 || ends.length === 0 || !Number.isFinite(start) || !Number.isFinite(end)) return undefined;
	const seconds = (end - start) / 1000;
	return seconds > 0 ? `${seconds.toFixed(1)}s` : undefined;
}

/** A fan-out's own tally, from its children when they are kept and from the step when they are not. */
function fanOutTally(step: StepView, results: readonly RunRecord[]): { total: number; failed: number } {
	const children = recordsOf(step, results);
	const total = children.length > 0 ? children.length : (step.verdict?.total ?? 0);
	const failed =
		children.length > 0
			? children.filter((child) => {
					const status = resultStatus(child);
					return status === "failed" || status === "aborted";
				}).length
			: (step.verdict?.failed ?? 0);
	return { total, failed };
}

/**
 * A fan-out's rows: one header for every run behind it, then its tally, then the first error.
 *
 * The group header is `⇉` in no ink of its own — it is not a process, so it wears no verdict. Its
 * children are the only thing that could make this block 11 rows, and they live behind the key.
 */
function fanOutRows(
	step: StepView,
	number: string,
	results: readonly RunRecord[],
	theme: Theme,
	now: number,
	width: number,
): string[] {
	const rows = [fanOutHeader(step, number, results, theme, now, width)];
	const { total, failed } = fanOutTally(step, results);
	if (total === 0) return rows;
	const done = total - failed;
	const mark =
		failed === 0
			? paint(theme, "ok", GLYPHS.check)
			: paint(theme, failed === total ? "bad" : "warn", GLYPHS.jobsFailure);
	const tally = `${mark} ${paint(theme, "label", `${done}/${total}`)}${failed > 0 ? paint(theme, "warn", `${SEPARATORS.item}${failed} failed`) : ""}`;
	rows.push(clip(tally, width));
	for (const child of recordsOf(step, results)) {
		const status = resultStatus(child);
		const error = renderError(child, status, theme, COLLAPSED_ERROR_MAX);
		if (error) {
			rows.push(clip(error, width));
			break;
		}
	}
	return rows;
}

/**
 * The rollup: the block's verdict over *steps*, which is the unit this view draws.
 *
 * `failed` counts a step that failed and a fan-out's failed runs alike, because both are reasons
 * the workflow did not do what it was asked; the denominator stays the step count, so this row is
 * never a run count wearing a step's noun.
 */
function stepRollup(details: SubagentDetails, theme: Theme, now: number): string {
	const steps = details.steps ?? [];
	const results = details.results;
	const verdicts = steps.map((step) => stepStatus(step, results));
	const failed = steps.filter((_, index) => verdicts[index] === "failed" || verdicts[index] === "aborted").length;
	const skipped = steps.filter((step) => step.state === "skipped").length;
	const notReached = steps.filter((step) => step.state === "not-reached").length;
	const expanded = steps.filter((step) => step.kind === "fanout").length;
	const running = verdicts.includes("running");
	// A step that never ran owns no process, so only a settled clean step is completed.
	const completed = steps.filter((step, index) => {
		if (step.state === "skipped" || step.state === "not-reached") return false;
		return verdicts[index] === "success";
	}).length;

	const mark = running
		? statusIcon("running", theme, now)
		: failed > 0
			? paint(theme, "bad", GLYPHS.jobsFailure)
			: paint(theme, "ok", GLYPHS.check);
	const issues = [
		...(failed > 0 ? [`${failed} failed`] : []),
		...(skipped > 0 ? [`${skipped} skipped`] : []),
		...(notReached > 0 ? [`${notReached} not reached`] : []),
		...(expanded > 0 ? [`${expanded} expanded`] : []),
	];
	let row = `${mark} ${paint(theme, "label", `${completed}/${steps.length} steps`)}`;
	if (running) row += paint(theme, "warn", `${SEPARATORS.item}running`);
	// A clean workflow adds no fact: the fraction is the whole row, and a `0 failed` beside it is one
	// thing a reader has to un-read before believing the run was fine.
	if (issues.length > 0)
		row += paint(theme, failed > 0 ? "warn" : "faint", `${SEPARATORS.item}${issues.join(SEPARATORS.item)}`);
	return row;
}

/** The footer's total: every process the call spawned, which is not the step count. */
function runsTotal(results: readonly RunRecord[]): string {
	const usage = totalUsageLine(results).replace(/^Total: /, "");
	return [`Total (${results.length} run${results.length === 1 ? "" : "s"})`, usage].filter(Boolean).join(": ");
}

/** A declared budget, as the one faint fact a block spends on it. */
function budgetFact(budget: SubagentDetails["budget"]): string | undefined {
	if (!budget) return undefined;
	const facts: string[] = [];
	if (budget.runs) facts.push(`${budget.runs.used}/${budget.runs.cap} runs`);
	if (budget.input) facts.push(`${Math.round(budget.input.used / 1000)}k/${Math.round(budget.input.cap / 1000)}k in`);
	return facts.length === 0 ? undefined : `budget: ${facts.join(SEPARATORS.item)}`;
}

/** The collapsed workflow: the rollup, one row per step, the budget, and the shared footer. */
export function collapsedStepsText(
	details: SubagentDetails,
	theme: Theme,
	now: number,
	width: number,
): ReturnType<typeof rowLine>[] {
	const steps = details.steps ?? [];
	const results = details.results;
	const lines = [rowLine(stepRollup(details, theme, now))];
	steps.forEach((step, index) => {
		const number = `${index + 1}.`;
		if (step.kind === "fanout") {
			for (const line of fanOutRows(step, number, results, theme, now, width)) lines.push(rowLine(line));
			return;
		}
		lines.push(rowLine(stepRow(step, number, results, theme, now, width)));
		const record = step.record === undefined ? undefined : results[step.record];
		const error =
			record === undefined ? undefined : renderError(record, resultStatus(record), theme, COLLAPSED_ERROR_MAX);
		if (error) lines.push(rowLine(clip(error, width)));
	});
	const budget = budgetFact(details.budget);
	if (budget) lines.push(rowLine(paint(theme, "faint", budget)));
	// The key leads the footer, so the fact a narrow block drops first is the tally, not the way in.
	const hinted = steps.some((step) => step.kind === "fanout" || step.record !== undefined);
	return [...lines, ...collapsedFooter(theme, runsTotal(results), hinted, width)];
}

/** The contract a run's own output parsed as, or undefined when it said prose. */
function contractLine(record: RunRecord | undefined): string | undefined {
	if (record === undefined) return undefined;
	const text = record.finalOutput.trim();
	if (!text.startsWith("{")) return undefined;
	try {
		const parsed: unknown = JSON.parse(text);
		return parsed === null || typeof parsed !== "object"
			? undefined
			: `${GLYPHS.parsed} contract ${JSON.stringify(parsed)}`;
	} catch {
		return undefined;
	}
}

/** What a step reads, as the graph declares it: its parents, and for a fan-out the items it runs over. */
function feedsLine(step: StepView): string | undefined {
	const parts = [...(step.from ?? [])];
	if (step.kind === "fanout") {
		const runs = step.children?.length ?? step.verdict?.total ?? 0;
		parts.push(`items(${oneLine(step.agent)} ${GLYPHS.times}${runs})`);
	}
	for (const field of step.reads ?? []) parts.push(oneLine(field));
	return parts.length === 0 ? undefined : `${GLYPHS.delegation} feeds: ${parts.join(", ")}`;
}

/** The step a fan-out's runs all feed, when they feed exactly one: a tail fact, never a mark. */
function fanInLine(step: StepView, steps: readonly StepView[]): string | undefined {
	const fed = steps.filter((other) => other.from?.includes(step.id) === true);
	return fed.length === 1 && fed[0] ? `${GLYPHS.fanIn} fan-in: ${oneLine(fed[0].id)}` : undefined;
}

/**
 * The expanded workflow: the graph itself.
 *
 * A step's block is its row, the contract its output parsed as, what it feeds, then — for a
 * fan-out — its runs, dotted `4.1 … 4.11` so a child never takes a step's number. This is the
 * view that answers "why did step 3 skip", so the reason row is drawn here in full.
 */
export function expandedSteps(container: Container, details: SubagentDetails, theme: Theme, now: number): void {
	const steps = details.steps ?? [];
	const results = details.results;
	container.addChild(rowBody(stepRollup(details, theme, now)));
	steps.forEach((step, index) => {
		const number = `${index + 1}.`;
		container.addChild(
			builtBody((width) => [
				rowLine(
					step.kind === "fanout"
						? fanOutHeader(step, number, results, theme, now, width)
						: stepRow(step, number, results, theme, now, width),
				),
			]),
		);
		const contract = contractLine(step.record === undefined ? undefined : results[step.record]);
		if (contract) addFaintRow(container, theme, contract);
		// A step that failed says why here too: the collapsed row clips the message, and expanding
		// a block may never show less than the block already showed.
		const failed = step.record === undefined ? undefined : results[step.record];
		const error = failed === undefined ? undefined : renderError(failed, resultStatus(failed), theme);
		if (error) addProseRow(container, error);
		const feeds = feedsLine(step);
		if (feeds) addFaintRow(container, theme, feeds);
		for (const [offset, child] of (step.children ?? []).entries()) {
			const record = results[child];
			if (record === undefined) continue;
			const dotted = `${number}${offset + 1}`;
			container.addChild(builtBody((width) => [rowLine(taskRow(record, theme, now, width, dotted))]));
			const error = renderError(record, resultStatus(record), theme);
			if (error) addProseRow(container, error);
		}
		const fanIn = step.kind === "fanout" ? fanInLine(step, steps) : undefined;
		if (fanIn) addFaintRow(container, theme, fanIn);
	});
	const budget = budgetFact(details.budget);
	if (budget) addFaintRow(container, theme, budget);
	const total = runsTotal(results);
	if (total) addFaintRow(container, theme, total);
}
