import { describe, expect, test } from "bun:test";
import { GLYPHS, SEPARATORS, STATUS_KEYS } from "../../../lib/surface/tui/glyphs.ts";
import { fakeTheme, makeRecordingTheme, paintedRoles } from "../../../test/helpers/fakes.ts";
import { fullSnapshot, usageOf } from "../../../test/helpers/fixtures/footer.ts";
import { CONFIG } from "./config.ts";
import {
	alertSegment,
	branchSegment,
	cacheSegment,
	contextSegment,
	costSegment,
	delegationSegment,
	modelSegment,
	modeSegment,
	modesSegment,
	portsSegment,
	projectSegment,
	teammateSegment,
	thinkingSegment,
	tokensSegment,
	unpricedSegment,
	windowSegment,
	worktreeSegment,
} from "./render/segments.ts";

describe("footer segments", () => {
	test("names the repository as one bare word, cut to the label limit", () => {
		expect(projectSegment(fullSnapshot(), fakeTheme)).toBeNull();
		expect(projectSegment(fullSnapshot({ project: "my-pi-agent" }), fakeTheme)?.forms).toEqual(["my-pi-agent"]);

		const long = projectSegment(fullSnapshot({ project: "an-extremely-long-repository-name" }), fakeTheme);
		expect(long?.forms).toEqual(["an-extremely-long-repository-name", "an-extremely-…"]);
		expect(long?.separator).toBe(SEPARATORS.item);
		expect(long?.weight).toBe(3);
		expect(long?.droppable).toBe(true);
	});

	test("paints both forms in the branch's ink, and never in a bracket", () => {
		// A bracket is a person's mark on this bar, so the project wears none: what says it is a place is
		// its position, beside the branch, and its one quiet ink.
		const theme = makeRecordingTheme();
		const segment = projectSegment(fullSnapshot({ project: "an-extremely-long-repository-name" }), theme);

		// `meta` is the token the kit paints `muted`, the branch's own ink.
		expect(paintedRoles(theme, "an-extremely-long-repository-name")).toEqual(["muted"]);
		expect(paintedRoles(theme, "an-extremely-…")).toEqual(["muted"]);
		for (const form of segment?.forms ?? []) expect(form.includes("[") || form.includes("]")).toBe(false);
	});

	test("sanitizes a name it did not choose", () => {
		// The name is a directory's, so it is text this bar did not write: escape sequences and newlines
		// are collapsed before it can reach the terminal.
		expect(projectSegment(fullSnapshot({ project: "a\u001b[31mb\nc" }), fakeTheme)?.forms).toEqual(["a [31mb c"]);
	});

	test("marks a teammate as a join, and truncates the name and not the mark", () => {
		expect(teammateSegment(fullSnapshot(), fakeTheme)).toBeNull();
		const segment = teammateSegment(fullSnapshot({ teammateName: "feature-refactor-session" }), fakeTheme);

		expect(segment?.id).toBe("teammate");
		expect(segment?.forms).toEqual(["⋈ team feature-refactor-session", "⋈ team feature-refac…"]);
		expect(segment?.separator).toBe(SEPARATORS.item);

		// One ink on the mark and the name: two runs, one role, so the cell cannot read as two things.
		const theme = makeRecordingTheme();
		teammateSegment(fullSnapshot({ teammateName: "gavin" }), theme);
		expect(paintedRoles(theme, "⋈")).toEqual(["muted"]);
		expect(paintedRoles(theme, "team gavin")).toEqual(["muted"]);
	});

	test("shows the branch chip and marks a detached head as a warning", () => {
		expect(branchSegment(fullSnapshot({ branch: null }), fakeTheme)).toBeNull();
		expect(branchSegment(fullSnapshot(), fakeTheme)?.forms).toEqual([`${GLYPHS.branch} main`]);

		const theme = makeRecordingTheme();
		const detached = branchSegment(fullSnapshot({ branch: "detached" }), theme);
		expect(detached?.forms).toEqual([`${GLYPHS.detached} detached`]);
		expect(theme.calls).toContainEqual(["warning", GLYPHS.detached]);
		expect(theme.calls).toContainEqual(["warning", "detached"]);
	});

	test("carries the branch's counts in its own forms, and only a non-zero side", () => {
		const ahead = branchSegment(fullSnapshot({ tracking: { ahead: 2, behind: 0 } }), fakeTheme);
		// `+2` already says the upstream is level, so a `−0` would only spend columns on a zero.
		expect(ahead?.forms).toEqual([`${GLYPHS.branch} main +2`, `${GLYPHS.branch} main`]);

		const both = branchSegment(fullSnapshot({ tracking: { ahead: 2, behind: 3 } }), fakeTheme);
		// Both sides, then the one that survives alone, then the branch: the counts are the first rung
		// the chip gives up, so the place outlives them at every width.
		expect(both?.forms).toEqual([`${GLYPHS.branch} main +2 −3`, `${GLYPHS.branch} main +2`, `${GLYPHS.branch} main`]);

		const behind = branchSegment(fullSnapshot({ tracking: { ahead: 0, behind: 4 } }), fakeTheme);
		expect(behind?.forms).toEqual([`${GLYPHS.branch} main −4`, `${GLYPHS.branch} main`]);

		const level = branchSegment(fullSnapshot({ tracking: { ahead: 0, behind: 0 } }), fakeTheme);
		expect(level?.forms).toEqual([`${GLYPHS.branch} main`]);
	});

	test("draws no counts for a detached head, a branch with no upstream or an untracked read", () => {
		const detached = branchSegment(fullSnapshot({ branch: "detached", tracking: { ahead: 2, behind: 0 } }), fakeTheme);
		expect(detached?.forms).toEqual([`${GLYPHS.detached} detached`]);

		expect(branchSegment(fullSnapshot({ tracking: null }), fakeTheme)?.forms).toEqual([`${GLYPHS.branch} main`]);
	});

	test("paints the counts in the branch's own ink", () => {
		const theme = makeRecordingTheme();
		branchSegment(fullSnapshot({ tracking: { ahead: 2, behind: 0 } }), theme);

		// One role across the chip and its count: a count in another ink would read as a second fact.
		expect(paintedRoles(theme, `${GLYPHS.branch} main +2`)).toEqual([]);
		expect(paintedRoles(theme, `+2`)).toEqual(["muted"]);
		expect(paintedRoles(theme, `${GLYPHS.branch}`)).toEqual(["muted"]);
	});

	test("shrinks the worktree chip to its label, then its icon", () => {
		expect(worktreeSegment(fullSnapshot({ statuses: new Map() }), fakeTheme)).toBeNull();
		expect(worktreeSegment(fullSnapshot(), fakeTheme)?.forms).toEqual([`${GLYPHS.worktree} smoke`, GLYPHS.worktree]);
		expect(
			worktreeSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, GLYPHS.worktree]]) }), fakeTheme)?.forms,
		).toEqual([GLYPHS.worktree]);
	});

	test("reads the session's one port, widest form first", () => {
		const serving = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		const segment = portsSegment(fullSnapshot({ statuses: serving }), fakeTheme);

		expect(segment?.forms).toEqual([`${GLYPHS.http} 4780`, GLYPHS.http]);
		expect(segment?.separator).toBe(SEPARATORS.item);
	});

	test("has no port segment when nothing is serving", () => {
		expect(portsSegment(fullSnapshot({ statuses: new Map() }), fakeTheme)).toBeNull();
	});

	test("paints the glyph and the port as one ink", () => {
		// A cell with two colours in it reads as two things, and the port is one: a place the
		// session is holding, like the seat's `⚑ lead`. Green stays the worktree's.
		const theme = makeRecordingTheme();
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		portsSegment(fullSnapshot({ statuses }), theme);

		expect(theme.calls).toContainEqual(["accent", GLYPHS.http]);
		expect(theme.calls).toContainEqual(["accent", "4780"]);
		expect(theme.calls).not.toContainEqual(["success", GLYPHS.http]);
	});

	test("keeps the page port out of the mode slot", () => {
		const statuses = new Map([
			[STATUS_KEYS.http, `${GLYPHS.http} 4780`],
			[STATUS_KEYS.rewind, `${GLYPHS.rewind} 13`],
		]);

		expect(modesSegment(fullSnapshot({ statuses }), fakeTheme)?.forms).toEqual([
			`${GLYPHS.rewind} 13`,
			`${GLYPHS.rewind}13`,
		]);
	});

	test("keeps an alert out of the mode slot", () => {
		const statuses = new Map([
			[STATUS_KEYS.jobs, "▸ 1"],
			[STATUS_KEYS.jobsFailure, "✗ 1"],
		]);

		expect(alertSegment(fullSnapshot({ statuses }), fakeTheme)?.forms).toEqual(["✗ 1", "✗1"]);
		expect(modesSegment(fullSnapshot({ statuses }), fakeTheme)?.forms).toEqual(["▸ 1", "▸1"]);
	});

	test("orders the mode slot by key", () => {
		const ordered = modesSegment(
			fullSnapshot({
				statuses: new Map([
					["zeta", "Z"],
					["alpha", "A"],
				]),
			}),
			fakeTheme,
		);
		expect(ordered?.forms[0]).toBe("A · Z");
	});

	test("draws the plan mode in warning, whatever the chip carries", () => {
		const theme = makeRecordingTheme();
		const themed = `\x1b[33m${GLYPHS.plan} plan · add-rate-limiting\x1b[39m`;
		const plan = modeSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.planMode, themed]]) }), theme);
		expect(plan?.forms).toEqual([`${GLYPHS.plan} plan`, GLYPHS.plan]);
		expect(theme.calls).toContainEqual(["warning", `${GLYPHS.plan} plan`]);

		const wechat = modesSegment(
			fullSnapshot({ statuses: new Map([[STATUS_KEYS.wechat, `${GLYPHS.wechat} wechat`]]) }),
			fakeTheme,
		);
		expect(wechat?.forms).toEqual([`${GLYPHS.wechat} wechat`, GLYPHS.wechat]);
	});

	test("names auto in meta when no plan chip is published", () => {
		const theme = makeRecordingTheme();
		expect(modeSegment(fullSnapshot({ statuses: new Map() }), fakeTheme)?.forms).toEqual([`${GLYPHS.autoMode} auto`]);

		modeSegment(fullSnapshot({ statuses: new Map() }), theme);
		expect(theme.calls).toContainEqual(["muted", `${GLYPHS.autoMode} auto`]);
	});

	test("has no status slot when every status is routed elsewhere", () => {
		expect(modesSegment(fullSnapshot({ statuses: new Map() }), fakeTheme)).toBeNull();
		expect(
			modesSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, GLYPHS.worktree]]) }), fakeTheme),
		).toBeNull();
		expect(modesSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.http, GLYPHS.http]]) }), fakeTheme)).toBeNull();
	});

	test("steps the context gauge down through its widths and colors by severity", () => {
		const segment = contextSegment(fullSnapshot(), fakeTheme);
		expect(segment.forms).toHaveLength(4);
		expect(segment.forms[0]).toContain("62%");
		expect(segment.forms[0]).toContain("▰");
		expect(segment.forms[3]).toBe("62%");

		const unknown = contextSegment(
			fullSnapshot({ context: { tokens: null, contextWindow: 200000, percent: null } }),
			fakeTheme,
		);
		expect(unknown.forms).toEqual(["?"]);

		const theme = makeRecordingTheme();
		contextSegment(fullSnapshot({ context: { tokens: 190000, contextWindow: 200000, percent: 95 } }), theme);
		expect(theme.calls).toContainEqual(["error", "95%"]);
	});

	test("gives the meter the one weight above every fact", () => {
		// The ladder is decoration around a number that never drops: `reduceOnce` spends the
		// highest weight first, so this is the one weight above `cache`'s 5.
		expect(contextSegment(fullSnapshot(), fakeTheme).weight).toBe(CONFIG.gaugeShape);
		expect(CONFIG.gaugeShape).toBeGreaterThan(5);
	});

	test("shows the context window only when it is known", () => {
		expect(
			windowSegment(fullSnapshot({ context: { tokens: null, contextWindow: 0, percent: null } }), fakeTheme),
		).toBeNull();
		expect(windowSegment(fullSnapshot(), fakeTheme)?.forms).toEqual(["/200k"]);
	});

	test("shows the session cost in the configured currency", () => {
		expect(costSegment(fullSnapshot({ usage: usageOf() }), fakeTheme)).toBeNull();
		expect(costSegment(fullSnapshot(), fakeTheme)?.forms).toEqual(["$0.31"]);
		expect(costSegment(fullSnapshot({ currency: { code: "CNY", decimals: 2 } }), fakeTheme)?.forms).toEqual(["¥0.31"]);
		// What the session spent is a reading, not a warning: the count of records nothing could
		// price is a separate segment on the identity line, so this one never wears `warn`.
		const theme = makeRecordingTheme();
		costSegment(fullSnapshot(), theme);
		expect(theme.calls).toContainEqual(["muted", "$0.31"]);
	});

	test("draws the unpriced records as their own segment, never inside the price", () => {
		const two = usageOf({ cost: 1.23, unpriced: 2, unpricedModels: [{ key: "a/b", records: 2 }] });
		const segment = unpricedSegment(fullSnapshot({ usage: two }), fakeTheme);

		expect(segment?.id).toBe("unpriced");
		expect(segment?.forms).toEqual(["2 unpriced", `${GLYPHS.unknown}2`]);
		// It may shrink to the mark and never to silence.
		expect(segment?.droppable).toBe(false);
		expect(costSegment(fullSnapshot({ usage: two }), fakeTheme)?.forms).toEqual(["$1.23"]);

		// A session where nothing could be priced has no price at all; the count is the line's fact.
		const silent = fullSnapshot({ usage: usageOf({ unpriced: 1, unpricedModels: [{ key: "a/b", records: 1 }] }) });
		expect(costSegment(silent, fakeTheme)).toBeNull();
		expect(unpricedSegment(silent, fakeTheme)?.forms[0]).toBe("1 unpriced");
		expect(unpricedSegment(fullSnapshot(), fakeTheme)).toBeNull();
	});

	test("rolls up the child runs beside the session cost", () => {
		const zero = usageOf();
		expect(delegationSegment(fullSnapshot(), fakeTheme)).toBeNull();

		const segment = delegationSegment(
			fullSnapshot({
				delegation: { runs: 3, usage: { ...zero, input: 4000, cost: 0.12 } },
				currency: { code: "CNY", decimals: 2 },
			}),
			fakeTheme,
		);
		expect(segment?.forms).toEqual(["↳3 · ¥0.12", "↳ ¥0.12", "↳3", "↳"]);

		const unpriced = delegationSegment(
			fullSnapshot({ delegation: { runs: 2, usage: zero }, currency: { code: "CNY", decimals: 2 } }),
			fakeTheme,
		);
		expect(unpriced?.forms).toEqual(["↳2 · ¥0.00", "↳ ¥0.00", "↳2", "↳"]);
	});

	test("reads the money family at one ink level", () => {
		const theme = makeRecordingTheme();
		const zero = usageOf();
		delegationSegment(fullSnapshot({ delegation: { runs: 3, usage: { ...zero, input: 4000, cost: 0.12 } } }), theme);

		// The total is the family's brightest member; the breakdown beside it is a step quieter,
		// including the cache rate, which is the reason the bill is small.
		expect(theme.calls).toContainEqual(["dim", "↳3 · $0.12"]);
		expect(theme.calls).not.toContainEqual(["muted", "↳3 · $0.12"]);
	});

	test("omits zero token directions and the whole meter when empty", () => {
		expect(tokensSegment(fullSnapshot({ usage: usageOf() }), fakeTheme)).toBeNull();
		expect(tokensSegment(fullSnapshot({ usage: usageOf({ input: 42000 }) }), fakeTheme)?.forms).toEqual(["↑42k"]);
	});

	test("shows cache tokens and a hit rate only when something was cached", () => {
		const cached = cacheSegment(
			fullSnapshot({
				usage: usageOf({ cacheRead: 96000 }),
				cacheHitRate: 87,
			}),
			fakeTheme,
		);
		expect(cached?.forms).toEqual(["R96k CH 87%"]);

		const noRate = cacheSegment(
			fullSnapshot({
				usage: usageOf({ cacheRead: 96000 }),
				cacheHitRate: null,
			}),
			fakeTheme,
		);
		expect(noRate?.forms).toEqual(["R96k"]);

		expect(
			cacheSegment(
				fullSnapshot({
					usage: usageOf({ input: 100 }),
					cacheHitRate: 0,
				}),
				fakeTheme,
			),
		).toBeNull();
	});

	test("qualifies the model with its provider only when there are several", () => {
		expect(modelSegment(fullSnapshot({ model: undefined }), fakeTheme).forms).toEqual(["no model"]);
		expect(modelSegment(fullSnapshot({ providerCount: 1 }), fakeTheme).forms).toEqual(["opus-4.5", "opus-4.5"]);
		expect(modelSegment(fullSnapshot({ providerCount: 2 }), fakeTheme).forms).toEqual([
			"(anthropic) opus-4.5",
			"opus-4.5",
		]);
	});

	test("does not repeat a provider its model id already names", () => {
		const deepseek = fullSnapshot({
			providerCount: 2,
			model: { id: "deepseek-v4-pro", provider: "deepseek", reasoning: true },
		});
		expect(modelSegment(deepseek, fakeTheme).forms).toEqual(["deepseek-v4-pro", "deepseek-v4-pro"]);

		// A provider the id does not name still earns its parenthetical.
		const routed = fullSnapshot({
			providerCount: 2,
			model: { id: "gpt-5", provider: "azure", reasoning: true },
		});
		expect(modelSegment(routed, fakeTheme).forms[0]).toBe("(azure) gpt-5");
	});

	test("shows the thinking level for a reasoning model only, in its own theme token", () => {
		expect(
			thinkingSegment(fullSnapshot({ model: { id: "gpt-4o", provider: "openai", reasoning: false } }), fakeTheme),
		).toBeNull();

		const theme = makeRecordingTheme();
		const off = thinkingSegment(fullSnapshot({ thinkingLevel: null }), theme);
		expect(off?.forms).toEqual(["off"]);
		expect(theme.calls).toContainEqual(["thinkingOff", "off"]);

		const high = makeRecordingTheme();
		thinkingSegment(fullSnapshot(), high);
		expect(high.calls).toContainEqual(["thinkingHigh", "high"]);
	});

	test("colors a missing model as muted and the model as accent", () => {
		const missing = makeRecordingTheme();
		modelSegment(fullSnapshot({ model: undefined }), missing);
		expect(missing.calls).toContainEqual(["muted", "no model"]);

		const model = makeRecordingTheme();
		modelSegment(fullSnapshot(), model);
		expect(model.calls).toContainEqual(["accent", "opus-4.5"]);
	});
});
