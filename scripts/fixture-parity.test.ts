/**
 * The facts the fixtures restate, checked against the code that owns them.
 *
 * A fixture is hand-written data for a real renderer, and the renderer proves the half a type can
 * read. Everything a fixture *says* — a store path, a plan's name, a refusal, a script, a version,
 * the tool inventory — is a literal no type sees, and this suite is where each one is derived from
 * its owner and compared. The gallery renders from `details`, so a wrong `content` string is
 * invisible in every picture: it is exactly the sort of literal that sat stale for two folds.
 *
 * A row is a fact, the fixture that says it, and the owner that derives it. A fact with no shipped
 * owner is not checked here — the fixture is fiction, and the invented half (a checkout under
 * `/home/u`, a session called `billing-core`) is deliberate, since no fixture may name this
 * machine. The table is the suite's width: a fact nobody adds stays unchecked.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { BoardDetails } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { missingSign } from "@gavin-hu/pi-bytefly-team/extensions/team/card/lead.ts";
import { planTitle, slugify } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { repoStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { manifest, registeredSurface } from "../test/helpers/surface.ts";
import { BUS_BOARD } from "./screens/fixtures/index.ts";
import { JOBS } from "./screens/fixtures/jobs.ts";
import { MEMORY_ENTRIES } from "./screens/fixtures/memory.ts";
import { PLAN_PATH as SCREEN_PLAN_PATH } from "./screens/fixtures/plan.ts";
import { PLANS_DIR, PLAN_SUMMARIES } from "./screens/fixtures/plans.ts";
import { SCREENS } from "./screens/index.ts";
import { readFrames } from "./screens/frames.ts";
import { FIXTURES } from "./tools/fixtures/index.ts";
import { PLAN_FIXTURES } from "./tools/fixtures/plan.ts";

const ROOT = join(import.meta.dir, "..");
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8")) as {
	version: string;
	scripts: Record<string, string>;
};

/**
 * The agent directory and repository id the fixtures spell.
 *
 * The id is fixture data — a 12-hex key that names no checkout — and the directory under it is the
 * code's: `<agent-dir>/repos/<id>/plans` is `repoStoreDir`'s, so the store moves with the layout and
 * the fixture does not have to be found and corrected the next time it moves.
 */
const FAKE_AGENT_DIR = "/home/u/.pi/agent";
const FIXTURE_REPO_KEY = "8872d3adda0e";
const PLAN_STORE = repoStoreDir(FAKE_AGENT_DIR, FIXTURE_REPO_KEY, "plans");

/** One fixture's result, as the entry it draws from. */
function resultOf(name: string): { content: Array<{ text: string }>; details?: unknown } | undefined {
	return FIXTURES.find((fixture) => fixture.name === name)?.result;
}

/** The details of one fixture, read as the type its own tool answers. */
function detailsOf(name: string): BoardDetails | undefined {
	return resultOf(name)?.details as BoardDetails | undefined;
}

/** Every card the gallery's board fixtures carry, in fixture order. */
function galleryCards(): Card[] {
	const cards: Card[] = [];
	for (const fixture of FIXTURES) {
		const details = detailsOf(fixture.name);
		if (details?.cards !== undefined) cards.push(...details.cards);
		if (details?.card !== undefined) cards.push(details.card);
	}
	return cards;
}

/** Every string a fixture carries, so a row can ask about all of them at once. */
function stringsOf(value: unknown, found: string[] = []): string[] {
	if (typeof value === "string") found.push(value);
	else if (Array.isArray(value)) for (const entry of value) stringsOf(entry, found);
	else if (typeof value === "object" && value !== null)
		for (const entry of Object.values(value)) stringsOf(entry, found);
	return found;
}

/** The command names a set of strings runs through `bun run`, which is where a stale script hides. */
function runNames(strings: readonly string[]): string[] {
	const names: string[] = [];
	for (const text of strings)
		for (const match of text.matchAll(/\bbun run ([a-z0-9:_-]+)/g)) names.push(match[1] ?? "");
	return names;
}

describe("the plan store", () => {
	test("every spelling is the store the code resolves, not the flat tree it replaced", () => {
		expect(PLANS_DIR).toBe(PLAN_STORE);
		expect(SCREEN_PLAN_PATH.startsWith(`${PLAN_STORE}/`), SCREEN_PLAN_PATH).toBe(true);
		for (const plan of PLAN_SUMMARIES) {
			const name = basename(plan.path);
			expect(plan.path, plan.path).toBe(`${PLAN_STORE}/${name}`);
			// The `~` form is the same path in the other spelling, so one store is not shown twice.
			expect(plan.relativePath, plan.relativePath).toBe(plan.path.replace("/home/u", "~"));
			// The name is the store's own: a stamp, then the slug of the plan's title.
			expect(planTitle(name).length, `${name} carries no stamp`).toBeLessThan(name.length - 3);
		}
		for (const fixture of PLAN_FIXTURES) {
			for (const text of stringsOf(fixture.result?.details)) {
				if (!text.includes("/plans/")) continue;
				// The record is the absolute path and the display is the `~` form of it: one store, two
				// spellings, so the comparison is against the home the fixture actually stands in.
				expect(text.replace(/^~/, "/home/u").includes(PLAN_STORE), text).toBe(true);
			}
		}
	});
});

