/**
 * The composed readiness read: host facts, the neutral project check and contributed rows, with
 * every base probe read-only.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { READINESS_COLLECT_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { registerReadinessContribution } from "@gavin-hu/pi-bytefly/lib/host/readiness.ts";
import { readProjectReadiness } from "./readiness-model.ts";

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
		expect(readiness.items.some((item) => item.id === "team")).toBe(false);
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

	test("prefers the neutral project.check and detects a package.json command; base has no team row", async () => {
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "bun test" } }));
		mkdirSync(join(dir, ".pi"), { recursive: true });
		writeFileSync(join(dir, ".pi", "bytefly.json"), JSON.stringify({ project: { check: "bun run check" } }));
		const readiness = await readProjectReadiness(pi, {
			cwd: dir,
			agentDir,
			activeTools: ["read", "card", "team"],
			registeredTools: ["read", "card", "team"],
			settings: {},
		});
		expect(readiness.facts.check).toEqual({ command: "bun run check", source: "project.check", recorded: true });
		expect(readiness.items.some((item) => item.id === "team")).toBe(false);
	});

	test("collects contributed rows through the readiness event channel", async () => {
		const handlers = new Map<string, Array<(data: unknown) => void>>();
		const bus = {
			on: (channel: string, handler: (data: unknown) => void) => {
				handlers.set(channel, [...(handlers.get(channel) ?? []), handler]);
				return () => {};
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of handlers.get(channel) ?? []) handler(data);
			},
		};
		const withEvents = { ...pi, events: bus } as Pick<ExtensionAPI, "exec"> & Partial<Pick<ExtensionAPI, "events">>;
		registerReadinessContribution(withEvents as unknown as ExtensionAPI, () => ({
			id: "team",
			state: "ok",
			detail: "card & team active",
		}));
		const readiness = await readProjectReadiness(withEvents, {
			cwd: dir,
			agentDir,
			activeTools: ["card", "team"],
			registeredTools: ["card", "team"],
			settings: {},
		});
		expect(handlers.get(READINESS_COLLECT_CHANNEL)).toHaveLength(1);
		expect(readiness.items.find((item) => item.id === "team")).toMatchObject({ state: "ok" });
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
