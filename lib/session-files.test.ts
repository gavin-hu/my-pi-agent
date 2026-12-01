import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../test/helpers/env.ts";
import { makeTempTracker } from "../test/helpers/git.ts";
import { busPaths, claimsWithLiveLabels, storedName } from "./session-files.ts";
import { dropStaleTemps } from "./session-temps.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A scratch bus directory, laid out the way the bus would lay it. */
function bus(): string {
	const dir = join(tempDir("pi-bus-files-"), "bus");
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

describe("storedName", () => {
	test("is one digest per value, short enough for any filesystem", () => {
		const name = storedName("s-1");
		expect(name).toBe(storedName("s-1"));
		expect(name).toHaveLength(32);
		expect(name).toMatch(/^[0-9a-f]+$/);
	});

	test("keeps an id from ever becoming a path segment", () => {
		const name = storedName("../../etc/passwd");
		expect(name).not.toContain("/");
		expect(name).not.toContain("..");
		expect(storedName("s-1")).not.toBe(name);
	});
});

describe("busPaths", () => {
	test("names one directory per kind of document", () => {
		const dir = bus();
		const paths = busPaths(dir);
		expect(paths.dir).toBe(dir);
		expect(paths.sessions).toBe(join(dir, "sessions"));
		expect(paths.inbox).toBe(join(dir, "inbox"));
		expect(paths.claims).toBe(join(dir, "claims"));
	});

	test("files a session, an inbox, a claim, and a message by that one name", () => {
		const paths = busPaths(bus());
		const name = storedName("s-1");
		expect(paths.recordOf("s-1")).toBe(join(paths.sessions, `${name}.json`));
		expect(paths.inboxOf("s-1")).toBe(join(paths.inbox, name));
		expect(paths.claimOf("src/a.ts")).toBe(join(paths.claims, `${storedName("src/a.ts")}.json`));
		expect(paths.messageOf("s-1", "m-1")).toBe(join(paths.inbox, name, "m-1.json"));
	});
});

describe("claimsWithLiveLabels", () => {
	/** A claim as the bus stores it: the label captured at the write, before any reader resolves it. */
	const claim = (owner: string, ownerLabel: string) => ({ path: "src/api", owner, ownerLabel, at: 100 });

	test("names a claim by its owner's current label, keeping the rest of the record", () => {
		expect(claimsWithLiveLabels([claim("s-1", "billing-core")], [{ id: "s-1", label: "renamed-core" }])).toEqual([
			{ path: "src/api", owner: "s-1", ownerLabel: "renamed-core", at: 100 },
		]);
	});

	test("keeps the captured label for an owner no record names", () => {
		expect(claimsWithLiveLabels([claim("s-1", "billing-core")], [{ id: "s-2", label: "peer" }])).toEqual([
			claim("s-1", "billing-core"),
		]);
	});

	test("returns the claim itself where the names already agree", () => {
		const kept = claim("s-1", "billing-core");
		expect(claimsWithLiveLabels([kept], [{ id: "s-1", label: "billing-core" }])[0]).toBe(kept);
	});
});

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
