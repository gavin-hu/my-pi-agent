/**
 * The row grammar's one width law: what a row keeps when it cannot hold both of its cells.
 *
 * `cells` gives the last cell its columns first — right for a value at the end of a line, wrong for
 * a row, whose label is the identity. So the row keeps a floor for the label and spends the anchor
 * instead: whole parts first, its last one dropped before one is cut in half.
 *
 * Judged by columns and by what a reader gets, never by literal padding.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme, makeRecordingTheme, paintedRoles } from "../../../../../test/helpers/fakes.ts";
import { ROW_HOLD } from "./fit.ts";
import { listRow, separatorInk } from "./rows.ts";

/** The job row the sheets in the design round were shot from, as a `ListRow`. */
const verdict = [
	{ text: "exit 1", role: "bad" },
	{ text: "unreported", role: "warn" },
] as const;

function jobRow(width: number, hold?: number): string {
	return stripTerminalSequences(
		listRow(fakeTheme, width, {
			marker: false,
			glyph: "✗",
			glyphRole: "bad",
			label: "j2  bun run check:all",
			trailing: verdict,
			trailingRole: "bad",
			...(hold === undefined ? {} : { hold }),
		}),
	);
}

describe("listRow: the label's floor", () => {
	test("the label keeps its columns and the anchor drops its last part at 40", () => {
		const line = jobRow(40);
		// The command is whole — it was `bun run che…` — and the cell lost one whole fact.
		expect(line).toContain("j2  bun run check:all");
		expect(line).toContain("exit 1");
		expect(line).not.toContain("unreported");
		expect(line).not.toContain("…");
		expect(visibleWidth(line)).toBe(40);
	});

	test("nothing moves while both cells fit: the anchor keeps every part at 48 and 80", () => {
		for (const width of [48, 80]) {
			expect(jobRow(width)).toContain("exit 1 · unreported");
			expect(jobRow(width)).not.toContain("…");
			// The floor is a no-op where the row fits, which is the claim a narrow case cannot make:
			// the line a row draws with the floor is the line it draws without one.
			expect(jobRow(width), `${width} columns`).toBe(jobRow(width, 0));
		}
	});

	test("a cell with more parts than fit loses its last one first, and the cut lands between two", () => {
		// Three facts: the verdict, its clock and the word the run is owed by. One snapshot of the
		// two-part row cannot tell "drops the last" from "drops what does not fit".
		const three = [
			{ text: "exit 1", role: "bad" },
			{ text: "12.4s", role: "meta" },
			{ text: "unreported", role: "warn" },
		] as const;
		const row = {
			marker: false,
			glyph: "✗",
			glyphRole: "bad",
			label: "j2  bun run check:all",
			trailing: three,
		} as const;
		const all = stripTerminalSequences(listRow(fakeTheme, 60, row));
		expect(all).toContain("exit 1 · 12.4s · unreported");
		// One part goes at 40, two at 32, and the first never does.
		const one = stripTerminalSequences(listRow(fakeTheme, 40, row));
		expect(one).toContain("exit 1 · 12.4s");
		expect(one).not.toContain("unreported");
		const two = stripTerminalSequences(listRow(fakeTheme, 32, row));
		expect(two).toContain("exit 1");
		expect(two).not.toContain("12.4s");
		expect(two).not.toContain("unreported");
		// A cut that lands between facts leaves no half word behind it.
		expect(one).not.toContain("…");
		expect(two).not.toContain("…");
	});

	test("a short label costs the anchor nothing", () => {
		const line = stripTerminalSequences(
			listRow(fakeTheme, 40, { marker: false, label: "w2  load bench", trailing: "1" }),
		);
		expect(line.endsWith("1")).toBe(true);
		expect(visibleWidth(line)).toBe(40);
	});

	test("hold: 0 gives the row back to the anchor, the way it drew before the floor", () => {
		const line = jobRow(40, 0);
		expect(line).toContain("exit 1 · unrepor");
		expect(line).not.toContain("check:all");
		expect(visibleWidth(line)).toBe(40);
	});

	test("a cell that cannot fit keeps its first fact whole, and the label is cut at its floor", () => {
		const line = stripTerminalSequences(
			listRow(fakeTheme, 30, { marker: false, label: "a-command-longer-than-the-line-itself", trailing: verdict }),
		);
		expect(line).not.toContain("unreported");
		// The first fact is never spent: at a width the two cells cannot divide, the label is cut at
		// its floor and `exit 1` still says what happened.
		expect(line).toContain("exit 1");
		expect(line).toContain("…");
		expect(visibleWidth(line)).toBe(30);
	});

	test("a whole-string cell keeps its columns, the promise a value at the end already has", () => {
		const line = stripTerminalSequences(
			listRow(fakeTheme, 20, { marker: false, label: "alpha beta gamma delta", trailing: "9m" }),
		);
		expect(line.endsWith("9m")).toBe(true);
		expect(line).toContain("…");
	});

	test("the floor is the number the board and the kit share", () => {
		expect(ROW_HOLD).toBe(24);
	});

	test("divides a row's parts in the rule's ink, not the text's", () => {
		// A separator is structure. Painted `faint` it competed with the facts it divides, and the
		// footer's seven dots read as loudly as the costs between them; `--border`-weight punctuation
		// measures 3.06:1 on the dark canvas and 3.04:1 on the light one, the floor a non-text mark
		// owes. So `faint` means quiet words again, and the mark between two parts is the rule's.
		const theme = makeRecordingTheme();

		separatorInk(theme);
		listRow(theme, 60, { marker: false, label: "j2", trailing: verdict });

		expect(paintedRoles(theme, " · ")).toEqual(["borderMuted", "borderMuted"]);
	});
});
