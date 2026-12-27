/**
 * The dispatch ledger: a file this build cannot read is preserved rather than replaced by an
 * empty ledger and written over on the next pass.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { dispatchPathOf, readDispatchLedger, readDispatchLedgerState, runDispatch } from "./dispatch.ts";

const CARD: Card = {
	v: CARD_VERSION,
	id: "4",
	title: "A ready card",
	lane: "execute",
	paths: ["src/api"],
	notes: [],
	notesDropped: 0,
	rev: 1,
	createdAt: 1,
	updatedAt: 1,
	by: "s-test",
};

const VALID_ENTRY = { key: "ready:4", kind: "ready", ref: "#4", at: 1, channel: "wake", target: "s-1" };

describe("the dispatch ledger", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-dispatch-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("reports an absent ledger as absent", async () => {
		expect(await readDispatchLedgerState(dir)).toEqual({
			state: "absent",
			file: { v: 1, entries: {} },
		});
	});

	test("reads a usable ledger and keeps its entries", async () => {
		writeFileSync(dispatchPathOf(dir), JSON.stringify({ v: 1, entries: { "ready:4": VALID_ENTRY } }), "utf-8");
		const read = await readDispatchLedgerState(dir);
		expect(read.state).toBe("ok");
		expect(read.file.entries["ready:4"]).toMatchObject({ key: "ready:4", channel: "wake", target: "s-1" });
	});

	test("refuses corrupt JSON, an unknown version and a malformed entry, while reading what it can", async () => {
		const path = dispatchPathOf(dir);
		for (const [body, needle] of [
			["not json", "JSON"],
			[JSON.stringify({ v: 2, entries: {} }), "version"],
			[JSON.stringify({ v: 1, entries: { bad: { kind: "nope" } } }), "bad"],
		] as const) {
			writeFileSync(path, body, "utf-8");
			const read = await readDispatchLedgerState(dir);
			expect(read.state).toBe("refused");
			if (read.state === "refused") expect(read.error).toContain(needle);
			expect(readFileSync(path, "utf-8")).toBe(body);
		}
		// The tolerant display read still shows the valid entry beside the malformed one.
		const partial = JSON.stringify({
			v: 1,
			entries: { "ready:4": VALID_ENTRY, bad: { kind: "nope" } },
		});
		writeFileSync(path, partial, "utf-8");
		expect(Object.keys((await readDispatchLedger(dir)).entries)).toEqual(["ready:4"]);
	});

	test("runDispatch refuses a corrupt ledger before writing anything", async () => {
		const path = dispatchPathOf(dir);
		const body = '{"v":1,"entries":';
		writeFileSync(path, body, "utf-8");
		const pass = runDispatch({
			store: async () => ({ dir, lockDir: () => join(dir, "lock") }),
			cards: async () => [CARD],
			roster: async () => [],
			who: async () => ({ label: "lead" }),
			now: () => 100,
			roundOf: () => ({ ready: [CARD], unreviewed: [] }),
			send: async () => true,
			actingBusy: false,
		});

		await expect(pass).rejects.toThrow("cannot be read");
		expect(readFileSync(path, "utf-8")).toBe(body);
		expect(readdirSync(dir).sort()).toEqual(["dispatch.json", "lock"]);
	});
});
