/**
 * The plan review screen: its width-safe Markdown body, scroll and section
 * navigation, overflow gauge, footer hints, the approve question, actions, inline
 * refine editor, and changed-section markers.
 *
 * The component is driven directly at fixed widths and row counts, so no test
 * needs a terminal. Assertions are about fields, bounds, ordering, and glyphs,
 * never literal column padding.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { coloringTheme, fakeMarkdownTheme, roleSgrTheme } from "../../../test/helpers/fakes.ts";
import { MANY_LINES, SECTIONED_PLAN } from "../../../test/helpers/fixtures/plan-bodies.ts";
import { planReview, renderReview, REVIEW_TUI } from "../../../test/helpers/plan-view.ts";
import { PlanViewComponent } from "./tui.ts";

/** A TUI handle stub, for the inline refine editor. */
const tui = REVIEW_TUI;

const DOWN = "\x1b[B";
const HOME = "\x1b[H";
const END = "\x1b[F";
const PAGE_DOWN = "\x1b[6~";
const ESCAPE = "\x1b";

/** Percent shown in the scroll row, or -1 when there is none. */
function percent(lines: string[]): number {
	const match = /(\d+)%/.exec(lines.join("\n"));
	return match ? Number(match[1]) : -1;
}

/** A line's leading-space count, so an indent assertion names no padding width. */
function indentOf(line: string): number {
	return line.length - line.trimStart().length;
}

