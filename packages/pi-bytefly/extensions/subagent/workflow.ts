/**
 * A declared workflow's graph math: the waves, the guards, the fan-out widths and the
 * substitution.
 *
 * Everything here is pure and answers in data — a wave list, a pass/fail with the value it read, a
 * list of items and a task string. Nothing spawns and nothing renders, so the rules a run follows
 * are decided and tested apart from the process driving them, the way `steps.ts` keeps the drawing
 * apart from the records.
 *
 * The shapes are `schema.ts`'s; the drawings are `steps.ts`'s; this module is the join between a
 * call's JSON and `StepView.reason`/`reads`, which is why the reason it returns is exactly
 * `{field, value}` and nothing richer: the block prints the fact a step read, never the rule it was
 * asked, so an operator cannot leak into the empty half of a row.
 */

import { truncateOutput } from "./stream.ts";
import {
	MAX_CONCURRENCY,
	MAX_FANOUT_CAP,
	PREVIOUS_OUTPUT_CAP,
	type BudgetSpec,
	type StepItemsSpec,
	type StepSpec,
	type StepWhenSpec,
} from "./schema.ts";

/**
 * The word a step is told when a parent's reply was prose rather than a JSON object, so a missing
 * contract is not reported as a field the JSON happened to omit.
 */
export const NO_CONTRACT = "no JSON contract";

/** A step's reply as a guard reads it: the JSON object its final message parsed to. */
export type Contract = Record<string, unknown>;

/** What one settled parent hands the steps below it: its reply, and the contract that parsed out. */
export interface ParentOutput {
	/** The final assistant text, verbatim — what `{previous}` and `{<id>}` carry. */
	raw: string;
	/** The object `raw` parsed to, or `undefined` when the step's reply was prose. */
	contract?: Contract;
}

/** What a guard said, in the block's two words: yes, or the fact that made it no. */
export type Guard = { pass: true } | { pass: false; reason: { field: string; value: unknown } };

/** One step, placed: its declaration order is the number the block draws. */
export interface PlacedStep {
	index: number;
	spec: StepSpec;
}

/** The graph as the dispatcher walks it. */
export interface PlannedGraph {
	/** Every step, in declaration order. */
	steps: PlacedStep[];
	/** Steps to dispatch together, one array per wave; a step is in the wave after its last parent. */
	waves: PlacedStep[][];
	/** A step's parents, by id, in the order the call named them. */
	parents: (step: StepSpec) => string[];
	/** The step with this id, or `undefined` for an id the call never declared. */
	step: (id: string) => PlacedStep | undefined;
}

/**
 * Place the steps into waves — Kahn's walk, by declaration order.
 *
 * A step enters the first wave in which every parent has already been placed, so two siblings land
 * in one wave and a dependent chain lands in as many waves as it has links. A step left over when a
 * pass places nothing is in a cycle, and the error names it: the caller declared a graph the
 * dispatcher cannot start, which is a fact about the call rather than about any run.
 */
/**
 * What is wrong with the references a step makes, or `undefined` when they are all resolvable.
 *
 * Only references the graph can answer about are refused: a field or token that names a declared
 * step must name one of the step's parents, a guard or fan-out needs a parent to read from, and
 * `{previous}`/`{item}` need the parent or fan-out that defines them. Any other brace token stays
 * literal text, so a task may still carry `{…}` without the graph claiming it is a reference.
 */
