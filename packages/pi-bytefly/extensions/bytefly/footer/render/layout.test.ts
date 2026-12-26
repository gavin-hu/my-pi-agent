/**
 * The footer line layout engine: right alignment and the fold, the ladder's
 * reduction order with its tie and `together` rules, drops after steps, the
 * separator collapse, and the truncation ellipsis once everything is at its floor.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { renderLine } from "./layout.ts";
import type { LineSpec, Segment } from "../types.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function segment(id: string, text: string, options: Partial<Omit<Segment, "id" | "text">> = {}): Segment {
	return { id, text, shifts: [], drop: null, separator: " ", ...options };
}

function line(left: Segment[], right: Segment[] = []): LineSpec {
	return { left, right };
}

describe("renderLine — zones", () => {
	test("right-aligns the right zone on a wide line", () => {
		const out = renderLine(
			line([segment("a", "A", { separator: "" })], [segment("b", "B", { separator: "" })]),
			10,
			plainTheme,
		);
		expect(out).toBe("A        B");
		expect(visibleWidth(out)).toBe(10);
	});

	test("keeps the right zone a minimum gap after the left when the line cannot hold both", () => {
		const out = renderLine(
			line([segment("a", "AAAA", { separator: "" })], [segment("b", "BBBB", { separator: "" })]),
			6,
			plainTheme,
		);
		expect(visibleWidth(out)).toBeLessThanOrEqual(6);
		expect(stripTerminalSequences(out).endsWith("…")).toBe(true);
	});
});

describe("renderLine — the ladder", () => {
	test("spends the higher rung first", () => {
		const spec = line([
			segment("a", "aaaaaa", { shifts: [{ text: "a", rung: 5 }] }),
			segment("b", "bbbbbb", { shifts: [{ text: "b", rung: 2 }] }),
		]);
		expect(renderLine(spec, 12, plainTheme)).toBe("a bbbbbb");
	});

	test("gives a tie to the later cell in the row", () => {
		const spec = line([
			segment("a", "aaaaaa", { shifts: [{ text: "a", rung: 3 }] }),
			segment("b", "bbbbbb", { shifts: [{ text: "b", rung: 3 }] }),
		]);
		expect(renderLine(spec, 12, plainTheme)).toBe("aaaaaa b");
	});

	test("takes every `together` step in the same pass", () => {
		const spec = line([
			segment("a", "x y", { shifts: [{ text: "xy", rung: 4, together: true }] }),
			segment("b", "p q", { shifts: [{ text: "pq", rung: 4, together: true }] }),
		]);
		expect(renderLine(spec, 6, plainTheme)).toBe("xy pq");
	});

	test("spends a cell's steps before it may leave", () => {
		const stepped = line([
			segment("a", "abcdef", {
				shifts: [{ text: "abc", rung: 9 }],
				drop: 9,
			}),
			segment("b", "z"),
		]);
		expect(renderLine(stepped, 5, plainTheme)).toBe("abc z");
		const dropped = line([
			segment("a", "abcdef", { shifts: [{ text: "abc", rung: 9 }], drop: 9, separator: "" }),
			segment("b", "z"),
		]);
		expect(renderLine(dropped, 3, plainTheme)).toBe("z");
	});

	test("never drops a cell whose drop is null and truncates instead", () => {
		const spec = line([segment("a", "abcdef", { separator: "" })]);
		const out = renderLine(spec, 3, plainTheme);
		expect(visibleWidth(out)).toBeLessThanOrEqual(3);
		expect(stripTerminalSequences(out).endsWith("…")).toBe(true);
	});
});

describe("renderLine — separators", () => {
	test("collapses the padded separators from the top of the ladder as a last resort", () => {
		const spec = line([
			segment("a", "a", { separator: "" }),
			segment("b", "bb", { separator: " · " }),
			segment("c", "cc", { separator: " · " }),
		]);
		expect(renderLine(spec, 9, plainTheme)).toBe("a · bb cc");
		expect(renderLine(spec, 7, plainTheme)).toBe("a bb cc");
	});
});
