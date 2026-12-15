/**
 * Clearing the mail a read told, when the section asks for it.
 *
 * The default is the invariant: a read tells and the files stay. `clearOnRead` is the opt-in that ends
 * the notes a page just told — a `message` and an `event` — and never an `ask` (a debt a peer still
 * expects an answer to) or a `handoff` (work). Four cases hold the promises that costs: the kinds and
 * their neighbour left alone, the default, the debt still answerable after the read that told it, and
 * the page a stale cursor lands on once its own file has gone.
 *
 * The last two go through the real door, because the switch is a `bytefly.json` section a start reads —
 * a store opened with the flag would prove the family and not the wiring.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { busMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createSessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const HOUR = 60 * 60_000;

/** A bus directory the suite owns. */
function busDir(): string {
	return temps.track(tempDir("pi-session-bus-"));
}

/** The four kinds, plus a file this build cannot parse, in one recipient's inbox. */
async function seedInbox(dir: string, to: string): Promise<void> {
	const store = createBusStore({ dir });
	await store.ensure();
	await store.writeMessage(to, busMessage("1-note", to, 1_000));
	await store.writeMessage(to, { ...busMessage("2-event", to, 1_000), kind: "event" });
	await store.writeMessage(to, { ...busMessage("3-ask", to, 1_000), kind: "ask" });
	await store.writeMessage(to, { ...busMessage("4-handoff", to, 1_000), kind: "handoff" });
	await writeFile(join(dir, "mail", storedName(to), "5-junk.json"), "{");
}

/** What one inbox still holds, as file names: the marker included, when one is there. */
async function inboxOf(dir: string, id: string): Promise<string[]> {
	return (await readdir(join(dir, "mail", storedName(id))).catch(() => [] as string[])).sort();
}

describe("the store's clear", () => {
	test("ends the notes a read told, and never a debt, a handoff or a file it cannot parse", async () => {
		const dir = busDir();
		await seedInbox(dir, "reader");
		// A peer holds a copy of the same ids: the clear names one inbox, so those are not reachable.
		await seedInbox(dir, "peer");
		const store = createBusStore({ dir, config: { messageTtlMs: 24 * HOUR, unheldGraceMs: HOUR, clearOnRead: true } });

		const ended = await store.clearTold({ ids: ["1-note", "2-event", "3-ask", "4-handoff"], own: "reader" });
		expect(ended).toEqual(["1-note", "2-event"]);
		// What is left is the debt, the work, and the file no build can read.
		expect(await inboxOf(dir, "reader")).toEqual(["3-ask.json", "4-handoff.json", "5-junk.json"]);
		expect(await inboxOf(dir, "peer")).toEqual([
			"1-note.json",
			"2-event.json",
			"3-ask.json",
			"4-handoff.json",
			"5-junk.json",
		]);
	});

	test("a section that says nothing keeps every file, which is the documented default", async () => {
		const dir = busDir();
		await seedInbox(dir, "reader");
		// No `clearOnRead`, so the switch is off: a read's telling is all a clear asks for, and gets nothing.
		const store = createBusStore({ dir });

		expect(await store.clearTold({ ids: ["1-note", "2-event"], own: "reader" })).toEqual([]);
		expect(await inboxOf(dir, "reader")).toHaveLength(5);
	});
});

describe("the read door with clearOnRead stated", () => {
	/** A joined session on a bus whose project file turns clearing on. */
	async function clearingSession(dir: string): Promise<Awaited<ReturnType<typeof createSessionBus>>> {
		await mkdir(join(dir, ".pi"), { recursive: true });
		await writeFile(join(dir, ".pi", "bytefly.json"), JSON.stringify({ team: { mail: { clearOnRead: true } } }));
		const session = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: dir, key: "shared" },
			now: () => 1_000_000,
			heartbeatMs: 0,
			watchMs: 0,
			alive: () => true,
			startTokenFn: () => "started-here",
		});
		await session.start(
			fakeCtx({ cwd: dir, sessionId: "r1", sessionName: "reader", mode: "tui", hasUI: true }).ctx as ExtensionContext,
		);
		await session.register({ listen: false });
		return session;
	}

	test("a read ends the page's notes, keeps the ask it also told, and answers with the page", async () => {
		const dir = busDir();
		const session = await clearingSession(dir);
		await seedInbox(dir, "r1");

		const page = await session.read();
		// The model is handed the page it read, whatever the files did.
		expect(page.mail.map((message) => message.id).sort()).toEqual(["1-note", "2-event", "3-ask", "4-handoff"]);
		// The notes are gone; the debt, the work and the file no build can read are still there.
		expect(await inboxOf(dir, "r1")).toEqual(["3-ask.json", "4-handoff.json", "5-junk.json"]);

		// A peer's ask is still readable afterwards — the cleared page did not take it.
		const store = createBusStore({ dir });
		expect((await store.peek("r1", { limit: 10 })).mail.map((message) => message.id).sort()).toEqual([
			"3-ask",
			"4-handoff",
		]);
		await session.stop();
	});

	test("the ask the page told is still answerable once its file has been kept", async () => {
		const dir = busDir();
		const session = await clearingSession(dir);
		// A live peer to answer, and the ask it left: a `replyTo` is read from this inbox, not from the sender.
		await writeBusRecord(dir, { id: "s1", label: "s1", lastSeen: 1_000_000 });
		await seedInbox(dir, "r1");
		await session.read();

		const sent = await session.send({ to: "s1", kind: "message", replyTo: "3-ask", text: "answered" });
		expect(sent.delivered).toEqual(["s1"]);
		await session.stop();
	});

	test("a cursor into a page the read cleared costs the one line, not a turn", async () => {
		const dir = busDir();
		const session = await clearingSession(dir);
		await seedInbox(dir, "r1");
		await session.read();

		// The id a model remembers is one the last read ended: the door answers from the position that read
		// kept — the last row still on disk — which is the one line a TTL-removed id already costs.
		const page = await session.read(undefined, "1-note");
		expect(page.cursor).toBe("resume");
		// That page already showed what is left, so the continuation has nothing to add — not a refusal.
		expect(page.mail).toEqual([]);
		expect(page.remaining).toBe(0);
		await session.stop();
	});
});
