/**
 * The page follows the tree the session works in.
 *
 * A worktree enter or exit moves the session's root, and the page serves the new tree from the
 * address it already claimed: one page, one port, one prefix, and the open tab reloads onto it.
 * Split out of `browse-command.test.ts` when that suite passed the size bar — the command's own
 * surface is one capability, the follow another, and each asks the door for a different fact.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { tempDir, useEnv, withEnv } from "../../../../../test/helpers/env.ts";
import { createFakePi, type FakePi } from "../../../../../test/helpers/fakes.ts";
import {
	fileBrowseCtx,
	makeFixture,
	runCommand,
	type Fixture,
} from "../../../../../test/helpers/fixtures/file-browse.ts";
import { settle, waitFor, REROOT_MS } from "../../../../../test/helpers/process.ts";

import { browseDoor } from "./browse.ts";
import type { PageOutcome } from "../page.ts";

// The opener's switch lives in `serve`, read from the agent directory as well as the project: an isolated one keeps a developer's global `serve.autoOpen` out of the suite.
const agentDir = tempDir("pi-agent-");
const env = useEnv({ [ENV_ROOT]: undefined, PI_CODING_AGENT_DIR: agentDir });
afterAll(() => {
	env.restore();
	rmSync(agentDir, { recursive: true, force: true });
});

let fixture: Fixture | undefined;
let other: Fixture | undefined;

afterEach(() => {
	fixture?.remove();
	fixture = undefined;
	other?.remove();
	other = undefined;
});

/** A fake page whose served root moves with `reroot`, so a follow can be observed. */
function movableServer(root: string): {
	result: PageOutcome;
	reroots: Array<{ root: string; readers: boolean }>;
} {
	let served = root;
	const reroots: Array<{ root: string; readers: boolean }> = [];
	return {
		reroots,
		result: {
			kind: "served",
			page: {
				url: "http://127.0.0.1:4321/code/",
				base: "/code",
				origin: "http://127.0.0.1:4321",
				port: 4321,
				get root() {
					return served;
				},
				reroot(next, readers) {
					served = realpathSync.native(next);
					reroots.push({ root: served, readers: Boolean(readers?.git && readers.diff) });
				},
				close: async () => {},
			},
		},
	};
}

/**
 * Publish the switch a worktree enter or exit publishes.
 *
 * The effective root is the environment's, exactly as `/browse` reads it, so a case
 * sets the variable the switch would set and then emits the trigger. The page reacts
 * asynchronously — it loads the modules a re-root needs — so a case that expects a move
 * waits on the recorder rather than on the emit.
 */
async function switchTo(root: string, pi: FakePi["pi"]): Promise<void> {
	await withEnv({ [ENV_ROOT]: root }, async () => {
		pi.events.emit("worktree:changed", { active: true, path: root });
	});
}

const noOpen = () => {};

/** A door serving a page at a fixed address, so a follow has something to move. */
function doorOver(page: PageOutcome) {
	const { pi } = createFakePi();
	browseDoor(pi, { createServer: async () => page, open: noOpen });
	return pi;
}

describe("the page follows the session's tree", () => {
	test("follows the session into the worktree it switched to", async () => {
		fixture = makeFixture();
		other = makeFixture();
		const page = movableServer(fixture.root);
		const pi = doorOver(page.result);
		const { ctx, notifications } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "", ctx);

		await switchTo(other.root, pi);
		await waitFor(() => page.reroots.length === 1);

		// The readers are rebuilt for the new root, so the header's git context and the
		// diff view are the new tree's, not the one the session left.
		expect(page.reroots).toEqual([{ root: other.root, readers: true }]);
		expect(notifications.at(-1)).toEqual({
			level: "info",
			message: `browse: followed to ${other.root} at http://127.0.0.1:4321/code/browse`,
		});
		await runCommand(pi, "browse", "status", ctx);
		expect(notifications.at(-1)?.message).toContain(other.root);
	});

	test("keeps a subfolder root under the new tree, and falls back to its base", async () => {
		fixture = makeFixture();
		other = makeFixture();
		const bare = makeFixture();
		const page = movableServer(join(fixture.root, "sub"));
		const pi = doorOver(page.result);
		const { ctx } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "sub", ctx);

		await switchTo(other.root, pi);
		await waitFor(() => page.reroots.length === 1);
		expect(page.reroots.at(-1)?.root).toBe(join(other.root, "sub"));

		// A tree without that folder serves its own root instead of failing the follow.
		rmSync(join(bare.root, "sub"), { recursive: true, force: true });
		await switchTo(bare.root, pi);
		await waitFor(() => page.reroots.length === 2);
		expect(page.reroots.at(-1)?.root).toBe(bare.root);
		bare.remove();
	});

	test("stays put when the announced tree is the one it serves", async () => {
		fixture = makeFixture();
		const page = movableServer(fixture.root);
		const pi = doorOver(page.result);
		const { ctx } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "", ctx);

		// The gate is synchronous, so nothing needs waiting for: the same tree is the
		// page's own, and the event costs no reads at all.
		await switchTo(fixture.root, pi);
		expect(page.reroots).toEqual([]);
	});

	test("drops the listener with the page it served", async () => {
		fixture = makeFixture();
		other = makeFixture();
		const page = movableServer(fixture.root);
		const pi = doorOver(page.result);
		const { ctx } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "", ctx);
		await runCommand(pi, "browse", "stop", ctx);

		const target = other.root;
		await withEnv({ [ENV_ROOT]: target }, async () => {
			pi.events.emit("worktree:changed", { active: true, path: target });
			await settle(REROOT_MS);
		});
		expect(page.reroots).toEqual([]);
	});
});
