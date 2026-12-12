/**
 * The height a collapsed tool block is allowed, and what it must still say at every width.
 *
 * Every package fixture draws through bytefly's frame, and a block that grows a row per release
 * is a transcript nobody can scroll. `COLLAPSED_ROWS` is the ceiling each block has today —
 * it lives in `test/helpers/tool-block.ts` because the render contract in `tool-render.test.ts`
 * reads one entry to justify a collapsed draw that is its call line alone — and this suite is
 * what makes the ceiling real: the ledger, the folded refusal that must keep its instruction,
 * one case per trimmed block at three widths, and the budget itself.
 *
 * Registration only — no session hook runs, so no session state, store, or network is touched.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPH_SEQUENCES, GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { FIXTURES, type ToolFixture } from "../scripts/tools/fixtures/index.ts";
import { fixtureState } from "../scripts/tools/fixtures/state.ts";
import { ALL_EXTENSIONS_ENV, useEnv } from "./helpers/env.ts";
import { fakeTheme } from "./helpers/fakes.ts";
import {
	BUDGET_WIDTH,
	baseRendererFor,
	blockHarness,
	COLLAPSED_ROWS,
	OWNED_BUILTINS,
	toolBlockContext,
} from "./helpers/tool-block.ts";

/** Every tool here is rendered, so the fake session loads the whole pack. */
const env = useEnv(ALL_EXTENSIONS_ENV);

/**
 * The process theme a block draws with: an expanded subagent block renders Pi's Markdown,
 * which reads the theme a session initializes and no renderer can be handed. The assertions
 * read text and row counts, so the system palette is enough.
 */
initTheme();

afterAll(() => env.restore());

/**
 * What each trimmed block must still say at every width (#742).
 *
 * The height is half the rule; the other half is that a block which trims at 80 and wraps
 * its marks away at 40 has not trimmed, it has lost the fact. Each entry names a token the
 * block exists to carry, and the cases below draw it at all three widths.
 */
const SHAPES: Record<string, string> = {
	"board-gated": "not approved",
	goal: "goal → set",
	// A job's row keeps its outcome at every width: past the label's floor the cell spends the word
	// it is owed by (`unreported`) rather than half of `bun run check:all` — `lib/surface/tui/rows.ts`.
	job: "exit 1",
	memory: "Added to project memory",
	plan: "plan enter",
	"plan-exit": "steps",
	// The chosen label survives every clip; the header and the question count give way first.
	question: "Exponential + jitter",
	// The row the block leads with, not the sum row it closes on: the verdict is what a reader scans.
	subagent: "✓ 1.",
	// The eight-task block keeps its verdict and its failure count at every width: the fraction is
	// the run, the count is what went wrong, and neither may fold away.
	"subagent-many": "1 failed",
	todo: "Adding the retry wrapper",
	// The worktree's name survives every clip; the branch is what a narrow terminal shortens.
	worktree: "tool-gallery",
	"worktree-list": "current, clean",
};

/**
 * The fixtures the budget covers: a package fixture, or the one built-in whose body
 * this package draws — collapsed, and with a result to draw.
 */
function collapsedFixtures(): ToolFixture[] {
	return FIXTURES.filter(
		(fixture) =>
			(fixture.group === "package" || OWNED_BUILTINS.has(fixture.name)) &&
			fixture.result !== undefined &&
			fixture.options?.expanded !== true,
	);
}

/**
 * One fixture's block: the call line and the result the transcript draws at that
 * expand state, through the frame that draws it there.
 */
function collapsedBlock(
	frame: any,
	tools: Map<string, any>,
	fixture: ToolFixture,
	width: number,
	expanded = false,
): string[] {
	const name = fixture.tool ?? fixture.name;
	const wrapped = frame(name, () => baseRendererFor(name, tools));
	const isPartial = fixture.options?.isPartial ?? false;
	const args = fixture.args ?? {};
	const call = wrapped.renderCall?.(args, fakeTheme, toolBlockContext({ args, isPartial }));
	const result = wrapped.renderResult?.(
		fixture.result,
		{ expanded, isPartial },
		fakeTheme,
		toolBlockContext({
			args,
			expanded,
			isPartial,
			isError: fixture.result?.isError === true,
			durationMs: fixture.options?.durationMs,
			state: fixtureState(fixture),
		}),
	);
	return [...(call?.render(width) ?? []), ...(result?.render(width) ?? [])];
}

