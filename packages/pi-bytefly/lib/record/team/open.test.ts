/**
 * The open that moves a machine across: two earlier layouts, one root.
 *
 * The cases are the upgrade itself, run the way a first read runs it — against real directories,
 * because what is at stake is a card that could vanish rather than a return value.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { repoKeyOf, storeIdOf } from "../store/repo-key.ts";
import { openTeamStore } from "./open.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A host that cannot answer git: the identity is then `local-<pathKey>`, which a case can predict. */
const offlinePi = { exec: async () => ({ stdout: "", stderr: "", code: 1 }) } as unknown as Parameters<
	typeof openTeamStore
>[0];

/** The id this repository is filed under when git says nothing. */
function localId(cwd: string): string {
	return storeIdOf({ id: undefined }, repoKeyOf(cwd));
}

/** One file at `dir`, made with its parents, holding `body`. */
function fileAt(dir: string, name: string, body: string): string {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, name), body);
	return dir;
}

describe("openTeamStore", () => {
	test("carries a board's cards into the one root, and answers that root", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		const id = localId(cwd);
		const old = fileAt(join(agentDir, "repos", id, "board", "cards"), "0004.json", "the fourth card");
		const located = await openTeamStore(offlinePi, cwd, agentDir);
		expect(located.dir).toBe(join(agentDir, "repos", id, "team"));
		expect(readFileSync(join(located.paths.cards, "0004.json"), "utf-8")).toBe("the fourth card");
		// The old root is gone rather than copied twice: one state, one place.
		expect(existsSync(join(old, "0004.json"))).toBe(false);
	});

	test("carries a bus's mail, claims and heartbeats into the same root", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		const id = localId(cwd);
		const bus = join(agentDir, "repos", id, "session-bus");
		fileAt(join(bus, "inbox", "abc"), "1-hello.json", "a message");
		fileAt(join(bus, "claims"), "path.json", "a claim");
		fileAt(join(bus, "hosts"), "host.json", "a heartbeat");
		const located = await openTeamStore(offlinePi, cwd, agentDir);
		expect(readFileSync(join(located.paths.mail, "abc", "1-hello.json"), "utf-8")).toBe("a message");
		expect(readFileSync(join(located.paths.claims, "path.json"), "utf-8")).toBe("a claim");
		expect(readFileSync(join(located.paths.hosts, "host.json"), "utf-8")).toBe("a heartbeat");
	});

	test("carries the flat layout an older build filed under the path key", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		fileAt(join(agentDir, "board", repoKeyOf(cwd), "cards"), "0001.json", "the first card");
		fileAt(join(agentDir, "session-bus", repoKeyOf(cwd), "inbox", "abc"), "1-hi.json", "hi");
		const located = await openTeamStore(offlinePi, cwd, agentDir);
		expect(readFileSync(join(located.paths.cards, "0001.json"), "utf-8")).toBe("the first card");
		expect(readFileSync(join(located.paths.mail, "abc", "1-hi.json"), "utf-8")).toBe("hi");
	});

	test("keeps the newer root's state when both layouts hold one", async () => {
		// A machine that ran the intermediate release: the per-repository root is the newer state, and
		// the flat one it left behind must not overwrite it.
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		fileAt(join(agentDir, "repos", localId(cwd), "board", "cards"), "0004.json", "newer");
		fileAt(join(agentDir, "board", repoKeyOf(cwd), "cards"), "0004.json", "older");
		const located = await openTeamStore(offlinePi, cwd, agentDir);
		expect(readFileSync(join(located.paths.cards, "0004.json"), "utf-8")).toBe("newer");
	});

	test("is idempotent: a second open answers the same root and moves nothing", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		fileAt(join(agentDir, "repos", localId(cwd), "board", "cards"), "0004.json", "a card");
		const first = await openTeamStore(offlinePi, cwd, agentDir);
		const second = await openTeamStore(offlinePi, cwd, agentDir);
		expect(second.dir).toBe(first.dir);
		expect(readFileSync(join(second.paths.cards, "0004.json"), "utf-8")).toBe("a card");
	});

	test("raises when an entry cannot be carried, rather than answering a root it knows is short", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		const id = localId(cwd);
		fileAt(join(agentDir, "repos", id, "board", "cards"), "0004.json", "a card");
		// A file where the root has to be: every entry's move fails, and the old store stays readable.
		mkdirSync(join(agentDir, "repos", id), { recursive: true });
		writeFileSync(join(agentDir, "repos", id, "team"), "not a directory");
		await expect(openTeamStore(offlinePi, cwd, agentDir)).rejects.toThrow(/cards stayed in/);
		expect(readFileSync(join(agentDir, "repos", id, "board", "cards", "0004.json"), "utf-8")).toBe("a card");
	});

	test("answers the lock's directory outside the store, filed by the same id", async () => {
		const agentDir = temps.track(tempDir("pi-team-agent-"));
		const cwd = temps.track(tempDir("pi-team-repo-"));
		const located = await openTeamStore(offlinePi, cwd, agentDir);
		expect(located.lockDir).toBe(join(agentDir, "presence", located.id));
	});
});
