/**
 * The plan list a person reads: how old a row is, and what the screen does.
 *
 * The age and the notice the formatter words, and the component's own cases — its summary
 * line, its scrolling, its keys, and what a failed reload says.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { formatPlanIndex, PlanIndexComponent, relativeAge } from "./plan-index.ts";
import { formatSize } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type PlanSummary } from "./plans.ts";
import { fakeTheme as theme } from "../../../../test/helpers/fakes.ts";
import { fixedPlanDate } from "../../../../test/helpers/fixtures/plan.ts";
import { settle } from "../../../../test/helpers/process.ts";

describe("plan index — age and notice", () => {
	const NOW = fixedPlanDate().getTime();
	const DAY = 86_400_000;

	/**
	 * A summary for a plan modified `days` before NOW.
	 *
	 * A rows id is the plans path, so a case that overrides the title gets a file of its own: two rows
	 * sharing one path are one row to the cursor, and a nav case would silently test nothing.
	 */
	function summary(over: Partial<PlanSummary> = {}): PlanSummary {
		const file =
			over.title === undefined ? "2026-10-16-1030-add-rate-limiting" : over.title.toLowerCase().split(" ").join("-");
		return {
			path: `/home/u/.pi/agent/plans/a1f9c02/${file}.md`,
			relativePath: `~/.pi/agent/plans/a1f9c02/${file}.md`,
			title: "Add rate limiting",
			modified: NOW - 2 * DAY,
			bytes: 512,
			steps: { done: 3, total: 7 },
			state: "approved",
			...over,
		};
	}

	test("relativeAge reports today, days, months, and years", () => {
		expect(relativeAge(NOW, NOW)).toBe("today");
		expect(relativeAge(NOW - DAY, NOW)).toBe("1d ago");
		expect(relativeAge(NOW - 3 * DAY, NOW)).toBe("3d ago");
		expect(relativeAge(NOW - 45 * DAY, NOW)).toBe("1mo ago");
		expect(relativeAge(NOW - 400 * DAY, NOW)).toBe("1y ago");
	});

	test("relativeAge never reports a negative age for a future mtime", () => {
		expect(relativeAge(NOW + DAY, NOW)).toBe("today");
	});

	test("names the directory, a head per lane, and one line per plan under its lane", () => {
		const text = formatPlanIndex(
			[summary(), summary({ title: "Older plan", modified: NOW - 40 * DAY, steps: { done: 0, total: 2 } })],
			"~/.pi/agent/plans/a1f9c02",
		);
		const lines = text.split("\n");
		expect(lines[0]).toContain("Plans (2)");
		expect(lines[0]).toContain("~/.pi/agent/plans/a1f9c02");
		// The four lanes, in the order a reader asks for them, each with its count and its own rows.
		expect(lines.slice(1, 3)).toEqual(["  Unsigned (0)", "  Approved (2)"]);
		expect(lines[3]).toContain("Add rate limiting — 3/7 steps");
		expect(lines[3]?.startsWith("    2026-10-16-1030-add-rate-limiting.md — ")).toBe(true);
		expect(lines[4]).toContain("Older plan — 0/2 steps");
		expect(lines.slice(5)).toEqual(["  Closed (0)", "  Unrecorded (0)"]);
	});

	test("names the store's footprint and its oldest plan", () => {
		const text = formatPlanIndex(
			[summary(), summary({ title: "Older plan", modified: NOW - 40 * DAY, bytes: 2 * 1024 })],
			"~/.pi/agent/plans/a1f9c02",
			NOW,
		);
		const header = text.split("\n")[0] ?? "";
		// 512 B plus 2 kB, and the older of the two mtimes sets the age.
		expect(header).toContain("2.5 kB");
		expect(header).toContain("oldest 1mo ago");
	});

	test("reports a single plan's own size", () => {
		const header = formatPlanIndex([summary({ bytes: 68 })], "~/.pi/agent/plans/a1f9c02", NOW).split("\n")[0] ?? "";
		expect(header).toContain("Plans (1) — 68 B — oldest 2d ago");
	});

	test("says where plans go when there are none", () => {
		expect(formatPlanIndex([], "~/.pi/agent/plans/a1f9c02")).toBe(
			"No plans in ~/.pi/agent/plans/a1f9c02 yet. /plan <task> starts one.",
		);
	});

	test("states a closed plan's merge and the claims it left unproven", () => {
		const text = formatPlanIndex(
			[
				summary({
					state: "closed",
					steps: { done: 2, total: 2 },
					close: { merge: "6982455d7e1", unproven: 1, checks: 3 },
				}),
			],
			"~/.pi/agent/plans/a1f9c02",
		);
		expect(text).toContain("2/2 steps · closed 6982455 · 1/3 unproven");
	});

	test("reports a file it did not read as unknown steps and sanitizes a title", () => {
		const unknown = formatPlanIndex([summary({ steps: undefined, oversize: true })], "~/.pi/agent/plans/a1f9c02");
		expect(unknown).toContain("steps unknown");

		const dirty = formatPlanIndex([summary({ title: "bad\u0001title" })], "~/.pi/agent/plans/a1f9c02");
		expect(dirty).toContain("bad title");
		expect(dirty).not.toContain("\u0001");
	});
});

