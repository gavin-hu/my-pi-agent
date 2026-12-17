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
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { BoardDetails } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { missingSign } from "@gavin-hu/pi-bytefly-team/extensions/team/card/lead.ts";
import { planTitle, slugify } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { manifest, registeredSurface } from "../test/helpers/surface.ts";
import { FIXTURES } from "./tools/fixtures/index.ts";

const ROOT = join(import.meta.dir, "..");
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8")) as {
	version: string;
	scripts: Record<string, string>;
};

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

describe("the commands a fixture shows", () => {
	test("every `bun run` a fixture shows is a script this package has", () => {
		const strings = [...stringsOf(FIXTURES)];
		const names = runNames(strings);
		expect(names.length).toBeGreaterThan(0);
		const missing = names.filter((name) => !(name in MANIFEST.scripts));
		expect(missing).toEqual([]);
	});
});