describe("plan review render", () => {
	test("stays within the terminal width", () => {
		const { component } = planReview();
		for (const width of [80, 40, 20, 7, 6, 5, 4, 3, 2, 1]) {
			for (const line of renderReview(component, width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("keeps a wrapped task item under its own indent", () => {
		// The themed marker is narrower than the `- [ ] ` it replaces, and pi-tui
		// derives a continuation line's indent from the original marker. Without
		// padding, the overflow lands at the body indent as a stray fragment instead
		// of staying under the item.
		const step = "Record every resolved step with its owner, the file it touched, and the reason it was accepted";
		const { component } = planReview(`# Plan\n\n## Steps\n- [ ] ${step}`, {
			theme: roleSgrTheme,
			markdownTheme: fakeMarkdownTheme(roleSgrTheme),
		});
		const strip = (line: string): string => line.replace(/\u001b\[[0-9;]*m/g, "");
		const lines = renderReview(component, 40).map(strip);
		const start = lines.findIndex((line) => line.includes("◻"));
		const end = lines.findIndex((line) => line.includes("Esc keep plan"));
		const body = lines.slice(start, end).filter((line) => line !== "");
		const [first, ...rest] = body;

		expect(first).toContain("Record");
		expect(rest.length).toBeGreaterThan(1);
		const indents = rest.map(indentOf);
		expect(indents.every((indent) => indent === indents[0])).toBe(true);
		expect(indents[0]).toBeGreaterThan(0);
		// The padding must not eat text either.
		expect(body.join(" ").replace(/\s+/g, " ")).toContain(step);
	});

	test("shows the plan title and body without the file path", () => {
		const text = renderReview(planReview().component, 80).join("\n");
		expect(text).toContain("Plan Review");
		expect(text).toContain("demo");
		expect(text).toContain("Plan");
		expect(text).not.toContain("~/.pi/agent/plans/a1f9c02/2026-10-08-1530-demo.md");
	});

	test("renders the key hints", () => {
		const text = renderReview(planReview().component, 80).join("\n");
		expect(text).toContain("Read the parser");
		expect(text).toContain("a approve");
		expect(text).toContain("Esc keep plan");
	});

	test("x exits plan mode without approving", () => {
		const { component, actions } = planReview();
		component.handleInput("x");
		expect(actions).toEqual(["cancel"]);
	});

	test("strips terminal control characters", () => {
		const { component } = planReview("hello\u001b[31mred\u001b[0m world\u0007");
		const text = renderReview(component, 80).join("\n");
		expect(text).not.toContain("\u001b");
		expect(text).not.toContain("\u0007");
	});

	test("handles an empty plan", () => {
		expect(renderReview(planReview("").component, 80).join("\n")).toContain("This plan is empty.");
	});

	test("expands tabs and strips line-breaking control characters", () => {
		const lines = renderReview(planReview("a\tb\rcd\u009b").component, 20);
		for (const line of lines) {
			expect(line).not.toContain("\t");
			expect(line).not.toContain("\r");
			expect(line).not.toContain("\u009b");
			expect(visibleWidth(line)).toBeLessThanOrEqual(20);
		}
		expect(lines.join("\n").replace(/\s+/g, " ")).toContain("a b cd");
	});

	test("shortens the header title and keeps it on narrow terminals", () => {
		const { component } = planReview();
		const full = renderReview(component, 80)[0] ?? "";
		expect(full).toContain("Plan Review");
		expect(full).toContain("demo");
		expect(full).not.toContain("2026-10-08-1530");
		expect(renderReview(component, 20)[0]).toContain("Plan Review");
	});

	test("colors task checkboxes by state", () => {
		const { component } = planReview("- [x] Done task\n- [ ] Pending task", {
			theme: coloringTheme,
			markdownTheme: fakeMarkdownTheme(coloringTheme),
		});
		const text = renderReview(component, 80).join("\n");
		expect(text).toContain(`[success]${GLYPHS.boxOn}`);
		expect(text).toContain(`[dim]${GLYPHS.boxOff}`);
	});

	test("renders headings through the injected Markdown theme", () => {
		const { component } = planReview("# Title\n\n1. Step", {
			theme: coloringTheme,
			markdownTheme: fakeMarkdownTheme(coloringTheme),
		});
		expect(renderReview(component, 80).join("\n")).toContain("[mdHeading]");
	});
});

const manyLines = MANY_LINES;

describe("plan review scrolling", () => {
	test("clamps scrolling to the body and repaints", () => {
		const { component, renders } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);
		component.handleInput(DOWN);
		component.handleInput(DOWN);

		expect(renders()).toBe(2);
		expect(renderReview(component, 80).some((line) => line.includes("Line 3"))).toBe(true);
	});

	test("End jumps to the tail and Home returns to the top", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);

		component.handleInput(END);
		expect(renderReview(component, 80).join("\n")).toContain("Line 60");

		component.handleInput(HOME);
		expect(renderReview(component, 80).join("\n")).toContain("Line 1");
	});

	test("a page keeps one line of overlap", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);
		component.handleInput(PAGE_DOWN);
		// The viewport is 15 rows, so a page advances 14 lines.
		expect(renderReview(component, 80).join("\n")).toContain("Line 15");
	});

	test("d and u move half a page", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);

		component.handleInput("d");
		expect(renderReview(component, 80).join("\n")).toContain("Line 8");

		component.handleInput("u");
		expect(renderReview(component, 80).join("\n")).toContain("Line 1");
	});

	test("G and g jump to the ends", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);

		component.handleInput("G");
		expect(renderReview(component, 80).join("\n")).toContain("Line 60");

		component.handleInput("g");
		expect(renderReview(component, 80).join("\n")).toContain("Line 1");
	});

	test("the wheel scrolls the body but a click is left to the terminal", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);

		expect(component.handleMouse({ type: "wheel", wheelDelta: 3 } as unknown as TuiMouseEvent)).toEqual({
			handled: true,
		});
		expect(renderReview(component, 80).join("\n")).toContain("Line 4");
		expect(component.handleMouse({ type: "click", button: "left" } as unknown as TuiMouseEvent)).toBeUndefined();
	});

	test("shows a scroll gauge only when the plan overflows", () => {
		const scrolled = planReview(manyLines, { rows: 20 });
		renderReview(scrolled.component, 80);
		let text = renderReview(scrolled.component, 80).join("\n");
		expect(text).toMatch(/lines 1–\d+ of 60/);
		expect(text).toContain("0%");

		scrolled.component.handleInput(END);
		text = renderReview(scrolled.component, 80).join("\n");
		expect(text).toContain("100%");
		expect(text).toMatch(/lines \d+–60 of 60/);

		const fits = planReview();
		expect(renderReview(fits.component, 80).join("\n")).not.toContain("lines ");
	});

	test("drops the scroll range before the gauge on a narrow terminal", () => {
		const { component } = planReview(manyLines, { rows: 24 });
		const row = renderReview(component, 20).at(-3) ?? "";
		expect(row).toContain("0%");
		expect(row).toContain(GLYPHS.gaugeEmpty);
		expect(row).not.toContain("lines");
	});

	test("rebuilds wrapped lines after invalidate", () => {
		const { component } = planReview(manyLines, { rows: 20 });
		renderReview(component, 80);
		component.invalidate();
		expect(renderReview(component, 80).join("\n")).toContain("Line 1");
	});

	test("a resize keeps the reading position", () => {
		const content = Array.from({ length: 60 }, (_, index) => `Line ${index + 1} ${"x".repeat(40)}`).join("\n");
		const { component } = planReview(content, { rows: 16 });
		renderReview(component, 40);
		component.handleInput("d");
		const before = percent(renderReview(component, 40));
		expect(before).toBeGreaterThan(0);

		const after = percent(renderReview(component, 120));
		expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
	});
});

