import { describe, expect, test } from "bun:test";
import { frameFingerprint } from "./frames.ts";
import type { FrameRecord } from "./frames.ts";
import type { Screen } from "./index.ts";
import { auditFrames, auditOutput, type AuditedScreen, derivativeWarning, isFailure, needsCapture } from "./audit.ts";

/** A screen as the report reads it: a pinned frame, and a name no registry owns. */
function screen(asset: string): Screen {
	return { asset, title: `π - ${asset}`, size: { width: 100, rows: 10 }, render: () => [`frame for ${asset}`] };
}

/** The fingerprint of a screen's lines: the last token of its one line, which a case controls. */
const fingerprint = (lines: string[]): string => lines.join("").split(":").at(-1)?.trim() ?? "";

/** What a capture records: the text it drew, and the grid it drew it in. */
const record = (text: string, rows = 1): FrameRecord => ({ fingerprint: text, width: 100, rows });

/** A registry whose frames say what each case needs, and a record to compare against. */
function audit(
	screens: Record<string, Screen>,
	recorded: Record<string, FrameRecord>,
	options: {
		existing?: (asset: string) => boolean;
		compare?: boolean;
		draw?: (screen: Screen) => { lines: string[]; width: number; rows: number };
	} = {},
) {
	return auditFrames({
		screens,
		recorded,
		existing: options.existing ?? (() => true),
		draw:
			options.draw ??
			((entry: Screen) => {
				const lines = entry.render(100, 10);
				return { lines, width: 100, rows: lines.length };
			}),
		fingerprint,
		compare: options.compare ?? true,
	});
}

const verdicts = (rows: AuditedScreen[]): string[] => rows.map((row) => `${row.name}:${row.verdict}`);

describe("judging one screen", () => {
	test("calls a record that matches the render fresh", () => {
		const rows = audit({ chrome: screen("chrome") }, { chrome: record("frame for chrome") });
		expect(rows).toEqual([
			{
				name: "chrome",
				verdict: "fresh",
				recorded: record("frame for chrome"),
				rendered: record("frame for chrome"),
			},
		]);
	});

	test("calls a record the renderer has moved past stale, naming the text that moved", () => {
		const rows = audit({ chrome: screen("chrome") }, { chrome: record("the old frame") });
		expect(rows[0]?.verdict).toBe("stale");
		expect(rows[0]?.detail).toBe("the frame's text moved");
		expect(rows[0]?.rendered).toEqual(record("frame for chrome"));
	});

	test("calls a frame that grew a row stale, even where not a word moved", () => {
		// The height is measured, so the record is the only thing that remembers how tall the
		// picture was: a component drawing one more line is a poster with a row the PNG lacks.
		const rows = audit({ todo: screen("todo") }, { todo: record("frame for todo", 12) });
		expect(rows[0]?.verdict).toBe("stale");
		expect(rows[0]?.detail).toBe("the frame is 1 rows where the picture recorded 12");
	});

	test("ignores ink: a frame that differs only by styling is fresh", () => {
		// The shipped fingerprint strips the styling before it hashes, so a role change is not drift —
		// the rule that let an ink-only footer change land with its picture and record untouched.
		const plain = ["the same words, and no escape"];
		const painted = ["\u001b[38;2;1;2;3mthe same words, and no escape\u001b[39m"];
		const rows = auditFrames({
			screens: { todo: { ...screen("todo"), render: () => painted } },
			recorded: { todo: { fingerprint: frameFingerprint(plain) } },
			existing: () => true,
			draw: (entry) => {
				const lines = entry.render(100, 10);
				return { lines, width: 100, rows: lines.length };
			},
			fingerprint: frameFingerprint,
			compare: true,
		});
		expect(rows[0]?.verdict).toBe("fresh");
	});

	test("names a record with no picture beside it, which no fingerprint can prove", () => {
		const rows = audit({ chrome: screen("chrome") }, { chrome: record("frame for chrome") }, { existing: () => false });
		expect(verdicts(rows)).toEqual(["chrome:missing-picture"]);
	});

	test("names a record for a screen the registry no longer has", () => {
		const rows = audit({ chrome: screen("chrome") }, { chrome: record("frame for chrome"), gone: record("1234") });
		expect(verdicts(rows)).toEqual(["chrome:fresh", "gone:orphan"]);
	});

	test("calls a picture with no record stale, because nothing says which frame it was", () => {
		// Every screen is measurable now — `question` and `job` were the two that were not — so a
		// missing record means the picture was shot before the record existed, not that it cannot be.
		const rows = audit({ question: screen("question") }, {});
		expect(verdicts(rows)).toEqual(["question:stale"]);
		expect(rows[0]?.detail).toBe("no frame is recorded for this picture");
		expect(isFailure("stale")).toBe(true);
	});

	test("keeps reporting when one screen cannot be drawn", () => {
		const rows = audit(
			{ broken: screen("broken"), chrome: screen("chrome") },
			{ broken: record("some old frame"), chrome: record("frame for chrome") },
			{
				draw: (entry) => {
					if (entry.asset === "broken") throw new Error("the fixture is mid-edit");
					const lines = entry.render(100, 10);
					return { lines, width: 100, rows: lines.length };
				},
			},
		);
		expect(verdicts(rows)).toEqual(["broken:error", "chrome:fresh"]);
		expect(rows[0]?.detail).toBe("the fixture is mid-edit");
		expect(isFailure("error")).toBe(true);
	});

	test("compares nothing where the platform draws the frames differently", () => {
		const rows = audit({ chrome: screen("chrome") }, { chrome: record("the old frame") }, { compare: false });
		expect(verdicts(rows)).toEqual(["chrome:uncompared"]);
		expect(isFailure("uncompared")).toBe(false);
	});
});