describe("plan index — screen", () => {
	const NOW = fixedPlanDate().getTime();
	const DAY = 86_400_000;

	/**
	 * A summary for a plan modified `days` before NOW.
	 *
	 * A rows id is the plans path, so a case that overrides the title gets a file of its own: two rows
	 * sharing one path are one row to the cursor, and a nav case would silently test nothing.
	 */
	function summary(over: Partial<PlanSummary> = {}): PlanSummary {
		const file =
			over.title === undefined ? "2026-10-16-1030-add-rate-limiting" : over.title.toLowerCase().split(" ").join("-");
		return {
			path: `/home/u/.pi/agent/plans/a1f9c02/${file}.md`,
			relativePath: `~/.pi/agent/plans/a1f9c02/${file}.md`,
			title: "Add rate limiting",
			modified: NOW - 2 * DAY,
			bytes: 512,
			steps: { done: 3, total: 7 },
			state: "approved",
			...over,
		};
	}

	function harness(
		options: { summaries?: readonly PlanSummary[]; reload?: () => Promise<readonly PlanSummary[]> } = {},
	) {
		const selected: PlanSummary[] = [];
		let closed = 0;
		const component = new PlanIndexComponent({
			summaries: options.summaries ?? [summary(), summary({ title: "Older plan", modified: NOW - 40 * DAY })],
			dir: "~/.pi/agent/plans/a1f9c02",
			theme,
			now: () => NOW,
			onSelect: (plan) => selected.push(plan),
			onClose: () => {
				closed += 1;
			},
			reload: options.reload ?? (async () => options.summaries ?? []),
			requestRender: () => {},
			viewportRows: () => 24,
		});
		return {
			component,
			selected,
			closeCount: () => closed,
			text: (width = 80): string => component.render(width).join("\n"),
			input: (data: string): void => component.handleInput(data),
			mouse: (delta: number): unknown => component.handleMouse({ type: "wheel", wheelDelta: delta } as never),
		};
	}

	test("lists plans with step progress and age, newest first", () => {
		const h = harness();
		expect(h.text()).toContain("❯ Add rate limiting");
		expect(h.text()).toContain("3/7 steps · 2d ago");
		expect(h.text()).toContain("Older plan");
		expect(h.text()).toContain("1mo ago");
	});

	test("shows the focused plan's handle and size, not a path the header repeats", () => {
		const h = harness();
		expect(h.text()).toContain("2026-10-16-1030-add-rate-limiting.md · 512 B");
		// The stem is the handle, and the size is the fact the row above does not carry.
		// Five rows and a detail row: the header already names the store.
		expect(h.text()).not.toContain("~/.pi/agent/plans/a1f9c02/2026");
	});

	test("names the four lanes in the strip, and the lane's own footprint on the rule", () => {
		const text = harness().text();
		const [rule] = text.split("\n");

		expect(text).toContain("Unsigned 0 · Approved 2 · Closed 0 · Unrecorded 0");
		// Both plans are approved, so this lane's figure is also the store's — which is exactly why the
		// old case, asserting `1.0 kB` over one render, could not tell a lane's size from a store's.
		expect(rule).toContain("Plans · Approved");
		expect(rule).toContain(formatSize(512 + 512));
		// The age is the notice's fact: the strip spends the summary row on what the tabs count.
		expect(text).not.toContain("oldest");
	});

	test("moves the footprint with the tab, and the store's total stays on the notice's line", () => {
		// Two lanes, two sizes (#1381): the figure belongs to the lane the rule names, so the tab it is
		// not on cannot print it. Before, both tabs read the store's total.
		const rows = [
			summary({ bytes: 512 }),
			summary({ title: "Older plan", modified: NOW - 40 * DAY, state: "unsigned", bytes: 256 }),
		];
		const h = harness({ summaries: rows });

		// The board opens on the first lane with a row, which is `Unsigned`, holding the 256-byte plan.
		expect(h.text().split("\n")[0]).toContain(formatSize(256));
		h.input("\t");
		const [rule] = h.text().split("\n");
		expect(rule).toContain("Plans · Approved");
		expect(rule).toContain(formatSize(512));
		expect(rule).not.toContain(formatSize(256));
		// The store's 768 bytes is the notice's figure, and the notice's line names the store.
		expect(formatPlanIndex(rows, "~/.pi/agent/plans/a1f9c02")).toContain(formatSize(512 + 256));
	});

	test("shows an empty state", () => {
		expect(harness({ summaries: [] }).text()).toContain("No plans yet");
	});

	test("stays within the width", () => {
		const h = harness();
		for (const width of [80, 40, 20, 12, 6, 1]) {
			for (const line of h.component.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});

	test("fits a long list and its footer inside the terminal", () => {
		const many = Array.from({ length: 30 }, (_, index) => summary({ title: `Plan ${index}` }));
		const lines = harness({ summaries: many }).component.render(80);
		// Header, summary, 15 rows, range, detail, hint, and closing rule — exactly 24.
		expect(lines).toHaveLength(24);
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
	});

	test("a short list leaves the footer visible below the rows", () => {
		const lines = harness().component.render(80);
		expect(lines.length).toBeLessThanOrEqual(24);
	});

	test("scrolls its range row when the plans overflow", () => {
		const many = Array.from({ length: 30 }, (_, index) => summary({ title: `Plan ${index}` }));
		expect(harness({ summaries: many }).text()).toMatch(/1–\d+ of 30/);
	});

	test("moves the selection with j/k and the wheel", () => {
		const h = harness();
		h.input("j");
		expect(h.text()).toContain("❯ Older plan");
		h.mouse(1);
		expect(h.text()).toContain("❯ Older plan");
		h.input("k");
		expect(h.text()).toContain("❯ Add rate limiting");
	});

	test("g and G jump to the ends", () => {
		const many = Array.from({ length: 20 }, (_, index) => summary({ title: `Plan ${index}` }));
		const h = harness({ summaries: many });
		h.input("G");
		expect(h.text()).toContain("❯ Plan 19");
		h.input("g");
		expect(h.text()).toContain("❯ Plan 0");
	});

	test("closes on Escape", () => {
		const h = harness();
		h.input("\x1b");
		expect(h.closeCount()).toBe(1);
	});

	test("Enter hands the focused plan to the caller", () => {
		const h = harness();
		h.input("j");
		h.input("\r");
		expect(h.selected.map((plan) => plan.title)).toEqual(["Older plan"]);
	});

	test("Enter with no plans selects nothing", () => {
		const h = harness({ summaries: [] });
		h.input("\r");
		expect(h.selected).toEqual([]);
	});

	test("r reloads the rows and reports an empty directory", async () => {
		const h = harness({ reload: async () => [] });
		h.input("r");
		await settle();
		expect(h.text()).toContain("No plans yet");
	});

	test("a failed reload reports the reason instead of throwing", async () => {
		const h = harness({
			reload: async () => {
				throw new Error("permission denied");
			},
		});
		h.input("r");
		await settle();
		expect(h.text()).toContain("Could not read the plans directory: permission denied");
	});
});