describe("plan review sections", () => {
	const sectioned = SECTIONED_PLAN;

	/** The scroll row, one above the hint row and the closing rule. */
	const scrollLine = (component: PlanViewComponent): string => renderReview(component, 80).at(-3) ?? "";

	test("shows the current section and jumps to the next and previous", () => {
		const { component } = planReview(sectioned, { rows: 20 });
		expect(scrollLine(component)).toContain(`${GLYPHS.plan} Section 0`);

		component.handleInput("n");
		expect(scrollLine(component)).toContain(`${GLYPHS.plan} Section 1`);

		component.handleInput("n");
		expect(scrollLine(component)).toContain(`${GLYPHS.plan} Section 2`);

		component.handleInput("p");
		expect(scrollLine(component)).toContain(`${GLYPHS.plan} Section 1`);
	});

	test("p at the first section stays at the top", () => {
		const { component } = planReview(sectioned, { rows: 20 });
		component.handleInput("p");
		expect(scrollLine(component)).toContain(`${GLYPHS.plan} Section 0`);
	});

	test("offers the section-jump hint only when the plan has sections", () => {
		const withSections = planReview(sectioned, { rows: 20 });
		expect(renderReview(withSections.component, 120).join("\n")).toContain("n/p section");

		const plain = planReview(manyLines, { rows: 20 });
		expect(renderReview(plain.component, 120).join("\n")).not.toContain("n/p section");
		expect(scrollLine(plain.component)).not.toContain(GLYPHS.plan);
	});

	test("ignores section jumps when the plan fits", () => {
		const { component } = planReview("## Only\n\nshort", { rows: 40 });
		component.handleInput("n");
		expect(renderReview(component, 80).join("\n")).toContain("Only");
	});
});

