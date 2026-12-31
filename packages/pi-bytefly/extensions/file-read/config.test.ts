/**
 * The `file-read` config section: defaults, clamping, per-format overrides, and project-over-global
 * precedence.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { DEFAULT_CONFIG, isFormatEnabled, loadConfig, normalizeConfig } from "./config.ts";
import { FORMATS } from "./formats.ts";
import { MAX_CHARS, MIN_CHARS } from "./schema.ts";

const roots: string[] = [];

function dir(...parts: string[]): string {
	const base = mkdtempSync(join(tmpdir(), "bytefly-file-read-config-"));
	roots.push(base);
	const full = join(base, ...parts);
	mkdirSync(full, { recursive: true });
	return full;
}

const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
const savedRoot = process.env[ENV_ROOT];
const savedCheckout = process.env[ENV_CHECKOUT];

beforeEach(() => {
	delete process.env[ENV_ROOT];
	delete process.env[ENV_CHECKOUT];
});

afterAll(() => {
	if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	if (savedCheckout === undefined) delete process.env[ENV_CHECKOUT];
	else process.env[ENV_CHECKOUT] = savedCheckout;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("file-read config", () => {
	test("defaults derive format defaults from the table", () => {
		expect(DEFAULT_CONFIG).toEqual({
			maxFileBytes: 20 * 1024 * 1024,
			maxChars: 40_000,
			extractTimeoutMs: 30_000,
			formats: {},
		});
		for (const format of FORMATS) expect(isFormatEnabled(DEFAULT_CONFIG, format)).toBe(format.defaultEnabled);
	});

	test("clamps numeric fields to the shared bounds", () => {
		const low = normalizeConfig({ maxFileBytes: 10, maxChars: 5, extractTimeoutMs: 1 });
		expect(low.maxFileBytes).toBe(1_024);
		expect(low.maxChars).toBe(MIN_CHARS);
		expect(low.extractTimeoutMs).toBe(1_000);
		const high = normalizeConfig({ maxFileBytes: 2 ** 40, maxChars: 10_000_000, extractTimeoutMs: 10_000_000 });
		expect(high.maxFileBytes).toBe(512 * 1024 * 1024);
		expect(high.maxChars).toBe(MAX_CHARS);
		expect(high.extractTimeoutMs).toBe(300_000);
	});

	test("merges per-format booleans and ignores unknown or non-boolean keys", () => {
		const global = normalizeConfig({ formats: { pdf: false, docx: true, xlsx: "nope", unknown: true } });
		expect(global.formats).toEqual({ pdf: false, docx: true });
		const project = normalizeConfig({ formats: { pdf: true, docx: false } }, global);
		expect(project.formats).toEqual({ pdf: true, docx: false });
		expect(isFormatEnabled(project, FORMATS.find((format) => format.id === "pdf")!)).toBe(true);
		expect(isFormatEnabled(project, FORMATS.find((format) => format.id === "docx")!)).toBe(false);
	});

	test("loads the project document over the global one", () => {
		const agentDir = dir("agent");
		const project = dir("project");
		mkdirSync(join(project, ".pi"), { recursive: true });
		process.env.PI_CODING_AGENT_DIR = agentDir;
		writeFileSync(
			join(agentDir, "bytefly.json"),
			JSON.stringify({ "file-read": { maxChars: 1_000, formats: { pdf: false, docx: false } } }),
		);
		writeFileSync(
			join(project, ".pi", "bytefly.json"),
			JSON.stringify({ "file-read": { maxChars: 2_000, formats: { pdf: true } } }),
		);
		const config = loadConfig(project);
		expect(config.maxChars).toBe(2_000);
		expect(config.formats).toEqual({ pdf: true, docx: false });
	});
});