describe("collapsed block height", () => {
	test("every package fixture is named in the row budget", () => {
		const drawn = collapsedFixtures().map((fixture) => fixture.name);
		const named = new Set(Object.keys(COLLAPSED_ROWS));
		expect(
			drawn.filter((name) => !named.has(name)),
			"record the block's height in COLLAPSED_ROWS so a later row has a number to beat",
		).toEqual([]);
		expect(
			[...named].filter((name) => !drawn.includes(name)),
			"a stale entry names no collapsed fixture; drop it",
		).toEqual([]);
	});

	test("a folded refusal keeps the instruction the model was handed", () => {
		// The rule is a drawing rule: the block states the verdict, and the result keeps the
		// sentence written for the model. A fold that trimmed both would be a behaviour change.
		const fixture = collapsedFixtures().find((item) => item.name === "board-gated");
		expect(fixture, "the gallery carries a gated-move refusal").toBeDefined();
		const model = (fixture?.result?.content ?? []).map((block: { text?: string }) => block.text ?? "").join(" ");
		expect(model, "the fixture names the route").toContain("/board sign 6");

		const { frame, tools } = blockHarness();
		// The frame draws a rail in the indent column; it is punctuation, not the sentence.
		const flatten = (lines: string[]) => lines.join(" ").replace(/╎/g, " ").replace(/\s+/g, " ");
		const drawn = flatten(collapsedBlock(frame, tools, fixture as ToolFixture, BUDGET_WIDTH));
		expect(drawn, "the collapsed block is the verdict").toContain("not approved");
		expect(drawn, "a collapsed block does not print the route").not.toContain("/board sign 6");

		const expanded = flatten(collapsedBlock(frame, tools, fixture as ToolFixture, BUDGET_WIDTH, true));
		expect(expanded, "expanding draws the instruction").toContain("/board sign 6");
	});

	/** One case per trimmed block, at the three widths the transcript is drawn at. */
	for (const [name, token] of Object.entries(SHAPES)) {
		test(`${name} still says what it is for, at every width`, () => {
			const fixture = collapsedFixtures().find((item) => item.name === name);
			expect(fixture, `${name} is a collapsed package fixture`).toBeDefined();
			const { frame, tools } = blockHarness();
			for (const width of [80, 48, 40]) {
				const lines = collapsedBlock(frame, tools, fixture as ToolFixture, width);
				const shown = lines.join(" ").replace(/╎/g, " ").replace(/\s+/g, " ");
				expect(shown, `${name} at ${width} columns`).toContain(token);
				// The ceiling is measured at the budget's width: a narrow terminal wraps the same
				// facts onto more rows, which is the host's wrap and not a block that grew.
				if (width === BUDGET_WIDTH) {
					expect(lines.length, `${name} at ${width} columns`).toBeLessThanOrEqual(COLLAPSED_ROWS[name] ?? 0);
				}
				for (const line of lines) expect(visibleWidth(line), `${name} at ${width}`).toBeLessThanOrEqual(width);
			}
		});
	}

	test("a narrow block keeps every verdict on its row's first line", () => {
		// A row that does not fit wraps rather than clips — the host's `Text` takes the tail — so a
		// verdict at the end of a task row is the first thing 40 columns loses. It leads the row
		// instead, and the task note gives way.
		const { frame, tools } = blockHarness();
		const fixture = FIXTURES.find((item) => item.name === "subagent-many");
		expect(fixture, "the eight-task fixture is the widest block the ledger holds").toBeDefined();
		const rail = new RegExp(`^\\s*${GLYPHS.divider} ?`);
		const lines = collapsedBlock(frame, tools, fixture as ToolFixture, 40).map((line) => line.replace(rail, ""));
		const marks = new Set<string>([
			GLYPHS.check,
			GLYPHS.jobsFailure,
			GLYPHS.stopped,
			...GLYPH_SEQUENCES.spinner.frames,
		]);
		const rows = lines.filter((line) => /\d+\. /.test(line));
		expect(rows).toHaveLength(4);
		for (const row of rows) {
			expect(marks.has(row.slice(0, 1)), `${JSON.stringify(row)} does not open on its verdict`).toBe(true);
		}
	});

	test("a narrow row spends its last fact before its label", () => {
		// The rule `lib/surface/tui/rows.ts` states: a row's label keeps a floor, and a trailing cell
		// of parts yields its last one first. Before it, 40 columns drew `bun run che…` and kept
		// `exit 1 · unreported`, which is the command given away to keep a footnote.
		const { frame, tools } = blockHarness();
		const fixture = collapsedFixtures().find((item) => item.name === "job");
		expect(fixture, "the job fixture draws two rows").toBeDefined();
		const flatten = (width: number) =>
			collapsedBlock(frame, tools, fixture as ToolFixture, width)
				.join(" ")
				.replace(/╎/g, " ");
		const narrow = flatten(40);
		expect(narrow, "the command is whole at 40").toContain("bun run check:all");
		expect(narrow, "the outcome survives").toContain("exit 1");
		expect(narrow, "the word it is owed by is what gives way").not.toContain("unreported");
		expect(flatten(48), "nothing is spent while both cells fit").toContain("exit 1 · unreported");
	});

	test("a collapsed block offers its expand key on the last row, at every width", () => {
		// The multi view withholds a task's body, so the key is the only route to it: a row that
		// clips from its tail must not spend the key, and the floor width is where a clip lands.
		const { frame, tools } = blockHarness();
		const missing: string[] = [];
		for (const name of ["subagent", "subagent-many"]) {
			const fixture = FIXTURES.find((item) => item.name === name);
			expect(fixture, `${name} is a collapsed package fixture`).toBeDefined();
			for (const width of [80, 48, 40]) {
				const lines = collapsedBlock(frame, tools, fixture as ToolFixture, width);
				const last = lines.at(-1) ?? "";
				if (!last.includes("to expand")) missing.push(`${name} at ${width}: ${JSON.stringify(last)}`);
				expect(visibleWidth(last), `${name} at ${width}`).toBeLessThanOrEqual(width);
			}
		}
		expect(missing, "a withheld body owes the key on the block's last row").toEqual([]);
	});

	test("the head is fitted by the frame, not by a constant", () => {
		// A chain's shape row was clipped to a hard-coded sixty columns, so a wide block drew a row
		// that stopped short of its own width and could never use the columns it was given.
		const { frame, tools } = blockHarness();
		const agents = ["reconnaissance-agent", "planning-specialist", "review-coding-agent"];
		const wrapped = frame("subagent", () => tools.get("subagent"));
		const args = { chain: agents.map((agent) => ({ agent, task: "go" })) };
		const head = wrapped.renderCall?.(args, fakeTheme, toolBlockContext({ args }));
		const lines: string[] = head?.render(BUDGET_WIDTH) ?? [];
		expect(lines).toHaveLength(2);
		expect(visibleWidth(lines[1] ?? ""), "the shape row uses the block's width").toBeGreaterThan(60);
		expect(visibleWidth(lines[1] ?? "")).toBeLessThanOrEqual(BUDGET_WIDTH);
	});

	test("a collapsed block stays inside its row budget", () => {
		const { frame, tools } = blockHarness();
		const over: string[] = [];
		for (const fixture of collapsedFixtures()) {
			const ceiling = COLLAPSED_ROWS[fixture.name] ?? 0;
			const rows = collapsedBlock(frame, tools, fixture, BUDGET_WIDTH).length;
			if (rows > ceiling) over.push(`${fixture.name} drew ${rows} rows at ${BUDGET_WIDTH}, ceiling ${ceiling}`);
		}
		expect(over, "trim the block, or raise its entry in COLLAPSED_ROWS and write the reason beside it").toEqual([]);
	});
});

