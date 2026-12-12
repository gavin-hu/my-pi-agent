import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS, SEPARATORS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { fullSnapshot, usageOf } from "../../../../../test/helpers/fixtures/footer.ts";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import type { StatusSnapshot } from "./types.ts";
import { snapshotKey } from "./render/key.ts";
import { renderLine } from "./render/layout.ts";
import { buildLines } from "./render/lines.ts";

describe("the repaint key", () => {
	/**
	 * Leaves whose change reaches no bar line, with the reason it does not.
	 *
	 * Every other leaf of `StatusSnapshot` moves the key and the painted lines, so a field
	 * added to the snapshot is covered by this test or has to be justified in one sentence.
	 */
	const REACHES_NO_LINE: ReadonlyMap<string, string> = new Map([
		["model.provider", "the bar names the model's id; the provider is the unpriced notice's to say"],
		["context.tokens", "the bar draws `context.percent`; the raw token count is not printed"],
		["usage.unpricedModels", "the bar counts the unpriced records; the model names are the notice's"],
		["delegation.usage.input", "the delegation segment rolls up runs and spend, not the child's token split"],
		["delegation.usage.output", "the delegation segment rolls up runs and spend, not the child's token split"],
		["delegation.usage.cacheRead", "the delegation segment rolls up runs and spend, not the child's token split"],
		["delegation.usage.cacheWrite", "the delegation segment rolls up runs and spend, not the child's token split"],
		["delegation.usage.unpriced", "a child run's unpriced count stays on the ledger; the segment draws runs and spend"],
		[
			"delegation.usage.unpricedModels",
			"a child run's unpriced models stay on the ledger; the segment draws runs and spend",
		],
	]);

	const painted = (snapshot: StatusSnapshot): string =>
		buildLines(snapshot, fakeTheme)
			.map((line) => renderLine(line, 100, fakeTheme))
			.join("\n");

	/** Every leaf of `value`, as the path that names it. */
	function leaves(value: unknown, path: string[], out: string[][]): void {
		if (value === null || value === undefined || typeof value !== "object" || value instanceof Map) {
			out.push(path);
			return;
		}
		if (Array.isArray(value)) {
			if (value.length === 0) {
				out.push(path);
				return;
			}
			value.forEach((entry, at) => leaves(entry, [...path, String(at)], out));
			return;
		}
		for (const [key, entry] of Object.entries(value)) leaves(entry, [...path, key], out);
	}

	/**
	 * The same value, changed in a way its kind allows.
	 *
	 * A number moves by a tenth — `+1` on 124000 tokens changes nothing a reader can see —
	 * a string gains a character, a map gains an entry, a boolean flips.
	 */
	function perturbed(value: unknown): unknown {
		if (typeof value === "number") return value + Math.max(1, Math.ceil(Math.abs(value) / 10));
		if (typeof value === "string") return `${value}x`;
		if (typeof value === "boolean") return !value;
		if (value instanceof Map) return new Map([...value, ["extra", "1"]]);
		if (Array.isArray(value)) return [...value, "x"];
		if (value === null || value === undefined) return "x";
		if (typeof value === "object") {
			const record = value as Record<string, unknown>;
			const first = Object.keys(record)[0];
			if (first === undefined) return { extra: 1 };
			return { ...record, [first]: perturbed(record[first]) };
		}
		return "x";
	}

	/** A copy of `value` with the leaf at `path` perturbed. */
	function withPerturbed(value: unknown, path: readonly string[]): unknown {
		const head = path[0];
		if (head === undefined) return perturbed(value);
		const rest = path.slice(1);
		if (Array.isArray(value)) {
			const copy = [...value];
			const at = Number(head);
			copy[at] = withPerturbed(copy[at], rest);
			return copy;
		}
		if (value instanceof Map) return perturbed(value);
		const record = value as Record<string, unknown>;
		return { ...record, [head]: withPerturbed(record[head], rest) };
	}

	test("carries every field of the snapshot, and each one reaches the bar", () => {
		// Delegated work is non-zero here so the segment that reports it is on the bar: with
		// `runs: 0` the segment hides, and four of its leaves could not be judged at all.
		const snapshot = fullSnapshot({
			// Joined, so the mail count is a leaf the walk can judge: without a roster name the badge is
			// absent by design and `mail` would reach no line.
			teammateName: "gavin",
			delegation: { runs: 2, usage: usageOf({ input: 1000, output: 500, cacheRead: 2000, cost: 0.05 }) },
			// A tracked branch, so both counts are leaves the walk can perturb: with `null` there is no
			// number to move, and a field that only ever held nothing would not be judged at all.
			tracking: { ahead: 1, behind: 0 },
		});
		const baselineKey = snapshotKey(snapshot);
		const baselineLines = painted(snapshot);
		const paths: string[][] = [];
		leaves(snapshot, [], paths);
		expect(paths.length).toBeGreaterThan(20);

		// Collected, not asserted one at a time: a run reports every leaf that is missing from
		// the key or from the bar, which is the list a reader has to act on.
		const unkeyed: string[] = [];
		const unpainted: string[] = [];
		for (const path of paths) {
			const label = path.join(".");
			const changed = withPerturbed(snapshot, path) as StatusSnapshot;
			if (snapshotKey(changed) === baselineKey) unkeyed.push(label);
			if (painted(changed) === baselineLines) unpainted.push(label);
		}
		expect(unkeyed).toEqual([]);
		expect(unpainted.filter((label) => !REACHES_NO_LINE.has(label))).toEqual([]);

		// An allowlist entry that names no leaf is a stale excuse: the snapshot's shape is
		// what this test walks, so a path it never saw cannot be justified.
		const known = new Set(paths.map((path) => path.join(".")));
		expect([...REACHES_NO_LINE.keys()].filter((path) => !known.has(path))).toEqual([]);
	});

	test("serves a repeat frame and rebuilds when the snapshot moves", () => {
		const cache = new RenderCache();
		let built = 0;
		const build = (): string[] => {
			built += 1;
			return [String(built)];
		};
		const key = (snapshot: StatusSnapshot): string => snapshotKey(snapshot);
		const first = cache.keyed([100, fakeTheme, key(fullSnapshot())], build);
		expect(cache.keyed([100, fakeTheme, key(fullSnapshot())], build)).toBe(first);
		expect(built).toBe(1);
		cache.keyed([100, fakeTheme, key(fullSnapshot({ usage: usageOf({ cost: 0.32 }) }))], build);
		expect(built).toBe(2);
	});
});