function referenceError(steps: readonly StepSpec[]): string | undefined {
	const ids = new Set(steps.map((step) => step.id));
	for (const spec of steps) {
		const parents = spec.from ?? [];
		const parentSet = new Set(parents);
		const fieldError = (field: string, what: string): string | undefined => {
			if (!field) return `Step \`${spec.id}\` declares ${what} without a field to read.`;
			if (parents.length === 0) {
				return `Step \`${spec.id}\` declares ${what} but waits on no parent: there is no reply to read.`;
			}
			const [head] = field.split(".");
			if (head !== undefined && parentSet.has(head)) return undefined;
			if (parents.length > 1) {
				return `Step \`${spec.id}\` reads \`${field}\` from several parents: name one of ${parents.map((id) => `\`${id}\``).join(", ")}.`;
			}
			if (head !== undefined && ids.has(head)) {
				return `Step \`${spec.id}\` reads \`${field}\` but \`${head}\` is not a parent of it; add it to \`from\`.`;
			}
			return undefined;
		};
		if (spec.when) {
			const error = fieldError(spec.when.field, "a `when` guard");
			if (error) return error;
		}
		if (spec.items) {
			const error = fieldError(spec.items.over, "an `items` fan-out");
			if (error) return error;
		}
		for (const [token, name] of spec.task.matchAll(/\{([^{}\s]+)\}/g)) {
			if (name === "previous") {
				if (parents.length === 0) {
					return `Step \`${spec.id}\` uses \`${token}\` but waits on no parent: there is no reply to hand down.`;
				}
				continue;
			}
			if (name === "item" || name.startsWith("item.")) {
				if (!spec.items) return `Step \`${spec.id}\` uses \`${token}\` but is not an \`items\` fan-out.`;
				continue;
			}
			const [head] = name.split(".");
			if (head === undefined || !ids.has(head)) continue;
			if (!parentSet.has(head)) {
				return `Step \`${spec.id}\` task reads \`${token}\` but \`${head}\` is not a parent of it; add it to \`from\`.`;
			}
		}
	}
	return undefined;
}

