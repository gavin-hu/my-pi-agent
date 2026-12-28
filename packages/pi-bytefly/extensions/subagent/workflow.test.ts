/**
 * The workflow's graph math, alone: the waves, the guards, the fan-out widths and the
 * substitution.
 *
 * Nothing here spawns or draws, which is the point of keeping the rules in `workflow.ts`: a guard's
 * six operators, a cycle, and a task's cap are all one call away, and a red names the rule rather
 * than an orchestration three layers up.
 */

import { describe, expect, test } from "bun:test";
import { Check } from "typebox/value";
import {
	MAX_STEP_ID,
	MAX_WORKFLOW_STEPS,
	PREVIOUS_OUTPUT_CAP,
	SubagentParams,
	resolveMode,
	type StepSpec,
} from "./schema.ts";
import {
	expandFanOut,
	NO_CONTRACT,
	planGraph,
	plannedConcurrency,
	readContract,
	readGuard,
	substitute,
	type ParentOutput,
	type PlannedGraph,
} from "./workflow.ts";

/** The outputs a wave's parents hand down, keyed by the step id the call declared. */
function outputs(entries: Record<string, ParentOutput>): Map<string, ParentOutput> {
	const map = new Map<string, ParentOutput>();
	for (const id of Object.keys(entries)) {
		const output = entries[id];
		if (output !== undefined) map.set(id, output);
	}
	return map;
}

/** A step with the two fields every case needs. */
function step(id: string, from: string[] = []): StepSpec {
	return { id, agent: "worker", task: `${id}`, ...(from.length === 0 ? {} : { from }) };
}

/** A contract-backed parent, the shape most guards read. */
function said(contract: unknown, raw = JSON.stringify(contract)): ParentOutput {
	return {
		raw,
		contract: contract === null || typeof contract !== "object" ? undefined : (contract as Record<string, unknown>),
	};
}

describe("the waves", () => {
	test("siblings land in one wave and a dependent in the next", () => {
		const planned = planGraph([
			step("scan"),
			step("fix-a", ["scan"]),
			step("fix-b", ["scan"]),
			step("report", ["fix-a", "fix-b"]),
		]);
		if ("error" in planned) throw new Error(planned.error);
		const waves = planned.graph.waves.map((wave) => wave.map(({ spec }) => spec.id));
		expect(waves).toEqual([["scan"], ["fix-a", "fix-b"], ["report"]]);
	});

	test("a step waits for its last parent, not its first", () => {
		const planned = planGraph([step("a"), step("b", ["a"]), step("c", ["a"]), step("d", ["b", "c"])]);
		if ("error" in planned) throw new Error(planned.error);
		expect(planned.graph.waves.map((wave) => wave.map(({ spec }) => spec.id))).toEqual([["a"], ["b", "c"], ["d"]]);
	});

	test("a cycle is refused, and the sentence names the steps in it", () => {
		const planned = planGraph([step("a", ["b"]), step("b", ["a"])]);
		expect("error" in planned && planned.error).toContain("`a`, `b`");
		expect("error" in planned && planned.error).toContain("cycle");
	});

	test("declaration order is the row's number, whatever the waves do", () => {
		const planned = planGraph([step("scan"), step("late", ["scan"])]);
		if ("error" in planned) throw new Error(planned.error);
		expect(planned.graph.steps.map(({ index, spec }) => [index, spec.id])).toEqual([
			[0, "scan"],
			[1, "late"],
		]);
	});
});

describe("the contract a step replies with", () => {
	test("a bare object is the contract", () => {
		expect(readContract('{"clean":false}')).toEqual({ clean: false });
	});

	test("prose, a fence, a list and a number are all no contract at all", () => {
		expect(readContract("all good")).toBeUndefined();
		expect(readContract('```json\n{"clean":true}\n```')).toBeUndefined();
		expect(readContract('["a"]')).toBeUndefined();
		expect(readContract("42")).toBeUndefined();
		expect(readContract("{not json}")).toBeUndefined();
	});
});

