import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { tempDir, withAgentDir, withEnv } from "../../fixtures/env.ts";
import { DEFAULT_CONFIG, loadWechatConfig, normalizeConfig } from "./config.ts";

describe("normalizeConfig", () => {
	test("falls back to defaults for an absent object", () => {
		expect(normalizeConfig(undefined, DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
	});

	test("clamps maxReplyChars into range", () => {
		const config = normalizeConfig({ maxReplyChars: 999999 }, DEFAULT_CONFIG);
		expect(config.maxReplyChars).toBe(20000);
	});

	test("caps botAgent at 256 characters", () => {
		const config = normalizeConfig({ botAgent: "x".repeat(400) }, DEFAULT_CONFIG);
		expect(config.botAgent.length).toBe(256);
	});

	test("takes a poll hold only at a sane value", () => {
		expect(normalizeConfig({ pollHoldMs: 4000 }, DEFAULT_CONFIG).pollHoldMs).toBe(4000);
		// Below a second is not a long poll; `0` clears an inherited value.
		expect(normalizeConfig({ pollHoldMs: 500 }, DEFAULT_CONFIG).pollHoldMs).toBeUndefined();
		expect(normalizeConfig({ pollHoldMs: 0 }, { ...DEFAULT_CONFIG, pollHoldMs: 9000 }).pollHoldMs).toBeUndefined();
		expect(normalizeConfig({ pollHoldMs: 999_999 }, DEFAULT_CONFIG).pollHoldMs).toBe(120_000);
	});

	test("keeps an inherited poll hold when the project value is malformed", () => {
		const inherited = { ...DEFAULT_CONFIG, pollHoldMs: 9000 };
		expect(normalizeConfig({ pollHoldMs: "soon" }, inherited).pollHoldMs).toBe(9000);
		expect(normalizeConfig({ pollHoldMs: null }, inherited).pollHoldMs).toBe(9000);
	});

	test("clamps maxMediaBytes into range", () => {
		const low = normalizeConfig({ maxMediaBytes: 1 }, DEFAULT_CONFIG);
		const high = normalizeConfig({ maxMediaBytes: 999 * 1024 * 1024 }, DEFAULT_CONFIG);
		expect(low.maxMediaBytes).toBe(1024);
		expect(high.maxMediaBytes).toBe(100 * 1024 * 1024);
	});

	test("clamps mediaRetentionDays into range, with 0 keeping every file", () => {
		expect(normalizeConfig({ mediaRetentionDays: 0 }, DEFAULT_CONFIG).mediaRetentionDays).toBe(0);
		expect(normalizeConfig({ mediaRetentionDays: -4 }, DEFAULT_CONFIG).mediaRetentionDays).toBe(0);
		expect(normalizeConfig({ mediaRetentionDays: 90 }, DEFAULT_CONFIG).mediaRetentionDays).toBe(90);
		expect(normalizeConfig({ mediaRetentionDays: 99_999 }, DEFAULT_CONFIG).mediaRetentionDays).toBe(3650);
		expect(DEFAULT_CONFIG.mediaRetentionDays).toBe(7);
	});

	test("clamps maxInboundChars into range", () => {
		expect(normalizeConfig({ maxInboundChars: 10 }, DEFAULT_CONFIG).maxInboundChars).toBe(1000);
		expect(normalizeConfig({ maxInboundChars: 999_999 }, DEFAULT_CONFIG).maxInboundChars).toBe(100_000);
		expect(normalizeConfig({ maxInboundChars: 5000 }, DEFAULT_CONFIG).maxInboundChars).toBe(5000);
	});

	test("clamps maxTurnsPerHour", () => {
		expect(normalizeConfig({ maxTurnsPerHour: -5 }, DEFAULT_CONFIG).maxTurnsPerHour).toBe(0);
		expect(normalizeConfig({ maxTurnsPerHour: 10_000 }, DEFAULT_CONFIG).maxTurnsPerHour).toBe(500);
		expect(normalizeConfig({ maxTurnsPerHour: 12 }, DEFAULT_CONFIG).maxTurnsPerHour).toBe(12);
	});

	test("cleans the CDN base URL of trailing slashes", () => {
		const config = normalizeConfig({ cdnBaseUrl: "  https://cdn.example.com/c2c///  " }, DEFAULT_CONFIG);
		expect(config.cdnBaseUrl).toBe("https://cdn.example.com/c2c");
	});

	test("only accepts a boolean typingIndicator", () => {
		expect(normalizeConfig({ typingIndicator: false }, DEFAULT_CONFIG).typingIndicator).toBe(false);
		expect(normalizeConfig({ typingIndicator: "yes" }, DEFAULT_CONFIG).typingIndicator).toBe(true);
	});
});

describe("loadWechatConfig", () => {
	test("merges the project file over the defaults", async () => {
		// The suite runs inside a managed worktree, where the checkout env var would
		// redirect the project document away from this temp directory.
		await withEnv({ PI_WORKTREE_MAIN: undefined }, () =>
			withAgentDir(async () => {
				const cwd = tempDir("wechat-cwd-");
				mkdirSync(join(cwd, CONFIG_DIR_NAME), { recursive: true });
				writeFileSync(join(cwd, CONFIG_DIR_NAME, "bytefly.json"), JSON.stringify({ wechat: { maxReplyChars: 12 } }));
				const config = loadWechatConfig(cwd);
				expect(config.maxReplyChars).toBe(12);
				expect(config.botAgent).toBe(DEFAULT_CONFIG.botAgent);
			}),
		);
	});
});
