import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { MAX_BASE_LENGTH } from "../diff/scope.ts";
import { DEFAULT_REVIEW_CONFIG, loadReviewConfig, normalizeReviewConfig } from "./review.ts";

describe("the code-review config", () => {
	test("keeps every default when the section is absent", () => {
		expect(normalizeReviewConfig(undefined)).toEqual(DEFAULT_REVIEW_CONFIG);
		expect(DEFAULT_REVIEW_CONFIG).toEqual({ base: "", diffContext: 3, maxDiffLines: 4000, maxFiles: 200 });
	});

	test("takes a base ref trimmed, whole, and an absent one means detect", () => {
		expect(normalizeReviewConfig({ base: "  origin/develop  " }).base).toBe("origin/develop");
		expect(normalizeReviewConfig({ base: "   " }).base).toBe("");
		// The bound is the reader's: a ref this long is refused by name there, not cut here.
		expect(normalizeReviewConfig({ base: "x".repeat(MAX_BASE_LENGTH + 50) }).base).toHaveLength(MAX_BASE_LENGTH + 50);
		expect(normalizeReviewConfig({ base: 42 }).base).toBe("");
	});

	test("clamps the three numbers to their ranges", () => {
		expect(normalizeReviewConfig({ diffContext: 500 }).diffContext).toBe(100);
		expect(normalizeReviewConfig({ diffContext: -4 }).diffContext).toBe(0);
		expect(normalizeReviewConfig({ maxDiffLines: 0 }).maxDiffLines).toBe(1);
		expect(normalizeReviewConfig({ maxDiffLines: "1200" }).maxDiffLines).toBe(1200);
		expect(normalizeReviewConfig({ maxFiles: 0 }).maxFiles).toBe(1);
		expect(normalizeReviewConfig({ maxFiles: 99_999 }).maxFiles).toBe(10_000);
	});

	test("rounds a fraction and ignores a value that is not a number", () => {
		expect(normalizeReviewConfig({ diffContext: 2.6 }).diffContext).toBe(3);
		expect(normalizeReviewConfig({ diffContext: "wide" }).diffContext).toBe(3);
		expect(normalizeReviewConfig({ maxFiles: null }).maxFiles).toBe(200);
	});
});

describe("the legacy section and the codebase block", () => {
	test("the block wins its own keys and the old section keeps the rest, key by key", () => {
		const root = tempDir("codebase-review-");
		mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
		writeFileSync(
			join(root, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
			JSON.stringify({
				codebase: { review: { base: "main" } },
				"code-review": { maxFiles: 50, diffContext: 5 },
			}),
		);
		const config = loadReviewConfig(root, tempDir("codebase-agent-"));
		expect(config.base).toBe("main");
		expect(config.maxFiles).toBe(50);
		expect(config.diffContext).toBe(5);
	});

	test("a document with no codebase block reads the old section whole", () => {
		const root = tempDir("codebase-review-legacy-");
		mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
		writeFileSync(
			join(root, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
			JSON.stringify({ "code-review": { base: "origin/main", maxFiles: 12 } }),
		);
		const config = loadReviewConfig(root, tempDir("codebase-agent-"));
		expect(config).toEqual({ ...DEFAULT_REVIEW_CONFIG, base: "origin/main", maxFiles: 12 });
	});
});