describe("the plan a card records", () => {
	test("a plan's name is the store's: a stamp and the title's own slug", () => {
		const named = [
			...galleryCards().flatMap((card) => (card.planPath === undefined ? [] : [{ card, name: card.planPath }])),
		];
		expect(named.length).toBeGreaterThan(0);
		for (const { card, name } of named) {
			// `planTitle` strips the stamp and hands back the slug, which is what the namer builds.
			const bare = planTitle(name);
			expect(bare, name).not.toBe(name);
			expect(bare, `${name} names no ${slugify(card.title)}`).toBe(slugify(card.title));
		}
	});

	test("a card records a name in the store, never a path through it", () => {
		for (const card of galleryCards()) {
			if (card.planPath === undefined) continue;
			expect(card.planPath.includes("/"), `${card.id}: ${card.planPath}`).toBe(false);
		}
	});
});

describe("the refusals a fixture quotes", () => {
	test("a gated advance is the shipped sentence, drawn once as a block and once as its text", () => {
		const gated = detailsOf("board-gated");
		expect(gated?.card).toBeDefined();
		if (gated?.card === undefined) return;
		const sentence = missingSign(gated.card, "approve");
		expect(gated.error).toBe(sentence);
		expect(resultOf("board-gated")?.content[0]?.text).toBe(`Error: ${sentence}`);
	});
});

describe("the surface the gallery covers", () => {
	test("every tool the manifest registers has a fixture, keyed by the tool and not the entry", async () => {
		const covered = new Set(FIXTURES.map((fixture) => fixture.tool ?? fixture.name));
		const missing: string[] = [];
		for (const entry of manifest) {
			for (const tool of (await registeredSurface(entry)).tools) if (!covered.has(tool)) missing.push(tool);
		}
		expect(missing).toEqual([]);
	});
});

describe("the commands and versions a fixture shows", () => {
	test("every `bun run` a fixture shows is a script this package has", () => {
		const strings = [...stringsOf(FIXTURES), ...stringsOf(JOBS), ...stringsOf(MEMORY_ENTRIES)];
		const names = runNames(strings);
		expect(names.length).toBeGreaterThan(0);
		const missing = names.filter((name) => !(name in MANIFEST.scripts));
		expect(missing).toEqual([]);
	});

	test("a shipped version a fixture names is this package's", () => {
		const shipped = stringsOf(BUS_BOARD)
			.map((text) => /shipped (\d+\.\d+\.\d+)/.exec(text)?.[1])
			.filter((version): version is string => version !== undefined);
		expect(shipped.length).toBeGreaterThan(0);
		expect(shipped.filter((version) => version !== MANIFEST.version)).toEqual([]);
	});
});

describe("the tool pictures", () => {
	test("assets/tools holds one PNG per fixture, and nothing a fixture no longer names", () => {
		// `capture:tool-pngs` writes and never deletes, so a fixture that went away left its picture
		// behind: thirteen of them accumulated that way, naming a `team` tool and session verbs that
		// no longer exist. The set difference is the only thing that notices, because a stale PNG
		// looks exactly like a fresh one.
		const drawn = readdirSync(join(ROOT, "assets", "tools"))
			.filter((name) => name.endsWith(".png"))
			.map((name) => name.slice(0, -4))
			.sort();
		expect(drawn).toEqual(FIXTURES.map((fixture) => fixture.name).sort());
	});
});

describe("the screens the capture records", () => {
	test("every recorded fingerprint names a screen the registry draws", () => {
		const unknown = Object.keys(readFrames()).filter((name) => SCREENS[name] === undefined);
		expect(unknown).toEqual([]);
	});

	test("every screen that pins a size is recorded, so a fixed frame is a tested one", () => {
		// A screen with no `size` is captured at the window's live size, which no fingerprint can
		// pin; a sized one draws the same frame every time and is exactly what a recording guards.
		const recorded = new Set(Object.keys(readFrames()));
		const unrecorded = Object.entries(SCREENS)
			.filter(([, screen]) => screen.size !== undefined && !recorded.has(screen.asset))
			.map(([name]) => name);
		expect(unrecorded).toEqual([]);
	});
});
