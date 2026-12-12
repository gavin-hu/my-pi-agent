/**
 * The board's rules against the ones this process imported: the guard's sentence, and the order it
 * runs in.
 *
 * Two halves, and the second is the card's point: a stale process must be refused, and a card-shaped
 * refusal must reach the reader whatever the process holds — so the guard runs behind `applyOp`,
 * never ahead of it. The seam is `createStore`'s, the same `fingerprint` shape `land` takes.
 *
 * `lib/record/workflow/store.test.ts` owns the store itself and is a named suite, so the four cases that
 * need a store live here: they are about the guard, not about the store's own machinery.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { permissiveStore } from "../../../../../test/helpers/board-flow.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { digestOf, RULE_SOURCES, staleRule } from "./stale-rule.ts";
import { LANDING_SOURCES } from "./verb.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 10_000;
const CORE: Actor = { id: "s-core", label: "billing-core" };
/** A digest no tree produces, so the seam says "the disk moved" without touching a file. */
const ELSEWHERE = "0".repeat(64);

/** A fresh store over a temp directory, with the seam a case needs. */
function storeWith(fingerprint?: () => string | undefined) {
	const dir = temps.track(tempDir("pi-stale-rule-"));
	return permissiveStore(dir, fingerprint === undefined ? {} : { fingerprint });
}

describe("the rules this process holds", () => {
	test("names its own files, and the guard's own file last", () => {
		// A list that forgot its own file would let a tree change the guard alone and pass: the
		// comparison it runs would never see the edit.
		expect(RULE_SOURCES.at(-1)).toBe(fileURLToPath(new URL("./stale-rule.ts", import.meta.url)));
		for (const path of RULE_SOURCES) expect(existsSync(path)).toBe(true);
		// The verb's list is a different judgement, and it is not this one: a changelog module moving
		// must not refuse a board write.
		expect(RULE_SOURCES).not.toContain(fileURLToPath(new URL("./land.ts", import.meta.url)));
	});

	test("is silent when the rules on disk are the ones it imported", () => {
		expect(staleRule()).toBeUndefined();
		// `digestOf` is the landing verb's own walk, re-exported: a suite that answered "unchanged"
		// with a hand-made string would pass while the walk itself broke.
		expect(staleRule(() => digestOf(RULE_SOURCES))).toBeUndefined();
	});

	test("names a restart when a rule file moved, and offers no reload or new session", () => {
		const sentence = staleRule(() => ELSEWHERE);
		expect(sentence).toContain("restart Pi");
		for (const path of RULE_SOURCES) expect(sentence).toContain(`\`${path}\``);
		// The remedy is a restart, and only a restart: neither a reload nor a new session re-imports a
		// `lib/` module this process already holds.
		expect(sentence).not.toContain("/reload");
		expect(sentence).not.toContain("/new");
	});

	test("refuses rather than throws when a source cannot be read", () => {
		expect(staleRule(() => undefined)).toContain("cannot prove it holds the rule on disk");
	});

	test("the landing verb's list is untouched by this guard, so its landing still reads", () => {
		// `LANDING_SOURCES` is the landing's judgement and `RULE_SOURCES` is a write's: the digest is
		// shared, the list is not, so a changelog or subject edit never refuses a board write.
		expect(digestOf()).toEqual(expect.any(String));
		expect(digestOf(LANDING_SOURCES)).toEqual(expect.any(String));
	});
});

describe("a write asks the guard", () => {
	test("refuses a write this process cannot vouch for, and leaves the card alone", async () => {
		const store = storeWith(() => ELSEWHERE);
		const card = await store.create({ title: "One", paths: [] }, CORE, NOW);

		const refused = await store.mutate(card.id, { kind: "note", text: "late" }, CORE, NOW + 1);

		expect(refused).toMatchObject({ ok: false });
		expect(refused.ok ? "" : refused.error).toContain("restart Pi");
		// The refusal carries the card it left alone, and nothing was written: a guard that refused
		// after the write would be a refusal the board never had.
		expect(refused.ok ? undefined : refused.card?.id).toBe(card.id);
		expect((await store.read(card.id))?.notes).toEqual([]);
	});

	test("writes it when the digest is the one this process imported", async () => {
		const store = storeWith(() => digestOf(RULE_SOURCES));
		const card = await store.create({ title: "One", paths: [] }, CORE, NOW);

		const noted = await store.mutate(card.id, { kind: "note", text: "now" }, CORE, NOW + 1);

		expect(noted.ok).toBe(true);
		expect((await store.read(card.id))?.notes.map((note) => note.text)).toEqual(["now"]);
	});

	test("a card the rules already refuse answers its own sentence, never the restart one", async () => {
		const store = storeWith(() => ELSEWHERE);
		const card = await store.create({ title: "One", paths: [] }, CORE, NOW);

		// A backlog card cannot be archived, and that refusal must arrive whole: a stale process that
		// answered "restart Pi" here would hide the finding, and the next reader would file a second bug.
		const refused = await store.mutate(card.id, { kind: "archive" }, CORE, NOW + 1);

		expect(refused.ok).toBe(false);
		expect(refused.ok ? "" : refused.error).toBe(`#${card.id} is in backlog; only a finished card can be archived.`);
	});
});
