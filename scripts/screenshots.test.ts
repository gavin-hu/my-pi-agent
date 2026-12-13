/**
 * Docs screenshots and the render plumbing behind them.
 *
 * Covers the capturable frames, the two shot CLIs' argument contract, the tool
 * gallery's fixtures and renderings, and the ANSI-to-HTML bridge the headless
 * Chrome capture uses. Width and title gates matter here: a renamed field or a
 * changed constructor still produces a PNG, just one that no longer matches the
 * product.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { ansiLinesToHtml, ansiToHtml, cssFor, parseAnsi } from "./ansi-html.ts";
import { parseArgs as parseBoardArgs } from "./shots/board.ts";
import { parseArgs as parseCodebaseArgs } from "./shots/codebase.ts";
import { CARDS, parseArgs as parseCardArgs } from "./shots/cards.ts";
import { frameFingerprint, frameLines, readFrames } from "./screens/frames.ts";
import { SCREENS, SESSION_WINDOW } from "./screens/index.ts";
import type { Screen } from "./screens/index.ts";
import { shotSize } from "./screens/surface.ts";
import { CHROME_SNAPSHOT, HERO_CALLS, HERO_INPUT, HERO_TOKENS } from "./screens/fixtures/stories/open-the-session.ts";
import { cacheHitRateOf } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/collect/entries.ts";
import { CURRENCY_DEFAULTS, DEFAULT_RATES_USD } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/price/config.ts";
import { createPricer } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/price/price.ts";
import { TRANSCRIPT_NOTICE } from "./transcript-fixture.ts";
import { FIXTURE_CARDS } from "./tools/fixtures/board-store.ts";
import { fixturePlanDir, fixturePlanName, fixturePlanPath } from "./tools/fixtures/board.ts";
import { JOB_RECORDS } from "./tools/fixtures/index.ts";
import { HERO_GOAL, HERO_TODOS } from "./screens/fixtures/index.ts";
import type { ThemeDocument, ThemeFile } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";
import { GoalWidget } from "@gavin-hu/pi-bytefly/extensions/goal/tui.ts";
import { TodoWidget } from "@gavin-hu/pi-bytefly/extensions/todo/widget.ts";
import { pageColors, readPageColors, repo, setThemeInstance, theme } from "./theme.ts";
const THEME_JSON = join(repo, "packages", "pi-bytefly", "themes", "bytefly-dark.json");
import { FIXTURES } from "./tools/fixtures/index.ts";
import { galleryHtml, registeredToolNames, renderingFor, renderings } from "./tools/index.ts";
import { planForContract } from "@gavin-hu/pi-bytefly-team/extensions/team/card/artifact.ts";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

/** Every capturable frame, the whole-chrome preview included. */
const FRAMES = SCREENS;

/** The one platform the pictures are taken on: Terminal.app and `screencapture` are macOS. */
const CAPTURE_PLATFORM = "darwin";

/** Widths a capture has to survive: a narrow terminal, the default, a wide one, and the set's own. */
const WIDTHS = [46, 80, 120, SESSION_WINDOW.width];

