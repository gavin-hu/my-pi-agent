import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { fakeTheme, makeRecordingTheme } from "../../../../../test/helpers/fakes.ts";
import { formsOf, fullSnapshot, usageOf } from "../../../../../test/helpers/fixtures/footer.ts";
import { createFooter } from "./render/footer.ts";
import type { FooterData } from "./types.ts";
import { renderLine } from "./render/layout.ts";
import { buildLines, FOOTER_ROWS } from "./render/lines.ts";

describe("line composition", () => {
	const ids = (segments: Array<{ id: string }>) => segments.map((segment) => segment.id);

	test("draws exactly the rows a docked screen above it leaves to it", () => {
		// A screen in the dock's slot is the terminal less this bar, so the count is the
		// panel's budget as much as the bar's own shape: a third row here is a third row the
		// panel must stop asking for, and `panel/layout.test.ts` reads it the same way.
		expect(buildLines(fullSnapshot(), fakeTheme)).toHaveLength(FOOTER_ROWS);
	});

	test("routes the place to row 1's left and the state and meters to row 2", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme);

		// The place is anchored left, so a chip arriving on the right moves nothing here.
		expect(ids(line1.left)).toEqual(["cwd", "branch", "worktree"]);
		expect(ids(line1.right)).toEqual([]);
		// The mode leads row 2, so its five forms keep one width at column 0 and the gauge follows at a
		// column no mode change can move.
		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost", "tokens", "cache"]);
		expect(ids(line2.right)).toEqual(["model", "thinking"]);
	});

	test("puts an alert ahead of the statuses it rides with", () => {
		const statuses = new Map([
			[STATUS_KEYS.jobs, "▸ 1"],
			[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`],
		]);
		const [line1] = buildLines(fullSnapshot({ statuses }), fakeTheme);

		expect(ids(line1.right)).toEqual(["alert", "statuses"]);
	});

	test("draws the unpriced count beside the alert, never among the location chips", () => {
		const usage = usageOf({ cost: 1.23, unpriced: 2, unpricedModels: [{ key: "a/b", records: 2 }] });
		const [line1, line2] = buildLines(fullSnapshot({ usage }), fakeTheme);

		// A decision, not a measurement: the count is line 1's right zone, and the price is only a price.
		expect(ids(line1.right)).toEqual(["unpriced"]);
		expect(ids(line1.left)).toEqual(["cwd", "branch", "worktree"]);
		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost"]);
		expect(formsOf(line2.left.find((segment) => segment.id === "cost"))).toEqual(["$1.23"]);

		const statuses = new Map([[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`]]);
		const [withAlert] = buildLines(fullSnapshot({ usage, statuses }), fakeTheme);
		expect(ids(withAlert.right)).toEqual(["alert", "unpriced"]);
	});

	test("routes the page port to the place line, behind the location chips", () => {
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		const [line1, line2] = buildLines(fullSnapshot({ statuses }), fakeTheme);

		expect(ids(line1.left)).toEqual(["cwd", "branch", "ports"]);
		expect(ids(line2.left)).not.toContain("statuses");
	});

	test("keeps the worktree chip off the alert slot", () => {
		const snapshot = fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, `${GLYPHS.worktree} smoke`]]) });
		const [line1, line2] = buildLines(snapshot, fakeTheme);

		expect(ids(line1.left)).toEqual(["cwd", "branch", "worktree"]);
		expect(ids(line2.left)).not.toContain("statuses");
	});

	test("draws the mode with no status published, and nothing on the right", () => {
		const [line1, line2] = buildLines(fullSnapshot({ statuses: new Map() }), fakeTheme);
		expect(ids(line1.left)).toEqual(["cwd", "branch"]);
		expect(ids(line1.right)).toEqual([]);
		// The resting mode is always drawn, and it is row 2's first cell rather than row 1's last.
		expect(ids(line2.left)[0]).toBe("mode");
	});

	test("puts the directory between the teammate and the branch, and omits it when it is empty", () => {
		const [named] = buildLines(fullSnapshot({ teammateName: "gavin" }), fakeTheme);
		const [unnamed] = buildLines(fullSnapshot({ cwd: "" }), fakeTheme);

		// Who, then which directory, then which line: the order the row is read in.
		expect(ids(named.left)).toEqual(["teammate", "cwd", "branch", "worktree"]);
		expect(ids(unnamed.left)).toEqual(["branch", "worktree"]);
	});

	test("places the child-run roll-up after the session cost and drops it when empty", () => {
		// The cost segment holds both totals, so the child share is inside the session figure and
		// the `↳` segment beside it is the subtraction a reader can do.
		const zero = usageOf();
		const [, line2] = buildLines(
			fullSnapshot({
				usage: usageOf({ input: 1000, cost: 0.25 }),
				currency: { code: "CNY", decimals: 2 },
				delegation: { runs: 3, usage: { ...zero, input: 4000, cost: 0.12 } },
			}),
			fakeTheme,
		);

		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost", "delegation", "tokens"]);
		const parent = line2.left.find((segment) => segment.id === "cost");
		const delegation = line2.left.find((segment) => segment.id === "delegation");
		expect(formsOf(parent)[0]).toBe("¥0.37");
		expect(formsOf(delegation)[0]).toBe("↳ 3 · ¥0.12");

		const [, fresh] = buildLines(fullSnapshot(), fakeTheme);
		expect(ids(fresh.left)).not.toContain("delegation");
	});

	test("adds the teammate name to the place line and omits it when the team does not hold it", () => {
		const [named] = buildLines(fullSnapshot({ teammateName: "feature-refactor-session" }), fakeTheme);
		const [unnamed] = buildLines(fullSnapshot(), fakeTheme);

		expect(ids(named.left)).toEqual(["teammate", "cwd", "branch", "worktree"]);
		// The name is exact and the cell has no second form: an address a peer types is never cut, and a
		// mark with no name is not a cell, so a row too narrow for the name draws neither.
		expect(formsOf(named.left.find((segment) => segment.id === "teammate"))).toEqual(["⋈ feature-refactor-session"]);
		expect(ids(unnamed.left)).toEqual(["cwd", "branch", "worktree"]);
	});

	test("omits the thinking segment for a non-reasoning model", () => {
		const [, line2] = buildLines(
			fullSnapshot({ model: { id: "gpt-4o", provider: "openai", reasoning: false } }),
			fakeTheme,
		);
		expect(ids(line2.right)).toEqual(["model"]);
	});
});