describe("a collapsed block at 40 columns", () => {
	/** One gallery fixture's block: its lines, and the text flattened for a match. */
	function block(name: string, width: number) {
		const fixture = FIXTURES.find((item) => item.name === name);
		expect(fixture, `${name} is a gallery fixture`).toBeDefined();
		const { frame, tools } = blockHarness();
		const lines = collapsedBlock(frame, tools, fixture as ToolFixture, width);
		return { lines, shown: lines.join(" ").replace(/╎/g, " ").replace(/\s+/g, " ") };
	}

	// The root of all three: a line was built where the width was unknown and fitted where it was
	// known, so the fit — not the line's own priority — decided what a narrow block lost. `Text`
	// wrapped it into a second row (no rail, reads as part of the body); the subagent block priced
	// at 78 and cut its tail. These pin the fact that survives at the floor width, not the string.
	test("the board's card line drops the actor instead of drawing a second row", () => {
		const wide = block("card", 80);
		const narrow = block("card", 40);
		expect(wide.shown, "the fixture names the actor at 80").toContain("gavin");
		expect(narrow.lines, "one body row, not a wrap").toHaveLength(wide.lines.length);
		expect(narrow.shown, "the card is the answer and stays").toContain("#1");
		expect(narrow.shown, "the actor is the clause that goes").not.toContain("gavin");
		for (const line of narrow.lines) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});

	test("the bus's status line drops its last cell whole", () => {
		const narrow = block("session", 40);
		expect(narrow.lines).toHaveLength(2);
		expect(narrow.shown, "the counts survive").toContain("1 gone");
		expect(narrow.shown, "the last cell goes whole, never half").not.toContain("not on the bus");
		for (const line of narrow.lines) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});

	test("the subagent's row keeps its duration and its footer drops the model whole", () => {
		const wide = block("subagent", 80);
		const narrow = block("subagent", 40);
		expect(wide.shown, "the engine is named where there is room").toContain("Total:");
		expect(narrow.shown, "the duration is the tail 78 columns used to lose").toMatch(/\d+\.\d+s/);
		expect(narrow.shown, "the model goes as a whole fact").not.toContain("Total:");
		for (const line of narrow.lines) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});
});
