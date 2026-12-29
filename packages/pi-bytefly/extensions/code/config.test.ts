/**
 * The `code` config section: defaults, normalizing, and project-over-global precedence.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { DEFAULT_CONFIG, loadConfig, normalizeConfig } from "./config.ts";

const roots: string[] = [];

function dir(...parts: string[]): string {
	const base = mkdtempSync(join(tmpdir(), "bytefly-code-config-"));
	roots.push(base);
	const full = join(base, ...parts);
	mkdirSync(full, { recursive: true });
	return full;
}

const savedRoot = process.env[ENV_ROOT];
const savedCheckout = process.env[ENV_CHECKOUT];

beforeEach(() => {
	delete process.env[ENV_ROOT];
	delete process.env[ENV_CHECKOUT];
});

afterAll(() => {
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	if (savedCheckout === undefined) delete process.env[ENV_CHECKOUT];
	else process.env[ENV_CHECKOUT] = savedCheckout;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("code config", () => {
	test("defaults to asking before building and syncing before queries", () => {
		expect(DEFAULT_CONFIG).toEqual({ autoIndex: "ask", autoSync: true });
		expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG);
	});

	test("accepts valid values and ignores invalid ones", () => {
		expect(normalizeConfig({ autoIndex: "on", autoSync: false })).toEqual({ autoIndex: "on", autoSync: false });
		expect(normalizeConfig({ autoIndex: "off" })).toEqual({ autoIndex: "off", autoSync: true });
		expect(normalizeConfig({ autoIndex: "yes", autoSync: "nope" })).toEqual(DEFAULT_CONFIG);
	});

	test("merges the project document over the global document", () => {
		const agentDir = dir("agent");
		const project = dir("project");
		mkdirSync(join(project, ".pi"), { recursive: true });
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ code: { autoIndex: "on", autoSync: false } }));
		writeFileSync(join(project, ".pi", "bytefly.json"), JSON.stringify({ code: { autoIndex: "off" } }));
		expect(loadConfig(project, { agentDir })).toEqual({ autoIndex: "off", autoSync: false });
	});
});
