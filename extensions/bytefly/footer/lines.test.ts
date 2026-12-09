import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { GLYPHS, STATUS_KEYS } from "../../../lib/surface/tui/glyphs.ts";
import { fakeTheme, makeRecordingTheme } from "../../../test/helpers/fakes.ts";
import { fullSnapshot, usageOf } from "../../../test/helpers/fixtures/footer.ts";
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
		expect(line2.left.find((segment) => segment.id === "cost")?.forms).toEqual(["$1.23"]);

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
		expect(parent?.forms[0]).toBe("¥0.37");
		expect(delegation?.forms[0]).toBe("↳3 · ¥0.12");

		const [, fresh] = buildLines(fullSnapshot(), fakeTheme);
		expect(ids(fresh.left)).not.toContain("delegation");
	});

	test("adds the teammate name to the place line and omits it when the team does not hold it", () => {
		const [named] = buildLines(fullSnapshot({ teammateName: "feature-refactor-session" }), fakeTheme);
		const [unnamed] = buildLines(fullSnapshot(), fakeTheme);

		expect(ids(named.left)).toEqual(["teammate", "cwd", "branch", "worktree"]);
		// The name is exact: an address is what a peer types, so the cell steps to its mark instead of
		// cutting the name — and the word `team` is gone, because the mark now states the state.
		expect(named.left.find((segment) => segment.id === "teammate")?.forms).toEqual(["⋈ feature-refactor-session", "⋈"]);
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

	test("sheds from the tail: the port, then the tree, then the path, then the name", () => {
		// Whole cells give up their columns, and the two that have a glyph to fall back on spend it
		// first: the port, then the tree, then the path's head, then the path, then the name.
		expect(place(80)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 · ⑂ where-rail · ◉ 4780");
		expect(place(56)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 · ⑂ where-rail · ◉");
		expect(place(48)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 · ⑂");
		// The path spends its head: its tail is the directory that names where the session is.
		expect(place(34)).toBe("⋈ gavin · ~/project · ⎇ main +2");
		expect(place(30)).toBe("⋈ gavin · ⎇ main +2");
		// The name steps to its mark rather than being cut, and only then leaves.
		expect(place(14)).toBe("⋈ · ⎇ main +2");
	});

	test("keeps the counts while it sheds the path, and drops them before the branch", () => {
		const both = fullSnapshot({
			teammateName: "gavin",
			tracking: { ahead: 2, behind: 3 },
		});

		// Both sides are one form, then the surviving side, then the chip alone — and that rung is only
		// reached once every place cell has gone, because the branch's weight outlives them all.
		expect(place(80, both)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 −3 · ⑂ smoke");
		expect(place(45, both)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 −3 · ⑂");
		expect(place(41, both)).toBe("⋈ gavin · ~/repo/project · ⎇ main +2 −3");
		expect(place(36, both)).toBe("⋈ gavin · ~/project · ⎇ main +2 −3");
		expect(place(30, both)).toBe("⋈ gavin · ⎇ main +2 −3");
		expect(place(11, both)).toBe("⎇ main +2");
	});

	test("spends the path's head before the long name beside it, and never the name's letters", () => {
		// The path stands second, so it is the first of the pair to spend a segment — and when the tail
		// alone cannot fit, the path leaves rather than a word losing its end.
		const long = fullSnapshot({
			teammateName: "feature-refactor-session",
			cwd: "/home/u/repositories/deep/an-extremely-long-repository-name",
		});

		expect(place(90, long)).toBe("⋈ feature-refactor-session · ~/deep/an-extremely-long-repository-name · ⎇ main");
		expect(place(60, long)).toBe("⋈ feature-refactor-session · ⎇ main");
		expect(place(30, long)).toBe("⋈ · ⎇ main");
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
