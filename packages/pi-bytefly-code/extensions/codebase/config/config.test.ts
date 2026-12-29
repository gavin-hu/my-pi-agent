import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { ENV_CHECKOUT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { DEFAULT_CONFIG, LIVE_INTERVAL_MIN, loadConfig } from "./browse.ts";
import { DEFAULT_REVIEW_CONFIG, loadReviewConfig } from "./review.ts";

/** Write one document at the global or project location of the shared config. */
function writeDoc(path: string, document: unknown): void {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, JSON.stringify(document));
}

describe("the codebase config", () => {
	let cwd = "";
	let agentDir = "";
	let projectDoc = "";
	let globalDoc = "";
	let savedCheckout: string | undefined;

	beforeEach(() => {
		savedCheckout = process.env[ENV_CHECKOUT];
		delete process.env[ENV_CHECKOUT];
		cwd = mkdtempSync(join(tmpdir(), "pi-codebase-config-"));
		agentDir = mkdtempSync(join(tmpdir(), "pi-codebase-agent-"));
		projectDoc = join(cwd, CONFIG_DIR_NAME, "bytefly.json");
		globalDoc = join(agentDir, "bytefly.json");
	});

	afterEach(() => {
		if (savedCheckout === undefined) delete process.env[ENV_CHECKOUT];
		else process.env[ENV_CHECKOUT] = savedCheckout;
		rmSync(cwd, { recursive: true, force: true });
		rmSync(agentDir, { recursive: true, force: true });
	});

	test("falls back to defaults when neither document exists", () => {
		expect(loadConfig(cwd, agentDir)).toEqual(DEFAULT_CONFIG);
		expect(loadReviewConfig(cwd, agentDir)).toEqual(DEFAULT_REVIEW_CONFIG);
	});

	test("reads the new block over the legacy section key by key, and the project over the global", () => {
		writeDoc(globalDoc, {
			"file-browse": { maxFileBytes: 100, maxTextLines: 10 },
			codebase: { browse: { maxFileBytes: 200 } },
		});
		writeDoc(projectDoc, {
			"file-browse": { maxTextLines: 20, thumbnails: false },
			codebase: { browse: { liveIntervalMs: 100 } },
		});

		const config = loadConfig(cwd, agentDir);
		expect(config.maxFileBytes).toBe(200);
		expect(config.maxTextLines).toBe(20);
		expect(config.thumbnails).toBe(false);
		expect(config.liveIntervalMs).toBe(LIVE_INTERVAL_MIN);
		expect(config.markdown).toBe(DEFAULT_CONFIG.markdown);
	});

	test("does the same for the review block", () => {
		writeDoc(globalDoc, {
			"code-review": { base: "main", maxFiles: 5 },
			codebase: { review: { maxFiles: 3 } },
		});
		writeDoc(projectDoc, {
			"code-review": { diffContext: 1, maxFiles: 9 },
			codebase: { review: { base: "origin/dev" } },
		});

		const config = loadReviewConfig(cwd, agentDir);
		expect(config.base).toBe("origin/dev");
		expect(config.diffContext).toBe(1);
		expect(config.maxFiles).toBe(9);
	});
});
