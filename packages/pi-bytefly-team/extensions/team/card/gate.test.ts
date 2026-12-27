/**
 * The gate setting: neutral project.check reads and writes, sibling config stays intact, and the
 * retired team.land.gate leaf is ignored.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardConfigNow } from "./config.ts";
import { readGateSetting, writeGateSetting } from "./gate.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-team-gate-"));
	agentDir = join(dir, "agent");
	mkdirSync(join(dir, ".pi"), { recursive: true });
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

const projectFile = () => join(dir, ".pi", "bytefly.json");
const readProject = () => JSON.parse(readFileSync(projectFile(), "utf8"));

describe("gate setting", () => {
	test("reads neutral project.check and board config honours it", () => {
		writeFileSync(projectFile(), JSON.stringify({ project: { check: "bun run check" } }));
		expect(readGateSetting(dir, { agentDir })).toBe("bun run check");
		expect(boardConfigNow(dir, { agentDir }).gate).toBe("bun run check");
	});

	test("ignores a retired team.land.gate leaf without migrating it", () => {
		const legacy = { team: { land: { gate: "bun run test", mode: "local" }, names: ["ana"] } };
		writeFileSync(projectFile(), JSON.stringify(legacy));
		expect(readGateSetting(dir, { agentDir })).toBeUndefined();
		expect(readProject()).toEqual(legacy);
	});

	test("writes neutral and leaves sibling settings intact", () => {
		writeFileSync(projectFile(), JSON.stringify({ team: { land: { gate: "old", mode: "remote" } } }));
		writeGateSetting(dir, "make check");
		expect(readProject()).toEqual({
			project: { check: "make check" },
			team: { land: { gate: "old", mode: "remote" } },
		});
	});
});
