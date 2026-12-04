/**
 * The config suites: chrome's rail roles, normalizing and loading, and the host pad store.
 * The shared setup lives in `test/helpers/fixtures/bytefly-chrome.ts`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, withAgentDir } from "../../../test/helpers/env.ts";
import { createFakePi, emit } from "../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import {
	createRailSource,
	DEFAULT_CHROME_CONFIG,
	DEFAULT_RAIL_GLYPH,
	loadChromeConfig,
	normalizeChromeConfig,
	RAIL_ROLES,
	registerChrome,
} from "../chrome.ts";
import { createPadStore, DEFAULT_HOST_PAD } from "../pad.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A fresh project directory for a config or session test. */
function projectDir(): string {
	return temps.track(tempDir("bytefly-chrome-"));
}

/** A project document under `<cwd>/.pi`. */
function writeProject(cwd: string, document: unknown): void {
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify(document));
}

describe("chrome config", () => {
	test("keeps a finished rail neutral and only warns or fails in colour", () => {
		expect(RAIL_ROLES.ok).toBe("faint");
		expect(RAIL_ROLES.info).toBe("info");
		expect(RAIL_ROLES.warn).toBe("warn");
		expect(RAIL_ROLES.bad).toBe("bad");
	});

	test("returns the base for missing input and accepts a one-column glyph", () => {
		expect(normalizeChromeConfig(undefined, DEFAULT_CHROME_CONFIG)).toEqual(DEFAULT_CHROME_CONFIG);
		expect(normalizeChromeConfig({ rail: "│" }, DEFAULT_CHROME_CONFIG).rail).toBe("│");
		expect(normalizeChromeConfig({ rail: "❘" }, DEFAULT_CHROME_CONFIG).rail).toBe("❘");
	});

	test("falls back on a wide, emoji, multi-glyph, empty, or control value", () => {
		for (const bad of ["中", "🚀", "ab", "", "  ", "\u001b"]) {
			expect(normalizeChromeConfig({ rail: bad }, DEFAULT_CHROME_CONFIG).rail).toBe(DEFAULT_RAIL_GLYPH);
		}
	});

	test("loads the defaults when no files exist", async () => {
		await withAgentDir(() => {
			expect(loadChromeConfig(projectDir())).toEqual(DEFAULT_CHROME_CONFIG);
		}, "bytefly-chrome-agent-");
	});

	test("merges global then project, with project winning", async () => {
		const repo = projectDir();
		writeProject(repo, { chrome: { rail: "│" } });
		await withAgentDir((globalDir) => {
			writeFileSync(join(globalDir, "bytefly.json"), JSON.stringify({ chrome: { rail: "❘" } }));
			expect(loadChromeConfig(repo).rail).toBe("│");
		}, "bytefly-chrome-agent-");
	});

	test("ignores malformed files", async () => {
		await withAgentDir((globalDir) => {
			writeFileSync(join(globalDir, "bytefly.json"), "{ not json");
			expect(loadChromeConfig(projectDir())).toEqual(DEFAULT_CHROME_CONFIG);
		}, "bytefly-chrome-agent-");
	});

	test("starts at the default and follows a valid glyph", () => {
		const rail = createRailSource();
		expect(rail.resolve()).toBe(DEFAULT_RAIL_GLYPH);
		rail.set("│");
		expect(rail.resolve()).toBe("│");
	});

	test("keeps the previous glyph when the next value is not one column", () => {
		const rail = createRailSource("│");
		rail.set("🚀");
		expect(rail.resolve()).toBe("│");
	});

	test("loads the glyph when a session starts and when the tree changes", async () => {
		const repo = projectDir();
		writeProject(repo, { chrome: { rail: "│" } });
		await withAgentDir(async () => {
			const fake = createFakePi();
			const rail = registerChrome(fake.pi);
			expect(rail.resolve()).toBe(DEFAULT_RAIL_GLYPH);
			await emit(fake.pi, "session_start", {}, { cwd: repo, mode: "tui" });
			expect(rail.resolve()).toBe("│");
			rail.set(DEFAULT_RAIL_GLYPH);
			await emit(fake.pi, "session_tree", {}, { cwd: repo, mode: "tui" });
			expect(rail.resolve()).toBe("│");
		}, "bytefly-chrome-agent-");
	});
});

describe("pad store", () => {
	test("falls back to Pi's default before anything is observed", () => {
		expect(DEFAULT_HOST_PAD).toBe(1);
		expect(createPadStore().resolve()).toBe(1);
		expect(createPadStore(0).resolve()).toBe(0);
	});

	test("records the host pad it is handed", () => {
		const pad = createPadStore();
		expect(pad.resolve(0)).toBe(0);
		expect(pad.resolve()).toBe(0);
		expect(pad.resolve(4)).toBe(4);
		expect(pad.resolve()).toBe(4);
	});

	test("keeps whole, non-negative columns and ignores a non-finite pad", () => {
		const pad = createPadStore();
		expect(pad.resolve(-3)).toBe(0);
		expect(pad.resolve(2.7)).toBe(2);
		expect(pad.resolve(Number.NaN)).toBe(2);
		expect(pad.resolve(Number.POSITIVE_INFINITY)).toBe(2);
	});
});
