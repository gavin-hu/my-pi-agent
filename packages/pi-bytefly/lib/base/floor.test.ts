/**
 * The floor, end to end: the untrusted-value boundary, the document read and written, the
 * escape, and path containment.
 *
 * Every case runs over a temp file or an injected seam: no session, no host, no network.
 */

/**
 * The shared core: JSON narrowing and the `bytefly.json` document, the worktree
 * environment, boundary errors and escaping, path containment, the read-only
 * policy, the rejected-call shape, the transcript notice, and the prompt channel.
 * Every case runs over a temp directory or an injected seam: no session, host,
 * or network.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {} from "@earendil-works/pi-agent-core";
import { scratchDir, useEnv, wroteConfig } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { canCreateSymlinks } from "../../../../test/helpers/platform.ts";
import { readJson, readJsonResult } from "../host/files.ts";
import { asBoolean, asRecord, clampInteger, clampNumber, cleanString, optionalString, stringList } from "./value.ts";
import { ENV_DISABLED_EXTENSIONS, ENV_OFFLINE, ENV_ROOT } from "../host/env.ts";

import { escapeHtml } from "./escape.ts";
import { isInside } from "./path.ts";
import { isInsideReal, realPathOfNearest } from "../host/real-path.ts";

const temps = makeTempTracker();

const wroteFloor = (prefix: string, contents: string): string => wroteConfig(temps, prefix, contents);
const env = useEnv({
	[ENV_ROOT]: undefined,
	[ENV_DISABLED_EXTENSIONS]: undefined,
	[ENV_OFFLINE]: undefined,
});

afterAll(() => {
	env.restore();
	temps.flush();
});

/** A temp directory, removed at teardown. */

// --- Config coercion --------------------------------------------------------

describe("clampInteger", () => {
	test("rounds a number into the inclusive range", () => {
		const cases: Array<[unknown, number]> = [
			[1500.4, 1500],
			[1500.5, 1501],
			[5, 100],
			[2500, 2000],
			["2500", 2000],
			[" 250 ", 250],
		];
		for (const [value, expected] of cases) {
			expect(clampInteger(value, 1000, 100, 2000), String(value)).toBe(expected);
		}
	});

	test("treats a value that does not state a number as unset", () => {
		for (const value of [undefined, null, "   ", "abc", true, [], NaN, Number.POSITIVE_INFINITY]) {
			expect(clampInteger(value, 1000, 100, 2000), String(value)).toBe(1000);
		}
	});
});

describe("clampNumber", () => {
	test("clamps into range without rounding", () => {
		expect(clampNumber(12.5, 0, 0, 100)).toBe(12.5);
		expect(clampNumber(0.006, 0, 0, 100)).toBe(0.006);
		expect(clampNumber(150.25, 0, 0, 100)).toBe(100);
		expect(clampNumber(-1, 0, 0, 100)).toBe(0);
		expect(clampNumber("2.5", 0, 0, 100)).toBe(2.5);
	});

	test("falls back for a value that does not state a number", () => {
		for (const value of ["abc", undefined, null, true, NaN]) {
			expect(clampNumber(value, 7, 0, 100), String(value)).toBe(7);
		}
	});
});

describe("string config values", () => {
	test("trim a value and fall back when it is not a string", () => {
		expect(cleanString("  hi  ", "fb")).toBe("hi");
		expect(cleanString("   ", "fb")).toBe("fb");
		expect(cleanString(7, "fb")).toBe("fb");
	});

	test("are undefined when blank, so an absent setting stays absent", () => {
		expect(optionalString("  hi  ")).toBe("hi");
		expect(optionalString("   ")).toBeUndefined();
		expect(optionalString(undefined)).toBeUndefined();
		expect(optionalString(7)).toBeUndefined();
	});
});

describe("config value narrowing", () => {
	test("keeps a boolean and falls back for anything else", () => {
		expect(asBoolean(true, false)).toBe(true);
		expect(asBoolean(false, true)).toBe(false);
		expect(asBoolean("true", true)).toBe(true);
		expect(asBoolean(0, false)).toBe(false);
		expect(asBoolean(undefined, true)).toBe(true);
	});

	test("reads an array of strings trimmed, dropping the rest", () => {
		expect(stringList([" a ", "", "  ", 3, "b"], [])).toEqual(["a", "b"]);
	});

	test("returns the caller's own list when the value is not an array", () => {
		const fallback = ["kept"];
		expect(stringList(undefined, fallback)).toBe(fallback);
		expect(stringList("x", fallback)).toBe(fallback);
	});

	test("narrows a plain object and refuses every other JSON shape", () => {
		expect(asRecord({ a: 1 })).toEqual({ a: 1 });
		expect(asRecord({})).toEqual({});
		for (const value of [[1, 2], null, "x", 7, undefined]) {
			expect(asRecord(value), String(value)).toBeUndefined();
		}
	});
});

