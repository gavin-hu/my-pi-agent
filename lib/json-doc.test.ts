/**
 * The document layer: one directory listed, one document parsed, one published whole.
 *
 * Split from `session-files.test.ts` when the layer left the session floor: these cases read a
 * directory the bus would have laid out, and nothing about what a bus record *is*. The write is the
 * one rule here — a reader sees the document before or after, never half of either — so each case
 * ends by looking at what is left on disk rather than at what the call answered.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../test/helpers/env.ts";
import { makeTempTracker } from "../test/helpers/git.ts";
import { dropIfEmpty, listJson, publishNew, readJsonAs, writeJsonAtomic } from "./json-doc.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A scratch directory to publish documents into. */
function bus(): string {
	const dir = join(tempDir("pi-doc-files-"), "bus");
	temps.track(dir);
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("listJson", () => {
	test("lists the documents in order, and nothing else", async () => {
		const dir = tempDir("pi-bus-list-");
		temps.track(dir);
		writeFileSync(join(dir, "b.json"), "{}");
		writeFileSync(join(dir, "a.json"), "{}");
		writeFileSync(join(dir, "a.json.tmp"), "{}");
		expect(await listJson(dir)).toEqual(["a.json", "b.json"]);
	});

	test("a directory that is not there holds none", async () => {
		expect(await listJson(join(tempDir("pi-bus-absent-"), "nothing"))).toEqual([]);
	});
});

describe("readJsonAs", () => {
	const isPoint = (value: unknown): value is { x: number } =>
		typeof value === "object" && value !== null && typeof (value as { x?: unknown }).x === "number";

	test("returns the document its guard accepts", () => {
		const path = join(bus(), "point.json");
		writeFileSync(path, JSON.stringify({ x: 1 }));
		expect(readJsonAs(path, isPoint)).toEqual({ x: 1 });
	});

	test("a document the guard refuses, or one that is not there, is undefined", () => {
		const dir = bus();
		const wrong = join(dir, "wrong.json");
		writeFileSync(wrong, JSON.stringify({ y: 1 }));
		expect(readJsonAs(wrong, isPoint)).toBeUndefined();
		expect(readJsonAs(join(dir, "absent.json"), isPoint)).toBeUndefined();
	});
});

describe("writeJsonAtomic", () => {
	test("creates its parents and replaces what is there, whole", async () => {
		const path = join(bus(), "deep/deeper/doc.json");
		await writeJsonAtomic(path, { n: 1 });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ n: 1 });
		await writeJsonAtomic(path, { n: 2 });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ n: 2 });
	});

	test("publishes through a temp that is gone afterwards", async () => {
		const dir = bus();
		await writeJsonAtomic(join(dir, "doc.json"), { n: 1 });
		expect(readdirSync(dir)).toEqual(["doc.json"]);
	});

	test("ends the document with a newline, as every other writer here does", async () => {
		const path = join(bus(), "doc.json");
		await writeJsonAtomic(path, { n: 1 });
		expect(readFileSync(path, "utf-8").endsWith("}\n")).toBe(true);
	});
});

describe("publishNew", () => {
	test("creates a document once and refuses the second create", async () => {
		const path = join(bus(), "claim.json");
		expect(await publishNew(path, { owner: "s-1" })).toBe(true);
		expect(await publishNew(path, { owner: "s-2" })).toBe(false);
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ owner: "s-1" });
	});

	test("leaves no temp behind, whether it published or lost", async () => {
		const dir = bus();
		const path = join(dir, "claim.json");
		await publishNew(path, { owner: "s-1" });
		await publishNew(path, { owner: "s-2" });
		expect(readdirSync(dir)).toEqual(["claim.json"]);
	});

	test("creates the directory it publishes into", async () => {
		const dir = join(bus(), "claims/deep");
		expect(await publishNew(join(dir, "claim.json"), { owner: "s-1" })).toBe(true);
		expect(statSync(dir).isDirectory()).toBe(true);
	});
});

describe("dropIfEmpty", () => {
	test("removes a directory holding nothing", async () => {
		const dir = join(bus(), "inbox/one");
		mkdirSync(dir, { recursive: true });
		await dropIfEmpty(dir);
		expect(() => statSync(dir)).toThrow();
	});

	test("keeps one that holds a file, and one that is not there", async () => {
		const dir = join(bus(), "inbox/two");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "m.json"), "{}");
		await dropIfEmpty(dir);
		expect(readdirSync(dir)).toEqual(["m.json"]);
		await dropIfEmpty(join(bus(), "inbox/absent"));
	});
});
