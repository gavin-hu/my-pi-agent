/**
 * Subagent orchestration: the two execution shapes (`single` and the declared
 * workflow). Kept apart from tool registration in `index.ts` so the mode logic is
 * independent of the Pi tool surface.
 */

import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import {
	failedResult as toolFailedResult,
	textResult as toolTextResult,
} from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { AgentConfig } from "./agents.ts";
import type { RunOptions } from "./run.ts";
import {
	DEFAULT_RUN_BUDGET,
	MAX_CONCURRENCY,
	MAX_FANOUT_CAP,
	MAX_RUN_BUDGET,
	MODEL_OUTPUT_CAP,
	type StepSpec,
	type SubagentArgs,
} from "./schema.ts";
import {
	createResult,
	getFinalOutput,
	getResultOutput,
	isFailedResult,
	mapWithConcurrencyLimit,
	truncateOutput,
} from "./stream.ts";
import { toSubagentStructured } from "./result.ts";
import type { DispatchDefaults, OnUpdateCallback, SingleResult, SubagentDetails, StepView } from "./types.ts";
import { expandFanOut, readContract, readGuard, substitute, type ParentOutput, type PlannedGraph } from "./workflow.ts";

/** A subagent result: text plus its structured mirror. */
function textResult(text: string, details: SubagentDetails) {
	return toolTextResult(text, details, toSubagentStructured(details));
}

/** A failed subagent result: error text plus its structured mirror. */
export function failedResult(text: string, details: SubagentDetails) {
	const full: SubagentDetails = { ...details, error: text };
	return toolFailedResult(text, full, toSubagentStructured(full));
}

/**
 * Model-facing text for one result, capped in every mode: a failed run's error detail or
 * stderr is the case that needs it, and `details` keeps the full text either way.
 */
function boundedOutput(result: SingleResult): string {
	return truncateOutput(getResultOutput(result), MODEL_OUTPUT_CAP);
}

/** Everything a mode runner needs, assembled once by `index.ts`. */
export interface ModeContext {
	run: (options: RunOptions) => Promise<SingleResult>;
	args: SubagentArgs;
	/** Resolved agent pool passed to every run. */
	agents?: readonly AgentConfig[];
	defaults: DispatchDefaults;
	defaultCwd: string;
	signal?: AbortSignal;
	onUpdate?: OnUpdateCallback;
	/** Builds the details payload for this mode from the current results. */
	makeDetails: (results: SingleResult[]) => SubagentDetails;
	/** Per-run wall-clock limit in ms; `0` or absent disables it. */
	timeoutMs?: number;
}

/** One agent + task. */
export async function runSingleMode(ctx: ModeContext): Promise<AgentToolResult<SubagentDetails>> {
	const { run, args, defaults, defaultCwd, signal, onUpdate, makeDetails, agents, timeoutMs } = ctx;
	const result = await run({
		defaultCwd,
		defaults,
		agentName: args.agent ?? "",
		agents,
		task: args.task ?? "",
		cwd: args.cwd,
		readOnly: args.readOnly,
		signal,
		onUpdate,
		makeDetails,
		timeoutMs,
	});

	if (isFailedResult(result)) {
		return failedResult(
			`Agent ${result.agent} ${result.stopReason ?? "failed"}: ${boundedOutput(result)}`,
			makeDetails([result]),
		);
	}

	return textResult(getFinalOutput(result.messages) || "(no output)", makeDetails([result]));
}

/**
 * A step's drawing, before it owns a record: what the call declared, and what has been decided.
 *
 * `from` is copied because the block quotes it and a caller may still mutate its own array.
 */
function stepView(spec: StepSpec, state: StepView["state"], parents: readonly string[]): StepView {
	return {
		id: spec.id,
		agent: spec.agent,
		kind: spec.items ? "fanout" : "run",
		state,
		...(parents.length === 0 ? {} : { from: [...parents] }),
	};
}

/** A view as the details carry it: no array or object shared with the live one. */
function cloneStep(view: StepView): StepView {
	return {
		...view,
		...(view.from === undefined ? {} : { from: [...view.from] }),
		...(view.reads === undefined ? {} : { reads: [...view.reads] }),
		...(view.children === undefined ? {} : { children: [...view.children] }),
		...(view.reason === undefined ? {} : { reason: { ...view.reason } }),
		...(view.verdict === undefined ? {} : { verdict: { ...view.verdict } }),
	};
}

/** One unit of dispatch inside a wave: a step's run, or one item of its fan-out. */
interface DispatchUnit {
	spec: StepSpec;
	index: number;
	task: string;
}