describe("plan review actions", () => {
	test("r refines, w opens the browser, Esc keeps planning", () => {
		for (const [key, action] of [
			["r", "refine"],
			["w", "browser"],
			[ESCAPE, "keep"],
		] as const) {
			const chosen = planReview();
			chosen.component.handleInput(key);
			expect(chosen.actions).toEqual([action]);
		}
	});

	test("a asks y/N before approving", () => {
		const { component, actions } = planReview();

		component.handleInput("a");
		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).toContain("Approve & run the plan? y/N");

		component.handleInput("y");
		expect(actions).toEqual(["approve"]);
	});

	test("Enter accepts the approval question too", () => {
		const { component, actions } = planReview();
		component.handleInput("a");
		component.handleInput("\r");

		expect(actions).toEqual(["approve"]);
	});

	test("n, q, and Esc dismiss the question and keep the review", () => {
		for (const key of ["n", "q", ESCAPE]) {
			const { component, actions } = planReview();
			component.handleInput("a");
			component.handleInput(key);

			expect(actions, key).toEqual([]);
			expect(renderReview(component, 80).join("\n"), key).toContain("a approve");

			// The review is still there, so the ordinary exit still works.
			component.handleInput(ESCAPE);
			expect(actions, key).toEqual(["keep"]);
		}
	});

	test("a pending question holds every other key", () => {
		const { component, actions } = planReview();
		component.handleInput("a");
		component.handleInput("x");
		component.handleInput("w");

		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).toContain("plan mode off, 2 steps to todo, goal set");
	});

	test("the question stays within the terminal width", () => {
		const { component } = planReview();
		component.handleInput("a");
		for (const width of [120, 80, 40, 20]) {
			for (const line of renderReview(component, width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("j and k scroll instead of acting", () => {
		const { component, actions } = planReview("Line 1\nLine 2");
		component.handleInput("j");
		component.handleInput("k");
		expect(actions).toEqual([]);
	});
});

describe("plan review inline refine", () => {
	test("r opens the inline editor and keeps the review open", () => {
		const { component, actions } = planReview(undefined, { tui });
		renderReview(component, 80);
		component.handleInput("r");

		expect(actions).toEqual([]);
		const text = renderReview(component, 80).join("\n");
		expect(text).toContain("Refine the plan:");
		expect(text).toContain("Enter submit");
		expect(text).toContain("Esc back to plan");
	});

	test("keeps the scroll gauge visible while editing", () => {
		const { component } = planReview(manyLines, { rows: 20, tui });
		renderReview(component, 80);
		component.handleInput("r");

		const text = renderReview(component, 80).join("\n");
		expect(text).toContain("Refine the plan:");
		expect(text).toMatch(/lines \d+–\d+ of \d+/);
	});

	test("typing and Enter submits the refinement text", () => {
		const { component, actions, refinements } = planReview(undefined, { tui });
		renderReview(component, 80);
		component.handleInput("r");
		component.handleInput("use a hand-written lexer");
		component.handleInput("\r");

		expect(actions).toEqual(["refine"]);
		expect(refinements).toEqual(["use a hand-written lexer"]);
	});

	test("an empty submission stays in the editor", () => {
		const { component, actions } = planReview(undefined, { tui });
		renderReview(component, 80);
		component.handleInput("r");
		component.handleInput("\r");

		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).toContain("Refine the plan:");
	});

	test("Esc leaves the editor and returns to the review", () => {
		const { component, actions } = planReview(undefined, { tui });
		renderReview(component, 80);
		component.handleInput("r");
		component.handleInput(ESCAPE);

		expect(actions).toEqual([]);
		component.handleInput("a");
		component.handleInput("y");
		expect(actions).toEqual(["approve"]);
	});

	test("without a TUI, r still closes with refine", () => {
		const { component, actions } = planReview();
		component.handleInput("r");
		expect(actions).toEqual(["refine"]);
	});
});

describe("plan review notes", () => {
	/** Type one note into the composer and add it. */
	function write(component: ReturnType<typeof planReview>["component"], text: string): void {
		component.handleInput("c");
		for (const key of text) component.handleInput(key);
		component.handleInput("\r");
	}

	test("c opens the composer at the section the viewport is in, and Enter finishes the note", () => {
		const { component, actions, notes } = planReview();
		renderReview(component, 80);

		component.handleInput("c");
		expect(renderReview(component, 80).join("\n")).toContain("Enter add");

		for (const key of "tighten the goal") component.handleInput(key);
		component.handleInput("\r");

		expect(notes()).toEqual([{ place: "steps", kind: "note", body: "tighten the goal" }]);
		// Adding a note is not a decision: the review stays open.
		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).not.toContain("Enter add");
	});

	test("Esc puts the pen down and keeps the words, and c reopens them", () => {
		const { component, actions, notes } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		for (const key of "half written") component.handleInput(key);
		component.handleInput(ESCAPE);

		expect(actions).toEqual([]);
		expect(notes()).toEqual([{ place: "steps", kind: "note", body: "half written" }]);

		component.handleInput("c");
		expect(renderReview(component, 80).join("\n")).toContain("half written");
	});

	test("an empty Enter takes the draft back, because a note with no words is nothing", () => {
		const { component, notes } = planReview();
		renderReview(component, 80);
		write(component, "and this");
		expect(notes()).toHaveLength(1);

		component.handleInput("c");
		for (let back = 0; back < "and this".length; back += 1) component.handleInput("\u007f");
		component.handleInput("\r");

		expect(notes()).toEqual([]);
	});

	test("s sends the drafts, and sends nothing when there is nothing queued", () => {
		const queued = planReview();
		renderReview(queued.component, 80);
		write(queued.component, "make it concrete");
		queued.component.handleInput("s");

		expect(queued.actions).toEqual(["send"]);

		const empty = planReview();
		renderReview(empty.component, 80);
		empty.component.handleInput("s");

		// A send with nothing to send would ask the model for nothing: the key answers nothing.
		expect(empty.actions).toEqual([]);
	});

	test("Ctrl+C in the composer ends the turn, as it does on every other layer", () => {
		const { component, actions } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		component.handleInput("\u0003");

		expect(actions).toEqual(["interrupt"]);
	});

	test("the store's read draws no composer: no key that signs, and none that writes", () => {
		const { component, actions, notes } = planReview(undefined, { mode: "view" });
		renderReview(component, 80);
		component.handleInput("c");

		expect(actions).toEqual([]);
		expect(notes()).toEqual([]);
	});

	test("the composer stays within the terminal width", () => {
		const { component } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		for (const key of "a note long enough to wrap at a narrow width") component.handleInput(key);

		for (const width of [120, 80, 40, 20, 9]) {
			for (const line of renderReview(component, width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});
});
