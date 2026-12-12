/**
 * The debris a crashed writer leaves: a temp file aged past the window, which no reader lists.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { dropStaleTemps } from "./temps.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A scratch bus directory. */
function bus(): string {
	const dir = join(tempDir("pi-bus-temps-"), "bus");
	temps.track(dir);
	mkdirSync(dir, { recursive: true });
	return dir;
}

/** A temp file a crashed writer would have left in `dir`, aged when a caller says so. */
function debris(dir: string, name: string, at?: number): string {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, "{}");
	if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
	return path;
}

describe("dropStaleTemps (session-temps.ts)", () => {
	test("removes debris and nothing a reader lists", async () => {
		const dir = bus();
		const old = debris(dir, "doc.json.1234.abcd.tmp", 1_000);
		const fresh = debris(dir, "doc.json.1234.ef01.tmp");
		const document = join(dir, "doc.json");
		writeFileSync(document, "{}");
		await dropStaleTemps(dir);
		expect(() => statSync(old)).toThrow();
		expect(readdirSync(dir).sort()).toEqual(["doc.json", "doc.json.1234.ef01.tmp"].sort());
		expect(() => statSync(fresh)).not.toThrow();
	});
});