describe("docs screenshots", () => {
	test("asset stems and window titles are unique", () => {
		const frames = Object.entries(FRAMES);
		expect(new Set(frames.map(([, screen]) => screen.asset)).size).toBe(frames.length);
		// The capture finds its window by a title substring, so two screens sharing one would race.
		expect(new Set(frames.map(([, screen]) => screen.title)).size).toBe(frames.length);
		for (const [name, screen] of frames) expect(screen.title.trim(), name).not.toBe("");
	});

	test("every frame renders non-empty and inside the width", () => {
		for (const [name, screen] of Object.entries(FRAMES)) {
			for (const width of WIDTHS) {
				const lines = screen.render(width, 30);
				expect(lines.length, `${name} @ ${width}`).toBeGreaterThan(0);
				const overflow = lines.filter((line) => visibleWidth(line) > width);
				expect(overflow, `${name} @ ${width}`).toEqual([]);
			}
		}
	});

	test("a frame fits the window a capture gives it", () => {
		// A frame longer than the window scrolls the terminal, which silently clips the header
		// line out of the capture. The window is the shot's own geometry — a surface's pin where it
		// has one, its measured height where it does not — so this is the number that matters.
		for (const [name, screen] of Object.entries(FRAMES)) {
			const size = shotSize(screen);
			const lines = screen.render(size.width, size.rows);
			expect(lines.length, `${name} (${size.width}x${size.rows})`).toBeLessThanOrEqual(size.rows);
		}
	});

	// A picture of a macOS window: captured there, so only that platform can draw the
	// same frame. The header spells the option key the way the OS does (`option+enter`
	// on macOS, `alt+enter` elsewhere), which re-packs its help rows, and a fixture path
	// is printed with the native separator (`\home\u\…` on Windows). The claims that
	// hold everywhere — a frame fits its width and its rows — are the two tests above.
	test.skipIf(process.platform !== CAPTURE_PLATFORM)("a captured frame is still the frame the renderer draws", () => {
		// The picture cannot report on itself: two captures of one frame differ by
		// antialiasing, so no render is byte-identical to the shipped PNG. What the
		// capture records instead is the frame that was on screen, and this is where
		// a renderer change nobody recaptured fails.
		const recorded = readFrames();
		// The hero is embedded in the root README, so it is the frame that must not
		// quietly lose its guard.
		expect(Object.keys(recorded)).toContain("chrome");
		for (const [name, record] of Object.entries(recorded)) {
			const screen = FRAMES[name];
			expect(screen?.asset, `${name} is recorded and is still a screen`).toBe(name);
			if (screen === undefined) continue;
			const size = shotSize(screen);
			const lines = frameLines(screen, size.width, size.rows);
			const frame = frameFingerprint(lines);
			// A hash says only that something moved, which is no help to whoever reads a
			// red job; the frame it just drew is what they need, and it is already here.
			if (frame !== record.fingerprint) {
				for (const [index, line] of lines.entries()) console.log(`${name}|${index}|${JSON.stringify(line)}`);
			}
			expect(frame, `assets/screens/${screen.asset}.png is behind the frame: bun run capture:screens ${name}`).toBe(
				record.fingerprint,
			);
			// The grid is the other half: a frame that grew a row while printing the same words
			// hashes the same and fills a different picture.
			if (record.rows !== undefined) {
				expect(lines.length, `${name} is ${lines.length} rows where the picture recorded ${record.rows}`).toBe(
					record.rows,
				);
			}
		}
	});

	test("the hero is true of a real session", () => {
		// Every claim in the frame is re-derived here from the frame's own content or the
		// shipped tables: a picture whose footer is about cost cannot print a cost the code
		// would not, and a window cannot omit the slot a session types into.
		const size = shotSize(SCREENS.chrome as Screen);
		expect(size).toEqual({ width: 163, rows: 46 });
		const lines = frameLines(SCREENS.chrome, size.width, size.rows);
		// The frame fills the window it is captured in: a shorter one leaves its spare
		// cells at the bottom of the picture, where nothing accounts for them.
		expect(lines.length).toBe(size.rows);

		// The spare rows a short transcript leaves sit between the turn rule and the rails, and the
		// row directly above the Goal rail is one of them: the window is one size for every frame,
		// so the gap is where a frame's own length stops rather than a number chosen per frame.
		const goal = lines.findIndex((line) => stripTerminalSequences(line).startsWith("Goal ·"));
		expect(goal).toBeGreaterThan(4);
		expect(stripTerminalSequences(lines[goal - 1] ?? "x").trim(), "the row above Goal").toBe("");
		const rule = lines.findIndex((line) => stripTerminalSequences(line).includes("turn 3"));
		expect(rule).toBeGreaterThan(0);
		expect(rule).toBeLessThan(goal);

		// The composer is between the rails and the footer, with no live-cursor markers left
		// in a still.
		const input = lines.findIndex((line) => stripTerminalSequences(line).trim() === HERO_INPUT);
		expect(input).toBeGreaterThan(0);
		expect(stripTerminalSequences(lines[input + 1] ?? "").trim()).toMatch(/^─+$/);
		expect(stripTerminalSequences(lines[input - 1] ?? "").trim()).toMatch(/^─+$/);
		expect(lines.join("\n")).not.toContain("_pi:");

		// The money follows from the tokens and the shipped USD table, at the precision the
		// currency's own default supplies.
		const priced = createPricer({
			currency: CURRENCY_DEFAULTS.USD,
			rates: DEFAULT_RATES_USD,
			peak: { timezone: "Asia/Shanghai", windows: [] },
		})([
			{
				provider: "deepseek",
				model: "deepseek-flash",
				...HERO_TOKENS,
				recordedCost: 0,
				at: null,
				isAssistant: true,
			},
		]);
		expect(CHROME_SNAPSHOT.usage.cost).toBe(priced.cost);
		expect(CHROME_SNAPSHOT.usage.cost).toBeGreaterThan(0);
		expect(CHROME_SNAPSHOT.currency).toEqual(CURRENCY_DEFAULTS.USD);
		expect(CHROME_SNAPSHOT.currency.decimals).toBe(3);
		expect(CHROME_SNAPSHOT.cacheHitRate).toBeCloseTo(
			cacheHitRateOf(HERO_TOKENS.input, HERO_TOKENS.cacheRead, HERO_TOKENS.cacheWrite) ?? 0,
			6,
		);

		// The notice names the jobs the gallery's table names, and the rule counts the calls
		// the frame actually draws.
		expect((TRANSCRIPT_NOTICE.items ?? []).map((item) => item.label)).toEqual(
			JOB_RECORDS.map((job) => `${job.id} ${job.label}`),
		);
		expect((TRANSCRIPT_NOTICE.items ?? []).map((item) => item.detail)).toEqual(
			JOB_RECORDS.map((job) => `exit ${job.exitCode ?? 0}`),
		);
		for (const call of HERO_CALLS) expect(renderingFor(call), call).toBeDefined();
		const turnRule = lines.find((line) => stripTerminalSequences(line).includes("turn 3"));
		const calls: number = HERO_CALLS.length;
		expect(turnRule).toContain(` ${calls} tool${calls === 1 ? "" : "s"} `);

		// Nothing in the frame claims a version: the header prints the package's current one,
		// so a rail naming a version could contradict it.
		for (const rail of [HERO_GOAL, HERO_TODOS]) {
			expect(JSON.stringify(rail)).not.toMatch(/\bv?\d+\.\d+\.\d+/);
		}
	});

	test("the seat is drawn on the name it belongs to, and the turn is the seat's", () => {
		// The seat is a place the session chose, so its flag is accent — and it sits beside the teammate's
		// name on the place line, not as a mode word on the row below, because one fact is stated once.
		const size = shotSize(SCREENS.chrome as Screen);
		const lines = frameLines(SCREENS.chrome, size.width, size.rows);
		const prose = lines.map((line) => stripTerminalSequences(line)).join("\n");
		const place = lines.find((line) =>
			stripTerminalSequences(line).startsWith(`${GLYPHS.lead} ${CHROME_SNAPSHOT.teammateName}`),
		);
		expect(place?.startsWith(paint(theme, "accent", GLYPHS.lead))).toBe(true);
		expect(stripTerminalSequences(place ?? "")).toContain(`${CHROME_SNAPSHOT.teammateName}${SEPARATORS.item}`);
		for (const phrase of ["card list round", "card show #", `${GLYPHS.mail} ${CHROME_SNAPSHOT.mail}`]) {
			expect(prose).toContain(phrase);
		}
	});

	test("every colour a screen draws comes from the shipped palette", () => {
		// A frame is the documentation for the theme, so a colour outside `themes/bytefly-dark.json`
		// is either a hardcoded hex or a token that left the palette — both invisible in a review.
		const document = JSON.parse(readFileSync(THEME_JSON, "utf8")) as ThemeDocument;
		const palette = new Set(Object.values(document.vars).map((hex) => hex.toLowerCase()));
		expect(palette.size).toBeGreaterThan(5);

		for (const [name, screen] of Object.entries(FRAMES)) {
			const size = shotSize(screen);
			const drawn = new Set(
				[
					...frameLines(screen, size.width, size.rows)
						.join("\n")
						.matchAll(/\u001b\[38;2;(\d+;\d+;\d+)m/g),
				].map((match) => match[1]),
			);
			for (const rgb of drawn) {
				const hex = `#${(rgb ?? "")
					.split(";")
					.map((part) => Number(part).toString(16).padStart(2, "0"))
					.join("")}`;
				expect(palette.has(hex), `${name}: ${rgb} is not a colour in themes/bytefly-dark.json`).toBe(true);
			}
		}
	});

	test("the hero's rails are one line each, inside the width", () => {
		// The rails are the window's bottom: a wrapped rail would push the footer off
		// the frame, so both stay one clipped line at every width the gate renders.
		setThemeInstance(theme);
		for (const width of WIDTHS) {
			for (const rail of [new GoalWidget(HERO_GOAL, theme), new TodoWidget(HERO_TODOS, theme)]) {
				const lines = rail.render(width);
				expect(lines.length, `${width}`).toBe(1);
				expect(visibleWidth(lines[0] ?? ""), `${width}`).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("board shot arguments", () => {
	test("defaults to the two tabs in assets/screens, with no dialog", () => {
		const options = parseBoardArgs([]);
		expect(basename(options.outDir)).toBe("screens");
		expect(options.outDir).toContain("assets");
		expect(options.width).toBe(1280);
		expect(options.scale).toBe(1);
		expect(options.theme).toBeUndefined();
		expect(options.waitMs).toBe(8000);
		expect(options.dialog).toBeUndefined();
	});

	test("flags override the defaults", () => {
		const options = parseBoardArgs([
			"--out",
			"shots",
			"--width",
			"900",
			"--scale",
			"2",
			"--theme",
			"dark",
			"--wait",
			"50",
		]);
		expect(options.outDir).toBe(resolve("shots"));
		expect(options.width).toBe(900);
		expect(options.scale).toBe(2);
		expect(options.theme).toBe("dark");
		expect(options.waitMs).toBe(50);
	});

	test("takes the card dialog, and refuses any other — a reader cannot open a composer", () => {
		expect(parseBoardArgs(["--dialog", "card"]).dialog).toBe("card");
		for (const dialog of ["confirm", "new", "edit", "menu"]) {
			expect(() => parseBoardArgs(["--dialog", dialog])).toThrow("--dialog must be card");
		}
	});

	test("refuses an option it does not have, and a positional", () => {
		expect(() => parseBoardArgs(["--root", "docs"])).toThrow("unknown option --root");
		expect(() => parseBoardArgs(["extra"])).toThrow("unexpected argument extra");
	});

	test("has no --viewer, because every page is one page now", () => {
		// The flag existed to photograph a second, read-only credential. There is one.
		expect(() => parseBoardArgs(["--viewer"])).toThrow("unknown option --viewer");
	});
});

describe("codebase shot arguments", () => {
	test("defaults to the tree, and names each drawing's own screen", () => {
		const options = parseCodebaseArgs([]);
		// The page's root is the drawing a reader lands on, so it is the one a bare capture takes.
		expect(options.page).toBe("browse");
		expect(basename(options.out)).toBe("codebase-browse.png");
		expect(options.width).toBe(1280);
		expect(options.scale).toBe(2);
		expect(options.theme).toBeUndefined();
		expect(options.waitMs).toBe(8000);
	});

	test("takes one of the three drawings, and their screens are named for the page", () => {
		for (const [view, out] of [
			["browse", "codebase-browse.png"],
			["review", "codebase-review.png"],
			["file", "codebase-file.png"],
		] as const) {
			expect(basename(parseCodebaseArgs(["--view", view]).out)).toBe(out);
		}
	});

	test("flags override the defaults, and unusable ones are refused", () => {
		const options = parseCodebaseArgs(["--view", "review", "-o", "shot.png", "--width", "900", "--scale", "1"]);
		expect(basename(options.out)).toBe("shot.png");
		expect(options.width).toBe(900);
		expect(options.scale).toBe(1);
		const invalid: ReadonlyArray<readonly [argv: string[], message: string]> = [
			[["--view", "graph"], 'unknown view "graph": --view takes browse, review or file'],
			[["--theme", "sepia"], "--theme must be light or dark"],
			[["--width", "10"], "--width must be at least 320"],
			[["--scale", "0"], "--scale must be positive"],
			[["--wait", "-1"], "--wait must not be negative"],
			[["--nope"], "unknown option --nope"],
			[["extra"], "unexpected argument extra"],
		];
		for (const [argv, message] of invalid) {
			expect(() => parseCodebaseArgs(argv), argv.join(" ")).toThrow(message);
		}
	});
});

describe("posting card shot arguments", () => {
	test("captures every card at 2x by default", () => {
		const options = parseCardArgs([]);
		expect(options.cards).toEqual(Object.keys(CARDS));
		expect(options.out).toBe("");
		expect(options.scale).toBe(2);
		expect(options.waitMs).toBe(8000);
	});

	test("naming a card captures only it, and the flags override the defaults", () => {
		const options = parseCardArgs(["graphic", "-o", "shot.png", "--scale", "1", "--wait", "100"]);
		expect(options.cards).toEqual(["graphic"]);
		expect(basename(options.out)).toBe("shot.png");
		expect(options.scale).toBe(1);
		expect(options.waitMs).toBe(100);
	});

	test("several cards may be named at once, in the order given", () => {
		// The board pair is captured together in practice; the default set is no longer
		// the only way to ask for more than one card.
		expect(parseCardArgs(["board", "team"]).cards).toEqual(["board", "team"]);
	});

	test("rejects a fixed width, an unknown card, and one output for two cards", () => {
		const invalid: ReadonlyArray<readonly [argv: string[], message: string]> = [
			[["--width", "900"], "--width is fixed: a card sizes itself in its own stylesheet"],
			[["poster"], 'unknown card "poster"; expected flow, graphic, board'],
			[["-o", "shot.png"], "-o names one file; capture one card at a time"],
			[["board", "team", "-o", "shot.png"], "-o names one file; capture one card at a time"],
			[["--theme", "sepia"], "--theme must be light or dark"],
			[["--nope"], "unknown option --nope"],
		];
		for (const [argv, message] of invalid) {
			expect(() => parseCardArgs(argv), argv.join(" ")).toThrow(message);
		}
	});
});

describe("tool fixtures", () => {
	test("every fixture is unique and named", () => {
		const names = FIXTURES.map((fixture) => fixture.name);
		expect(new Set(names).size).toBe(names.length);
		for (const fixture of FIXTURES) {
			expect(fixture.name.length, fixture.name).toBeGreaterThan(0);
			expect(fixture.label.length, fixture.name).toBeGreaterThan(0);
		}
	});

	test("every tool the package registers has a fixture", () => {
		const covered = new Set(FIXTURES.filter((f) => f.group === "package").map((f) => f.tool ?? f.name));
		const missing = registeredToolNames().filter((name) => !covered.has(name));
		expect(missing).toEqual([]);
	});

	test("no fixture names the real workspace or home", () => {
		const json = JSON.stringify(FIXTURES);
		expect(json).not.toContain("my-pi-agent");
		expect(json).not.toContain(homedir());
	});

	test("a fixture never references itself through an absolute real path", () => {
		for (const fixture of FIXTURES) {
			const args = JSON.stringify(fixture.args ?? {});
			expect(args.startsWith("/Users/"), fixture.name).toBe(false);
		}
	});
});

/**
 * The plan paths the board's fixtures record.
 *
 * The shipped `contract` records only a plan inside this repository's store, and every spelling
 * here is built from the store it is proved against — which is what lets the seed run against a
 * temp directory here and against the real one in a capture.
 */
describe("board fixture plan paths", () => {
	/** An empty plan store of the fixture's own shape: `<agent-dir>/repos/<id>/plans`. */
	function storeDir(): string {
		const dir = join(mkdtempSync(join(tmpdir(), "pi-board-fixture-plans-")), basename(fixturePlanDir()), "plans");
		mkdirSync(dir, { recursive: true });
		return dir;
	}

	/** The plan each page card records, spelled against `dir` as the seeder spells it. */
	const recorded = (dir: string): string[] =>
		FIXTURE_CARDS.flatMap((card) =>
			card.lane === "backlog" || card.lane === "blocked" ? [] : [fixturePlanPath(dir, fixturePlanName(card.title))],
		);

	test("every plan a fixture records is one the shipped contract accepts", () => {
		const dir = storeDir();
		const plans = recorded(dir);
		// The seven cards that leave the pool: a shape proved on nothing would pass as readily.
		expect(plans.length).toBe(7);
		for (const spelled of plans) {
			// One file directly in the store: `plan` action `write` makes no subdirectory of it.
			const name = basename(spelled);
			expect(name.endsWith(".md"), spelled).toBe(true);
			writeFileSync(join(dir, name), "# A fixture plan\n- [ ] one\n");
			expect(planForContract(dir, spelled), spelled).toEqual({ record: name });
		}
	});

	test("every plan the gallery names sits in the store the fixture derives", () => {
		// The gallery draws a `contract` call and proves nothing, so its path only has to name the
		// store a reader would open, and `contract` is the card tool's verb: `board` publishes no path.
		const dir = fixturePlanDir();
		const named = FIXTURES.filter((fixture) => (fixture.tool ?? fixture.name) === "card")
			.map((fixture) => (fixture.args as { path?: unknown } | undefined)?.path)
			.filter((path): path is string => typeof path === "string");
		expect(named.length).toBeGreaterThan(0);
		for (const path of named) expect(isInside(dir, resolvePlanArg(dir, path)), path).toBe(true);
	});

	test("the relative spelling the fixtures used to carry is refused", () => {
		const dir = storeDir();
		// Resolved against the store, `plans/<id>.md` names a nested directory no writer makes,
		// which is why the shipped contract refuses it and the fixtures no longer spell it.
		const refused = planForContract(dir, "plans/3.md");
		expect("error" in refused).toBe(true);
	});
});

describe("plan fixture plan paths", () => {
	/** The store the plan tool writes into: `<agent-dir>/repos/<id>/plans`, under the fake home. */
	const STORE = `${fixturePlanDir()}/`;

	/** The two fields a plan tool's result carries: the absolute path and the `~` form of it. */
	function planDetails(name: string): { path: string; relativePath: string } | undefined {
		const details: unknown = FIXTURES.find((item) => item.name === name)?.result?.details;
		if (typeof details !== "object" || details === null) return undefined;
		const path = "path" in details ? details.path : "planPath" in details ? details.planPath : undefined;
		const relativePath = "relativePath" in details ? details.relativePath : undefined;
		return typeof path === "string" && typeof relativePath === "string" ? { path, relativePath } : undefined;
	}

	test("every plan fixture names a plan the store could hold, in both forms the tool returns", () => {
		// The three actions whose result carries a plan: `write` and `exit` draw it.
		for (const name of ["plan-write", "plan-exit"]) {
			const plan = planDetails(name);
			expect(plan, name).toBeDefined();
			if (plan === undefined) continue;
			expect(plan.path.startsWith(STORE), name).toBe(true);
			// One file directly in the store: the `write` action makes no subdirectory of it, and
			// the in-checkout `.pi/plans` directory it used to picture is the one nothing writes now.
			const fileName = plan.path.slice(STORE.length);
			expect(fileName.includes("/"), name).toBe(false);
			expect(fileName.endsWith(".md"), name).toBe(true);
			// The stored path and the path the user is shown are one path in two spellings.
			expect(plan.relativePath, name).toBe(plan.path.replace("/home/u", "~"));
		}
	});
});

describe("tool renderings", () => {
	test("every rendering renders something at the gallery width", () => {
		for (const rendering of renderings()) {
			expect(rendering.lines(80).length, rendering.name).toBeGreaterThan(0);
		}
	});

	test("every line fits the width it was given", () => {
		for (const rendering of renderings()) {
			for (const width of WIDTHS) {
				for (const line of rendering.lines(width)) {
					expect(visibleWidth(line), `${rendering.name} @ ${width}`).toBeLessThanOrEqual(width);
				}
			}
		}
	});

	test("a tool block leads with its call and rails the result", () => {
		const read = renderings().find((rendering) => rendering.name === "read");
		const lines = (read?.lines(80) ?? []).map(stripTerminalSequences);
		expect(lines[0]?.startsWith("read ")).toBe(true);
		expect(lines[1]?.startsWith("╎ ")).toBe(true);
		expect(lines[1]?.startsWith("╎  ")).toBe(false);

		const subagent = renderings().find((rendering) => rendering.name === "subagent");
		const call = (subagent?.lines(80) ?? []).map(stripTerminalSequences);
		expect(call[0]?.startsWith("subagent ")).toBe(true);
		// Two call rows — the label and the graph — so the body's rail starts below them.
		expect(call[2]?.startsWith("╎ "), "the rollup is the body's first row").toBe(true);

		// The file-mutating tools carry their result on the call body: that body is
		// railed, and there is no status band behind it.
		for (const name of ["edit", "write"]) {
			const rendering = renderings().find((item) => item.name === name);
			const raw = (rendering?.lines(80) ?? []).join("\n");
			expect(raw, name).not.toContain("\u001b[48;");
			const body = (rendering?.lines(80) ?? []).map(stripTerminalSequences);
			expect(body[1]?.startsWith("╎ "), name).toBe(true);
		}
	});

	test("the capture keeps the decorations a terminal draws", () => {
		// The gallery is built from ANSI in a process without a TTY, so the capture
		// decorates the theme itself; otherwise a name loses its bold and the diff's
		// changed words lose their reverse video.
		const edit = renderings().find((rendering) => rendering.name === "edit");
		const raw = (edit?.lines(80) ?? []).join("\n");
		expect(raw).toContain("\u001b[1medit");
		expect(raw).toContain("\u001b[7m");
		expect(raw).toContain("\u001b[27m");
	});

	test("one fixture builds alone, for a caller drawing a single block", () => {
		// The hero draws the gallery's `edit` block without constructing the other
		// thirty renderings, so the lookup has to return the same block.
		const edit = renderingFor("edit");
		const lines = (edit?.lines(60) ?? []).map(stripTerminalSequences);
		expect(lines[0]?.startsWith("edit ")).toBe(true);
		expect(lines[1]?.startsWith("╎ ")).toBe(true);
		expect(renderingFor("nope")).toBeUndefined();
	});

	test("the gallery page includes every rendering in its group", () => {
		const all = renderings();
		const html = galleryHtml(80);
		expect(html.match(/<figure class="block">/g)).toHaveLength(all.length);
		for (const rendering of all) expect(html, rendering.name).toContain(rendering.name);
		for (const heading of ["Transcript", "Pi built-ins", "Package tools"]) expect(html).toContain(heading);
	});
});

describe("ANSI to HTML", () => {
	test("escapes markup and leaves plain text alone", () => {
		expect(ansiToHtml("<b> & </b>")).toBe("&lt;b&gt; &amp; &lt;/b&gt;");
	});

	test("converts truecolor foreground and background", () => {
		const cases: ReadonlyArray<readonly [input: string, html: string]> = [
			["\u001b[38;2;88;166;255mhi\u001b[39m", '<span style="color:#58a6ff">hi</span>'],
			["\u001b[48;2;1;2;3mx", '<span style="background-color:#010203">x</span>'],
		];
		for (const [input, html] of cases) expect(ansiToHtml(input)).toBe(html);
	});

	test("maps the basic colours and the 256-colour palette", () => {
		const cases: ReadonlyArray<readonly [input: string, html: string]> = [
			["\u001b[31mx\u001b[39m", '<span style="color:#cd0000">x</span>'],
			["\u001b[42mx\u001b[49m", '<span style="background-color:#00cd00">x</span>'],
			["\u001b[91mx\u001b[39m", '<span style="color:#ff0000">x</span>'],
			["\u001b[103mx\u001b[49m", '<span style="background-color:#ffff00">x</span>'],
			["\u001b[38;5;196mx", '<span style="color:#ff0000">x</span>'],
			["\u001b[38;5;232mx", '<span style="color:#080808">x</span>'],
		];
		for (const [input, html] of cases) expect(ansiToHtml(input)).toBe(html);
	});

	test("handles bold, dim, italic, underline, and strike", () => {
		expect(ansiToHtml("\u001b[1mB\u001b[22m")).toBe('<span style="font-weight:600">B</span>');
		expect(ansiToHtml("\u001b[2m\u001b[3mx")).toBe('<span style="opacity:.6;font-style:italic">x</span>');
		expect(ansiToHtml("\u001b[4m\u001b[9mx")).toBe('<span style="text-decoration:underline line-through">x</span>');
	});

	test("a reset clears everything after it", () => {
		expect(ansiToHtml("\u001b[1mA\u001b[0mB")).toBe('<span style="font-weight:600">A</span>B');
	});

	test("drops an OSC sequence and a non-SGR CSI", () => {
		expect(ansiToHtml("\u001b]0;a title\u0007hi")).toBe("hi");
		expect(ansiToHtml("a\u001b[2Kb")).toBe("ab");
	});

	test("draws reverse video as a swapped background", () => {
		expect(ansiToHtml("\u001b[38;2;63;185;80m+a \u001b[7mb\u001b[27m c")).toBe(
			`<span style="color:#3fb950">+a </span><span style="color:${pageColors.background};background-color:#3fb950">b</span><span style="color:#3fb950"> c</span>`,
		);
	});
});

describe("parseAnsi", () => {
	test("splits runs and carries the style in effect", () => {
		expect(parseAnsi("a\u001b[31mb\u001b[39mc")).toEqual([
			{ text: "a", style: {} },
			{ text: "b", style: { fg: "#cd0000" } },
			{ text: "c", style: {} },
		]);
	});

	test("drops empty runs around adjacent sequences", () => {
		expect(parseAnsi("\u001b[1m\u001b[2mx")).toEqual([{ text: "x", style: { bold: true, dim: true } }]);
	});

	test("leaves plain text as one run", () => {
		expect(parseAnsi("plain")).toEqual([{ text: "plain", style: {} }]);
	});
});

describe("page palette", () => {
	test("resolves the shipped theme's own page and text colours", () => {
		// Read the JSON raw, not through the resolver: the two exports are a chain of
		// maps, and a hardcoded role would pass a comparison against itself.
		const document = JSON.parse(readFileSync(THEME_JSON, "utf-8")) as ThemeFile;
		expect(pageColors).toEqual({
			background: document.vars[document.export.pageBg],
			text: document.vars.text,
		});
	});

	test("fails loudly when a colour role does not resolve", () => {
		const file = join(mkdtempSync(join(tmpdir(), "pi-page-colors-")), "dangling.json");
		writeFileSync(
			file,
			JSON.stringify({ vars: { text: "#ffffff" }, colors: { text: "text" }, export: { pageBg: "canvas" } }),
		);
		expect(() => readPageColors(file)).toThrow('export.pageBg names "canvas"');
	});
});

describe("cssFor", () => {
	test("is empty for an unstyled run", () => {
		expect(cssFor({})).toBe("");
	});

	test("inverse swaps the cell's colours against the page", () => {
		expect(cssFor({ inverse: true })).toBe(`color:${pageColors.background};background-color:${pageColors.text}`);
		expect(cssFor({ inverse: true, fg: "#f85149" })).toBe(`color:${pageColors.background};background-color:#f85149`);
		expect(cssFor({ inverse: true, bg: "#cd0000", fg: "#58a6ff" })).toBe("color:#cd0000;background-color:#58a6ff");
	});
});

describe("ansiLinesToHtml", () => {
	test("joins lines with a newline", () => {
		expect(ansiLinesToHtml(["a", "\u001b[31mb"])).toBe('a\n<span style="color:#cd0000">b</span>');
	});
});