/** Whether a step's own run failed, or one of its fan-out's children did: the rollup's numerator. */
function stepFailed(view: StepView, results: readonly SingleResult[]): boolean {
	const owned = (view.children ?? (view.record === undefined ? [] : [view.record])).flatMap((index) => {
		const result = results[index];
		return result === undefined ? [] : [result];
	});
	return owned.some(isFailedResult);
}

/** A guard's or a budget's reason as the model-facing text spells it: `clean=true`. */
function reasonPhrase(reason: { field: string; value: unknown }): string {
	const value = typeof reason.value === "string" ? reason.value : (JSON.stringify(reason.value) ?? "absent");
	return `${reason.field}=${value}`;
}

/** The records a step owns, in dispatch order. */
function ownedRecords(view: StepView, results: readonly SingleResult[]): SingleResult[] {
	const indices = view.kind === "fanout" ? (view.children ?? []) : view.record === undefined ? [] : [view.record];
	return indices.flatMap((index) => {
		const result = results[index];
		return result === undefined ? [] : [result];
	});
}

/**
 * Run a declared workflow: one wave at a time, one pool, one record per process.
 *
 * The graph is `planGraph`'s; this walks it. A wave's steps are evaluated against their parents'
 * *contracts* — the JSON each parent's reply parsed to — so a guard, a fan-out's width and a task's
 * hand-off are decided from what the children said rather than from what the call assumed. A step
 * that fails starves its descendants; a fan-out that loses a child does not, because a run step is a
 * gate and a fan-out is a survey.
 */