describe("a guard", () => {
	const parents = ["scan"];
	const saidClean = (contract: Record<string, unknown>) => outputs({ scan: said(contract) });

	test("eq is the default operator, and it reads a boolean as one", () => {
		expect(readGuard({ field: "scan.clean", value: false }, parents, saidClean({ clean: false }))).toEqual({
			pass: true,
		});
		expect(readGuard({ field: "scan.clean", value: true }, parents, saidClean({ clean: false }))).toEqual({
			pass: false,
			reason: { field: "scan.clean", value: false },
		});
	});

	test("a bare field reads the one parent, and a qualified one names it", () => {
		expect(readGuard({ field: "clean", value: false }, parents, saidClean({ clean: false }))).toEqual({ pass: true });
		expect(readGuard({ field: "scan.clean", op: "ne", value: true }, parents, saidClean({ clean: false }))).toEqual({
			pass: true,
		});
	});

	test("a bare field with two parents is refused, not guessed", () => {
		const both = outputs({ a: said({ clean: true }), b: said({ clean: true }) });
		expect(readGuard({ field: "clean" }, ["a", "b"], both)).toEqual({
			pass: false,
			reason: { field: "clean", value: "absent" },
		});
	});

	test("exists answers presence, which is the one case absence is not a skip-word", () => {
		expect(readGuard({ field: "files", op: "exists" }, parents, saidClean({ files: [] }))).toEqual({ pass: true });
		expect(readGuard({ field: "files", op: "exists" }, parents, saidClean({ clean: true }))).toEqual({
			pass: false,
			reason: { field: "files", value: undefined },
		});
		expect(readGuard({ field: "files", op: "exists", value: true }, parents, saidClean({ files: true }))).toEqual({
			pass: true,
		});
	});

	test("in reads a list, gt and lt read numbers, and both decline what they cannot compare", () => {
		const contract = saidClean({ files: ["a.ts"], count: 3 });
		// `in` asks whether the value read is one of the list's members, not whether it overlaps it.
		expect(readGuard({ field: "count", op: "in", value: [2, 3] }, parents, contract)).toEqual({ pass: true });
		expect(readGuard({ field: "files", op: "in", value: ["a.ts"] }, parents, contract)).toEqual({
			pass: false,
			reason: { field: "files", value: ["a.ts"] },
		});
		expect(readGuard({ field: "count", op: "gt", value: 2 }, parents, contract)).toEqual({ pass: true });
		expect(readGuard({ field: "count", op: "lt", value: 2 }, parents, contract)).toEqual({
			pass: false,
			reason: { field: "count", value: 3 },
		});
		expect(readGuard({ field: "files", op: "gt", value: 2 }, parents, contract)).toEqual({
			pass: false,
			reason: { field: "files", value: ["a.ts"] },
		});
	});

	test("an absent field skips with the word, whatever the operator", () => {
		for (const op of ["eq", "ne", "in", "gt", "lt"] as const) {
			const guard = readGuard({ field: "clean", op, value: false }, parents, saidClean({ files: [] }));
			expect(guard).toEqual({ pass: false, reason: { field: "clean", value: "absent" } });
		}
	});

	test("a parent whose reply was prose names the missing contract, not a missing field", () => {
		const prose = outputs({ scan: { raw: "all good" } });
		expect(readGuard({ field: "scan.clean" }, parents, prose)).toEqual({
			pass: false,
			reason: { field: "scan.clean", value: NO_CONTRACT },
		});
		expect(readGuard({ field: "clean", op: "exists" }, parents, prose)).toEqual({
			pass: false,
			reason: { field: "clean", value: NO_CONTRACT },
		});
		// A valid contract that simply lacks the field keeps the absence word.
		expect(readGuard({ field: "scan.clean" }, parents, saidClean({ files: [] }))).toEqual({
			pass: false,
			reason: { field: "scan.clean", value: "absent" },
		});
	});

	test("a nested path walks objects and indexes a fan-out's list", () => {
		const nested = outputs({ sweep: said({ results: [{ clean: false }] }) });
		expect(readGuard({ field: "sweep.results.0.clean", value: false }, ["sweep"], nested)).toEqual({ pass: true });
	});
});

describe("a fan-out's width", () => {
	const parents = ["scan"];

	test("one run per item, and the cap drops the tail with a count", () => {
		const items = outputs({ scan: said({ files: ["a", "b", "c"] }) });
		expect(expandFanOut({ over: "scan.files" }, parents, items)).toEqual({ runs: ["a", "b", "c"], dropped: 0 });
		expect(expandFanOut({ over: "scan.files", max: 2 }, parents, items)).toEqual({ runs: ["a", "b"], dropped: 1 });
	});

	test("an empty list is a fact, and a missing one is a skip carrying what it read", () => {
		expect(expandFanOut({ over: "files" }, parents, outputs({ scan: said({ files: [] }) }))).toEqual({
			runs: [],
			dropped: 0,
		});
		expect(expandFanOut({ over: "files" }, parents, outputs({ scan: said({}) }))).toEqual({
			reason: { field: "files", value: "absent" },
		});
		expect(expandFanOut({ over: "files" }, parents, outputs({ scan: said({ files: "a.ts" }) }))).toEqual({
			reason: { field: "files", value: "a.ts" },
		});
	});

	test("a prose parent names the missing contract instead of a missing list", () => {
		expect(expandFanOut({ over: "files" }, parents, outputs({ scan: { raw: "all good" } }))).toEqual({
			reason: { field: "files", value: NO_CONTRACT },
		});
	});
});

