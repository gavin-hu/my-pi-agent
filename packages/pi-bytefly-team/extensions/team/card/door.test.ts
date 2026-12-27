/**
 * The board store over a real temp directory: id allocation, the mutate guard, publish byte-proof,
 * archive/drop piles, an unreadable file, and the many-card board at the end.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readArtifactHeldMarks } from "@gavin-hu/pi-bytefly/lib/host/artifact-marks.ts";
import { createCard } from "./rules.ts";
import type { Actor } from "../board/contract.ts";
import { cardRef, type Card } from "../board/card.ts";
import { serialize, writeCardFile } from "../board/write.ts";
import { boardConfig } from "./config.ts";
import { createStore } from "./door.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const LEAD: Actor = { id: "s-lead", label: "gavin" };
const CORE: Actor = { id: "s-core", label: "api-core" };
const OTHER: Actor = { id: "s-other", label: "api-other" };
const NOW = 10_000;

function scratch(options: Parameters<typeof createStore>[1] = {}) {
	const root = mkdtempSync(join(tmpdir(), "pi-card-door-"));
	roots.push(root);
	const dir = join(root, "team");
	const store = createStore(dir, {
		lockDir: join(root, "presence"),
		config: boardConfig(),
		...options,
	});
	return { root, dir, store };
}

function cardPath(dir: string, id: string): string {
	return join(dir, "cards", `${id.padStart(4, "0")}.json`);
}

describe("creating and reading cards", () => {
	test("allocates ids from 1, pads the file name, and reads the card back", async () => {
		const { dir, store } = scratch();
		const one = await store.create({ title: "One", paths: ["src/api"], note: "first" }, LEAD, NOW);
		const two = await store.create({ title: "Two", paths: [] }, LEAD, NOW);
		expect([one.id, two.id]).toEqual(["1", "2"]);
		expect(existsSync(cardPath(dir, "1"))).toBe(true);
		expect(JSON.parse(readFileSync(cardPath(dir, "1"), "utf-8")).id).toBe("1");
		expect(await store.read("1")).toEqual(one);
		expect(await store.list()).toEqual([one, two]);
		const scan = await store.scan();
		expect(scan.cards).toHaveLength(2);
		expect(scan.bytes).toBeGreaterThan(0);
		expect(scan.skipped).toEqual([]);
	});

	test("writes the priority it was given, and the ordinary one otherwise", async () => {
		const { store } = scratch();
		const urgent = await store.create({ title: "now", paths: [], priority: "high" }, LEAD, NOW);
		const ordinary = await store.create({ title: "later", paths: [] }, LEAD, NOW);
		expect(urgent.priority).toBe("high");
		expect(ordinary.priority).toBe("normal");
	});
});

describe("mutate", () => {
	test("applies an operation, bumps the revision and stamps updatedAt", async () => {
		const { store } = scratch();
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		const result = await store.mutate(card.id, { kind: "note", text: "a note" }, LEAD, NOW + 5);
		expect(result.ok && result.changed).toBe(true);
		if (!result.ok) throw new Error(result.error);
		expect(result.card).toMatchObject({ rev: 2, updatedAt: NOW + 5, by: LEAD.label });
		expect(result.card.notes.at(-1)?.text).toBe("a note");
	});

	test("a refused operation writes nothing and returns the card it read", async () => {
		const { store } = scratch();
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		const claimed = await store.mutate(card.id, { kind: "claim" }, CORE, NOW + 1);
		if (!claimed.ok) throw new Error(claimed.error);
		const before = readFileSync(cardPath(store.dir, card.id), "utf-8");
		const result = await store.mutate(card.id, { kind: "note", text: "x" }, OTHER, NOW + 5);
		expect(result.ok).toBe(false);
		expect(readFileSync(cardPath(store.dir, card.id), "utf-8")).toBe(before);
	});

	test("replays over a rival write when the byte proof sees it, both card and board re-read under the lock", async () => {
		const { store, dir } = scratch();
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		let rivalWritten = false;
		const storeWithSeam = createStore(dir, {
			lockDir: join(dir, "presence"),
			config: boardConfig(),
			afterWrite: async () => {
				if (rivalWritten) return;
				rivalWritten = true;
				const rival: Card = { ...(await store.read(card.id))! };
				writeFileSync(cardPath(dir, card.id), serialize({ ...rival, title: "Rival title" }), "utf-8");
			},
		});
		const result = await storeWithSeam.mutate(card.id, { kind: "note", text: "after rival" }, LEAD, NOW + 5);
		expect(rivalWritten).toBe(true);
		if (!result.ok) throw new Error(result.error);
		expect(result.card.title).toBe("Rival title");
		expect(result.card.notes.at(-1)?.text).toBe("after rival");
		expect(JSON.parse(readFileSync(cardPath(dir, card.id), "utf-8")).title).toBe("Rival title");
	});

	test("refuses with the two revisions when every attempt loses to a rival", async () => {
		const { store, dir } = scratch();
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		let rival = 0;
		const storeWithSeam = createStore(dir, {
			lockDir: join(dir, "presence"),
			config: boardConfig(),
			afterWrite: async () => {
				rival += 1;
				const current = await store.read(card.id);
				if (current === undefined) throw new Error("card missing");
				writeFileSync(cardPath(dir, card.id), serialize({ ...current, title: `Rival ${rival}` }), "utf-8");
			},
		});
		const result = await storeWithSeam.mutate(card.id, { kind: "note", text: "lost" }, LEAD, NOW + 5);
		expect(result.ok).toBe(false);
		if (result.ok) throw new Error("expected refusal");
		expect(result.error).toContain("was written by another session");
		expect(result.error).toContain("revision");
		expect(rival).toBe(4);
	});

	test("names the file when a card is unreadable rather than calling it missing", async () => {
		const { store, dir } = scratch();
		await store.ensure();
		writeFileSync(join(dir, "cards", "0003.json"), "{not json", "utf-8");
		const scan = await store.scan();
		expect(scan.skipped.map((entry) => entry.id)).toEqual(["3"]);
		const result = await store.mutate("3", { kind: "note", text: "x" }, LEAD, NOW + 5);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toContain("is there and this build cannot read it");
	});

	test("contract and drop keep the sibling plan store's held marks in step", async () => {
		const { root, store } = scratch();
		const planDir = join(root, "plans");
		mkdirSync(planDir, { recursive: true });
		writeFileSync(join(planDir, "plan.md"), "# plan\n", "utf-8");
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		const claimed = await store.mutate(card.id, { kind: "claim" }, CORE, NOW + 1);
		if (!claimed.ok) throw new Error(claimed.error);
		const contracted = await store.mutate(
			card.id,
			{
				kind: "contract",
				artifact: { record: "plan.md" },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			CORE,
			NOW + 2,
		);
		if (!contracted.ok) throw new Error(contracted.error);
		expect([...(await readArtifactHeldMarks(planDir, "plan"))]).toEqual(["plan.md"]);
		const dropped = await store.mutate(card.id, { kind: "drop" }, CORE, NOW + 3);
		if (!dropped.ok) throw new Error(dropped.error);
		expect([...(await readArtifactHeldMarks(planDir, "plan"))]).toEqual([]);
	});

	test("a no-op operation writes nothing and leaves the revision alone", async () => {
		const { store } = scratch();
		const card = await store.create({ title: "One", paths: [] }, LEAD, NOW);
		const claimed = await store.mutate(card.id, { kind: "claim" }, CORE, NOW + 1);
		if (!claimed.ok) throw new Error(claimed.error);
		const repeat = await store.mutate(card.id, { kind: "claim" }, CORE, NOW + 2);
		expect(repeat).toMatchObject({ ok: true, changed: false });
	});
});

describe("drop and archive", () => {
	test("drop writes a tombstone before removing the card", async () => {
		const { store, dir } = scratch();
		const card = await store.create({ title: "One", paths: [], note: "keep?" }, LEAD, NOW);
		const result = await store.mutate(card.id, { kind: "drop" }, LEAD, NOW + 5);
		expect(result).toMatchObject({ ok: true, dropped: true });
		expect(existsSync(cardPath(dir, card.id))).toBe(false);
		expect(existsSync(join(dir, "ended", "0001.json"))).toBe(true);
		expect(JSON.parse(readFileSync(join(dir, "ended", "0001.json"), "utf-8"))).toMatchObject({
			id: "1",
			lane: "backlog",
			why: "dropped",
		});
	});

	test("archive moves a finished card to the archive pile, where writes are refused and drop removes it", async () => {
		const { store, dir } = scratch();
		await store.ensure();
		const done: Card = {
			...createCard("2", { title: "Done", paths: [] }, LEAD, NOW),
			owner: { id: CORE.id, label: CORE.label },
			landed: { sha: "abc1234", at: NOW },
		};
		await writeCardFile(join(dir, "cards"), "2", done);
		expect((await store.read("2"))?.lane).toBe("done");
		const archived = await store.mutate("2", { kind: "archive" }, LEAD, NOW + 5);
		expect(archived).toMatchObject({ ok: true, archived: true });
		expect(existsSync(join(dir, "archive", "0002.json"))).toBe(true);
		expect(existsSync(cardPath(dir, "2"))).toBe(false);
		expect((await store.read("2"))?.lane).toBe("done");
		const refused = await store.mutate("2", { kind: "note", text: "x" }, LEAD, NOW + 6);
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error).toContain("is archived");
		const again = await store.mutate("2", { kind: "archive" }, LEAD, NOW + 7);
		expect(again).toMatchObject({ ok: true, changed: false, archived: false });
		const dropped = await store.mutate("2", { kind: "drop" }, LEAD, NOW + 8);
		expect(dropped).toMatchObject({ ok: true, dropped: true });
		expect(existsSync(join(dir, "ended", "0002.json"))).toBe(true);
	});
});

test("a many-card board still reads, mutates and enforces WIP across the whole board", async () => {
	const { store } = scratch();
	await store.ensure();
	const total = 120;
	const actors = [CORE, OTHER, LEAD];
	for (let i = 1; i <= total; i++) {
		const card = createCard(String(i), { title: `Card ${i}`, paths: [] }, LEAD, NOW + i);
		await writeCardFile(join(store.dir, "cards"), String(i), card);
	}
	expect(await store.list()).toHaveLength(total);
	const mutated = await store.mutate("60", { kind: "note", text: "mid board" }, LEAD, NOW + 500);
	expect(mutated.ok).toBe(true);
	// Three claims fill the default plan cap of 3 over the same 120-card board; the fourth is refused.
	const claims = [CORE, OTHER, { id: "s-third", label: "api-third" }, { id: "s-fourth", label: "api-fourth" }];
	for (let i = 0; i < 3; i++) {
		const claimed = await store.mutate(String(i + 1), { kind: "claim" }, claims[i] as Actor, NOW + 600 + i);
		expect(claimed.ok).toBe(true);
	}
	const refused = await store.mutate("4", { kind: "claim" }, claims[3] as Actor, NOW + 700);
	expect(refused.ok).toBe(false);
	if (!refused.ok) expect(refused.error).toContain("3 cards are already being planned");
	expect(cardRef("1")).toBe("#1");
});
