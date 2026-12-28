/**
 * The Context surface sketches: the `— surface:` caption, its fence, the marks it carries, the
 * write gate's structural refusals, and the review's soft gaps when a sketch or its claim is missing.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { bandRows, sectionProblems } from "./contract.ts";
import { markedFiles } from "./files.ts";
import { readPlanDocument } from "./projections.ts";
import { surfaceAdvisories, surfaceBlocks, surfaceRow } from "./surface.ts";

const SKETCH = [
	"— surface: settings panel · 390 · typical",
	"```wireframe",
	"BEFORE (origin/main)        AFTER (this plan)",
	"┌────────────────┐          ┌────────────────┐",
	"│ API key        │  ~       │ API key        │",
	"│ Footer         │  =       │ Footer         │",
	"└────────────────┘          └────────────────┘",
	"```",
].join("\n");

/** A complete plan body whose Context holds `context`, with a claim naming the surface by default. */
function planBody(
	context: string,
	claim = "- [ ] The settings panel reads well — judged: Surface settings panel · 390",
): string {
	return [
		"# A plan",
		"",
		"## Goal",
		"It lands.",
		"",
		"## Context",
		context,
		"",
		"## Contracts",
		"— none: no interface moves.",
		"",
		"## Risks",
		"— none: nothing moves the boundary.",
		"",
		"## Verification",
		claim,
		"",
		"## Steps",
		"1. Change it — gate: judged",
		"",
		"## Files",
		"— none: the sketch is prose.",
	].join("\n");
}

function planFile(body: string): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

describe("surface blocks", () => {
	test("reads the caption and counts the change and stand marks", () => {
		const scanned = surfaceBlocks(`Why it is needed.\n\n${SKETCH}\n`);
		expect(scanned.problems).toEqual([]);
		expect(scanned.surfaces).toMatchObject([
			{
				name: "settings panel",
				width: "390",
				state: "typical",
				medium: "wireframe",
				changes: 1,
				stands: 1,
				label: "settings panel · 390 · typical",
			},
		]);
		expect(surfaceRow(scanned.surfaces[0]!)).toBe("settings panel · 390 · typical — 1 change · 1 stand");
	});

	test("accepts a viewport width and preserves it in the label", () => {
		const scanned = surfaceBlocks(
			`Why it is needed.\n\n${SKETCH.replace("settings panel · 390 · typical", "settings panel · 1440×900 · typical")}\n`,
		);
		expect(scanned.problems).toEqual([]);
		expect(scanned.surfaces[0]).toMatchObject({ width: "1440×900", label: "settings panel · 1440×900 · typical" });
	});

	test("ignores a marker inside a fence, so a sketch of a marker is drawing", () => {
		const fenced = ["```text", "— surface: not a block · 390 · typical", "```"].join("\n");
		expect(surfaceBlocks(fenced).surfaces).toEqual([]);
		expect(surfaceBlocks(fenced).problems).toEqual([]);
	});

	test("refuses a malformed caption, a missing fence, a wrong kind and an unclosed sketch", () => {
		const cases: ReadonlyArray<readonly [string, RegExp]> = [
			["— surface: settings panel only\n\n```wireframe\nbox\n```", /malformed surface line/],
			["— surface: settings panel · wide · typical\n\n```wireframe\nbox\n```", /width no reader can read/],
			["— surface: settings panel · 390 · typical\n\nno fence here", /surface line with no sketch/],
			["— surface: settings panel · 390 · typical\n```ts\nconst x = 1;\n```", /fence with no surface kind/],
			["— surface: settings panel · 390 · typical\n```wireframe\nbox", /never closes/],
		];
		for (const [context, message] of cases) {
			expect(surfaceBlocks(context).problems.some((problem) => message.test(problem.words))).toBe(true);
		}
	});
});

describe("the review's soft surface checks", () => {
	test("points at a sketch that marks nothing and a surface no claim names", () => {
		const bare = [
			"— surface: settings panel · 390 · typical",
			"```wireframe",
			"BEFORE          AFTER",
			"┌──────┐        ┌──────┐",
			"└──────┘        └──────┘",
			"```",
		].join("\n");
		const scanned = surfaceBlocks(bare);
		const advisories = surfaceAdvisories(scanned.surfaces, ["- [ ] The change works — judged"]);
		expect(advisories.map((advisory) => advisory.words).join("\n")).toContain("draws no");
		expect(advisories.map((advisory) => advisory.words).join("\n")).toContain("no `## Verification` claim naming it");
	});

	test("accepts a claim that names the surface in its words or its judged reason", () => {
		const scanned = surfaceBlocks(SKETCH);
		expect(
			surfaceAdvisories(scanned.surfaces, ["The settings panel wraps its label"]).every(
				(a) => !a.words.includes("claim"),
			),
		).toBe(true);
		expect(
			surfaceAdvisories(scanned.surfaces, ["It reads well Surface settings panel 390"]).every(
				(a) => !a.words.includes("claim"),
			),
		).toBe(true);
	});
});

describe("the write gate and the review band", () => {
	test("accepts a well-formed surface and keeps the Context file marks readable", () => {
		const body = planBody(`${SKETCH}\n\n— files: ~ \`apps/settings/panel.tsx\``);
		expect(sectionProblems(body, "write")).toEqual([]);
		expect(markedFiles(body).map((file) => file.path)).toEqual(["apps/settings/panel.tsx"]);
	});

	test("refuses a malformed surface on write and names its line", () => {
		const body = planBody("— surface: settings panel only\n\n```wireframe\nbox\n```");
		for (const reader of ["write", "review"] as const) {
			const problems = sectionProblems(body, reader).join("\n");
			expect(problems).toContain("malformed surface line");
			expect(problems).toContain("`## Context` line");
		}
	});

	test("refuses a missing surface claim on write and shows it on review", () => {
		const body = planBody(SKETCH, "- [ ] The change works — judged");
		expect(sectionProblems(body, "write").join("\n")).toContain("no `## Verification` claim naming it");
		expect(sectionProblems(body, "review").join("\n")).toContain("no `## Verification` claim naming it");
	});

	test("adds one SURFACES row to the band the review draws", () => {
		const read = readPlanDocument(planFile(planBody(SKETCH)));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(bandRows(read.document)).toContainEqual({
			kind: "surface",
			text: "settings panel · 390 · typical — 1 change · 1 stand",
		});
	});
});
