/**
 * The tool gallery's fixtures, plan paths and renderings.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { planForContract } from "@gavin-hu/pi-bytefly-team/extensions/team/card/artifact.ts";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { fixturePlanDir, fixturePlanName, fixturePlanPath } from "./tools/fixtures/board.ts";
import { FIXTURE_CARDS } from "./tools/fixtures/board-store.ts";
import { FIXTURES } from "./tools/fixtures/index.ts";
import { galleryHtml, registeredToolNames, renderingFor, renderings } from "./tools/index.ts";

/** The widths a tool rendering has to survive: a narrow terminal, the default, and the set's own. */
const WIDTHS = [46, 80, 120];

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
		// The gallery draws the `edit` block without constructing the other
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
