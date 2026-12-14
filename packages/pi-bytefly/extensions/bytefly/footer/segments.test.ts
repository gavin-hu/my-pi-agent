import { describe, expect, test } from "bun:test";
import { GLYPHS, SEPARATORS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { fakeTheme, makeRecordingTheme, paintedRoles } from "../../../../../test/helpers/fakes.ts";
import { formsOf, fullSnapshot, usageOf } from "../../../../../test/helpers/fixtures/footer.ts";
import { LADDER } from "./config.ts";
import {
	alertSegment,
	branchSegment,
	costSegment,
	cwdSegment,
	delegationSegment,
	mailSegment,
	modeSegment,
	modesSegment,
	portsSegment,
	teammateSegment,
	unpricedSegment,
	worktreeSegment,
} from "./render/segments.ts";
import { chipLabel, spacedStatus, tightenStatus } from "./render/status.ts";

describe("footer segments", () => {
	test("anchors the session's directory at `~` and spends its head, not its tail", () => {
		// No directory, no cell: the row then reads `⚑ gavin · ⎇ main` rather than an empty pair.
		expect(cwdSegment(fullSnapshot({ cwd: "" }), fakeTheme)).toBeNull();

		const under = cwdSegment(fullSnapshot({ cwd: "/home/u/repo/project" }), fakeTheme);
		expect(under?.id).toBe("cwd");
		expect(formsOf(under)).toEqual(["~/repo/project", "~/project"]);
		expect(under?.separator).toBe(SEPARATORS.item);
		// One shortening here — the path has two segments — and then the cell: the head is spent, the
		// tail kept, and the path leaves only once every place beside it has gone.
		expect(under?.shifts).toEqual([{ text: "~/project", rung: LADDER.pathHead }]);
		expect(under?.drop).toBe(LADDER.path);

		// Outside home the anchor is `..`: one mark for "not below the home", never a chain of them.
		expect(formsOf(cwdSegment(fullSnapshot({ cwd: "/tmp/scratch" }), fakeTheme))).toEqual([
			"../tmp/scratch",
			"../scratch",
		]);
	});

	test("paints every form in the branch's quiet ink, and never in a bracket", () => {
		// What says this cell is a place is its position and its ink, not a mark: the vocabulary spends
		// no glyph on the path, and the tail is not brightened to `label` — one fact, one ink.
		const theme = makeRecordingTheme();
		const segment = cwdSegment(fullSnapshot({ cwd: "/home/u/repo/project" }), theme);

		expect(paintedRoles(theme, "~/repo/project")).toEqual(["muted"]);
		expect(paintedRoles(theme, "~/project")).toEqual(["muted"]);
		for (const form of formsOf(segment) ?? []) expect(form.includes("[") || form.includes("]")).toBe(false);
	});

	test("sanitizes a path it did not choose", () => {
		// A directory is a file-system fact, so escape sequences and newlines are collapsed before they
		// can reach the terminal — and before the ladder splits them into segments.
		expect(formsOf(cwdSegment(fullSnapshot({ cwd: "/a\u001b[31mb\nc" }), fakeTheme))).toEqual(["../a [31mb c"]);
	});

	test("draws the name with the mark its state earns, and never cuts the name", () => {
		expect(teammateSegment(fullSnapshot(), fakeTheme)).toBeNull();

		// On the team, not in the seat: the join mark, then the exact name — an address is not truncated.
		const joined = teammateSegment(fullSnapshot({ teammateName: "feature-refactor-session" }), fakeTheme);
		expect(joined?.id).toBe("teammate");
		// One form only: the name is never cut, and a mark with no name is not a cell.
		expect(formsOf(joined)).toEqual([`${GLYPHS.joined} feature-refactor-session`]);
		expect(joined?.separator).toBe(SEPARATORS.item);
		// No step to the mark: a mark with no name is the subjectless cell the gate above refuses.
		expect(joined?.shifts).toEqual([]);
		expect(joined?.drop).toBe(LADDER.teammateCell);

		// In the seat: the flag replaces the mark, and the seat is stated here rather than on row 2.
		const seatStatus = new Map([[STATUS_KEYS.leadMode, `${GLYPHS.lead} lead`]]);
		const seat = teammateSegment(fullSnapshot({ teammateName: "gavin", statuses: seatStatus }), fakeTheme);
		expect(formsOf(seat)).toEqual([`${GLYPHS.lead} gavin`]);

		// A seat with no peer name draws nothing at all: a mark with no subject is not a cell, and the bar
		// speaks for the seat only beside the name of the session holding it.
		expect(teammateSegment(fullSnapshot({ statuses: seatStatus }), fakeTheme)).toBeNull();
	});

	test("paints the seat and the name in their own inks, because they are two facts", () => {
		const theme = makeRecordingTheme();
		const seatStatus = new Map([[STATUS_KEYS.leadMode, `${GLYPHS.lead} lead`]]);
		teammateSegment(fullSnapshot({ teammateName: "gavin", statuses: seatStatus }), theme);

		// The seat is a place the session chose (accent); the name is a place on the row (muted).
		expect(paintedRoles(theme, GLYPHS.lead)).toEqual(["accent"]);
		expect(paintedRoles(theme, "gavin")).toEqual(["muted"]);
	});

	test("shows the branch chip and marks a detached head as a warning", () => {
		expect(branchSegment(fullSnapshot({ branch: null }), fakeTheme)).toBeNull();
		expect(formsOf(branchSegment(fullSnapshot(), fakeTheme))).toEqual([`${GLYPHS.branch} main`]);

		const theme = makeRecordingTheme();
		const detached = branchSegment(fullSnapshot({ branch: "detached" }), theme);
		expect(formsOf(detached)).toEqual([`${GLYPHS.detached} detached`]);
		expect(theme.calls).toContainEqual(["warning", GLYPHS.detached]);
		expect(theme.calls).toContainEqual(["warning", "detached"]);
	});

	test("carries the branch's counts in its own forms, and only a non-zero side", () => {
		const ahead = branchSegment(fullSnapshot({ tracking: { ahead: 2, behind: 0 } }), fakeTheme);
		// `+2` already says the upstream is level, so a `−0` would only spend columns on a zero.
		expect(formsOf(ahead)).toEqual([`${GLYPHS.branch} main +2`, `${GLYPHS.branch} main`]);

		const both = branchSegment(fullSnapshot({ tracking: { ahead: 2, behind: 3 } }), fakeTheme);
		// Both sides, then the one that survives alone, then the branch: the counts are the first rung
		// the chip gives up, so the place outlives them at every width.
		expect(formsOf(both)).toEqual([`${GLYPHS.branch} main +2 −3`, `${GLYPHS.branch} main +2`, `${GLYPHS.branch} main`]);

		const behind = branchSegment(fullSnapshot({ tracking: { ahead: 0, behind: 4 } }), fakeTheme);
		expect(formsOf(behind)).toEqual([`${GLYPHS.branch} main −4`, `${GLYPHS.branch} main`]);

		const level = branchSegment(fullSnapshot({ tracking: { ahead: 0, behind: 0 } }), fakeTheme);
		expect(formsOf(level)).toEqual([`${GLYPHS.branch} main`]);
	});

	test("draws no counts for a detached head, a branch with no upstream or an untracked read", () => {
		const detached = branchSegment(fullSnapshot({ branch: "detached", tracking: { ahead: 2, behind: 0 } }), fakeTheme);
		expect(formsOf(detached)).toEqual([`${GLYPHS.detached} detached`]);

		expect(formsOf(branchSegment(fullSnapshot({ tracking: null }), fakeTheme))).toEqual([`${GLYPHS.branch} main`]);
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
		expect(formsOf(worktreeSegment(fullSnapshot(), fakeTheme))).toEqual([`${GLYPHS.worktree} smoke`, GLYPHS.worktree]);
		// A hand that wrote the chip tight still gets its name drawn: the space is the bar's, and the
		// reader that takes the mark keeps the word behind it.
		expect(
			formsOf(
				worktreeSegment(
					fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, `${GLYPHS.worktree}smoke`]]) }),
					fakeTheme,
				),
			),
		).toEqual([`${GLYPHS.worktree} smoke`, GLYPHS.worktree]);
		expect(
			formsOf(
				worktreeSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.worktree, GLYPHS.worktree]]) }), fakeTheme),
			),
		).toEqual([GLYPHS.worktree]);

		// A worktree is where the session is, not something that went right: the chip wears the places'
		// one quiet ink, and `ok` stays a verdict no cell on this row claims.
		const theme = makeRecordingTheme();
		worktreeSegment(fullSnapshot(), theme);
		expect(theme.calls).toContainEqual(["muted", GLYPHS.worktree]);
		expect(theme.calls).toContainEqual(["muted", "smoke"]);
		expect(theme.calls).not.toContainEqual(["success", GLYPHS.worktree]);
	});

	test("reads the session's one port, widest form first", () => {
		const serving = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		const segment = portsSegment(fullSnapshot({ statuses: serving }), fakeTheme);

		expect(formsOf(segment)).toEqual([`${GLYPHS.http} 4780`, GLYPHS.http]);
		expect(segment?.separator).toBe(SEPARATORS.item);
		// Tight is the same chip: `◉4780` is drawn `◉ 4780`, never a bare glyph with the number gone.
		const tight = new Map([[STATUS_KEYS.http, `${GLYPHS.http}4780`]]);
		expect(formsOf(portsSegment(fullSnapshot({ statuses: tight }), fakeTheme))).toEqual([
			`${GLYPHS.http} 4780`,
			GLYPHS.http,
		]);
	});

	test("has no port segment when nothing is serving", () => {
		expect(portsSegment(fullSnapshot({ statuses: new Map() }), fakeTheme)).toBeNull();
	});

	test("paints the glyph and the port as one ink", () => {
		// A cell with two colours in it reads as two things, and the port is one: a place the session is
		// holding, like the branch beside it — accent is identity and focus, and a server is neither.
		const theme = makeRecordingTheme();
		const statuses = new Map([[STATUS_KEYS.http, `${GLYPHS.http} 4780`]]);
		portsSegment(fullSnapshot({ statuses }), theme);

		expect(theme.calls).toContainEqual(["muted", GLYPHS.http]);
		expect(theme.calls).toContainEqual(["muted", "4780"]);
		expect(theme.calls).not.toContainEqual(["accent", GLYPHS.http]);
	});

	test("keeps the page port out of the mode slot", () => {
		const statuses = new Map([
			[STATUS_KEYS.http, `${GLYPHS.http} 4780`],
			[STATUS_KEYS.rewind, `${GLYPHS.rewind} 13`],
		]);

		expect(formsOf(modesSegment(fullSnapshot({ statuses }), fakeTheme))).toEqual([
			`${GLYPHS.rewind} 13`,
			`${GLYPHS.rewind}13`,
		]);
	});

	test("keeps an alert out of the mode slot", () => {
		const statuses = new Map([
			[STATUS_KEYS.jobs, "▸ 1"],
			[STATUS_KEYS.jobsFailure, "✗ 1"],
		]);

		expect(formsOf(alertSegment(fullSnapshot({ statuses }), fakeTheme))).toEqual(["✗ 1", "✗1"]);
		expect(formsOf(modesSegment(fullSnapshot({ statuses }), fakeTheme))).toEqual(["▸ 1", "▸1"]);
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
		expect(formsOf(ordered)[0]).toBe("A · Z");
	});

	test("draws the plan mode in the row's quiet ink, whatever the chip carries", () => {
		const theme = makeRecordingTheme();
		const themed = `\x1b[33m${GLYPHS.plan} plan · add-rate-limiting\x1b[39m`;
		const plan = modeSegment(fullSnapshot({ statuses: new Map([[STATUS_KEYS.planMode, themed]]) }), theme);
		expect(formsOf(plan)).toEqual([`${GLYPHS.plan} plan`, GLYPHS.plan]);
		// Planning warns on the composer's own top border; the cell would be the second warning.
		expect(theme.calls).toContainEqual(["muted", `${GLYPHS.plan} plan`]);
		expect(theme.calls).not.toContainEqual(["warning", `${GLYPHS.plan} plan`]);

		const wechat = modesSegment(
			fullSnapshot({ statuses: new Map([[STATUS_KEYS.wechat, `${GLYPHS.wechat} wechat`]]) }),
			fakeTheme,
		);
		expect(formsOf(wechat)).toEqual([`${GLYPHS.wechat} wechat`, GLYPHS.wechat]);
	});

	test("names auto in meta when no plan chip is published", () => {
		const theme = makeRecordingTheme();
		expect(formsOf(modeSegment(fullSnapshot({ statuses: new Map() }), fakeTheme))).toEqual([`${GLYPHS.autoMode} auto`]);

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

	test("draws the unpriced records as their own segment, never inside the price", () => {
		const two = usageOf({ cost: 1.23, unpriced: 2, unpricedModels: [{ key: "a/b", records: 2 }] });
		const segment = unpricedSegment(fullSnapshot({ usage: two }), fakeTheme);

		expect(segment?.id).toBe("unpriced");
		expect(formsOf(segment)).toEqual(["2 unpriced", `${GLYPHS.unknown}2`]);
		// It may shrink to the mark and never to silence: no drop at all.
		expect(segment?.drop).toBeNull();
		expect(formsOf(costSegment(fullSnapshot({ usage: two }), fakeTheme))).toEqual(["$1.23"]);

		// A session where nothing could be priced has no price at all; the count is the line's fact.
		const silent = fullSnapshot({ usage: usageOf({ unpriced: 1, unpricedModels: [{ key: "a/b", records: 1 }] }) });
		expect(costSegment(silent, fakeTheme)).toBeNull();
		expect(formsOf(unpricedSegment(silent, fakeTheme))[0]).toBe("1 unpriced");
		expect(unpricedSegment(fullSnapshot(), fakeTheme)).toBeNull();
	});

	test("draws mail waiting as its own decision, and never without its count", () => {
		expect(mailSegment(fullSnapshot({ teammateName: "gavin" }), fakeTheme)).toBeNull();
		// Mail is a teammate fact: an unjoined session's inbox is mail to nobody this bar can name, so the
		// badge asks the same question the cell does.
		expect(mailSegment(fullSnapshot({ mail: 2 }), fakeTheme)).toBeNull();
		const segment = mailSegment(fullSnapshot({ teammateName: "gavin", mail: 2 }), fakeTheme);

		expect(segment?.id).toBe("mail");
		// The bar's one badge shape, at rest and tight: mail used to arrive tight and stay tight, which is
		// what put `✉2` beside a spaced `✗ 1` on the live bar.
		expect(formsOf(segment)).toEqual([`${GLYPHS.mail} 2`, `${GLYPHS.mail}2`]);
		expect(segment?.separator).toBe(SEPARATORS.item);
		// The number is the fact: a badge that dropped to a bare envelope would say somebody wrote
		// without saying how much is owed, so the badge has one step and no drop.
		expect(segment?.shifts).toEqual([{ text: `${GLYPHS.mail}2`, rung: LADDER.badgeSpace, together: true }]);
		expect(segment?.drop).toBeNull();

		const theme = makeRecordingTheme();
		mailSegment(fullSnapshot({ teammateName: "gavin", mail: 3 }), theme);
		expect(theme.calls).toContainEqual(["mdListBullet", `${GLYPHS.mail} 3`]);
	});

	test("draws a count an extension published tight in the bar's one badge shape", () => {
		// An extension writes `ctx.ui.setStatus` as it likes, so the chip arrives in either shape. The bar
		// draws the rest one and tightens it with every other count, rather than accepting a second
		// convention from whoever set the status.
		const tight = new Map([
			[STATUS_KEYS.jobs, "⏳3"],
			[STATUS_KEYS.jobsFailure, `${GLYPHS.jobsFailure}2`],
		]);
		expect(formsOf(modesSegment(fullSnapshot({ statuses: tight }), fakeTheme))).toEqual(["⏳ 3", "⏳3"]);
		expect(formsOf(alertSegment(fullSnapshot({ statuses: tight }), fakeTheme))).toEqual(["✗ 2", "✗2"]);

		// A measurement that names its unit keeps binding tight, a chip that already carries its space is
		// left alone, and a bare number has no glyph to bind to: the shape is the bar's, not a rewrite of
		// what an extension said.
		expect(spacedStatus("↑42k")).toBe("↑42k");
		expect(spacedStatus("R96k")).toBe("R96k");
		expect(spacedStatus("◉ 4780")).toBe("◉ 4780");
		expect(spacedStatus("2024")).toBe("2024");
		// A word written tight is the same badge — mark, one space, label — and it is not split on a
		// letter opening the chip, nor after its mark's first column.
		expect(spacedStatus("≡plan")).toBe("≡ plan");
		expect(spacedStatus("⑂smoke")).toBe("⑂ smoke");
		expect(spacedStatus("smoke")).toBe("smoke");
		// The colour a chip carries comes through both shapes, which is why they parse the escapes.
		expect(spacedStatus("\x1b[33m✉2\x1b[39m")).toBe("\x1b[33m✉ 2\x1b[39m");
		expect(spacedStatus("\x1b[33m≡plan\x1b[39m")).toBe("\x1b[33m≡ plan\x1b[39m");
		expect(tightenStatus("\x1b[33m✉ 2\x1b[39m")).toBe("\x1b[33m✉2\x1b[39m");
		// A word chip is not a count: it keeps its word until `compactStatus` takes it.
		expect(tightenStatus("≡ plan")).toBe("≡ plan");
		// The same chip tightened through the bar's steps gives up its word and never its space.
		const word = new Map([[STATUS_KEYS.jobs, "≡plan"]]);
		expect(formsOf(modesSegment(fullSnapshot({ statuses: word }), fakeTheme))).toEqual(["≡ plan", "≡"]);
		// A mixed row states both shapes at the badge rung: the count loses its space, the word keeps
		// its own until the words rung takes it.
		const mixed = new Map([
			[STATUS_KEYS.jobs, "✗1"],
			[STATUS_KEYS.rewind, "≡plan"],
		]);
		expect(formsOf(modesSegment(fullSnapshot({ statuses: mixed }), fakeTheme))).toEqual([
			"✗ 1 · ≡ plan",
			"✗1 · ≡ plan",
			"✗1 ≡",
		]);
		// The label reader respaces first, so a tight word chip keeps its word instead of losing it.
		expect(chipLabel("\x1b[33m⑂smoke\x1b[39m")).toBe("smoke");
	});

	test("reads the money family at one ink level", () => {
		const theme = makeRecordingTheme();
		const zero = usageOf();
		delegationSegment(fullSnapshot({ delegation: { runs: 3, usage: { ...zero, input: 4000, cost: 0.12 } } }), theme);

		// The total is the family's brightest member; the breakdown beside it is a step quieter,
		// including the cache rate, which is the reason the bill is small.
		expect(theme.calls).toContainEqual(["dim", "↳ 3 · $0.12"]);
		expect(theme.calls).not.toContainEqual(["muted", "↳ 3 · $0.12"]);
	});
});