describe("a task's hand-off", () => {
	const parents = ["scan"];
	const contract = outputs({ scan: said({ clean: false, files: ["a.ts", "b.ts"] }) });

	test("a field arrives as its value, a list as its JSON", () => {
		expect(substitute("clean is {scan.clean}", parents, contract).task).toBe("clean is false");
		expect(substitute("fix {scan.files}", parents, contract).task).toBe('fix ["a.ts","b.ts"]');
	});

	test("a whole parent and {previous} resolve; a bare field does not", () => {
		// A bare path in a *task* would turn any brace word into a read, so only the guard and the
		// fan-out — which declare a field explicitly — take one.
		expect(substitute("[{clean}]", parents, contract).task).toBe("[{clean}]");
		expect(substitute("{scan}", parents, contract).task).toBe('{"clean":false,"files":["a.ts","b.ts"]}');
		expect(substitute("{previous}", parents, contract).task).toBe(contract.get("scan")?.raw ?? "");
	});

	test("an item and its own field are what a fan-out run carries", () => {
		expect(substitute("fix {item}", parents, contract, "a.ts").task).toBe("fix a.ts");
		expect(substitute("fix {item.path}", parents, contract, { path: "a.ts" }).task).toBe("fix a.ts");
	});

	test("a token naming no parent is left as written, and is not a read", () => {
		const filled = substitute("keep {notAStep} and {scan.clean}", parents, contract);
		expect(filled.task).toBe("keep {notAStep} and false");
		expect(filled.reads).toEqual(["scan.clean"]);
	});

	test("an absent field arrives as the word, so a step is told rather than guessed at", () => {
		expect(substitute("{scan.count}", parents, contract).task).toBe("absent");
	});

	test("a prose parent hands down the missing-contract word, not a JSON claim", () => {
		const prose = outputs({ scan: { raw: "all good" } });
		expect(substitute("clean is {scan.clean}", parents, prose).task).toBe(`clean is ${NO_CONTRACT}`);
		expect(substitute("all: {scan}", parents, prose).task).toBe(`all: ${NO_CONTRACT}`);
	});

	test("the substitution is bounded, and $ patterns in a reply survive it", () => {
		const huge = outputs({
			scan: { raw: "x".repeat(PREVIOUS_OUTPUT_CAP * 3), contract: { big: "y".repeat(PREVIOUS_OUTPUT_CAP * 3) } },
		});
		const filled = substitute("{scan.big}{previous}", parents, huge);
		expect(Buffer.byteLength(filled.task, "utf8")).toBeLessThanOrEqual(PREVIOUS_OUTPUT_CAP + 128);
		expect(substitute("a $& b", parents, contract).task).toBe("a $& b");
	});
});

describe("the slots a workflow reserves", () => {
	const graphOf = (steps: StepSpec[]): PlannedGraph => {
		const planned = planGraph(steps);
		if ("error" in planned) throw new Error(planned.error);
		return planned.graph;
	};

	test("a chain and a lone step take one slot, siblings take theirs, and the cap holds", () => {
		expect(plannedConcurrency(graphOf([step("scan")]))).toBe(1);
		expect(plannedConcurrency(graphOf([step("scan"), step("fix", ["scan"])]))).toBe(1);
		expect(plannedConcurrency(graphOf([step("a"), step("b")]))).toBe(2);
		expect(plannedConcurrency(graphOf(Array.from({ length: 6 }, (_, index) => step(`s${index}`))))).toBe(4);
	});

	test("a fan-out counts its declared width and a later wide wave raises the reservation", () => {
		const fan = { items: { over: "scan.files", max: 2 } };
		expect(plannedConcurrency(graphOf([step("scan"), { ...step("fan", ["scan"]), ...fan }]))).toBe(2);
		const wide = { items: { over: "scan.files" } };
		expect(plannedConcurrency(graphOf([step("scan"), { ...step("fan", ["scan"]), ...wide }]))).toBe(4);
		expect(plannedConcurrency(graphOf([step("a"), step("b", ["a"]), step("c", ["a"]), step("d", ["a"])]))).toBe(3);
	});

	test("a declared run budget caps the reservation, never below one", () => {
		const roots = graphOf([step("a"), step("b"), step("c")]);
		expect(plannedConcurrency(roots, { runs: 1 })).toBe(1);
		expect(plannedConcurrency(roots, { runs: 2 })).toBe(2);
		expect(plannedConcurrency(roots, { runs: 12 })).toBe(3);
	});
});

