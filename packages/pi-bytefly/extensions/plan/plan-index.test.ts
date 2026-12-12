/**
 * The plan index: what a row is named, and what the cursor is on after a reload.
 *
 * `/plans` is the one door onto reading a plan, so two things about it are worth a
 * suite of their own: the name a row shows (the document's own H1, not a `#` inside a
 * code sample), and the row `Enter` opens after `r` re-read the directory.
 *
 * `plans.test.ts` keeps the store's own index walk; this holds the two defects found in
 * the list a user reads.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { PlanIndexComponent, type PlanIndexOptions } from "./plan-index.ts";
import { formatSize } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { plainRule } from "@gavin-hu/pi-bytefly/lib/surface/tui/rules.ts";
import { createPlanStore, type PlanSummary } from "./plans.ts";
import { tempDir, useEnv } from "../../../../test/helpers/env.ts";
import { coloringTheme, fakeTheme } from "../../../../test/helpers/fakes.ts";
import { fixedPlanDate, planDeferred, planRepoPi } from "../../../../test/helpers/fixtures/plan.ts";
import { settle } from "../../../../test/helpers/process.ts";

const FIXED = fixedPlanDate();
/** One agent directory for this file: plans live outside the project, so a test must not write the real one. */
const AGENT = tempDir("pi-plan-index-agent-");
let scoped: { restore: () => void } | undefined;
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** A summary a component can render, so the reload cases need no files. */
function summary(name: string): PlanSummary {
	return {
		path: `/plans/2026-10-0${name.at(-1) ?? "1"}-0900-${name}.md`,
		relativePath: `~/.pi/agent/plans/key/2026-10-0${name.at(-1) ?? "1"}-0900-${name}.md`,
		title: name,
		modified: FIXED.getTime(),
		bytes: 40,
		state: "unsigned",
	};
}

/** A component over `rows`, with the reload it is asked for recorded. */
function screen(rows: readonly PlanSummary[], reloads: PlanSummary[][] = [], extra: Partial<PlanIndexOptions> = {}) {
	const picked: string[] = [];
	const frames: number[] = [];
	const component = new PlanIndexComponent({
		summaries: rows,
		dir: "~/.pi/agent/plans/key",
		theme: fakeTheme,
		onSelect: (chosen) => {
			picked.push(chosen.relativePath);
		},
		onClose: () => {},
		reload: async () => reloads.shift() ?? rows,
		requestRender: () => {
			frames.push(1);
		},
		viewportRows: () => 24,
		now: () => FIXED.getTime(),
		...extra,
	});
	return { component, picked, frames };
}