describe("the report", () => {
	test("prints a row per screen and one capture command per picture behind", () => {
		const rows = audit(
			{ chrome: screen("chrome"), plan: screen("plan"), job: screen("job") },
			{ chrome: record("the old frame"), plan: record("frame for plan") },
		);
		const out = auditOutput(rows, { compare: true }).join("\n");

		expect(out).toContain("screens");
		expect(out).toContain("recorded");
		expect(out).toContain("2 of 2 recorded screens are behind the renderer.");
		expect(out).toContain("  bun run capture:screens chrome");
		expect(out).toContain("  bun run capture:screens job");
		expect(out).toContain("  bun run sync:docs");
		expect(out).not.toContain("bun run capture:screens plan");
		expect(out).toContain("stale: the frame's text moved");
	});

	test("says so in one line when every record is fresh, and names no command", () => {
		const out = auditOutput(audit({ chrome: screen("chrome") }, { chrome: record("frame for chrome") }), {
			compare: true,
		}).join("\n");
		expect(out).toContain("every recorded screen is fresh.");
		expect(out).not.toContain("capture:screens");
	});

	test("names the platform instead of a verdict column where it cannot compare", () => {
		const out = auditOutput(
			audit({ chrome: screen("chrome") }, { chrome: record("the old frame") }, { compare: false }),
			{
				compare: false,
			},
		).join("\n");
		expect(out).toContain("nothing is compared on this platform");
		expect(out).toContain("option+enter");
		expect(out).toContain("every recorded screen is fresh.");
		expect(out).not.toContain("capture:screens");
	});

	test("counts a missing picture as behind, and an orphan as nothing to shoot", () => {
		expect(needsCapture("missing-picture")).toBe(true);
		expect(needsCapture("orphan")).toBe(false);
		const rows = audit(
			{ chrome: screen("chrome") },
			{ chrome: record("x"), gone: record("y") },
			{ existing: () => false },
		);
		const out = auditOutput(rows, { compare: true }).join("\n");
		expect(out).toContain("  bun run capture:screens chrome");
		expect(out).toContain("gone");
		expect(out).not.toContain("bun run capture:screens gone");
		expect(rows.filter((row) => isFailure(row.verdict)).map((row) => row.name)).toEqual(["chrome", "gone"]);
	});
});

describe("the hero's webp", () => {
	test("warns when the derivative is older than its PNG, and names the one command that writes both", () => {
		const warning = derivativeWarning(2_000, 1_000);
		expect(warning).toContain("chrome.webp is older than chrome.png");
		expect(warning).toContain("bun run capture:screens chrome");
	});

	test("says nothing when they are in step, or when either is absent", () => {
		expect(derivativeWarning(1_000, 2_000)).toBeUndefined();
		expect(derivativeWarning(1_000, 1_000)).toBeUndefined();
		expect(derivativeWarning(undefined, 1_000)).toBeUndefined();
		expect(derivativeWarning(1_000, undefined)).toBeUndefined();
	});
});
