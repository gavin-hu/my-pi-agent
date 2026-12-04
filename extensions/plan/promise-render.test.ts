/**
 * The promise as the surfaces show it: the block is their data, never their text.
 *
 * Two rules meet here. A review draws the promise as bands above the body, from the one
 * `bands()` both surfaces call; and the block itself never reaches a reader, so a
 * revision bump cannot read as an edit to the plan's words.
 */

import { describe, expect, test } from "bun:test";
import { extractPlanSteps } from "./doc/projections.ts";
import { planDisplayText, reviewText, sectionDigests } from "./doc/digest.ts";
import { bands, parseRecord, promisesHash, type PlanRecord } from "./record.ts";
import { renderRecord } from "./record-write.ts";
import { WEB_PLAN_JS } from "./web-plan.ts";
import { planReview, renderReview } from "../../test/helpers/plan-view.ts";

const RECORD: PlanRecord = {
	plan: 1,
	outcome: "A store past its bound is reaped in one pass.",
	checks: [
		{ claim: "a store of 120 prints the 20 removed", run: "bun test prune.test.ts" },
		{ claim: "nothing else changes" },
	],
	not_doing: ["not changing the default"],
	alternatives: [{ chose: "a count bound", over: "a byte bound", because: "bytes cannot be measured" }],
	revision: 1,
	deviations: [],
	comments: [],
};

const BODY = "# Plan\n\n## Steps\n- [ ] Split the bound\n";

describe("the block in the review text", () => {
	test("drops the promise block, so its revision is not a changed section", () => {
		const written = renderRecord(RECORD, BODY);
		const bumped = renderRecord({ ...RECORD, revision: 2 }, BODY);

		// The block is bookkeeping: neither surface shows it, and a refinement that only
		// moves the revision must not read as an edit to the plan's words.
		expect(reviewText(written).trimEnd()).toBe(BODY.trimEnd());
		expect(planDisplayText(written).trimEnd()).toBe(BODY.trimEnd());
		expect(sectionDigests(bumped)).toEqual(sectionDigests(written));
	});
});

describe("the promise on the review screen", () => {
	test("prints a field note under the band it is about", () => {
		const withNote: PlanRecord = {
			...RECORD,
			comments: [{ field: "check", index: 1, author: "alice", text: "which section — plan or retention?" }],
		};
		const text = renderReview(planReview(renderRecord(withNote, BODY)).component, 100).join("\n");
		const lines = text.split("\n");
		const claim = lines.findIndex((line) => line.includes("nothing else changes"));
		const note = lines.findIndex((line) => line.includes("which section — plan or retention?"));

		// The note sits under its own claim, not collected at the bottom of the screen.
		expect(claim).toBeGreaterThan(-1);
		expect(note).toBeGreaterThan(claim);
		expect(note - claim).toBeLessThanOrEqual(2);
		expect(text).toContain("alice");
	});

	test("draws the promise above the body, and never the block's syntax", () => {
		const text = renderReview(planReview(renderRecord(RECORD, BODY)).component, 80).join("\n");

		expect(text).toContain("A store past its bound is reaped in one pass.");
		expect(text).toContain("a store of 120 prints the 20 removed");
		expect(text).toContain("bun test prune.test.ts");
		expect(text).toContain("not changing the default");
		// The block is the surfaces' data, not their text: YAML never reaches the screen.
		expect(text).not.toContain("plan: 1");
		expect(text).not.toContain("outcome:");
	});

	test("names the groups, numbers the checks, and wraps instead of clipping", () => {
		const long: PlanRecord = {
			...RECORD,
			checks: [
				{ claim: `${"a claim that runs past the screen edge ".repeat(4)}and the sentence ends here`, run: "bun test" },
			],
		};
		const lines = renderReview(planReview(renderRecord(long, BODY)).component, 80);
		const text = lines.join("\n");

		for (const label of ["PROMISE", "CHECKS", "NOT DOING", "CONSIDERED"]) expect(text).toContain(label);
		// The promise is what a person agrees to: its rows wrap, and none of them is cut.
		const start = lines.findIndex((line) => line.includes("CHECKS"));
		const end = lines.findIndex((line) => line.includes("NOT DOING"));
		const band = lines.slice(start, end);
		expect(band.join("\n")).toContain("and the sentence ends here");
		expect(band.some((line) => line.includes("…"))).toBe(false);
		// A check is a number a reviewer can cite.
		expect(band.some((line) => line.includes("✓ 1."))).toBe(true);
	});

	test("marks a check with no command as the person's to judge", () => {
		const lines = renderReview(planReview(renderRecord(RECORD, BODY)).component, 100);
		// The first check carries a command; the second is judged at the close, so it is `?`.
		expect(lines.some((line) => line.includes("✓ 1."))).toBe(true);
		expect(lines.some((line) => line.includes("? 2."))).toBe(true);
	});
});

