/**
 * The review screen's scroll keys: the shared six (`navIntent`'s arrows, `j`/`k`,
 * PageUp/PageDown, Home/End, `g`/`G`) move the body, and the screen's own page
 * letters (`b`, space), half-page (`ctrl+u/u`, `ctrl+d/d`) and section jumps
 * (`n`/`p`) keep their bindings.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { MarkdownTheme, TuiMouseEvent } from "@earendil-works/pi-tui";
import { reviewModel } from "../review/model.ts";
import type { StoredPlan } from "../plans.ts";
import { PlanViewComponent } from "./tui.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const identity = (text: string): string => text;

const markdownTheme: MarkdownTheme = {
	heading: identity,
	link: identity,
	linkUrl: identity,
	code: identity,
	codeBlock: identity,
	codeBlockBorder: identity,
	quote: identity,
	quoteBorder: identity,
	hr: identity,
	listBullet: identity,
	bold: identity,
	italic: identity,
	strikethrough: identity,
	underline: identity,
};

const STEPS = Array.from({ length: 30 }, (_, index) => `${index + 1}. Step ${index + 1}`).join("\n");
const CONTENT = [
	"# Test plan",
	"",
	"## Goal",
	"",
	"Align the review screen's scroll keys with the shared navigator.",
	"",
	"## Steps",
	"",
	STEPS,
].join("\n");

const PLAN: StoredPlan = {
	path: "/tmp/test-plan.md",
	relativePath: "test-plan.md",
	content: CONTENT,
	bytes: CONTENT.length,
};

function wheel(delta: number | undefined, type = "wheel"): TuiMouseEvent {
	return { type, wheelDelta: delta } as unknown as TuiMouseEvent;
}

function mount(): PlanViewComponent {
	return new PlanViewComponent({
		plan: PLAN,
		model: reviewModel({ content: CONTENT }),
		theme,
		markdownTheme,
		onClose: () => {},
		requestRender: () => {},
		viewportRows: 12,
	});
}

interface ScrollRange {
	start: number;
	end: number;
	total: number;
}

/** The rendered scroll row's one-based range, which is where the offset is visible. */
function range(screen: PlanViewComponent): ScrollRange {
	const rendered = screen.render(70).join("\n");
	const match = /lines (\d+)–(\d+) of (\d+)/.exec(rendered);
	if (!match) throw new Error("the screen drew no scroll row");
	return { start: Number(match[1]), end: Number(match[2]), total: Number(match[3]) };
}

/** The rows the viewport shows at this height. */
function visible(screen: PlanViewComponent): number {
	const first = range(screen);
	return first.end - first.start + 1;
}

describe("PlanViewComponent scroll keys", () => {
	test("draws a scroll row and moves one line with j/k and the arrows", () => {
		const screen = mount();
		expect(range(screen).start).toBe(1);
		expect(range(screen).total).toBeGreaterThan(visible(screen));

		screen.handleInput("j");
		expect(range(screen).start).toBe(2);
		screen.handleInput("k");
		expect(range(screen).start).toBe(1);
		screen.handleInput("\u001b[B");
		expect(range(screen).start).toBe(2);
		screen.handleInput("\u001b[A");
		expect(range(screen).start).toBe(1);
	});

	test("pages with PageUp/PageDown and the plan's own b and space keys", () => {
		const screen = mount();
		const page = Math.max(1, visible(screen) - 1);

		screen.handleInput("\u001b[6~");
		expect(range(screen).start).toBe(1 + page);
		screen.handleInput("\u001b[5~");
		expect(range(screen).start).toBe(1);

		screen.handleInput(" ");
		expect(range(screen).start).toBe(1 + page);
		screen.handleInput("b");
		expect(range(screen).start).toBe(1);
	});

	test("moves half a page with ctrl+u/u and ctrl+d/d", () => {
		const screen = mount();
		const half = Math.max(1, Math.floor(visible(screen) / 2));

		screen.handleInput("d");
		expect(range(screen).start).toBe(1 + half);
		screen.handleInput("u");
		expect(range(screen).start).toBe(1);

		screen.handleInput("\u0004");
		expect(range(screen).start).toBe(1 + half);
		screen.handleInput("\u0015");
		expect(range(screen).start).toBe(1);
	});

	test("jumps to the ends with g/G and Home/End", () => {
		const screen = mount();
		const total = range(screen).total;

		screen.handleInput("G");
		expect(range(screen).end).toBe(total);
		screen.handleInput("g");
		expect(range(screen).start).toBe(1);

		screen.handleInput("\u001b[F");
		expect(range(screen).end).toBe(total);
		screen.handleInput("\u001b[H");
		expect(range(screen).start).toBe(1);
	});

	test("jumps between sections with n and p", () => {
		const screen = mount();
		expect(range(screen).start).toBe(1);
		screen.handleInput("n");
		const goal = range(screen).start;
		expect(goal).toBeGreaterThan(1);
		screen.handleInput("n");
		expect(range(screen).start).toBeGreaterThan(goal);
		screen.handleInput("p");
		expect(range(screen).start).toBe(goal);
		screen.handleInput("p");
		expect(range(screen).start).toBe(1);
	});

	test("scrolls on a wheel event and ignores every other mouse event", () => {
		const screen = mount();
		expect(range(screen).start).toBe(1);
		expect(screen.handleMouse(wheel(2))).toEqual({ handled: true });
		expect(range(screen).start).toBe(3);
		expect(screen.handleMouse(wheel(-2))).toEqual({ handled: true });
		expect(range(screen).start).toBe(1);
		expect(screen.handleMouse(wheel(undefined))).toBeUndefined();
		expect(screen.handleMouse(wheel(1, "move"))).toBeUndefined();
	});
});
