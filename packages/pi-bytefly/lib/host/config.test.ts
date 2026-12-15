/**
 * Where the settings documents are, and when they moved.
 *
 * Two facts, because a setting is worth what the pair is worth. The root says which `.pi/bytefly.json`
 * a session reads at all: settings are the repository's, so a worktree's own copy is read by nobody,
 * and the read and the stamp must agree on that or a hand edit is obeyed by nothing and unseen by
 * the surface that would re-read it. The height says when the documents moved: the stamp is what
 * makes a setting obeyed by the next call instead of the next session, and what keeps a checkout
 * that states nothing from re-reading its defaults on every call — a size answers both wrongly,
 * since absence has a size of none and a rewrite that keeps a length is still a different document.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, withEnv } from "../../../../test/helpers/env.ts";
import { gitOk, makeRepo, makeTempTracker } from "../../../../test/helpers/git.ts";
import { configStamp, loadConfigSection, projectDocumentRoot, sameConfigStamp } from "./config.ts";
import { ENV_CHECKOUT } from "./env.ts";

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
		writeFileSync(projectPath, JSON.stringify({ pen: { who: "lead" } }));
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});

	test("moves when a document is rewritten to the same length", () => {
		// The stamp is the write time beside the size, and the write time is the filesystem's to record:
		// two writes microseconds apart are one tick there, so the case states the second document's
		// time and keeps the length equal, which is the half a size cannot answer.
		const { cwd, agentDir, projectPath } = documents(undefined, { pen: { who: "lead" } });
		const before = configStamp(cwd, { agentDir });
		writeFileSync(projectPath, JSON.stringify({ pen: { who: "leax" } }));
		utimesSync(projectPath, 0, 0);
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});

	test("reads the global document as well as the project one", () => {
		const { cwd, agentDir } = documents({ pen: { who: "lead" } });
		const before = configStamp(cwd, { agentDir });
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ pen: { who: "person" } }));
		expect(sameConfigStamp(before, configStamp(cwd, { agentDir }))).toBe(false);
	});
});

/** A directory holding `.pi/bytefly.json` with `document`. */
function withDocument(dir: string, document: unknown): string {
	mkdirSync(join(dir, ".pi"), { recursive: true });
	writeFileSync(join(dir, ".pi", "bytefly.json"), JSON.stringify(document));
	return dir;
}

/**
 * The `chrome` section's rail, and the `web-access` section's result count, read through the loader.
 *
 * The normalizers are local because the root is what these cases are about: importing an extension's
 * own would test that extension instead of the loader every extension passes through.
 */
function railOf(cwd: string): string {
	return loadConfigSection(cwd, "chrome", "none", (raw, base) => (typeof raw?.rail === "string" ? raw.rail : base));
}

function resultsOf(cwd: string): number {
	return loadConfigSection(cwd, "web-access", 8, (raw, base) => {
		const search = raw?.search as { maxResults?: unknown } | undefined;
		return typeof search?.maxResults === "number" ? search.maxResults : base;
	});
}

/** A checkout and a worktree, each stating a different rail and result count. */
function twoTrees(): { checkout: string; worktree: string } {
	const checkout = temps.track(
		withDocument(tempDir("pi-root-checkout-"), { chrome: { rail: "=" }, "web-access": { search: { maxResults: 3 } } }),
	);
	const worktree = temps.track(
		withDocument(tempDir("pi-root-worktree-"), { chrome: { rail: "*" }, "web-access": { search: { maxResults: 9 } } }),
	);
	return { checkout, worktree };
}

/** A repository with one commit and a linked worktree of it, both stating a document. */
async function linkedWorktree(): Promise<{ checkout: string; worktree: string }> {
	const checkout = temps.track(await makeRepo("pi-root-repo-"));
	const worktree = temps.track(join(checkout, ".pi", "worktrees", "case"));
	mkdirSync(join(checkout, ".pi", "worktrees"), { recursive: true });
	await gitOk(["worktree", "add", "-q", "-b", "case", worktree], checkout);
	withDocument(checkout, { chrome: { rail: "=" } });
	withDocument(worktree, { chrome: { rail: "*" } });
	return { checkout, worktree };
}

describe("the project document's root", () => {
	test("a worktree session reads the checkout's document, not its own", async () => {
		const { checkout, worktree } = twoTrees();
		await withEnv({ [ENV_CHECKOUT]: checkout }, () => {
			expect(projectDocumentRoot(worktree)).toBe(checkout);
			expect(railOf(worktree)).toBe("=");
		});
	});

	test("a non-bytefly section resolves there too", async () => {
		// The loader is not bytefly's: eleven other extensions read through it, and they move with it.
		const { checkout, worktree } = twoTrees();
		await withEnv({ [ENV_CHECKOUT]: checkout }, () => {
			expect(resultsOf(worktree)).toBe(3);
		});
	});

	test("a session started inside a worktree finds the checkout through its .git file", async () => {
		// No `PI_WORKTREE_MAIN`: the tool never entered this tree, so the binding does not exist and
		// the second rung has to answer — one read of the worktree's own `.git` pointer.
		const { checkout, worktree } = await linkedWorktree();
		expect(projectDocumentRoot(worktree)).toBe(checkout);
		expect(railOf(worktree)).toBe("=");
	});

	test("the stamp watches the file the load parses", async () => {
		const { checkout, worktree } = await linkedWorktree();
		const agentDir = temps.track(tempDir("pi-root-agent-"));
		const before = configStamp(worktree, { agentDir });
		// The worktree's copy is nobody's: writing it cannot move the stamp.
		writeFileSync(join(worktree, ".pi", "bytefly.json"), JSON.stringify({ chrome: { rail: "~" } }));
		expect(sameConfigStamp(before, configStamp(worktree, { agentDir }))).toBe(true);
		// The checkout's document is the one the read parses, so the stamp follows it. State the write
		// time: two writes can land in one filesystem tick, and the length is equal, so the mtime is
		// the half a size cannot answer.
		const checkoutPath = join(checkout, ".pi", "bytefly.json");
		writeFileSync(checkoutPath, JSON.stringify({ chrome: { rail: "+" } }));
		utimesSync(checkoutPath, 0, 0);
		expect(sameConfigStamp(before, configStamp(worktree, { agentDir }))).toBe(false);
	});

	test("a .git pointer that is no worktree store falls back to cwd", async () => {
		// A submodule's store is `<parent>/.git/modules/<name>`: not a linked worktree, and the
		// working directory is where its settings are.
		const cwd = temps.track(withDocument(tempDir("pi-root-plain-"), { chrome: { rail: "~" } }));
		const parent = temps.track(tempDir("pi-root-parent-"));
		writeFileSync(join(cwd, ".git"), `gitdir: ${join(parent, ".git", "modules", "sub")}\n`);
		expect(projectDocumentRoot(cwd)).toBe(cwd);
		expect(railOf(cwd)).toBe("~");
	});

	test("a .git pointer with no gitdir line falls back to cwd", () => {
		const cwd = temps.track(withDocument(tempDir("pi-root-garbage-"), { chrome: { rail: "~" } }));
		writeFileSync(join(cwd, ".git"), "not a pointer\n");
		expect(projectDocumentRoot(cwd)).toBe(cwd);
	});

	test("a checkout that has gone falls back to cwd", async () => {
		const { checkout, worktree } = twoTrees();
		rmSync(checkout, { recursive: true, force: true });
		await withEnv({ [ENV_CHECKOUT]: checkout }, () => {
			expect(projectDocumentRoot(worktree)).toBe(worktree);
			expect(railOf(worktree)).toBe("*");
		});
	});
});