describe("the place's ladder", () => {
	/**
	 * The full place: a name, a directory, a branch, a tree and a page.
	 *
	 * Two statuses are routed off the news zone, so row 1's right side is empty and the ladder below is
	 * the left zone's own arithmetic rather than a comparison against a chip that came and went.
	 */
	const placeSnapshot = () =>
		fullSnapshot({
			teammateName: "gavin",
			// A joined session with one message waiting: the decision that must never be shed.
			mail: 2,
			// Two commits the upstream has not seen: the chip's widest form, which is what the ladder
			// below is measured against.
			tracking: { ahead: 2, behind: 0 },
			statuses: new Map([
				[STATUS_KEYS.worktree, `${GLYPHS.worktree} where-rail`],
				[STATUS_KEYS.http, `${GLYPHS.http} 4780`],
			]),
		});

	const place = (width: number, snapshot = placeSnapshot()): string => {
		const [line1] = buildLines(snapshot, fakeTheme);
		return line1 === undefined ? "" : renderLine(line1, width, fakeTheme).trimEnd();
	};

	test("sheds in the ladder's order, one rung at a time", () => {
		// Each row is a width and what it still carries: the table *is* the ladder, read downwards. The
		// path's head goes first (at 60), then the port's number and the tree's name, then the chip the
		// path already named, and only then the path, the name and finally the branch's counts.
		const table: Array<{ width: number; carries: string[]; lost: string[] }> = [
			{
				width: 110,
				carries: ["⋈ gavin", "~/repo/project", "⎇ main +2", "⑂ where-rail", "◉ 4780", "✉ 2"],
				lost: [],
			},
			{
				width: 60,
				carries: ["⋈ gavin", "~/project", "⎇ main +2", "⑂ where-rail", "◉ 4780", "✉ 2"],
				lost: ["~/repo/project"],
			},
			// The badges tighten a rung before the chips: the mail is `✉2` while `⑂` and `◉` still show
			// their glyphs, which is one shape on a line that carries one count.
			{ width: 50, carries: ["⋈ gavin", "⑂", "◉", "✉2"], lost: ["where-rail", "◉ 4780"] },
			{ width: 40, carries: ["⋈ gavin", "~/project", "⎇ main +2", "⑂", "✉2"], lost: ["◉"] },
			{ width: 30, carries: ["⋈ gavin", "⎇ main +2", "✉2"], lost: ["~/project", "⑂"] },
			{ width: 20, carries: ["⎇ main +2", "✉2"], lost: ["⋈ gavin"] },
		];

		for (const row of table) {
			const rendered = place(row.width);
			for (const cell of row.carries) expect(rendered, `${row.width}: ${cell}`).toContain(cell);
			for (const cell of row.lost) expect(rendered, `${row.width}: ${cell}`).not.toContain(cell);
		}

		// The last row is the invariant: the branch and the decision outlive everything else, because
		// nothing on the bar states either of them twice.
		expect(place(10)).toBe(`⎇ main  ${GLYPHS.mail}2`);
	});

	test("draws the three decisions' counts as one badge, and tightens them together", () => {
		// The line the card was reported from: `✗ 1 · ✉1 · ↺ 8`, three counts of one kind drawn two ways.
		// A count is the glyph, one space and the digits at rest, and the space gone when the line
		// tightens — for all of them at the same instant, since a column's difference is a whole width.
		const counts = fullSnapshot({
			teammateName: "gavin",
			mail: 1,
			statuses: new Map([
				[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`],
				[STATUS_KEYS.jobs, `${GLYPHS.rewind} 8`],
			]),
		});
		const line = (width: number): string => {
			const [line1] = buildLines(counts, fakeTheme);
			return line1 === undefined ? "" : renderLine(line1, width, fakeTheme);
		};

		expect(line(80)).toContain(`${GLYPHS.jobsFailure} 1 · ${GLYPHS.mail} 1 · ${GLYPHS.rewind} 8`);
		// One rung narrower, and the three drop their space in the same pass.
		expect(line(44)).toContain(`${GLYPHS.jobsFailure}1 · ${GLYPHS.mail}1 · ${GLYPHS.rewind}8`);

		// And no width in between draws a mixture: a badge may be absent because its cell left the row,
		// but the badges a line does carry always wear one shape.
		const badges = [
			{ spaced: `${GLYPHS.jobsFailure} 1`, tight: `${GLYPHS.jobsFailure}1` },
			{ spaced: `${GLYPHS.mail} 1`, tight: `${GLYPHS.mail}1` },
			{ spaced: `${GLYPHS.rewind} 8`, tight: `${GLYPHS.rewind}8` },
		];
		for (let width = 8; width <= 120; width++) {
			const drawn = line(width);
			const shapes = badges.flatMap((badge) =>
				drawn.includes(badge.spaced) ? ["spaced"] : drawn.includes(badge.tight) ? ["tight"] : [],
			);
			expect(new Set(shapes).size, `${width}: ${drawn}`).toBeLessThan(2);
		}
	});

	test("spends the path's head before the chips beside it, which is the bug this ladder fixes", () => {
		// A session in a worktree: the old per-cell weights let the path's eleven forms outlive both chips,
		// so `⑂` vanished while the path was untouched.
		const deep = fullSnapshot({
			teammateName: "gavin",
			cwd: "/Users/gavin/Repositories/Github/gavin-hu/my-pi-agent/.pi/worktrees/footer-team-gate",
			home: "/Users/gavin",
			statuses: new Map([
				[STATUS_KEYS.worktree, `${GLYPHS.worktree} footer-team-gate`],
				[STATUS_KEYS.http, `${GLYPHS.http} 4780`],
			]),
		});

		// The head is spent first, and the tree is still whole when it happens.
		expect(place(120, deep)).toContain("~/Github/gavin-hu/my-pi-agent");
		expect(place(120, deep)).toContain("⑂ footer-team-gate");
		// Then the chips lose their words, and only then does the path take its last step.
		expect(place(100, deep)).toContain("⑂ · ◉");
		expect(place(80, deep)).toContain("~/gavin-hu/my-pi-agent");
		// And when nothing but the tail fits, the path leaves rather than the branch.
		expect(place(70, deep)).toBe("⋈ gavin · ⎇ main");
	});

	test("keeps the counts while it sheds the path, and drops them before the branch", () => {
		const both = fullSnapshot({ teammateName: "gavin", tracking: { ahead: 2, behind: 3 } });

		// Both sides are one form, then the surviving side, then the chip alone — and the chip is the last
		// thing the left zone gives up.
		expect(place(80, both)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 −3 · ⑂ smoke");
		expect(place(46, both)).toBe("⋈ gavin · ~/project · ⎇ main +2 −3 · ⑂ smoke");
		expect(place(41, both)).toBe("⋈ gavin · ~/project · ⎇ main +2 −3 · ⑂");
		expect(place(30, both)).toBe("⋈ gavin · ⎇ main +2 −3");
		expect(place(20, both)).toBe("⎇ main +2 −3");
	});

	test("never cuts a word: a name or a path that cannot fit leaves whole", () => {
		// An address is exact and a directory is a path: neither is truncated to fit. When the tail alone
		// cannot be held, the cell leaves rather than losing its end.
		const long = fullSnapshot({
			teammateName: "feature-refactor-session",
			cwd: "/home/u/repositories/deep/an-extremely-long-repository-name",
		});

		expect(place(90, long)).toContain("~/deep/an-extremely-long-repository-name");
		expect(place(70, long)).toBe("⋈ feature-refactor-session · ⎇ main");
		expect(place(30, long)).toBe("⎇ main");
	});

	test("keeps the gauge's column whatever mode the session is in", () => {
		const column = (statuses: Map<string, string>): number => {
			const [, line2] = buildLines(fullSnapshot({ statuses }), fakeTheme);
			return renderLine(line2, 100, fakeTheme).indexOf(GLYPHS.gaugeFull);
		};

		const auto = column(new Map());
		const plan = column(new Map([[STATUS_KEYS.planMode, `${GLYPHS.plan} plan`]]));
		// The seat no longer leads this row: it is drawn beside the name it belongs to.
		const seat = column(new Map([[STATUS_KEYS.leadMode, `${GLYPHS.lead} lead`]]));

		// The two forms are one width, which is the whole reason the mode may lead a row.
		expect(new Set([auto, plan, seat]).size).toBe(1);
		expect(auto).toBe("▶ auto · ".length);
	});

	test("spends row 2's cache rate when the row is tight, and leaves row 1 whole", () => {
		const tight = fullSnapshot({
			usage: usageOf({ input: 42000, output: 8000, cacheRead: 96000, cost: 0.31 }),
			delegation: { runs: 4, usage: { ...usageOf(), cost: 0.12 } },
			providerCount: 2,
			model: { id: "opus-4.5", provider: "anthropic", reasoning: true },
			statuses: new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]),
		});
		const [line1, line2] = buildLines(tight, fakeTheme);

		// The mode's six columns moved onto the tight row, so the cache is what 80 columns cannot hold —
		// while row 1, which has the spare, keeps every place cell.
		expect(renderLine(line2, 80, fakeTheme)).not.toContain("CH ");
		expect(renderLine(line1, 80, fakeTheme)).toContain(`${GLYPHS.http} 4780`);
	});

	test("draws the directory alone when there is neither a teammate nor a branch", () => {
		const [line1, line2] = buildLines(fullSnapshot({ branch: null, statuses: new Map() }), fakeTheme);

		// The place is what is left: the directory the session is in, and no empty cell padding it.
		expect(renderLine(line1, 80, fakeTheme)).toBe("~/repo/project");
		expect(renderLine(line2, 80, fakeTheme)).toContain("opus-4.5");
	});
});

describe("footer component", () => {
	test("renders two lines from a fresh snapshot and follows the live theme", () => {
		let snapshot = fullSnapshot();
		let theme: Theme = makeRecordingTheme();
		let renders = 0;
		let branchChanged: (() => void) | undefined;
		let unsubscribed = 0;
		const footerData: FooterData = {
			getGitBranch: () => snapshot.branch,
			getExtensionStatuses: () => snapshot.statuses,
			getAvailableProviderCount: () => snapshot.providerCount,
			onBranchChange: (callback: () => void) => {
				branchChanged = callback;
				return () => {
					unsubscribed += 1;
				};
			},
		};
		const component = createFooter(
			{
				requestRender: () => {
					renders += 1;
				},
			},
			footerData,
			() => snapshot,
			() => theme,
		);

		const first = component.render(80);
		expect(first).toHaveLength(2);
		expect(first[0]).toContain(`${GLYPHS.branch} main`);

		snapshot = fullSnapshot({ branch: "feature" });
		expect(component.render(80)[0]).toContain(`${GLYPHS.branch} feature`);

		theme = fakeTheme;
		expect(component.render(80).join("\n")).not.toContain("accent");

		branchChanged?.();
		expect(renders).toBe(1);
		component.dispose?.();
		expect(unsubscribed).toBe(1);
	});
});