export async function runWorkflowMode(
	ctx: ModeContext,
	graph: PlannedGraph,
): Promise<AgentToolResult<SubagentDetails>> {
	const { run, args, defaults, defaultCwd, signal, onUpdate, makeDetails, agents, timeoutMs } = ctx;
	const results: SingleResult[] = [];
	const outputs = new Map<string, ParentOutput>();
	const views = new Map<string, StepView>();
	const notes: string[] = [];
	const declaredRuns = args.budget?.runs;
	const declaredInput = args.budget?.input;
	const runCap = Math.min(declaredRuns ?? DEFAULT_RUN_BUDGET, MAX_RUN_BUDGET);
	let dispatched = 0;
	let inputUsed = 0;

	/**
	 * The block's rows: declaration order, evaluated steps only.
	 *
	 * A step no wave has reached yet has nothing to say, and a row invented for it would have to
	 * wear a state it has not earned — the one thing the view's laws forbid.
	 */
	const ordered = (): StepView[] =>
		graph.steps.flatMap(({ spec }) => {
			const view = views.get(spec.id);
			return view === undefined ? [] : [cloneStep(view)];
		});

	const details = (): SubagentDetails => ({
		...makeDetails(results),
		steps: ordered(),
		...(declaredRuns === undefined && declaredInput === undefined
			? {}
			: {
					budget: {
						...(declaredRuns === undefined ? {} : { runs: { used: dispatched, cap: runCap } }),
						...(declaredInput === undefined ? {} : { input: { used: inputUsed, cap: declaredInput } }),
					},
				}),
	});

	/** Whether a step owns a child that has not settled yet: a placeholder must not read as a failure. */
	const stepRunning = (view: StepView): boolean =>
		ownedRecords(view, results).some((record) => record.exitCode === -1);

	/**
	 * The workflow's steps by outcome. Only a step that settled without a failed child is completed;
	 * skipped and not-reached steps never ran a process, so they cannot wear that numerator.
	 */
	const stepCounts = () => {
		let completed = 0;
		let failed = 0;
		let running = 0;
		let skipped = 0;
		let notReached = 0;
		for (const { spec } of graph.steps) {
			const view = views.get(spec.id);
			if (view === undefined) continue;
			if (view.state === "skipped") {
				skipped += 1;
				continue;
			}
			if (view.state === "not-reached") {
				notReached += 1;
				continue;
			}
			if (stepRunning(view)) {
				running += 1;
				continue;
			}
			if (stepFailed(view, results)) {
				failed += 1;
				continue;
			}
			completed += 1;
		}
		return { completed, failed, running, skipped, notReached };
	};

	const rollup = (): string => {
		const steps = graph.steps.length;
		const counts = stepCounts();
		const facts = [
			...(counts.failed > 0 ? [`${counts.failed} failed`] : []),
			...(counts.skipped > 0 ? [`${counts.skipped} skipped`] : []),
			...(counts.notReached > 0 ? [`${counts.notReached} not reached`] : []),
			...(counts.running > 0 ? [`${counts.running} running`] : []),
		];
		const suffix = facts.length === 0 ? "" : ` · ${facts.join(" · ")}`;
		return `Workflow: ${counts.completed}/${steps} steps${suffix} · ${results.length} run${results.length === 1 ? "" : "s"}`;
	};

	const emit = (): void => onUpdate?.(textResult(rollup(), details()));

	/** The parents' outputs, for the steps one wave down. */
	const settledOutputs = (parents: readonly string[]): Map<string, ParentOutput> => {
		const map = new Map<string, ParentOutput>();
		for (const id of parents) {
			const output = outputs.get(id);
			if (output !== undefined) map.set(id, output);
		}
		return map;
	};

	/**
	 * The parent that starves this step, if one does.
	 *
	 * A fan-out never starves anything: `expanded` is a survey that settled, whatever its children
	 * reported, and its tally is what a reader looks at. A `ran` step is a gate, and a failed gate
	 * means the steps below it were never asked.
	 */
	const starving = (parents: readonly string[]): string | undefined => {
		for (const id of parents) {
			const view = views.get(id);
			if (view === undefined) return id;
			if (view.state === "skipped" || view.state === "not-reached") return id;
			if (view.state === "ran" && view.record !== undefined) {
				const record = results[view.record];
				if (record !== undefined && isFailedResult(record)) return id;
			}
		}
		return undefined;
	};

	for (const wave of graph.waves) {
		const units: DispatchUnit[] = [];

		for (const step of wave) {
			const spec = step.spec;
			const parents = graph.parents(spec);
			const settled = settledOutputs(parents);
			const starved = starving(parents);
			if (starved !== undefined) {
				views.set(spec.id, stepView(spec, "not-reached", parents));
				continue;
			}
			if (spec.when) {
				const guard = readGuard(spec.when, parents, settled);
				if (!guard.pass) {
					views.set(spec.id, { ...stepView(spec, "skipped", parents), reason: guard.reason });
					continue;
				}
			}
			if (spec.items) {
				const fan = expandFanOut(spec.items, parents, settled);
				if ("reason" in fan) {
					views.set(spec.id, { ...stepView(spec, "skipped", parents), reason: fan.reason });
					continue;
				}
				const cap = Math.min(spec.items.max ?? MAX_FANOUT_CAP, MAX_FANOUT_CAP);
				if (fan.dropped > 0) {
					notes.push(
						`${fan.dropped} of ${fan.runs.length + fan.dropped} items of \`${spec.id}\` not dispatched (max ${cap}).`,
					);
				}
				const view: StepView = {
					...stepView(spec, "expanded", parents),
					children: [],
					verdict: { done: 0, failed: 0, total: 0 },
				};
				views.set(spec.id, view);
				for (const item of fan.runs) {
					const filled = substitute(spec.task, parents, settled, item);
					if (filled.reads.length > 0) view.reads = [...new Set([...(view.reads ?? []), ...filled.reads])];
					units.push({ spec, index: step.index, task: filled.task });
				}
				continue;
			}
			const filled = substitute(spec.task, parents, settled);
			views.set(spec.id, {
				...stepView(spec, "ran", parents),
				...(filled.reads.length === 0 ? {} : { reads: filled.reads }),
			});
			units.push({ spec, index: step.index, task: filled.task });
		}

		// The budget is spent before a spawn, never after: the run that would break it is the one
		// nobody starts, so the block says what it did not do rather than what it half-did.
		const allowed: DispatchUnit[] = [];
		const fanOutPlanned = new Map<string, number>();
		const fanOutAllowed = new Map<string, number>();
		for (const unit of units) {
			const view = views.get(unit.spec.id);
			if (view?.kind === "fanout") {
				fanOutPlanned.set(unit.spec.id, (fanOutPlanned.get(unit.spec.id) ?? 0) + 1);
			}
			if (dispatched < runCap) {
				dispatched += 1;
				allowed.push(unit);
				if (view?.kind === "fanout") {
					fanOutAllowed.set(unit.spec.id, (fanOutAllowed.get(unit.spec.id) ?? 0) + 1);
				}
				continue;
			}
			if (view === undefined || view.kind === "fanout") continue;
			views.set(unit.spec.id, { ...view, state: "skipped", reason: { field: "budget", value: `${runCap} runs` } });
		}
		for (const [id, planned] of fanOutPlanned) {
			const kept = fanOutAllowed.get(id) ?? 0;
			if (kept < planned) {
				notes.push(`${planned - kept} of ${planned} items of \`${id}\` not dispatched (budget ${runCap} runs).`);
			}
		}

		await mapWithConcurrencyLimit(allowed, MAX_CONCURRENCY, async (unit) => {
			const view = views.get(unit.spec.id);
			if (view === undefined) return;
			const placeholder = createResult(unit.spec.agent, unit.task, { step: unit.index + 1 });
			const index = results.length;
			results.push(placeholder);
			if (view.kind === "fanout") {
				view.children = [...(view.children ?? []), index];
				view.verdict = { done: 0, failed: 0, total: view.children.length };
			} else {
				view.record = index;
			}
			emit();

			const settled = await run({
				defaultCwd,
				defaults,
				agentName: unit.spec.agent,
				agents,
				task: unit.task,
				taskTemplate: unit.spec.task,
				cwd: unit.spec.cwd,
				step: unit.index + 1,
				readOnly: args.readOnly,
				signal,
				timeoutMs,
				makeDetails,
				onUpdate: (_partial, current) => {
					results[index] = current;
					emit();
				},
			});
			results[index] = settled;
			if (view.kind === "fanout") {
				const children = ownedRecords(view, results);
				const bad = children.filter(isFailedResult).length;
				view.verdict = { done: children.length - bad, failed: bad, total: children.length };
			}
			emit();
		});

		// Publish what the wave said, for the steps below it: a run step's own reply, and a fan-out's
		// whole list — one contract per item, plus the tally a guard may read as a number.
		for (const { spec } of wave) {
			const view = views.get(spec.id);
			if (view === undefined || view.state === "skipped" || view.state === "not-reached") continue;
			const owned = ownedRecords(view, results);
			if (view.kind === "fanout") {
				outputs.set(spec.id, {
					raw: owned.map((record) => getFinalOutput(record.messages)).join("\n\n---\n\n"),
					contract: {
						results: owned.map((record) => readContract(getFinalOutput(record.messages)) ?? null),
						done: view.verdict?.done ?? 0,
						failed: view.verdict?.failed ?? 0,
					},
				});
				continue;
			}
			const record = owned[0];
			if (record === undefined) continue;
			const raw = getFinalOutput(record.messages);
			outputs.set(spec.id, { raw, contract: readContract(raw) });
		}

		// The input cap is a stop between waves: a live child is never killed for it, so the wave
		// that crossed the line still finishes and the steps below it were simply never asked.
		inputUsed = results.reduce((total, result) => total + result.usage.input, 0);
		if (declaredInput !== undefined && inputUsed >= declaredInput) {
			for (const { spec } of graph.steps) {
				if (views.has(spec.id)) continue;
				views.set(spec.id, {
					...stepView(spec, "skipped", graph.parents(spec)),
					reason: { field: "budget", value: `${declaredInput} in` },
				});
			}
			break;
		}
	}

	const sections: string[] = [];
	let remaining = MODEL_OUTPUT_CAP;
	const omitted: string[] = [];
	const share = Math.max(512, Math.floor(MODEL_OUTPUT_CAP / Math.max(1, results.length)));
	for (const { spec } of graph.steps) {
		const view = views.get(spec.id);
		if (view === undefined) continue;
		if (view.state === "skipped" && view.reason !== undefined) {
			sections.push(`### [${spec.id}] skipped · ${reasonPhrase(view.reason)}`);
			continue;
		}
		if (view.state === "not-reached") {
			const waits = view.from?.join(", ");
			sections.push(`### [${spec.id}] not reached${waits === undefined ? "" : ` · waits on ${waits}`}`);
			continue;
		}
		const indices = view.kind === "fanout" ? (view.children ?? []) : view.record === undefined ? [] : [view.record];
		for (const [offset, index] of indices.entries()) {
			const record = results[index];
			if (record === undefined) continue;
			const label = view.kind === "fanout" ? `${spec.id}.${offset + 1}` : spec.id;
			if (remaining <= 0) {
				omitted.push(label);
				continue;
			}
			const text = truncateOutput(getResultOutput(record), Math.min(remaining, share));
			remaining = Math.max(0, remaining - Buffer.byteLength(text, "utf8"));
			const status = isFailedResult(record)
				? `failed${record.stopReason && record.stopReason !== "end" ? ` (${record.stopReason})` : ""}`
				: "completed";
			sections.push(`### [${label}] ${record.agent} · ${status}\n\n${text}`);
		}
	}
	if (omitted.length > 0) sections.push(`(${omitted.length} runs not shown for length: ${omitted.join(", ")})`);
	for (const note of notes) sections.push(note);

	const text = `${rollup()}\n\n${sections.join("\n\n")}`;
	return stepCounts().failed > 0 ? failedResult(text, details()) : textResult(text, details());
}