describe("references the graph cannot resolve", () => {
	const guard = (field: string) => ({ when: { field, value: true } });

	test("a guard or fan-out needs a parent to read from", () => {
		const when = planGraph([{ ...step("scan"), ...guard("flag") }]);
		expect("error" in when && when.error).toContain("`scan` declares a `when` guard but waits on no parent");
		const items = planGraph([{ ...step("scan"), items: { over: "files" } }]);
		expect("error" in items && items.error).toContain("`scan` declares an `items` fan-out but waits on no parent");
	});

	test("a field naming a declared step must name a parent", () => {
		const nonParent = planGraph([step("a"), step("b"), { ...step("c", ["a"]), ...guard("b.flag") }]);
		expect("error" in nonParent && nonParent.error).toContain("`b.flag`");
		expect("error" in nonParent && nonParent.error).toContain("`b` is not a parent of it");

		const ambiguous = planGraph([step("a"), step("b"), { ...step("c", ["a", "b"]), ...guard("flag") }]);
		expect("error" in ambiguous && ambiguous.error).toContain("`c` reads `flag` from several parents");
	});

	test("previous, a parent field and item need the relationship that defines them", () => {
		const previous = planGraph([{ ...step("a"), task: "use {previous}" }]);
		expect("error" in previous && previous.error).toContain("`{previous}` but waits on no parent");

		const nonParent = planGraph([
			step("a"),
			step("b"),
			{ ...step("c", ["a"]), task: "use {b.value}" },
		]);
		expect("error" in nonParent && nonParent.error).toContain("`{b.value}`");
		expect("error" in nonParent && nonParent.error).toContain("`b` is not a parent of it");

		const item = planGraph([{ ...step("a"), task: "do {item}" }]);
		expect("error" in item && item.error).toContain("`{item}` but is not an `items` fan-out");
	});

	test("a valid relationship resolves and an unknown brace token stays literal", () => {
		const valid = planGraph([
			{ ...step("a"), task: "start" },
			{ ...step("b", ["a"]), task: "from {a.value} and {previous}" },
			{ ...step("c", ["b"]), task: "work {item} for {b.name}", items: { over: "b.files" } },
		]);
		expect("graph" in valid).toBe(true);

		const literal = planGraph([{ ...step("a"), task: "keep {unknown.value} and {placeholder}" }]);
		expect("graph" in literal).toBe(true);
	});
});

describe("the call's shape, refused whole", () => {
	const one = (id: string, from: string[] = []): StepSpec => ({
		id,
		agent: "worker",
		task: "x",
		...(from.length === 0 ? {} : { from }),
	});

	test("steps alone is the graph, and mixing it with a single run is not a mode", () => {
		expect(resolveMode({ steps: [one("scan")] })).toEqual({ mode: "workflow" });
		const mixed = resolveMode({ steps: [one("scan")], agent: "worker", task: "x" });
		expect("error" in mixed && mixed.error).toContain("not both");
	});

	test("a budget with no steps says what a budget is for", () => {
		const result = resolveMode({ agent: "worker", task: "x", budget: { runs: 2 } });
		expect("error" in result && result.error).toContain("`budget` caps a `steps` call");
	});

	test("a step named twice, an unknown parent and a self-parent are all named", () => {
		const twice = resolveMode({ steps: [one("scan"), one("scan")] });
		expect("error" in twice && twice.error).toContain("Two steps are named `scan`");
		const unknown = resolveMode({ steps: [one("fix", ["scan"])] });
		expect("error" in unknown && unknown.error).toContain("waits on `scan`, which is not a step");
		const itself = resolveMode({ steps: [one("fix", ["fix"])] });
		expect("error" in itself && itself.error).toContain("waits on itself");
	});

	test("an id a row could not tell apart is refused, and so is a thirteenth step", () => {
		const bad = resolveMode({ steps: [one("Scan Files")] });
		expect("error" in bad && bad.error).toContain("is not a name");
		const long = resolveMode({ steps: [one("a".repeat(MAX_STEP_ID + 1))] });
		expect("error" in long && long.error).toContain(`longer than ${MAX_STEP_ID} characters`);
		const tooMany = resolveMode({
			steps: Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, index) => one(`step-${index}`)),
		});
		expect("error" in tooMany && tooMany.error).toContain(`Max is ${MAX_WORKFLOW_STEPS}`);
	});

	test("publishes the step-id pattern and length the runtime enforces", () => {
		const run = (id: string) => ({ steps: [{ id, agent: "worker", task: "x" }] });
		expect(Check(SubagentParams, run("scan"))).toBe(true);
		expect(Check(SubagentParams, run("Scan Files"))).toBe(false);
		expect(Check(SubagentParams, run("a".repeat(MAX_STEP_ID + 1)))).toBe(false);
	});
});