describe("the promise on the browser page", () => {
	/** One built node, as the frame's own `el` would have made it. */
	interface Made {
		className: string;
		textContent: string | null;
		kind: string;
		id: string;
		children: Made[];
		querySelector(selector: string): Made | null;
		appendChild(child: Made): void;
		setAttribute(name: string, value: string): void;
	}

	/** The band, built by the shipped fragment over a fake `el`. */
	function built(): Made[] {
		const all: Made[] = [];
		const el = (tag: string, className: string): Made => {
			const made: Made = {
				className,
				textContent: null,
				kind: "",
				children: [],
				id: "",
				appendChild: (child) => made.children.push(child),
				setAttribute: (name, value) => {
					if (name === "data-kind") made.kind = value;
				},
				querySelector: (selector) => all.find((entry) => `#${entry.id}` === selector) ?? null,
			};
			void tag;
			all.push(made);
			return made;
		};
		const fragment = new Function("el", `${WEB_PLAN_JS}\nreturn promiseBand;`)(el) as (lines: unknown) => Made;
		fragment(bands(RECORD));
		return all;
	}

	test("gives each group an id, so the rail's four entries have a target", () => {
		const rows = built();
		const ids = rows.map((row) => row.id).filter(Boolean);

		expect(ids).toEqual(["p-outcome", "p-checks", "p-not-doing", "p-considered"]);
	});

	test("makes a row per band, a mark for a check, and the command under its claim", () => {
		const rows = built();

		expect(rows.filter((row) => row.kind !== "").map((row) => row.kind)).toEqual([
			"outcome",
			"check",
			"check",
			"exclusion",
			"alternative",
		]);
		// The command is its own line, prefixed so a reader knows to run it.
		expect(rows.some((row) => row.textContent === "$ bun test prune.test.ts")).toBe(true);
		expect(rows.find((row) => row.kind === "check")?.children[0]?.textContent).toBe("✓");
	});

	test("names the groups, and gives a rejected approach its reason row", () => {
		const rows = built();

		// The names match the rail's four anchors, so a jump lands somewhere the page has labelled.
		expect(rows.filter((row) => row.className === "bf-promise__label").map((row) => row.textContent)).toEqual([
			"Promise",
			"Checks",
			"Not doing",
			"Considered",
		]);
		expect(rows.filter((row) => row.className === "bf-promise__sub").map((row) => row.textContent)).toEqual([
			"over: a byte bound",
			"because: bytes cannot be measured",
		]);
	});
});

