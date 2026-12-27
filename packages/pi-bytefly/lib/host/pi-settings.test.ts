/**
 * Explicit Pi settings presence: only keys the global or project settings file names count, so a
 * merged default cannot be mistaken for a reader's choice.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { explicitPiSettings } from "./pi-settings.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-settings-presence-"));
	agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

describe("explicitPiSettings", () => {
	test("is false when neither settings file names the key", () => {
		expect(explicitPiSettings(dir, { agentDir })).toEqual({ quietStartup: false, theme: false });
	});

	test("reads explicit keys from the global and project files", () => {
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ quietStartup: false }));
		writeFileSync(join(dir, "package.json"), "{}");
		mkdirSync(join(dir, ".pi"), { recursive: true });
		writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ theme: "dark" }));
		expect(explicitPiSettings(dir, { agentDir })).toEqual({ quietStartup: true, theme: true });
	});

	test("ignores a malformed settings document", () => {
		writeFileSync(join(agentDir, "settings.json"), "{not json");
		expect(explicitPiSettings(dir, { agentDir })).toEqual({ quietStartup: false, theme: false });
	});
});