describe("line layout", () => {
	const WIDTHS = [100, 80, 60, 40, 24, 16];
	const render = (width: number, snapshot = fullSnapshot()): string[] =>
		buildLines(snapshot, fakeTheme).map((line) => renderLine(line, width, fakeTheme));

	test("a line that fits keeps its padding and never takes the truncation path", () => {
		// The fit path returns the assembled line: padded to the width, no ellipsis. It is
		// the branch that matters — `truncateToWidth` walks the string character by
		// character, so reaching it on a line that already fits cost a frame's worth of
		// work on every repaint. Row 2 is the line that has two zones at every width.
		const [, line2] = buildLines(fullSnapshot(), fakeTheme);
		const rendered = renderLine(line2, 200, fakeTheme);
		expect(visibleWidth(rendered)).toBe(200);
		expect(rendered).not.toContain("…");
	});

	test("anchors the place at the left and right-aligns the news", () => {
		// The split is what keeps the bar still: a fact arriving on the right grows the zone
		// towards the margin, so the place never moves, and the place is anchored at column 0.
		const statuses = new Map([
			[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`],
			[STATUS_KEYS.worktree, `${GLYPHS.worktree} smoke`],
		]);
		const [line1] = buildLines(fullSnapshot({ statuses }), fakeTheme);
		const rendered = renderLine(line1, 100, fakeTheme);

		expect(visibleWidth(rendered)).toBe(100);
		expect(rendered).toContain(`${GLYPHS.branch} main`);
		expect(rendered).toContain(`${GLYPHS.worktree} smoke`);
		expect(rendered.endsWith(`${GLYPHS.jobsFailure} 1`)).toBe(true);
		expect(rendered.trimEnd().endsWith(`${GLYPHS.worktree} smoke`)).toBe(false);
	});

	test("renders every resource segment at full width", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme);
		const rendered = renderLine(line2, 100, fakeTheme);

		expect(visibleWidth(rendered)).toBeLessThanOrEqual(100);
		for (const text of ["62%", "$0.31", "R96k CH 87%", "opus-4.5", "high"]) {
			expect(rendered).toContain(text);
		}
		// The mode leads row 2 and never rides row 1: row 1 is the place, read as who and where rather
		// than as a state word.
		expect(rendered).toContain(`${GLYPHS.plan} plan`);
		expect(renderLine(line1, 100, fakeTheme)).not.toContain(`${GLYPHS.plan} plan`);
	});

	test("gives up the gauge's blocks before any fact on the resource line", () => {
		const [, line2] = buildLines(fullSnapshot(), fakeTheme);
		const cells = (line: string): number =>
			[...line].filter((cell) => cell === GLYPHS.gaugeFull || cell === GLYPHS.gaugeEmpty).length;
		const facts = ["62%", "/200k", "$0.31", "R96k CH 87%", "opus-4.5"];
		const kept = (width: number): { cells: number; missing: number } => {
			const line = renderLine(line2, width, fakeTheme);
			return { cells: cells(line), missing: facts.filter((fact) => !line.includes(fact)).length };
		};

		// At a width nothing can squeeze, the meter draws all ten blocks.
		expect(kept(400)).toEqual({ cells: 10, missing: 0 });

		// No width may lose a fact while the ladder is still full: the blocks are the picture of
		// the number beside them, so they are what a short bar spends first.
		for (let width = 12; width <= 120; width++) {
			if (kept(width).missing > 0) expect(kept(width).cells, `width ${String(width)}`).toBeLessThanOrEqual(5);
		}

		// And the ladder does step while every fact survives, which is the point of the order.
		const stepped = [...Array(109).keys()].map((offset) => 120 - offset).filter((width) => kept(width).missing === 0);
		expect(stepped.length).toBeGreaterThan(0);
		expect(Math.max(...stepped.map((width) => kept(width).cells))).toBe(10);
		expect(Math.min(...stepped.map((width) => kept(width).cells))).toBeLessThanOrEqual(5);
	});

	test("drops low-priority segments as the width shrinks", () => {
		const [, line2] = buildLines(fullSnapshot(), fakeTheme);
		const narrow = renderLine(line2, 40, fakeTheme);

		expect(visibleWidth(narrow)).toBeLessThanOrEqual(40);
		expect(narrow).toContain("62%");
		expect(narrow).not.toContain("R96k");
	});

	test("keeps the mode's word at the head of row 2 while it sheds facts", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme);

		// The mode is the one always-present cell of row 2, so it outlives every meter beside it; the
		// model closes the row and survives the width row 1 has no claim on.
		expect(renderLine(line2, 24, fakeTheme)).toContain(`${GLYPHS.plan} plan`);
		expect(renderLine(line1, 24, fakeTheme)).toContain(`${GLYPHS.branch} main`);
		expect(renderLine(line2, 24, fakeTheme)).toContain("opus-4.5");
	});

	test("keeps the page up as its glyph once the port stops fitting", () => {
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		// No directory to name, so the port is the cell the narrow bar is actually deciding about.
		const [line1] = buildLines(fullSnapshot({ statuses, cwd: "" }), fakeTheme);

		expect(renderLine(line1, 40, fakeTheme)).toContain(`${GLYPHS.http} 4780`);
		// Narrower than the port fits, but wide enough for the glyph: the bar still says a
		// page is up, and stops spending columns on the number.
		const narrow = renderLine(line1, 12, fakeTheme);
		expect(narrow).toContain(GLYPHS.http);
		expect(narrow).not.toContain("4780");
	});

	test("drops the page port before the branch it sits beside", () => {
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		const [line1] = buildLines(fullSnapshot({ statuses }), fakeTheme);
		const rendered = renderLine(line1, 8, fakeTheme);

		expect(rendered).toContain(`${GLYPHS.branch} main`);
		expect(rendered).not.toContain(GLYPHS.http);
	});

	test("drops tokens before cost", () => {
		const [, line2] = buildLines(fullSnapshot(), fakeTheme);
		const rendered = renderLine(line2, 40, fakeTheme);

		expect(rendered).toContain("$0.31");
		expect(rendered).not.toContain("↑42k");
	});

	test("never exceeds a very small width", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme);
		expect(visibleWidth(renderLine(line1, 8, fakeTheme))).toBeLessThanOrEqual(8);
		expect(visibleWidth(renderLine(line2, 8, fakeTheme))).toBeLessThanOrEqual(8);
	});

	test("never glues adjacent segments together as the width shrinks", () => {
		const [line1, line2] = buildLines(fullSnapshot(), fakeTheme);
		for (let width = 6; width <= 120; width++) {
			for (const line of [line1, line2]) {
				const rendered = renderLine(line, width, fakeTheme);
				expect(visibleWidth(rendered)).toBeLessThanOrEqual(width);
				expect(rendered).not.toMatch(
					new RegExp(`%[${GLYPHS.plan}${GLYPHS.worktree}${GLYPHS.branch}${GLYPHS.detached}]`),
				);
			}
		}
	});

	test("right-aligns a right-only line", () => {
		const spec = {
			left: [],
			right: [{ id: "model", text: "opus-4.5", shifts: [], drop: null, separator: "" }],
		};
		const rendered = renderLine(spec, 20, fakeTheme);

		expect(visibleWidth(rendered)).toBe(20);
		expect(rendered.endsWith("opus-4.5")).toBe(true);
		expect(rendered.startsWith(" ")).toBe(true);
	});

	test("reads row 1 as who and where, and row 2 as the state and the meters", () => {
		const snapshot = fullSnapshot({ teammateName: "gavin" });
		const [line1, line2] = buildLines(snapshot, fakeTheme);

		expect(renderLine(line1, 100, fakeTheme)).toContain(
			`${GLYPHS.joined} gavin${SEPARATORS.item}~/repo/project${SEPARATORS.item}${GLYPHS.branch} main`,
		);
		expect(renderLine(line1, 100, fakeTheme)).not.toContain(`${GLYPHS.plan} plan`);
		expect(renderLine(line2, 100, fakeTheme)).toContain(`${GLYPHS.plan} plan`);
	});

	test("keeps a failed job when the place sheds everything else", () => {
		const statuses = new Map([
			[STATUS_KEYS.planMode, `${GLYPHS.plan} plan`],
			[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure} 1`],
		]);
		const [line1] = buildLines(fullSnapshot({ statuses }), fakeTheme);
		const rendered = renderLine(line1, 8, fakeTheme);

		expect(rendered).toContain("✗1");
		expect(rendered).not.toContain("main");
	});

	test("counts wide characters correctly", () => {
		const [line1] = buildLines(fullSnapshot({ branch: "項目" }), fakeTheme);
		expect(visibleWidth(renderLine(line1, 6, fakeTheme))).toBeLessThanOrEqual(6);
	});

	test("returns one line with no newline", () => {
		const [line1] = buildLines(fullSnapshot(), fakeTheme);
		expect(renderLine(line1, 80, fakeTheme)).not.toContain("\n");
	});

	for (const width of WIDTHS) {
		test(`renders two non-empty lines that fit width ${width}`, () => {
			const lines = render(width);
			expect(lines).toHaveLength(2);
			for (const line of lines) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
				expect(visibleWidth(line)).toBeGreaterThan(0);
			}
			expect(lines[0]).toContain("main");
			expect(lines[1]).toContain("opus-4.5");
			if (width >= 60) {
				expect(lines[0]).toContain(`${GLYPHS.worktree} smoke`);
				expect(lines[1]).toContain("62%");
			}
		});
	}
});
