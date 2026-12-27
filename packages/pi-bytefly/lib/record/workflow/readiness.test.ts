/**
 * The composed readiness read: host facts plus the team's configured gate and the session's tools,
 * with every probe read-only.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readProjectReadiness } from "./readiness.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-readiness-"));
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

const pi: Pick<ExtensionAPI, "exec"> = {
	exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
};

describe("readProjectReadiness", () => {
	test("a bare directory reports missing facts without spawning git", async () => {
		const readiness = await readProjectReadiness(pi, {
			cwd: dir,
			agentDir,
			activeTools: [],
			registeredTools: ["read", "card", "team"],
			settings: {},
		});
		expect(readiness.facts.repo).toEqual({ kind: "none" });
		expect(readiness.blockers.map((item) => item.id)).toEqual(["git", "agents"]);
		expect(readiness.items.find((item) => item.id === "verify")).toMatchObject({
			state: "unknown",
			action: "provide-check",
		});
		expect(readiness.items.find((item) => item.id === "team")?.detail).toBe("needs a git repository");
		expect(readiness.items.find((item) => item.id === "team")?.state).toBe("unknown");
	});

	test("reports no-git with the install door when git is missing", async () => {
		const readiness = await readProjectReadiness(pi, {
			cwd: dir,
			agentDir,
			activeTools: [],
			registeredTools: ["read"],
			settings: {},
			gitAvailable: () => false,
		});
		expect(readiness.facts.repo).toEqual({ kind: "no-git" });
		expect(readiness.items.find((item) => item.id === "git")).toMatchObject({
			state: "missing",
			action: "git-install",
			detail: "git is not installed or not on PATH",
		});
	});

	test("prefers team.land.gate and detects a package.json command; active tools are ok", async () => {
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "bun test" } }));
		mkdirSync(join(dir, ".pi"), { recursive: true });
		writeFileSync(join(dir, ".pi", "bytefly.json"), JSON.stringify({ team: { land: { gate: "bun run check" } } }));
		const readiness = await readProjectReadiness(pi, {
			cwd: dir,
			agentDir,
			activeTools: ["read", "card", "team"],
			registeredTools: ["read", "card", "team"],
			settings: {},
		});
		expect(readiness.facts.check).toEqual({ command: "bun run check", source: "team.land.gate", recorded: true });
		expect(readiness.items.find((item) => item.id === "team")?.state).toBe("ok");
	});

	test("a detected manifest command is unknown and actionable until the gate is recorded", async () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const readiness = await readProjectReadiness(pi, {
			cwd: dir,
			agentDir,
			activeTools: [],
			registeredTools: ["read"],
			settings: {},
		});
		expect(readiness.facts.check).toEqual({
			command: "bun run check",
			source: "package.json",
			recorded: false,
		});
		const verify = readiness.items.find((item) => item.id === "verify");
		expect(verify?.state).toBe("unknown");
		expect(verify?.action).toBe("set-check");
		expect(readiness.blockers.some((item) => item.id === "verify")).toBe(false);
	});
});