export function planGraph(steps: readonly StepSpec[]): { graph: PlannedGraph } | { error: string } {
	const references = referenceError(steps);
	if (references) return { error: references };
	const byId = new Map<string, PlacedStep>();
	steps.forEach((spec, index) => byId.set(spec.id, { index, spec }));
	const parentsOf = (step: StepSpec): string[] => step.from ?? [];

	const placed = new Set<string>();
	const waves: PlacedStep[][] = [];
	while (placed.size < steps.length) {
		const wave = steps
			.map((spec, index) => ({ index, spec }))
			.filter((step) => !placed.has(step.spec.id) && parentsOf(step.spec).every((parent) => placed.has(parent)));
		if (wave.length === 0) {
			const stuck = steps.filter((spec) => !placed.has(spec.id)).map((spec) => spec.id);
			return {
				error: `The steps form a cycle: ${stuck.map((id) => `\`${id}\``).join(", ")} wait on each other. A workflow runs in waves, so every step needs a place to start.`,
			};
		}
		for (const step of wave) placed.add(step.spec.id);
		waves.push(wave);
	}

	return {
		graph: {
			steps: steps.map((spec, index) => ({ index, spec })),
			waves,
			parents: parentsOf,
			step: (id) => byId.get(id),
		},
	};
}

/**
 * The object a step's final reply parses to, or `undefined`.
 *
 * Strict on purpose: the text must *be* the object, not contain one. The block's `⇒ contract` row
 * already reads a reply the same way, so a fenced or chatty answer is drawn without a contract and
 * scores no guard — one rule, one picture, no case where the picture hides what a guard used.
 */
export function readContract(text: string): Contract | undefined {
	const trimmed = text.trim();
	if (!trimmed.startsWith("{")) return undefined;
	try {
		const parsed: unknown = JSON.parse(trimmed);
		return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Contract) : undefined;
	} catch {
		return undefined;
	}
}

/** What a located field read, and the label the block prints for it. */
interface Located {
	found: boolean;
	value: unknown;
	label: string;
	/** Whether the parent had a JSON contract to walk at all; false when its reply was prose. */
	contract: boolean;
}

/** Walk `path` down a value; `found` is false at the first step that does not hold the next key. */
function walk(from: unknown, path: string): { found: boolean; value: unknown } {
	let current: unknown = from;
	for (const segment of path.split(".")) {
		// A fan-out publishes a list, so a path may index one: `sweep.results.0.clean`.
		if (Array.isArray(current)) {
			const index = Number(segment);
			if (!Number.isInteger(index) || index < 0 || index >= current.length) return NOT_FOUND;
			current = current[index];
			continue;
		}
		if (current === null || typeof current !== "object") return NOT_FOUND;
		const record = current as Record<string, unknown>;
		if (!Object.hasOwn(record, segment)) return NOT_FOUND;
		current = record[segment];
	}
	return { found: true, value: current };
}

/** One answer for a path that does not resolve, so callers never build one twice. */
const NOT_FOUND = { found: false, value: undefined } as const;

/**
 * Resolve a field the way a call writes it: `id.path` names a parent, and a bare `path` is the
 * only parent's — the shorthand a two-step graph wants, refused where it would be a guess.
 */
function locate(field: string, parents: readonly string[], outputs: ReadonlyMap<string, ParentOutput>): Located {
	const [head] = field.split(".");
	if (head !== undefined && parents.includes(head)) {
		const rest = field.slice(head.length + 1);
		const contract = outputs.get(head)?.contract;
		return { ...walk(contract, rest), label: field, contract: contract !== undefined };
	}
	if (parents.length === 1) {
		const only = parents[0] ?? "";
		const contract = outputs.get(only)?.contract;
		return { ...walk(contract, field), label: field, contract: contract !== undefined };
	}
	// A bare field with several parents is refused before any contract is consulted, so absence is
	// the honest word rather than a contract the call never named.
	return { found: false, value: undefined, label: field, contract: true };
}

/** Structural equality over JSON values: two guards read what the model wrote, not its key order. */
function same(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	if (Array.isArray(left) && Array.isArray(right)) {
		return left.length === right.length && left.every((item, index) => same(item, right[index]));
	}
	if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
	const leftKeys = Object.keys(left as Record<string, unknown>);
	const rightKeys = Object.keys(right as Record<string, unknown>);
	if (leftKeys.length !== rightKeys.length) return false;
	return leftKeys.every(
		(key) =>
			Object.hasOwn(right as Record<string, unknown>, key) &&
			same((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
	);
}

/**
 * Ask one step's guard.
 *
 * `exists` is the one operator that answers absence instead of declining to: its whole question is
 * presence. Every other operator reads a value, and a value nobody could read is not a yes — the
 * step is skipped, and the reason says `absent`, which is the sentence the block prints.
 */
export function readGuard(
	when: StepWhenSpec,
	parents: readonly string[],
	outputs: ReadonlyMap<string, ParentOutput>,
): Guard {
	const located = locate(when.field, parents, outputs);
	const op = when.op ?? "eq";
	if (op === "exists") {
		const pass = when.value === undefined ? located.found : located.found && same(located.value, when.value);
		if (pass) return { pass: true };
		const value = located.found ? located.value : located.contract ? undefined : NO_CONTRACT;
		return { pass: false, reason: { field: located.label, value } };
	}
	if (!located.found) {
		return { pass: false, reason: { field: located.label, value: located.contract ? "absent" : NO_CONTRACT } };
	}

	let pass = false;
	if (op === "eq") pass = same(located.value, when.value);
	else if (op === "ne") pass = !same(located.value, when.value);
	else if (op === "in") pass = Array.isArray(when.value) && when.value.some((member) => same(member, located.value));
	else if (op === "gt" || op === "lt") {
		const read = typeof located.value === "number" ? located.value : Number.NaN;
		const against = typeof when.value === "number" ? when.value : Number.NaN;
		pass = !Number.isNaN(read) && !Number.isNaN(against) && (op === "gt" ? read > against : read < against);
	}
	return pass ? { pass: true } : { pass: false, reason: { field: located.label, value: located.value } };
}

/** A fan-out's width, or the fact that stopped it. */
export type FanOut = { runs: unknown[]; dropped: number } | { reason: { field: string; value: unknown } };

/**
 * Decide how many runs a fan-out dispatches, and from what.
 *
 * The width is the array's length, capped by the call's `max` and by `MAX_FANOUT_CAP`: a step that
 * runs many is still one step, and the cap is what keeps a list of four hundred files from becoming
 * four hundred children. An empty array is a fact and not an error — the header draws `×0` — while a
 * field that is missing or is not an array is a skip, with the value it read named beside it.
 */
export function expandFanOut(
	items: StepItemsSpec,
	parents: readonly string[],
	outputs: ReadonlyMap<string, ParentOutput>,
): FanOut {
	const located = locate(items.over, parents, outputs);
	if (!located.found) return { reason: { field: located.label, value: located.contract ? "absent" : NO_CONTRACT } };
	if (!Array.isArray(located.value)) return { reason: { field: located.label, value: located.value } };
	const cap = Math.min(items.max ?? MAX_FANOUT_CAP, MAX_FANOUT_CAP);
	return { runs: located.value.slice(0, cap), dropped: Math.max(0, located.value.length - cap) };
}

/** A task, substituted; and the parent fields that substitution actually used. */
export interface Substitution {
	task: string;
	/** The `{id.field}` tokens that resolved, in the order they appear — the `feeds:` row's tail. */
	reads: string[];
}

/** How one task's substitutions are budgeted, since the task rides as a single argv element. */
const SUBSTITUTION_CAP = PREVIOUS_OUTPUT_CAP - 64;

/** A value as a task carries it: strings as themselves, everything else as its JSON. */
function asText(value: unknown): string {
	if (typeof value === "string") return value;
	if (value === undefined) return "absent";
	return JSON.stringify(value) ?? "absent";
}

/**
 * Fill a step's `{…}` tokens from its parents, or from its own item.
 *
 * Four shapes resolve: `{previous}` is the last-declared parent's whole reply, `{<id>}` a parent's
 * whole contract, `{<id>.<path>}` one field of it, and `{item}`/`{item.<path>}` the item a fan-out
 * run owns. A token naming no parent is left exactly as written — a call may legitimately say
 * `{…}` — and is not recorded as a read. Every substitution is capped, cumulatively, because the
 * task is one argv element and a reply past the platform's limit would fail the spawn instead of
 * prompting the step.
 */
export function substitute(
	task: string,
	parents: readonly string[],
	outputs: ReadonlyMap<string, ParentOutput>,
	item?: unknown,
): Substitution {
	const reads: string[] = [];
	let used = 0;
	const clipped = (text: string): string => {
		const room = SUBSTITUTION_CAP - used;
		if (room <= 0) return "[truncated: the step's task carried all it can]";
		const kept = truncateOutput(text, room);
		used += Buffer.byteLength(kept, "utf8");
		return kept;
	};

	const filled = task.replace(/\{([^{}\s]+)\}/g, (token, name: string) => {
		if (name === "previous") {
			const last = parents[parents.length - 1];
			if (last === undefined) return token;
			return clipped(outputs.get(last)?.raw ?? "");
		}
		if (name === "item" || name.startsWith("item.")) {
			if (item === undefined) return token;
			if (name === "item") return clipped(asText(item));
			const read = walkItem(item, name.slice("item.".length));
			return clipped(asText(read.found ? read.value : "absent"));
		}
		const [head] = name.split(".");
		if (head === undefined || !parents.includes(head)) return token;
		reads.push(name);
		const contract = outputs.get(head)?.contract;
		if (head === name) return clipped(asText(contract ?? NO_CONTRACT));
		const read = walk(contract, name.slice(head.length + 1));
		if (read.found) return clipped(asText(read.value));
		return clipped(asText(contract === undefined ? NO_CONTRACT : "absent"));
	});

	return { task: filled, reads: [...new Set(reads)] };
}

/** Walk a fan-out item's own path; an item may be a string, where only the item itself resolves. */
function walkItem(item: unknown, path: string): { found: boolean; value: unknown } {
	if (item === null || typeof item !== "object") return NOT_FOUND;
	return walk(item, path);
}

/**
 * The children one workflow call asks the session pool to reserve: its widest wave, with each run
 * step counting one and each fan-out its declared cap, bounded by the workflow's concurrency and
 * the run budget it declared. A one-step chain reserves one slot, not the pool's worst case.
 */
export function plannedConcurrency(graph: PlannedGraph, budget?: BudgetSpec): number {
	let widest = 0;
	for (const wave of graph.waves) {
		let width = 0;
		for (const { spec } of wave) {
			width += spec.items ? Math.min(spec.items.max ?? MAX_FANOUT_CAP, MAX_FANOUT_CAP) : 1;
		}
		widest = Math.max(widest, width);
	}
	const declared = budget?.runs;
	const bounded = declared === undefined ? widest : Math.min(widest, declared);
	return Math.max(1, Math.min(MAX_CONCURRENCY, bounded));
}
