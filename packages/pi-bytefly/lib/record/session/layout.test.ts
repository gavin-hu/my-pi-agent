import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { busPaths, legacyBusDir, storedName } from "./layout.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A scratch bus directory, laid out the way the bus would lay it. */
function bus(): string {
	const dir = join(tempDir("pi-bus-files-"), "bus");
	temps.track(dir);
	mkdirSync(dir, { recursive: true });
	return dir;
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
		expect(paths.members).toBe(join(dir, "members"));
		expect(paths.mail).toBe(join(dir, "mail"));
		expect(paths.claims).toBe(join(dir, "claims"));
	});

	test("files a session, an inbox, a claim, and a message by that one name", () => {
		const paths = busPaths(bus());
		const name = storedName("s-1");
		expect(paths.recordOf("s-1")).toBe(join(paths.members, `${name}.json`));
		expect(paths.inboxOf("s-1")).toBe(join(paths.mail, name));
		expect(paths.claimOf("src/a.ts")).toBe(join(paths.claims, `${storedName("src/a.ts")}.json`));
		expect(paths.messageOf("s-1", "m-1")).toBe(join(paths.mail, name, "m-1.json"));
	});
});

describe("legacyBusDir", () => {
	test("names the flat directory an older build filed the bus under", () => {
		// The front of the bus's two layouts: `<agent dir>/session-bus/<key>` before a store was filed
		// under a repository's identity. Every caller that resolves a bus directory hands this seam to
		// `repoStoreDirFor`, so one body decides what the old spelling was and the copy migrates once.
		expect(legacyBusDir("/agent")({ key: "0123456789ab" })).toBe(join("/agent", "session-bus", "0123456789ab"));
	});
});
