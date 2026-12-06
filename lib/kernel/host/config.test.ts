/**
 * When the settings documents moved: the pair a board stamps before every call.
 *
 * The stamp is what makes a setting obeyed by the next call instead of the next session, and what
 * keeps a checkout that states nothing from re-reading its defaults on every call — the two cases
 * here are the ones that difference turns on. A size would answer both wrongly: absence has a size
 * of none, and a rewrite that keeps a document's length is still a different document.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { configStamp, sameConfigStamp } from "./config.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** An agent directory and a repository directory, holding the documents they are given. */
function documents(global?: unknown, project?: unknown): { cwd: string; agentDir: string; projectPath: string } {
	const agentDir = temps.track(tempDir("pi-stamp-agent-"));
	const cwd = temps.track(tempDir("pi-stamp-project-"));
	const projectPath = join(cwd, ".pi", "bytefly.json");
	if (global !== undefined) writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify(global));
	if (project !== undefined) {
		mkdirSync(join(cwd, ".pi"), { recursive: true });
		writeFileSync(projectPath, JSON.stringify(project));
	}
	return { cwd, agentDir, projectPath };
}

describe("configStamp", () => {
	test("treats two absent documents as one state", () => {
		// The ordinary checkout: nobody ever ran `/bytefly settings`, and a stamp that compared
		// absence as a change would re-read the defaults on every card call.
		const { cwd, agentDir } = documents();
		expect(sameConfigStamp(configStamp(cwd, { agentDir }), configStamp(cwd, { agentDir }))).toBe(true);
	});

	test("moves when a project document appears", () => {
		const { cwd, agentDir, projectPath } = documents();
		const before = configStamp(cwd, { agentDir });
		mkdirSync(join(cwd, ".pi"), { recursive: true });
		writeFileSync(projectPath, JSON.stringify({ board: { authority: "lead" } }));
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});

	test("moves when a document is rewritten to the same length", () => {
		// The stamp is the write time beside the size, and the write time is the filesystem's to record:
		// two writes microseconds apart are one tick there, so the case states the second document's
		// time and keeps the length equal, which is the half a size cannot answer.
		const { cwd, agentDir, projectPath } = documents(undefined, { board: { authority: "lead" } });
		const before = configStamp(cwd, { agentDir });
		writeFileSync(projectPath, JSON.stringify({ board: { authority: "leax" } }));
		utimesSync(projectPath, 0, 0);
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});

	test("reads the global document as well as the project one", () => {
		const { cwd, agentDir } = documents({ board: { authority: "lead" } });
		const before = configStamp(cwd, { agentDir });
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ board: { authority: "person" } }));
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});
});
