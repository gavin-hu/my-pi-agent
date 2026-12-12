/**
 * The browse config contract: defaults, booleans, integer clamps, and the
 * per-session port range. Every case is a raw object a typo could produce.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import {
	DEFAULT_CONFIG,
	LIVE_INTERVAL_MAX,
	LIVE_INTERVAL_MIN,
	loadConfig,
	normalizeConfig,
	type ServeConfig,
} from "./browse.ts";

interface NumericCase {
	key: keyof ServeConfig;
	raw: number;
	expected: number;
}

describe("normalizeConfig defaults", () => {
	test("keeps every default when the section is absent", () => {
		expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG);
	});

	test("defaults the caps, the change chrome, and live status", () => {
		expect(DEFAULT_CONFIG).toMatchObject({
			maxFileBytes: 1024 * 1024,
			maxThumbBytes: 5 * 1024 * 1024,
			maxTextLines: 5000,
			maxDirEntries: 2000,
			thumbnails: true,
			markdown: true,
			markdownHtml: true,
			maxIndexEntries: 20000,
			gitDiff: true,
			live: true,
			liveIntervalMs: 5000,
		});
	});
});

describe("normalizeConfig booleans", () => {
	const cases: Array<[keyof ServeConfig, string]> = [
		["thumbnails", "inline thumbnails"],
		["markdown", "rendered Markdown"],
		["markdownHtml", "sanitized raw HTML"],
		["gitDiff", "the change chrome"],
		["live", "the live status channel"],
	];

	for (const [key, label] of cases) {
		test(`toggles ${label} only on a real boolean`, () => {
			expect(normalizeConfig({ [key]: false })[key]).toBe(false);
			expect(normalizeConfig({ [key]: true })[key]).toBe(true);
			expect(normalizeConfig({ [key]: "no" })[key]).toBe(DEFAULT_CONFIG[key]);
		});
	}
});

describe("normalizeConfig numeric clamps", () => {
	const cases: NumericCase[] = [
		{ key: "maxFileBytes", raw: 4096, expected: 4096 },
		{ key: "maxFileBytes", raw: -1, expected: 0 },
		{ key: "maxThumbBytes", raw: 2048, expected: 2048 },
		{ key: "maxThumbBytes", raw: -1, expected: 0 },
		{ key: "maxTextLines", raw: 50, expected: 50 },
		{ key: "maxTextLines", raw: 0, expected: 1 },
		{ key: "maxDirEntries", raw: 10, expected: 10 },
		{ key: "maxDirEntries", raw: 0, expected: 1 },
		{ key: "maxIndexEntries", raw: 5, expected: 5 },
		{ key: "maxIndexEntries", raw: 0, expected: 1 },
		{ key: "liveIntervalMs", raw: 1000, expected: 1000 },
		{ key: "liveIntervalMs", raw: 1, expected: LIVE_INTERVAL_MIN },
		{ key: "liveIntervalMs", raw: LIVE_INTERVAL_MAX * 10, expected: LIVE_INTERVAL_MAX },
	];

	for (const { key, raw, expected } of cases) {
		test(`clamps ${key}=${raw} to ${expected}`, () => {
			expect(normalizeConfig({ [key]: raw })[key]).toBe(expected);
		});
	}
});

describe("normalizeConfig layering", () => {
	test("applies a raw section over an explicit base", () => {
		const base: ServeConfig = { ...DEFAULT_CONFIG, markdown: false, maxTextLines: 10 };
		const normalized = normalizeConfig({ maxTextLines: 4, thumbnails: false }, base);
		expect(normalized.thumbnails).toBe(false);
		expect(normalized.maxTextLines).toBe(4);
		expect(normalized.markdown).toBe(false);
	});
});

describe("the legacy section and the codebase block", () => {
	test("the block wins its own keys and the old section keeps the rest, key by key", () => {
		const root = tempDir("codebase-browse-");
		mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
		writeFileSync(
			join(root, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
			JSON.stringify({
				codebase: { browse: { markdown: false } },
				"file-browse": { maxTextLines: 10, thumbnails: false },
			}),
		);
		const config = loadConfig(root, tempDir("codebase-agent-"));
		expect(config.markdown).toBe(false);
		expect(config.maxTextLines).toBe(10);
		expect(config.thumbnails).toBe(false);
	});

	test("a document with no codebase block reads the old section whole", () => {
		const root = tempDir("codebase-browse-legacy-");
		mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
		writeFileSync(
			join(root, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
			JSON.stringify({ "file-browse": { maxTextLines: 10 } }),
		);
		const config = loadConfig(root, tempDir("codebase-agent-"));
		expect(config).toEqual({ ...DEFAULT_CONFIG, maxTextLines: 10 });
	});
});