describe("the bands", () => {
	test("list the promise in the order a person judges it", () => {
		const lines = bands(RECORD);
		expect(lines.map((line) => line.kind)).toEqual([
			"outcome",
			"check",
			"run",
			"check",
			"exclusion",
			"alternative",
			"over",
			"because",
		]);
		expect(lines[0]?.text).toBe(RECORD.outcome);
		expect(lines[2]?.text).toBe("bun test prune.test.ts");
		expect(lines[1]?.index).toBe(0);
		expect(lines[3]?.index).toBe(1);
		// A rejected approach is three rows — what was chosen, what it was chosen over, and why —
		// so a surface can wrap one without clipping the other two.
		expect(lines[5]?.text).toBe("a count bound");
		expect(lines[6]?.text).toBe("a byte bound");
		expect(lines[7]?.text).toBe("bytes cannot be measured");
	});

	test("a check with no command is one line, not two", () => {
		const lines = bands({ ...RECORD, checks: [{ claim: "enabled:false removes nothing" }] });
		expect(lines.filter((line) => line.kind === "run")).toHaveLength(0);
	});
});

describe("an enterprise-shaped plan", () => {
	/** A design document: a promise of twelve checks, and a body a reader navigates. */
	const CHECKS = [
		"an order without a buyer cannot be saved",
		"a cancelled order cannot be shipped",
		"tax is computed on the taxable base, not the total",
		"a rounding difference lands in the adjustment account",
		"the credit limit is checked before the order is accepted",
		"an over-limit order is refused, not queued",
		"the invoice totals equal the order lines plus tax",
		"the price list in force at acceptance is the one used",
		"a re-price writes an audit row",
		"the export names the schema version",
		"an unknown schema version is refused",
		"a rollback leaves the ledger balanced",
	];
	const BODY = [
		"## Model",
		"",
		"| entity | invariant |",
		"| --- | --- |",
		"| Order | has a buyer, a currency and at least one line |",
		"| Invoice | totals equal its order's lines plus tax |",
		"",
		"## Rules",
		"",
		"| rule | inputs | output |",
		"| --- | --- | --- |",
		"| tax | taxable base, rate | amount, rounded half-up |",
		"",
		"## Steps",
		"- [ ] Model the order and the invoice",
		"- [ ] Implement the tax rule against the worked table",
		"",
		"## Context",
		"",
		"The ledger is the source of truth; the price list is versioned.",
	].join("\n");

	const record: PlanRecord = {
		plan: 1,
		outcome: "Orders are priced, limited and invoiced from one ledger, and an over-limit order is refused.",
		checks: CHECKS.map((claim) => ({ claim })),
		not_doing: ["not touching the payment gateway", "not re-modelling the customer"],
		alternatives: [
			{ chose: "the ledger as the source", over: "a mutable order total", because: "re-pricing must be auditable" },
		],
		revision: 1,
		deviations: [],
		comments: [],
	};

	test("keeps the promise to a screen while the design body is as long as it needs", () => {
		const lines = bands(record);
		// One line per check and per exclusion, plus the outcome and the alternative: the promise
		// is what a person decides on, so it must stay a screen however long the design is.
		expect(lines.length).toBeLessThanOrEqual(20);
		expect(lines.filter((line) => line.kind === "check")).toHaveLength(12);
		expect(BODY.split("\n").length).toBeGreaterThanOrEqual(20);
	});

	test("navigates the design's own sections, and seeds only the Steps list", () => {
		const content = renderRecord(record, BODY);
		const read = parseRecord(content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;

		// `## Model` and `## Rules` are a reader's index: no meaning is read out of them.
		expect(sectionDigests(content).map((section) => section.title)).toEqual(["Model", "Rules", "Steps", "Context"]);
		expect(extractPlanSteps(read.body).map((step) => step.content)).toEqual([
			"Model the order and the invoice",
			"Implement the tax rule against the worked table",
		]);
	});

	test("a refinement that re-plans the work leaves the promise's digest alone", () => {
		const replanned = BODY.replace(
			"- [ ] Implement the tax rule against the worked table",
			"- [ ] Implement the tax rule, then the rounding case",
		);
		const before = parseRecord(renderRecord(record, BODY));
		const after = parseRecord(renderRecord({ ...record, revision: 2 }, replanned));
		if (!before.ok || !after.ok) throw new Error("the record did not round-trip");
		expect(promisesHash(after.record)).toBe(promisesHash(before.record));
	});
});
