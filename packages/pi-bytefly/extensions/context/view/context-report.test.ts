/**
 * The `/context` screen's interaction: the mouse wheel scrolls the report's
 * window, a pending question keeps the keyboard, and the next key clears a
 * footer notice.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import type { ContextBucket, ContextReport } from "../types.ts";
import { ContextComponent } from "./context-report.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function bucket(index: number): ContextBucket {
	return { id: `bucket${index}`, label: `Bucket ${index}`, tokens: 1000 * (index + 1), share: 10, depth: 0 };
}

function report(): ContextReport {
	return {
		window: 200_000,
		tokens: 120_000,
		percent: 60,
		free: 80_000,
		headroom: 50_000,
		reserve: 30_000,
		keepRecentTokens: 20_000,
		enabled: true,
		autoCompactAt: 170_000,
		buckets: Array.from({ length: 20 }, (_, index) => bucket(index)),
		estimate: 118_000,
		drift: 0,
		beforeFirstReply: false,
		compaction: { count: 0, last: null },
		largest: [],
	};
}

function wheel(delta: number | undefined, type = "wheel"): TuiMouseEvent {
	return { type, wheelDelta: delta } as unknown as TuiMouseEvent;
}

function fixture(): {
	component: ContextComponent;
	state: { renders: number; closes: number };
	text: (width?: number) => string;
} {
	const state = { renders: 0, closes: 0 };
	const component = new ContextComponent({
		theme: plainTheme,
		report: report(),
		read: () => report(),
		isIdle: () => true,
		compact: () => {},
		close: () => {
			state.closes += 1;
		},
		requestRender: () => {
			state.renders += 1;
		},
		viewportRowsSource: 12,
	});
	return {
		component,
		state,
		text: (width = 70) =>
			component
				.render(width)
				.join("\n")
				.replace(/\u001b\[[0-9;]*m/gu, ""),
	};
}

describe("ContextComponent", () => {
	test("scrolls the report's window on the wheel and ignores other mouse events", () => {
		const f = fixture();
		const before = f.text();
		expect(f.component.handleMouse(wheel(2))).toEqual({ handled: true });
		const after = f.text();
		expect(after).not.toBe(before);
		expect(after).toContain("showing");
		expect(f.component.handleMouse(wheel(2, "move"))).toBeUndefined();
	});

	test("clears the notice on the next key and leaves its hints visible", () => {
		const f = fixture();
		f.component.handleInput("r");
		expect(f.text()).toContain("Refreshed.");
		f.component.handleInput("z");
		const after = f.text();
		expect(after).not.toContain("Refreshed.");
		expect(after).toContain("c compact");
	});

	test("a pending confirmation owns the keyboard and the wheel", () => {
		const f = fixture();
		f.component.handleInput("c");
		expect(f.text()).toContain("Compact the conversation now? y/N");
		expect(f.component.handleMouse(wheel(-2))).toEqual({ handled: true });
		const before = f.text();
		f.component.handleInput("\r");
		expect(f.text()).toContain("Compact the conversation now? y/N");
		expect(f.text()).toBe(before);
		f.component.handleInput("n");
		expect(f.text()).not.toContain("Compact the conversation now? y/N");
		expect(f.state.closes).toBe(0);
	});
});
