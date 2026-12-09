import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { GLYPHS, STATUS_KEYS } from "../../../lib/surface/tui/glyphs.ts";
import { fakeTheme, makeRecordingTheme } from "../../../test/helpers/fakes.ts";
import { fullSnapshot, usageOf } from "../../../test/helpers/fixtures/footer.ts";
import { createFooter } from "./render/footer.ts";
import type { FooterData } from "./types.ts";
import { buildLines, FOOTER_ROWS } from "./render/lines.ts";

describe("line composition", () => {
	const ids = (segments: Array<{ id: string }>) => segments.map((segment) => segment.id);

	test("draws exactly the rows a docked screen above it leaves to it", () => {
		// A screen in the dock's slot is the terminal less this bar, so the count is the
		// panel's budget as much as the bar's own shape: a third row here is a third row the
		// panel must stop asking for, and `panel/layout.test.ts` reads it the same way.
		expect(buildLines(fullSnapshot(), fakeTheme, "/home/u")).toHaveLength(FOOTER_ROWS);
	});

	test("routes state to the identity line and meters to the resource line", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme, "/home/u");

		expect(ids(line1.left)).toEqual(["pwd"]);
		expect(ids(line1.right)).toEqual(["branch", "worktree"]);
		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost", "tokens", "cache"]);
		expect(ids(line2.right)).toEqual(["model", "thinking"]);
	});

	test("puts an alert ahead of the statuses it rides with", () => {
		const statuses = new Map([
			[STATUS_KEYS.jobs, "▸ 1"],
			[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`],
		]);
		const [line1] = buildLines(fullSnapshot({ statuses }), fakeTheme, "/home/u");

		expect(ids(line1.right)).toEqual(["alert", "statuses", "branch"]);
	});

	test("draws the unpriced count beside the alert, above the location chips", () => {
		const usage = usageOf({ cost: 1.23, unpriced: 2, unpricedModels: [{ key: "a/b", records: 2 }] });
		const [line1, line2] = buildLines(fullSnapshot({ usage }), fakeTheme, "/home/u");

		// A decision, not a measurement: the count is line 1's, and the price is only a price.
		expect(ids(line1.right)).toEqual(["unpriced", "branch", "worktree"]);
		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost"]);
		expect(line2.left.find((segment) => segment.id === "cost")?.forms).toEqual(["$1.23"]);

		const statuses = new Map([[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`]]);
		const [withAlert] = buildLines(fullSnapshot({ usage, statuses }), fakeTheme, "/home/u");
		expect(ids(withAlert.right)).toEqual(["alert", "unpriced", "branch"]);
	});

	test("routes the page port to line 1 right, as one segment", () => {
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		const [line1, line2] = buildLines(fullSnapshot({ statuses }), fakeTheme, "/home/u");

		expect(ids(line1.right)).toEqual(["branch", "ports"]);
		expect(ids(line2.left)).not.toContain("statuses");
	});

	test("keeps the worktree chip off the alert slot", () => {
		const snapshot = fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, `${GLYPHS.worktree} smoke`]]) });
		const [line1, line2] = buildLines(snapshot, fakeTheme, "/home/u");

		expect(ids(line1.right)).toEqual(["branch", "worktree"]);
		expect(ids(line2.left)).not.toContain("statuses");
	});

	test("has no state slot when nothing is published", () => {
		const [line1] = buildLines(fullSnapshot({ statuses: new Map() }), fakeTheme, "/home/u");
		expect(ids(line1.right)).toEqual(["branch"]);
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
			"/home/u",
		);

		expect(ids(line2.left)).toEqual(["mode", "context", "window", "cost", "delegation", "tokens"]);
		const parent = line2.left.find((segment) => segment.id === "cost");
		const delegation = line2.left.find((segment) => segment.id === "delegation");
		expect(parent?.forms[0]).toBe("¥0.37");
		expect(delegation?.forms[0]).toBe("↳ 3 · ¥0.12");

		const [, fresh] = buildLines(fullSnapshot(), fakeTheme, "/home/u");
		expect(ids(fresh.left)).not.toContain("delegation");
	});

	test("adds the teammate name to the identity line and omits it when the team does not hold it", () => {
		const [named] = buildLines(fullSnapshot({ teammateName: "feature-refactor-session" }), fakeTheme, "/home/u");
		const [unnamed] = buildLines(fullSnapshot(), fakeTheme, "/home/u");

		expect(ids(named.left)).toEqual(["pwd", "teammate"]);
		expect(named.left.find((segment) => segment.id === "teammate")?.forms).toEqual([
			"[feature-refactor-session]",
			"[feature-refac…]",
		]);
		expect(ids(unnamed.left)).toEqual(["pwd"]);
	});

	test("omits the thinking segment for a non-reasoning model", () => {
		const [, line2] = buildLines(
			fullSnapshot({ model: { id: "gpt-4o", provider: "openai", reasoning: false } }),
			fakeTheme,
			"/home/u",
		);
		expect(ids(line2.right)).toEqual(["model"]);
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
			"/home/u",
		);

		const first = component.render(80);
		expect(first).toHaveLength(2);
		expect(first.join("\n")).toContain("~/repo/project");

		snapshot = fullSnapshot({ cwd: "/home/u/other" });
		expect(component.render(80).join("\n")).toContain("~/other");

		theme = fakeTheme;
		expect(component.render(80).join("\n")).not.toContain("accent");

		branchChanged?.();
		expect(renders).toBe(1);
		component.dispose?.();
		expect(unsubscribed).toBe(1);
	});
});
