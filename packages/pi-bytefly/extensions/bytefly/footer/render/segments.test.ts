/**
 * The footer's cells and their two-line composition: which cells appear for a
 * snapshot, the forms each steps through, and the cells that must never leave.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import type { FooterCell, FooterSegment } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { CONFIG } from "../config.ts";
import { DEFAULT_CURRENCY } from "../price/config.ts";
import type { StatusSnapshot } from "../types.ts";
import { buildLines, FOOTER_ROWS } from "./lines.ts";
import {
	alertSegment,
	branchSegment,
	contextSegment,
	costSegment,
	delegationSegment,
	modelSegment,
	thinkingSegment,
	unpricedSegment,
} from "./segments.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function snapshot(overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
	return {
		cwd: "",
		home: "/home/u",
		tracking: null,
		branch: null,
		statuses: new Map(),
		model: null,
		thinkingLevel: null,
		context: { tokens: null, contextWindow: 0, percent: null },
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0, unpricedModels: [] },
		currency: DEFAULT_CURRENCY,
		cacheHitRate: null,
		providerCount: 1,
		delegation: { runs: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } },
		...overrides,
	};
}

function text(value: string | null | undefined): string {
	return stripTerminalSequences(value ?? "");
}

describe("buildLines", () => {
	test("composes two rows, the count FOOTER_ROWS names", () => {
		const lines = buildLines(snapshot(), plainTheme);
		expect(lines).toHaveLength(FOOTER_ROWS);
		expect(FOOTER_ROWS).toBe(2);
	});

	test("draws a full snapshot across both rows", () => {
		const statuses = new Map<string, string>([
			[CONFIG.worktreeStatusKey, "⑂ feature-branch"],
			[CONFIG.httpStatusKey, "◉ 4173"],
			[CONFIG.alertStatusKeys[0] ?? "", "1 failed"],
			[CONFIG.modeStatusKeys[0] ?? "", "plan"],
			["custom", "chip"],
		]);
		const full = snapshot({
			cwd: "/home/u/repo",
			branch: "main",
			tracking: { ahead: 2, behind: 1 },
			statuses,
			model: { id: "m1", provider: "p1", reasoning: true },
			providerCount: 2,
			thinkingLevel: "high",
			context: { tokens: 1000, contextWindow: 200_000, percent: 50 },
			usage: {
				input: 1000,
				output: 500,
				cacheRead: 0,
				cacheWrite: 0,
				cost: 0.5,
				unpriced: 1,
				unpricedModels: [{ key: "a/b", records: 1 }],
			},
			cacheHitRate: 62,
			delegation: {
				runs: 1,
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.01 },
			},
		});
		const [first, second] = buildLines(full, plainTheme);
		const row1 = text([...(first?.left ?? []), ...(first?.right ?? [])].map((cell) => cell.text).join(" | "));
		expect(row1).toContain("repo");
		expect(row1).toContain("main");
		expect(row1).toContain("+2");
		expect(row1).toContain("−1");
		expect(row1).toContain("feature-branch");
		expect(row1).toContain("4173");
		expect(row1).toContain("failed");
		expect(row1).toContain("1 unpriced");
		expect(row1).toContain("chip");

		const row2 = text([...(second?.left ?? []), ...(second?.right ?? [])].map((cell) => cell.text).join(" | "));
		expect(row2).toContain("plan");
		expect(row2).toContain("50%");
		expect(row2).toContain("$0.510");
		expect(row2).toContain("high");
		expect(row2).toContain("(p1) m1");
	});
});

function contributedSegment(id: string, copy: string): FooterSegment {
	return { id, text: copy, shifts: [], drop: null, separator: " | " };
}

describe("contributed cells", () => {
	test("places contributed cells at their before and after anchors", () => {
		const statuses = new Map<string, string>([[CONFIG.alertStatusKeys[0] ?? "", "1 failed"]]);
		const cells: FooterCell[] = [
			{
				slot: { line: 1, zone: "left", before: "cwd" },
				segment: contributedSegment("lead", "LEAD"),
				order: 0,
			},
			{ slot: { line: 1, zone: "left", before: "cwd" }, segment: null, order: 1 },
			{
				slot: { line: 1, zone: "right", after: "alert" },
				segment: contributedSegment("note", "NOTE"),
				order: 0,
			},
		];
		const [first] = buildLines(snapshot({ cwd: "/home/u/repo", branch: "main", statuses }), plainTheme, cells);
		expect(first?.left.map((cell) => cell.id)).toEqual(["lead", "cwd", "branch"]);
		expect(first?.right.map((cell) => cell.id)).toEqual(["alert", "note"]);
	});

	test("keeps an after anchor's order when the anchored cell draws nothing", () => {
		const cells: FooterCell[] = [
			{
				slot: { line: 1, zone: "right", after: "alert" },
				segment: contributedSegment("note", "NOTE"),
				order: 0,
			},
			{
				slot: { line: 1, zone: "right", after: "alert" },
				segment: contributedSegment("tail", "TAIL"),
				order: 1,
			},
		];
		const [first] = buildLines(snapshot({ cwd: "/home/u/repo" }), plainTheme, cells);
		expect(first?.right.map((cell) => cell.id)).toEqual(["note", "tail"]);
	});
});

describe("the cells", () => {
	test("a branch chip carries its counts as the forms it gives up first", () => {
		expect(branchSegment(snapshot(), plainTheme)).toBeNull();
		const tracking = branchSegment(snapshot({ branch: "main", tracking: { ahead: 2, behind: 3 } }), plainTheme);
		expect(text(tracking?.text)).toContain("+2");
		expect(text(tracking?.text)).toContain("−3");
		expect(tracking?.shifts).toHaveLength(2);
		expect(text(tracking?.shifts.at(-1)?.text)).not.toContain("+2");
		const settled = branchSegment(snapshot({ branch: "main", tracking: { ahead: 0, behind: 0 } }), plainTheme);
		expect(settled?.shifts).toEqual([]);
		const detached = branchSegment(snapshot({ branch: CONFIG.labels.detached }), plainTheme);
		expect(text(detached?.text)).toContain(CONFIG.labels.detached);
		expect(detached?.shifts).toEqual([]);
	});

	test("the context cell keeps its percent when the gauge steps down, and never drops", () => {
		const unknown = contextSegment(snapshot(), plainTheme);
		expect(text(unknown.text)).toBe("?");
		expect(unknown.shifts).toEqual([]);
		expect(unknown.drop).toBeNull();

		const known = contextSegment(snapshot({ context: { tokens: 100, contextWindow: 1000, percent: 50 } }), plainTheme);
		expect(text(known.text)).toContain("50%");
		expect(known.shifts.length).toBeGreaterThan(0);
		expect(text(known.shifts.at(-1)?.text)).toBe("50%");
		expect(known.drop).toBeNull();
	});

	test("a model cell names the provider only when it disambiguates", () => {
		expect(text(modelSegment(snapshot(), plainTheme).text)).toBe(CONFIG.labels.noModel);
		const ambiguous = modelSegment(
			snapshot({ model: { id: "m1", provider: "p1", reasoning: false }, providerCount: 2 }),
			plainTheme,
		);
		expect(text(ambiguous.text)).toBe("(p1) m1");
		expect(text(ambiguous.shifts[0]?.text)).toBe("m1");
		const qualified = modelSegment(
			snapshot({ model: { id: "p1/m1", provider: "p1", reasoning: false }, providerCount: 2 }),
			plainTheme,
		);
		expect(text(qualified.text)).toBe("p1/m1");
		expect(qualified.shifts).toEqual([]);
	});

	test("the thinking word appears only for a reasoning model", () => {
		expect(thinkingSegment(snapshot(), plainTheme)).toBeNull();
		expect(thinkingSegment(snapshot({ model: { id: "m", provider: "p", reasoning: false } }), plainTheme)).toBeNull();
		const reasoning = thinkingSegment(
			snapshot({ model: { id: "m", provider: "p", reasoning: true }, thinkingLevel: null }),
			plainTheme,
		);
		expect(text(reasoning?.text)).toBe("off");
	});

	test("cost sums the session and its child runs and draws nothing at zero", () => {
		expect(costSegment(snapshot(), plainTheme)).toBeNull();
		const paid = costSegment(
			snapshot({
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.5, unpriced: 0, unpricedModels: [] },
				delegation: { runs: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.25 } },
			}),
			plainTheme,
		);
		expect(text(paid?.text)).toBe("$0.750");
	});

	test("the unpriced cell counts records and compacts to the count", () => {
		expect(unpricedSegment(snapshot(), plainTheme)).toBeNull();
		const one = unpricedSegment(
			snapshot({
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 1, unpricedModels: [] },
			}),
			plainTheme,
		);
		expect(text(one?.text)).toBe("1 unpriced");
		expect(text(one?.shifts[0]?.text)).toBe(`${GLYPHS.unknown}1`);
		const several = unpricedSegment(
			snapshot({
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 3, unpricedModels: [] },
			}),
			plainTheme,
		);
		expect(text(several?.text)).toBe("3 unpriced");
		expect(several?.drop).toBeNull();
	});

	test("the delegation cell steps from a count and price down to its glyph", () => {
		expect(delegationSegment(snapshot(), plainTheme)).toBeNull();
		const cell = delegationSegment(
			snapshot({
				delegation: { runs: 4, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.02 } },
			}),
			plainTheme,
		);
		expect(text(cell?.text)).toContain("4");
		expect(text(cell?.shifts.at(-1)?.text)).toBe(CONFIG.icons.delegation);
	});

	test("alerts stay on the bar at their floor", () => {
		const alert = alertSegment(
			snapshot({ statuses: new Map([[CONFIG.alertStatusKeys[0] ?? "", "1 failed"]]) }),
			plainTheme,
		);
		expect(alert?.drop).toBeNull();
		expect(text(alert?.text)).toContain("failed");
		expect(alertSegment(snapshot(), plainTheme)).toBeNull();
	});
});
