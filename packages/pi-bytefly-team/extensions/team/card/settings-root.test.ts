/**
 * The settings a worktree session reads, and when it reads them again.
 *
 * A worktree materialises tracked files only, so `.pi/bytefly.json` is not there and the defaults
 * would answer every question — a lane cap the repository never stated, a team it never named. The
 * identity `repoKeyFor` already resolves knows the checkout (the common git directory's parent), so
 * the config read takes its root from there; this suite proves the read, and `one-card.test.ts`
 * proves what the numbers then do. The second half proves *when* it reads: a document written while
 * the session runs is obeyed by the next call, so a person who changes a setting does not restart.
 *
 * It is its own suite because `store.test.ts` is named at its height in `test/gates/rules/suite-sizes.ts`,
 * and a named suite may not grow.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { tempDir, withEnv } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { type BoardStore, openBoard } from "./door.ts";
import { stubDeferred } from "../../../../../test/helpers/board.ts";

const temps = makeTempTracker();

afterAll(() => temps.flush());

/**
 * A board opened over a worktree, and the document its settings come from.
 *
 * git answers from the session's tree: the worktree is its own toplevel, and the common directory is
 * the checkout's `.git` — whose parent is where the settings live. The document is returned by path
 * so a case can rewrite it under the open store.
 */
async function storeOver(document: unknown): Promise<{ store: BoardStore; path: string }> {
	const checkout = temps.track(tempDir("pi-checkout-"));
	const worktree = temps.track(tempDir("pi-worktree-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	mkdirSync(join(checkout, ".pi"), { recursive: true });
	const path = join(checkout, ".pi", "bytefly.json");
	writeFileSync(path, JSON.stringify(document));
	const pi = {
		exec: async (_command: string, args: string[]) =>
			args.includes("--git-common-dir")
				? { stdout: `${join(checkout, ".git")}\n`, stderr: "", code: 0 }
				: { stdout: `${worktree}\n`, stderr: "", code: 0 },
	} as unknown as Parameters<typeof openBoard>[0];

	const store = await withEnv({ [ENV_ROOT]: worktree }, () =>
		openBoard(pi, worktree, { agentDir, defer: stubDeferred() }),
	);
	return { store, path };
}

describe("the settings a worktree session reads", () => {
	test("are the repository's: the checkout's file, not the worktree's defaults", async () => {
		const { store } = await storeOver({
			team: { wip: { plan: 5, perOwner: 2 }, names: ["api-lead"] },
		});
		// The numbers are the checkout's, not `DEFAULT_WIP`'s, and the team is the one it names.
		expect(store.config().wip).toMatchObject({ plan: 5, perOwner: 2, execute: 5 });
		expect(store.config().names).toEqual(["api-lead"]);
	});
});

describe("a setting written while the session runs", () => {
	test("is obeyed by the store's next call, without reopening it", async () => {
		const { store, path } = await storeOver({ team: { pen: { authority: "person" } } });
		expect(store.config().authority).toBe("person");
		// The change a person makes in `/bytefly settings` while the board is in use.
		writeFileSync(path, JSON.stringify({ team: { pen: { authority: "lead" } } }));
		expect(store.config().authority).toBe("lead");
	});

	test("is seen even when the rewrite keeps the file's length", async () => {
		// `person` and `lead` differ in length, so a size would pass the case above; `plan` 3 to 4
		// does not, and the document is still a different one.
		// The stamp is the write time beside the size, and the write time is the filesystem's to record:
		// two writes microseconds apart are one tick there, so the case states the second document's
		// time and keeps the length equal, which is the half a size cannot answer.
		const { store, path } = await storeOver({ team: { wip: { plan: 3 } } });
		expect(store.config().wip.plan).toBe(3);
		writeFileSync(path, JSON.stringify({ team: { wip: { plan: 4 } } }));
		utimesSync(path, 0, 0);
		expect(store.config().wip.plan).toBe(4);
	});
});
