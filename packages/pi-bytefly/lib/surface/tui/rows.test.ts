/**
 * The row grammar: one list row on one line unless it declares a fold, the label's
 * floor spent before the anchor's facts, the marker column kept so rows align, and
 * every builder fitting the width it was given — including a CJK label and a
 * one-column frame.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "./glyphs.ts";
import { BODY_INDENT } from "./fit.ts";
import {
	byRunningFirst,
	checkbox,
	chip,
	emptyState,
	keyValueRow,
	listRow,
	listRowLines,
	separatorInk,
	statusRow,
} from "./rows.ts";

/** An identity theme that records the token each painted run asked for. */
function recording(): { theme: Theme; tokens: string[] } {
	const tokens: string[] = [];
	const theme = {
		fg: (token: string, text: string) => {
			tokens.push(token);
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, tokens };
}

describe("listRow", () => {
	test("draws the marker only for the selected row while keeping the column", () => {
		const { theme } = recording();
		const selected = listRow(theme, 40, { label: "jobs", selected: true });
		const plain = listRow(theme, 40, { label: "jobs" });
		expect(selected.startsWith(GLYPHS.prompt)).toBe(true);
		expect(plain.startsWith(GLYPHS.prompt)).toBe(false);
		expect(plain.indexOf("jobs")).toBe(selected.indexOf("jobs"));
	});

	test("drops the marker column only when asked", () => {
		const { theme } = recording();
		const row = listRow(theme, 40, { label: "jobs", marker: false });
		expect(row.startsWith("jobs")).toBe(true);
	});

	test("keeps the trailing cell at the edge, or beside the label inline", () => {
		const { theme } = recording();
		const end = listRow(theme, 30, { label: "jobs", trailing: "3" });
		expect(visibleWidth(end)).toBe(30);
		expect(end.endsWith("3")).toBe(true);
		const inline = listRow(theme, 30, { label: "jobs", trailing: "3", align: "inline" });
		expect(inline).toBe("  jobs  3");
	});

	test("paints the label in its role and the trailing string in its role", () => {
		const { theme, tokens } = recording();
		listRow(theme, 30, {
			label: "jobs",
			labelRole: "accent",
			glyph: GLYPHS.jobsRunning,
			glyphRole: "ok",
			trailing: "3",
			trailingRole: "warn",
		});
		expect(tokens).toContain("accent");
		expect(tokens).toContain("success");
		expect(tokens).toContain("warning");
	});

	test("spends trailing parts whole, keeping the label and the first fact", () => {
		const { theme, tokens } = recording();
		const parts = [
			{ text: "exit 0", role: "ok" as const },
			{ text: "nobody told", role: "warn" as const },
		];
		const roomy = listRow(theme, 40, { label: "bun run check", trailing: parts });
		expect(visibleWidth(roomy)).toBe(40);
		expect(roomy).toContain("bun run check");
		expect(roomy).toContain("exit 0");
		expect(roomy).toContain("nobody told");

		const tight = listRow(theme, 30, { label: "bun run check", trailing: parts });
		expect(visibleWidth(tight)).toBeLessThanOrEqual(30);
		expect(tight).toContain("bun run check");
		expect(tight).toContain("exit 0");
		expect(tight).not.toContain("nobody told");

		const squeeze = listRow(theme, 16, { label: "bun run check", trailing: parts });
		expect(visibleWidth(squeeze)).toBeLessThanOrEqual(16);
		expect(squeeze).toContain("exit 0");
		// The separator between the two parts is painted in the rule's ink.
		expect(tokens).toContain("borderMuted");
		expect(separatorInk(theme)).toBe(" · ");
	});

	test("keeps the hold floor for the label alone, not the prefix plus label", () => {
		const { theme } = recording();
		const row = listRow(theme, 40, {
			label: "abcdefghijklmnopqrstuvwxyz",
			hold: 10,
			trailing: [
				{ text: "AAAAAAAAAAAAA", role: "ok" as const },
				{ text: "BBBBBBBBBBBB", role: "warn" as const },
			],
		});
		// With the label's 10 columns kept after the 2-column prefix, the 28-column
		// anchor loses its last part so the label still shows its floor.
		expect(row).toContain("abcdefghij");
		expect(row).not.toContain("BBBB");
		expect(visibleWidth(row)).toBeLessThanOrEqual(40);
	});

	test("fits a one-column frame and a CJK label", () => {
		const { theme } = recording();
		for (const width of [1, 10, 40]) {
			const row = listRow(theme, width, {
				label: "计划管理任务",
				trailing: "2",
				selected: true,
				glyph: GLYPHS.plan,
			});
			expect(visibleWidth(row)).toBeLessThanOrEqual(width);
		}
	});

	test("honours indent and leading columns", () => {
		const { theme } = recording();
		const nested = listRow(theme, 40, { label: "leaf", indent: 4, leading: "  " });
		// indent 4 + marker 2 + leading cell 2 + its gap 1.
		expect(nested.indexOf("leaf")).toBe(9);
	});
});

describe("listRowLines", () => {
	test("clips by default and wraps under the row's own label column when declared", () => {
		const { theme } = recording();
		const long = "a task whose label runs well past the frame it is drawn in";
		const clipped = listRowLines(theme, 24, { label: long, selected: true });
		expect(clipped).toHaveLength(1);
		expect(visibleWidth(clipped[0] ?? "")).toBeLessThanOrEqual(24);

		const wrapped = listRowLines(theme, 24, { label: long, selected: true, fold: "wrap" });
		expect(wrapped.length).toBeGreaterThan(1);
		for (const line of wrapped) expect(visibleWidth(line)).toBeLessThanOrEqual(24);
		expect(wrapped[0]?.startsWith(`${GLYPHS.prompt} `)).toBe(true);
		expect(wrapped[1]?.startsWith("  ")).toBe(true);
		expect(wrapped[1]?.includes(GLYPHS.prompt)).toBe(false);
	});
});

describe("statusRow", () => {
	test("defaults the trailing string to faint and draws the required glyph", () => {
		const { theme, tokens } = recording();
		const row = statusRow(theme, 40, {
			glyph: GLYPHS.jobsRunning,
			glyphRole: "accent",
			label: "build",
			trailing: "running",
		});
		expect(row).toContain(GLYPHS.jobsRunning);
		expect(row).toContain("build");
		expect(row).toContain("running");
		expect(tokens).toContain("dim");
		expect(visibleWidth(row)).toBeLessThanOrEqual(40);
	});
});

describe("checkbox", () => {
	test("paints the box glyph in its state's role", () => {
		const { theme, tokens } = recording();
		expect(checkbox(theme, true)).toBe(GLYPHS.boxOn);
		expect(checkbox(theme, false)).toBe(GLYPHS.boxOff);
		expect(tokens).toEqual(["success", "dim"]);
	});
});

describe("chip", () => {
	test("joins a glyph and its label in one role, or prints the glyph alone", () => {
		const { theme, tokens } = recording();
		expect(chip(theme, GLYPHS.plan, "plan", "title")).toBe(`${GLYPHS.plan} plan`);
		expect(tokens).toEqual(["accent", "accent"]);
		const bare = chip(theme, GLYPHS.plan, "");
		expect(bare).toBe(GLYPHS.plan);
		expect(bare).not.toContain(" ");
	});
});

describe("keyValueRow", () => {
	test("pads the label column and fits the width", () => {
		const { theme } = recording();
		const row = keyValueRow(theme, 40, { label: "scope", value: "project", labelWidth: 10 });
		expect(row.startsWith(" ".repeat(BODY_INDENT))).toBe(true);
		expect(row).toContain("scope");
		expect(row).toContain("project");
		const tight = keyValueRow(theme, 10, { label: "scope", value: "a value too long" });
		expect(visibleWidth(tight)).toBeLessThanOrEqual(10);
		// The value is the trailing cell, so it survives a narrow row whole.
		const narrowed = keyValueRow(theme, 14, { label: "scope", value: "project", labelWidth: 10 });
		expect(narrowed).toContain("project");
		expect(visibleWidth(narrowed)).toBeLessThanOrEqual(14);
	});
});

describe("emptyState", () => {
	test("indents the label and its optional hint, fitting the width", () => {
		const { theme } = recording();
		const lines = emptyState(theme, 30, { label: "No notes yet.", hint: "Press n to add one." });
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe(`${" ".repeat(BODY_INDENT)}No notes yet.`);
		expect(lines[1]).toContain("Press n to add one.");
		expect(emptyState(theme, 30, { label: "No notes yet." })).toHaveLength(1);
		for (const line of emptyState(theme, 8, { label: "No notes yet.", hint: "Press n to add one." })) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(8);
		}
	});
});

describe("byRunningFirst", () => {
	test("orders running rows first and the rest by most recent start", () => {
		const rows = [
			{ id: "old", running: false, startedAt: 1 },
			{ id: "done", running: false, startedAt: 30 },
			{ id: "live", running: true, startedAt: 2 },
			{ id: "live-new", running: true, startedAt: 20 },
		];
		const ordered = [...rows].sort(byRunningFirst((row) => row.running)).map((row) => row.id);
		expect(ordered).toEqual(["live-new", "live", "done", "old"]);
	});
});
