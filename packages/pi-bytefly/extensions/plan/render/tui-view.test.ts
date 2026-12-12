/**
 * The plan screen at a reader's width, and — once `/plans` mounts it — what a read may not do.
 *
 * The screen is the review's, so the review's suite proves the body, the marks and the actions. What
 * it cannot prove is the one thing `/plans` leans on: that the same drawing holds for a *stored* plan
 * at the widths a person reads it at — the claim rows of `## Verification`, the file rows of
 * `## Files`, the gauge, and the section jump, all inside 80 and 100 columns. That is this
 * suite's first case, and it is written before the mode exists because a renderer that cannot hold
 * here is a reason to keep the browser, not a reason to fix the keys.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { hintRow, planReview, renderReview, scrollRow } from "../../../../../test/helpers/plan-view.ts";

/**
 * The widest things the store holds, in one plan: a claim row with a command beside it, a `by-mark`
 * file row, a wrapped prose line, and a falsifier — every section a reader scrolls, and two of them
 * drawn as rows rather than as markdown.
 */
const WIDE_PLAN = `# Read a plan on the terminal

## Goal

The store's list reads a plan on the terminal screen, and the browser page stays one key away.

## Context

A sentence wide enough to wrap at eighty columns, and long enough to keep the body scrolling past the
terminal it is drawn in — the review draws it the same way it draws every other section, because the
sections are the file's and not a surface's. A second sentence does the same, at a length no terminal
draws on one line, so the wrap is the drawing's and not the file's.

A third paragraph, so the body is longer than the twenty rows the floor terminal shows.


## Changes

### 1. The screen

— files: \`extensions/plan/render/tui.ts\`
— list: the rule, the footer and three keys.

## Risks

- The mode drifts — falsifier: a key acts with no hint → \`bun test extensions/plan/render/\`

## Verification

- the row holds at both widths — run: \`bun test extensions/plan/render/tui-view.test.ts\`
- the gauge is drawn — run: \`bun run check\`

## Steps

1. Draw it.
2. Read it.

## Files

- ~ extensions/plan/render/tui.ts
- + extensions/plan/render/hints.ts
`;

describe("the plan screen at a reader's width", () => {
	// Both widths, because the review screen's two column arithmetic paths cross at some width and
	// `/plans` opens at whatever the reader's terminal is: a drawing that only holds at 120 is a
	// drawing a laptop cannot use.
	for (const width of [80, 100]) {
		test(`draws every line inside ${width} columns, with the gauge and the jump`, () => {
			const { component } = planReview(WIDE_PLAN, { rows: 20 });
			for (const line of renderReview(component, width)) {
				expect(visibleWidth(line), `${width} columns`).toBeLessThanOrEqual(width);
			}

			expect(hintRow(component, width), `${width} columns`).toContain("n/p section");
			expect(scrollRow(component)).toMatch(/\d+%/);
		});
	}

	test("jumps to the last section with n", () => {
		const { component } = planReview(WIDE_PLAN, { rows: 10 });
		renderReview(component, 80);
		for (let press = 0; press < 12; press += 1) component.handleInput("n");

		expect(scrollRow(component)).toContain("Files");
	});

	test("the footer names the note key, and the send only once something is queued", () => {
		const { component } = planReview(undefined, { rows: 20 });
		renderReview(component, 200);

		expect(hintRow(component, 200)).toContain("c note");
		// Sending is a fourth ending, so it takes its place among them — and only when there is a note
		// for it to carry: a key drawn over nothing to send is a key that answers nothing.
		expect(hintRow(component, 200)).not.toContain("s send");

		component.handleInput("c");
		for (const key of "make it concrete") component.handleInput(key);
		component.handleInput("\r");

		expect(hintRow(component, 200)).toContain("s send 1");
	});
});

describe("the store's read", () => {
	test("draws no key that signs, and the two ways out", () => {
		const { component } = planReview(undefined, { rows: 20, mode: "view" });
		const hints = hintRow(component, 200);

		expect(hints).toContain("Esc back");
		expect(hints).toContain("w browser");
		// Absent, not disabled: a key that is drawn and signs nothing is worse than a missing one.
		expect(hints).not.toContain("approve");
		expect(hints).not.toContain("refine");
		expect(hints).not.toContain("c note");
		expect(hints).not.toContain("exit plan");
	});

	test("names itself a read, not a review", () => {
		const { component } = planReview(undefined, { rows: 20, mode: "view" });
		const rule = renderReview(component, 80)[0] ?? "";

		expect(rule).toContain("Plan · ");
		expect(rule).not.toContain("Review");
	});

	test("a, r and x act on nothing", () => {
		const { component, actions } = planReview(undefined, { rows: 20, mode: "view" });
		renderReview(component, 80);

		for (const key of ["a", "r", "x"]) component.handleInput(key);

		expect(actions).toEqual([]);
	});

	test("Esc and Ctrl+C close as keep, w closes as browser", () => {
		for (const [key, action] of [
			["\x1b", "keep"],
			["\x03", "keep"],
			["w", "browser"],
		] as const) {
			const { component, actions } = planReview(undefined, { rows: 20, mode: "view" });
			renderReview(component, 80);

			component.handleInput(key);

			expect(actions, key).toEqual([action]);
		}
	});
});
