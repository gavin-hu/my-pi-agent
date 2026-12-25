/**
 * The `present` call and verdict block: a streamed path is not basenamed, and verdict/body lines
 * are built at the drawn width with an explicit fold rule.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { reuseLines } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { PresentDetails } from "../types.ts";
import { callPresent, verdictText } from "./present.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const PLAN_PATH = "/home/gavin/.pi/plans/2026-12-25-gate.md";

const DETAILS: PresentDetails = {
	action: "present",
	answer: "approved",
	signed: true,
	plan: `# Gate\n\n## Goal\n\nShip the gate.\n\n## Steps\n\n- [ ] Ship ${"longword ".repeat(12).trim()}\n`,
	planPath: PLAN_PATH,
	relativePath: "~/.pi/plans/2026-12-25-gate.md",
};

describe("the present call", () => {
	test("uses the basename only once the arguments are complete", () => {
		const complete = callPresent({ file: PLAN_PATH }, plainTheme, undefined, true).render(80).join(" ");
		expect(complete).toContain("present 2026-12-25-gate.md");
		expect(complete).not.toContain("/home/gavin");

		const partial = callPresent({ file: PLAN_PATH }, plainTheme, undefined, false).render(80).join(" ");
		expect(partial).toContain(`present ${PLAN_PATH}`);
	});
});

describe("the verdict block", () => {
	test("builds the heading at width, keeping the expand hint and dropping summary cells whole", () => {
		const wide = verdictText(DETAILS, false, plainTheme, 80);
		expect(wide[0]?.text).toContain("0/1 done");

		const narrow = verdictText(DETAILS, false, plainTheme, 40);
		const rendered = reuseLines(undefined, narrow).render(40);
		expect(rendered.every((line) => visibleWidth(line) <= 40)).toBe(true);
		expect(rendered[0]).toContain("Plan approved");
		expect(rendered[0]).not.toContain("0/1 done");
		expect(rendered[0]).toContain(expandHint(plainTheme));
	});

	test("declares one fold rule per line and wraps prose and the plan body", () => {
		const lines = verdictText(DETAILS, true, plainTheme, 40);
		const path = lines.find((line) => line.text.includes(".pi/plans"));
		expect(path?.clip).toBe("middle");
		const body = lines.filter((line) => line.fold === "wrap");
		expect(body.length).toBeGreaterThan(1);
		const rendered = reuseLines(undefined, lines).render(40);
		expect(rendered.every((line) => visibleWidth(line) <= 40)).toBe(true);
		const text = rendered.join("\n");
		expect(text).toContain("Ship the gate.");
		expect(text).toContain("longword");
	});

	test("wraps a refinement direction and the published notice", () => {
		const details: PresentDetails = {
			...DETAILS,
			answer: "refined",
			signed: false,
			refinement: "Change the heading and the first paragraph so the whole direction stays readable.",
			published: { rev: "rev-2", url: "http://127.0.0.1:7/plan/abcd/tok" },
		};
		const lines = verdictText(details, false, plainTheme, 40);
		const prose = lines.filter((line) => line.fold === "wrap");
		expect(prose.length).toBeGreaterThanOrEqual(2);
		const rendered = reuseLines(undefined, lines).render(40);
		expect(rendered.every((line) => visibleWidth(line) <= 40)).toBe(true);
		const text = rendered.join("\n").replace(/\s+/g, " ");
		expect(text).toContain("the whole direction stays readable");
		expect(text).toContain("published to");
	});
});