describe("the name a row shows", () => {
	test("is the document's own H1, not a heading inside a code sample", async () => {
		const root = tempDir("pi-plan-index-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		// A plan that opens with a shell sample: `# build` is a comment in it, not a title.
		writeFileSync(join(dir, "2026-10-08-1530-sample.md"), "```bash\n# build\n```\n\n# Real Title\n\nBody.\n");

		const rows = await store.index(root);

		expect(rows.map((row) => row.title)).toEqual(["Real Title"]);
	});

	test("falls back to the file-name slug when the plan has no heading", async () => {
		const root = tempDir("pi-plan-index-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "2026-10-08-1530-no-heading.md"), "Body only.\n");

		const rows = await store.index(root);

		expect(rows.map((row) => row.title)).toEqual(["no-heading"]);
	});
});

describe("an empty store", () => {
	test("names no oldest plan, because there is none", () => {
		const { component } = screen([]);

		const frame = component.render(80).join("\n");

		expect(frame).toContain("No plans yet");
		expect(frame).not.toContain("oldest");
		expect(frame).not.toContain("56y");
	});
});

describe("the row Enter opens", () => {
	test("stays on the focused plan when a newer one appears above it", async () => {
		const older = summary("older1");
		const mine = summary("mine2");
		const { component, picked } = screen([mine, older], [[summary("newer3"), mine, older]]);

		// The reader moved to the second row, then the directory gained a plan on top.
		component.handleInput("\u001b[B");
		component.handleInput("r");
		// A reload re-reads the directory off the render path: the rows land a tick later.
		await settle();
		component.handleInput("\r");

		expect(picked).toEqual([older.relativePath]);
	});

	test("falls back to the same row when the focused plan was deleted", async () => {
		const first = summary("first1");
		const gone = summary("gone2");
		const { component, picked } = screen([first, gone], [[first]]);

		component.handleInput("\u001b[B");
		component.handleInput("r");
		await settle();
		component.handleInput("\r");

		// The plan is gone, so the row it occupied is the closest truthful answer.
		expect(picked).toEqual([first.relativePath]);
	});
});

describe("the roles a key wears", () => {
	test("colours each key by its consequence: read is the primary, the three that discard are warnings", () => {
		const { component } = screen([summary("role1")], [], { theme: coloringTheme });

		const frame = component.render(120).join("\n");

		expect(frame).toContain("[accent]Enter read");
		expect(frame).toContain("[warning]d delete");
		expect(frame).toContain("[warning]s sweep");
		expect(frame).toContain("[warning]S all stores");
		// Navigation stays faint, and `faint` is the `dim` token.
		expect(frame).toContain("[dim]Esc close");
	});
});

describe("the row the screen draws", () => {
	test("gives the title the row, rather than a fixed 56 columns", () => {
		const title = "A long plan title that runs past the old fixed cap of fifty-six columns";
		const { component } = screen([{ ...summary("wide1"), title }]);

		expect(component.render(120).join("\n")).toContain(title);
	});

	test("fits the capture gate's widths, 46 and 50 among them", () => {
		const long = {
			...summary("long1"),
			title: "a title wide enough that the row must lose its tail at the narrow end of the range",
		};
		for (const width of [46, 50, 80, 120]) {
			for (const line of screen([long]).component.render(width)) {
				expect(visibleWidth(line), `${width} columns`).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("d", () => {
	test("asks before removing, and reaches the command only on y", async () => {
		const rows = [summary("gone1")];
		const removed: string[] = [];
		const { component } = screen(rows, [], {
			onDelete: async (row) => {
				removed.push(row.path);
				return { removed: 0 };
			},
		});

		component.handleInput("d");
		expect(component.render(80).join("\n")).toContain("Delete 2026-10-01-0900-gone1.md? y/N");
		component.handleInput("n");
		expect(removed).toEqual([]);

		component.handleInput("d");
		component.handleInput("y");
		await settle();
		expect(removed).toEqual([rows[0]?.path]);
	});

	test("shows a refusal in the notice row, in the warn role", async () => {
		const { component } = screen([summary("card1")], [], {
			theme: coloringTheme,
			onDelete: async () => ({ refused: "its review is open in a browser tab" }),
		});

		component.handleInput("d");
		component.handleInput("y");
		await settle();

		expect(component.render(80).join("\n")).toContain("[warning]its review is open in a browser tab");
	});
});

describe("s and S", () => {
	test("asks with the counts a sweep would take, and reports what it did", async () => {
		const asked: string[] = [];
		let runs = 0;
		const { component } = screen([summary("sweep1")], [], {
			onSweep: async (scope) => {
				asked.push(scope);
				return {
					question: "Sweep this store: remove 1 plan · 1 kept? y/N",
					run: async () => {
						runs += 1;
						return "plan: removed 1 plan from 1 store";
					},
				};
			},
		});

		component.handleInput("s");
		await settle();
		expect(component.render(80).join("\n")).toContain("Sweep this store: remove 1 plan");
		// `n` answers the question and runs nothing: the store is untouched.
		component.handleInput("n");
		expect(runs).toBe(0);

		component.handleInput("s");
		await settle();
		component.handleInput("y");
		await settle();
		expect(runs).toBe(1);
		expect(component.render(80).join("\n")).toContain("plan: removed 1 plan from 1 store");
		expect(asked).toEqual(["store", "store"]);
	});

	test("reports instead of asking when the scope has nothing to take", async () => {
		const { component } = screen([summary("empty1")], [], {
			onSweep: async () => ({ report: "plan: nothing to remove · 1 kept in 1 store" }),
		});

		component.handleInput("s");
		await settle();

		// A question whose only honest answer is `n` is noise, so the counts are the whole news.
		expect(component.render(80).join("\n")).toContain("nothing to remove");
	});

	test("S asks every store, and Esc cancels the question rather than the screen", async () => {
		const scopes: string[] = [];
		let closed = 0;
		const { component } = screen([summary("machine1")], [], {
			onClose: () => {
				closed += 1;
			},
			onSweep: async (scope) => {
				scopes.push(scope);
				return {
					question: "Sweep every store: remove 2 plans from 3 stores · 1 kept? y/N",
					run: async () => "plan: removed 2 plans from 3 stores",
				};
			},
		});

		component.handleInput("S");
		await settle();
		expect(scopes).toEqual(["machine"]);
		expect(component.render(80).join("\n")).toContain("Sweep every store");

		component.handleInput("\u001b");
		expect(closed).toBe(0);
	});
});

describe("the board of lanes", () => {
	/** The same store in another lane: a plan whose own record carries an approval. */
	const approved = (name: string): PlanSummary => ({ ...summary(name), state: "approved" });

	test("opens on the first lane with a row, names it in the title rule and counts the rest", () => {
		const { component } = screen([approved("approved1")]);

		const frame = component.render(80).join("\n");

		expect(frame).toContain("Plans · Approved");
		expect(frame).toContain("Unsigned 0 · Approved 1");
		expect(frame).toContain("approved1");
	});

	test("reports the lane's own footprint, so the figure moves with Tab", () => {
		// The defect this replaces (#1381): the rule named a lane and printed the store's total, so every
		// tab — an empty one included — read `1.1 MB`. The rule is the first line of the frame.
		const { component } = screen([
			{ ...summary("unsigned1"), bytes: 200 },
			{ ...approved("approved1"), bytes: 1000 },
		]);
		const rule = (): string => component.render(80)[0] ?? "";

		expect(rule()).toContain("Plans · Unsigned");
		expect(rule()).toContain(formatSize(200));

		component.handleInput("\t");
		expect(rule()).toContain("Plans · Approved");
		expect(rule()).toContain(formatSize(1000));
		// The lane it is not on contributes nothing: the store's 1200 bytes is neither figure.
		expect(rule()).not.toContain(formatSize(200));
		expect(formatSize(200 + 1000)).toBe("1.2 kB");
	});

	test("an empty lane reports nothing held rather than the store's size", () => {
		// `Closed` holds nothing here, and used to report the whole store beside its own name.
		const { component } = screen([approved("approved1")]);
		component.handleInput("\t");
		const rule = component.render(80)[0] ?? "";
		expect(rule).toContain("Plans · Closed");
		expect(rule).toContain("0 B");
	});

	test("Tab rings the lanes and draws only the one on screen", () => {
		const { component } = screen([summary("unsigned1"), approved("approved1")]);
		expect(component.render(80).join("\n")).toContain("Plans · Unsigned");

		component.handleInput("\t");
		const frame = component.render(80).join("\n");
		expect(frame).toContain("Plans · Approved");
		expect(frame).toContain("approved1");
		expect(frame).not.toContain("unsigned1");

		component.handleInput("\u001b[Z");
		expect(component.render(80).join("\n")).toContain("Plans · Unsigned");
	});

	test("a lane returns to the row it was left on", () => {
		const first = summary("first2");
		const second = summary("second1");
		const { component, picked } = screen([first, second, approved("approved1")]);

		component.handleInput("\u001b[B");
		component.handleInput("\t");
		component.handleInput("\u001b[Z");
		component.handleInput("\r");

		expect(picked).toEqual([second.relativePath]);
	});

	test("an empty lane explains itself, and an empty store draws the same four places", () => {
		const { component } = screen([summary("unsigned1")]);
		component.handleInput("\t");

		const frame = component.render(80).join("\n");
		expect(frame).toContain("Plans · Approved");
		expect(frame).toContain("Nothing is in flight");
		expect(frame).toContain("Unsigned 1 · Approved 0");

		// A place strip is the map of what `Tab` reaches: an empty store has the same four lanes, and
		// the rule names the lane on screen instead of falling back to a bare `Plans`.
		const none = screen([]).component.render(80).join("\n");
		expect(none).toContain("Plans · Unsigned");
		expect(none).toContain("Unsigned 0 · Approved 0 · Closed 0 · Unrecorded 0");
	});

	test("an unrecorded plan carries the line that fixes it", () => {
		const broken = {
			...summary("broken1"),
			state: "unrecorded" as const,
			record: { line: 1, message: "this file is neither a ledger nor a block" },
		};

		const frame = screen([broken]).component.render(100).join("\n");

		expect(frame).toContain("line 1: this file is neither");
	});

	test("a verb reaches the focused plan in the lane on screen, and never a tab", () => {
		const unsigned = summary("unsigned1");
		const inFlight = approved("approved1");
		const { component, picked } = screen([unsigned, inFlight]);

		component.handleInput("\t");
		component.handleInput("\r");

		expect(picked).toEqual([inFlight.relativePath]);
	});
});

/**
 * The whole frame, as one value.
 *
 * Every case above drives the component's parts; this one holds the frame a reader actually gets, so
 * a change that prices the body, moves a row or spends the strip fails here rather than in a capture
 * nobody diffs. Two widths, because 40 columns is where the strip loses cells and the title keeps the
 * lane's word.
 */
describe("the assembled frame", () => {
	test("names the lane on the rule, keeps the strip, and closes on the rule at 80 and at 40", () => {
		const rows = [summary("alpha"), { ...summary("beta"), state: "approved" as const }];
		for (const width of [80, 40]) {
			const lines = screen(rows).component.render(width);
			expect(lines[0]).toContain("Plans");
			expect(lines[0]).toContain("Unsigned");
			// The strip is the summary row: every place answers at 80, and 40 keeps the leading run and
			// marks the loss, which is the drop the design system promises rather than a clipped cell.
			const strip = lines.find((line) => line.includes("Unsigned") && line.includes("Approved")) ?? "";
			expect(strip).not.toBe("");
			if (width === 80) expect(strip).toContain("Unrecorded");
			else expect(strip).toContain("…");
			expect(stripTerminalSequences(lines.join("\n"))).toContain("alpha");
			expect(stripTerminalSequences(lines.at(-2) ?? "")).toContain("Esc close");
			expect(lines.at(-1)).toBe(plainRule(fakeTheme, width));
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});
});
