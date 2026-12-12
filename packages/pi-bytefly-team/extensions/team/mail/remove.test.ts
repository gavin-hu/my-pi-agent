/**
 * Removing a record nobody owns: the door `x` opens on a gone session row.
 *
 * The store has had `removeSession` all along; what was missing was the one writer allowed to call
 * it. The rule is the state the row was drawn with — a process that is gone — read again at the
 * write, so a stale screen cannot remove a peer that came back, and this session's own row stays
 * `/team leave`'s. The cases below are those three refusals and the removal itself, which leaves the
 * record's mail where it is: that is what makes it mail no record holds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { sessionRecord } from "../../../../../test/helpers/bus.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A dead peer's pid, and a live one's: the seam is what decides which row is `gone`. */
const DEAD_PID = 999_999;
const LIVE_PID = 424_242;

/**
 * One started bus with two peer records: one whose process is gone, one whose is running.
 *
 * The session's own id is `h1`, so every refusal can be asked about it too.
 */
async function bus(): Promise<{ dir: string; session: SessionBus; store: ReturnType<typeof createBusStore> }> {
	const dir = temps.track(tempDir("pi-session-bus-remove-"));
	const store = createBusStore({ dir });
	await store.writeSession({ ...sessionRecord("dead", 900), pid: DEAD_PID, label: "dead" });
	await store.writeSession({ ...sessionRecord("live", 900), pid: LIVE_PID, label: "live" });
	const session = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => 1_000,
		heartbeatMs: 0,
		watchMs: 0,
		alive: (pid) => pid !== DEAD_PID,
		startTokenFn: () => "started-here",
	});
	await session.start(
		fakeCtx({ cwd: "/repo", sessionId: "h1", sessionName: "me", mode: "tui", hasUI: true }).ctx as ExtensionContext,
	);
	// The door is a join's, as `discard` is: this session's own id is one of the two things the
	// guard compares, and a session on no bus has no row for the store to keep out of reach.
	await session.register({ listen: false });
	return { dir, session, store };
}

describe("removing a record nobody owns", () => {
	test("takes a gone record and answers the name that went", async () => {
		const { session, store } = await bus();
		expect(await session.removeRecord("dead")).toEqual({ label: "dead" });
		expect((await store.sessions()).map((entry) => entry.id)).not.toContain("dead");
		await session.stop();
	});

	test("leaves the record's mail where it is, which is what makes it unaccounted", async () => {
		const { session, store } = await bus();
		await store.writeMessage("dead", {
			id: "1-a",
			from: "s1",
			fromLabel: "gavin",
			to: "dead",
			toLabel: "dead",
			kind: "message",
			text: "hello",
			at: 1,
		});
		await session.removeRecord("dead");
		// The record is gone and the file stays: an inbox no record holds is the Unaccounted tab's.
		expect((await store.sessions()).map((entry) => entry.id)).not.toContain("dead");
		expect((await store.peek("dead", { limit: 10 })).mail.map((message) => message.id)).toEqual(["1-a"]);
		await session.stop();
	});

	test("refuses a peer whose process is running, and says which state it read", async () => {
		const { session, store } = await bus();
		await expect(session.removeRecord("live")).rejects.toThrow("That record is live");
		expect((await store.sessions()).map((entry) => entry.id)).toContain("live");
		await session.stop();
	});

	test("refuses this session's own row and points at the door that ends it", async () => {
		const { session } = await bus();
		await expect(session.removeRecord("h1")).rejects.toThrow("/team leave");
		await session.stop();
	});

	test("refuses an id the bus no longer holds, without writing anything", async () => {
		const { session } = await bus();
		await expect(session.removeRecord("nobody")).rejects.toThrow("not on the bus any more");
		await session.stop();
	});
});
