import { describe, expect, test } from "bun:test";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { contextRole, formatCost, formatCwd, formatPercent, thinkingColor, truncateLabel } from "./render/format.ts";
import { compactStatus } from "./render/status.ts";

describe("footer formatting", () => {
	test("always renders the configured decimals and never reports a positive sub-unit as zero", () => {
		expect(formatCost(0.31)).toBe("¥0.31");
		expect(formatCost(1)).toBe("¥1.00");
		expect(formatCost(12.5)).toBe("¥12.50");
		expect(formatCost(0.04)).toBe("¥0.04");
		expect(formatCost(0)).toBe("¥0.00");
		expect(formatCost(0.004)).toBe("¥<0.01");
		expect(formatCost(12.5, { code: "USD", decimals: 2 })).toBe("$12.50");
		expect(formatCost(0.004, { code: "USD", decimals: 2 })).toBe("$<0.01");
		expect(formatCost(0, { code: "USD", decimals: 2 })).toBe("$0.00");
		expect(formatCost(12.3456, { code: "USD", decimals: 3 })).toBe("$12.346");
		expect(formatCost(0.4, { code: "USD", decimals: 0 })).toBe("$<1");
		expect(formatCost(0.4, { code: "CNY", decimals: 0 })).toBe("¥<1");
	});

	test("rounds a percentage and marks an unknown one", () => {
		expect(formatPercent(62.4)).toBe("62%");
		expect(formatPercent(null)).toBe("?");
	});

	test("shortens a path under home at each level", () => {
		expect(formatCwd("/home/u/repo/project", "/home/u", 0)).toBe("~/repo/project");
		expect(formatCwd("/home/u/repo/project", "/home/u", 1)).toBe("~/project");
		expect(formatCwd("/home/u/repo/project", "/home/u", 2)).toBe("project");
		expect(formatCwd("/home/u", "/home/u", 0)).toBe("~");
		expect(formatCwd("/home/u", "/home/u", 1)).toBe("~");
	});

	test("shortens a path outside home, or with no home", () => {
		expect(formatCwd("/var/log/nginx", "/home/u", 0)).toBe("/var/log/nginx");
		expect(formatCwd("/var/log/nginx", "/home/u", 1)).toBe("…/log/nginx");
		expect(formatCwd("/var/log/nginx", "/home/u", 2)).toBe("nginx");
		expect(formatCwd("/tmp/x", undefined, 0)).toBe("/tmp/x");
	});

	test("handles Windows paths", () => {
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 0)).toBe("~/repo/project");
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 1)).toBe("~/project");
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 2)).toBe("project");
		expect(formatCwd("D:\\work\\thing", "C:\\Users\\gavin", 1)).toBe("…/work/thing");
	});

	test("steps the context role at the thresholds", () => {
		expect(contextRole(null)).toBe("meta");
		expect(contextRole(0)).toBe("meta");
		expect(contextRole(50)).toBe("meta");
		expect(contextRole(70)).toBe("meta");
		expect(contextRole(71)).toBe("warn");
		expect(contextRole(90)).toBe("warn");
		expect(contextRole(91)).toBe("bad");
	});

	test("maps every thinking level to its theme token", () => {
		expect(thinkingColor("off")).toBe("thinkingOff");
		expect(thinkingColor("minimal")).toBe("thinkingMinimal");
		expect(thinkingColor("low")).toBe("thinkingLow");
		expect(thinkingColor("medium")).toBe("thinkingMedium");
		expect(thinkingColor("high")).toBe("thinkingHigh");
		expect(thinkingColor("xhigh")).toBe("thinkingXhigh");
		expect(thinkingColor("max")).toBe("thinkingMax");
		expect(thinkingColor("nonsense" as ThinkingLevel)).toBe("thinkingOff");
	});

	test("keeps a short label and truncates by display width", () => {
		expect(truncateLabel("main", 10)).toBe("main");
		expect(truncateLabel("feature/long-name", 8)).toBe("feature…");
		expect(truncateLabel("項目項目項目", 5)).toBe("項目…");
	});
});

describe("status transforms", () => {
	test("keeps only the icon of an icon+label status and the count of a badge", () => {
		expect(compactStatus(`${GLYPHS.plan} plan`)).toBe(GLYPHS.plan);
		expect(compactStatus("↺ 2")).toBe("↺2");
		expect(compactStatus("▸ 12")).toBe("▸12");
	});

	test("preserves color while compacting and strips non-SGR sequences", () => {
		expect(compactStatus("\x1b[33m↺ 3\x1b[39m")).toBe("\x1b[33m↺3\x1b[39m");
		expect(compactStatus("ab\x1b[2J")).toBe("ab");
		expect(compactStatus("a\x1b]0;title\x07b")).toBe("ab");
	});

	test("does not mistake a numeric label for a count", () => {
		expect(compactStatus(`${GLYPHS.plan} plan · 2024`)).toBe(GLYPHS.plan);
	});
});