// --- Config reads -----------------------------------------------------------

describe("readJsonResult", () => {
	test("reports a missing file as absent, not as an error", () => {
		expect(readJsonResult(join(scratchDir(temps, "pi-config-"), "nope.json"))).toEqual({ state: "absent" });
	});

	test("returns the parsed object", () => {
		expect(readJsonResult(wroteFloor("pi-config-", '{"mode":"auto"}'))).toEqual({
			state: "ok",
			value: { mode: "auto" },
		});
	});

	test("names the parse error instead of swallowing it", () => {
		const result = readJsonResult(wroteFloor("pi-config-", "{ not json"));
		expect(result.state).toBe("error");
		if (result.state === "error") expect(result.error.length).toBeGreaterThan(0);
	});

	test("rejects a non-object document", () => {
		expect(readJsonResult(wroteFloor("pi-config-", "[1,2,3]"))).toEqual({
			state: "error",
			error: "expected a JSON object at the top level",
		});
	});

	test("reports an unreadable path as an error", () => {
		const dir = scratchDir(temps, "pi-config-");
		mkdirSync(join(dir, "sub"));
		expect(readJsonResult(join(dir, "sub")).state).toBe("error");
	});
});

describe("readJson", () => {
	test("stays lenient: the value or undefined, never a throw", () => {
		expect(readJson(wroteFloor("pi-config-", '{"mode":"always"}'))).toEqual({ mode: "always" });
		expect(readJson(wroteFloor("pi-config-", "{ not json"))).toBeUndefined();
		expect(readJson(wroteFloor("pi-config-", "[]"))).toBeUndefined();
		expect(readJson(join(scratchDir(temps, "pi-config-"), "nope.json"))).toBeUndefined();
	});
});

describe("escapeHtml", () => {
	test("escapes every HTML-significant character, attribute-safe", () => {
		expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
	});

	test("leaves ordinary text untouched", () => {
		expect(escapeHtml("plain text 123")).toBe("plain text 123");
		expect(escapeHtml("")).toBe("");
	});
});

describe("path containment", () => {
	test("accepts the root itself and a descendant", () => {
		const root = join(scratchDir(temps, "pi-path-"), "b");
		expect(isInside(root, root)).toBe(true);
		expect(isInside(root, join(root, "c"))).toBe(true);
		expect(isInside(root, join(root, "c", "d"))).toBe(true);
	});

	test("rejects a sibling, a parent, and a shared name prefix", () => {
		const base = scratchDir(temps, "pi-path-");
		const root = join(base, "b");
		expect(isInside(root, join(base, "c"))).toBe(false);
		expect(isInside(root, base)).toBe(false);
		expect(isInside(root, `${root}c`)).toBe(false);
	});

	test("realPathOfNearest resolves a missing leaf through its parent", () => {
		const base = scratchDir(temps, "pi-path-real-");
		expect(realPathOfNearest(join(base, "missing", "deep.txt"))).toBe(
			join(realpathSync.native(base), "missing", "deep.txt"),
		);
	});

	test("isInsideReal keeps ordinary paths inside the root", () => {
		const root = join(scratchDir(temps, "pi-path-real-"), "root");
		mkdirSync(root);
		writeFileSync(join(root, "real.txt"), "x");
		expect(isInsideReal(root, join(root, "real.txt"))).toBe(true);
	});

	// Windows requires Developer Mode/admin to create symlinks; skip those tests
	// rather than fail when the privilege is unavailable.
	const symlinkTest = (canCreateSymlinks() ? test : test.skip) as typeof test;

	symlinkTest("isInsideReal refuses a symlink that leaves the root", () => {
		const base = scratchDir(temps, "pi-path-symlink-");
		const root = join(base, "root");
		const outside = join(base, "outside");
		mkdirSync(root);
		mkdirSync(outside);
		symlinkSync(outside, join(root, "link"));
		expect(isInsideReal(root, join(root, "link", "file.txt"))).toBe(false);
	});
});
