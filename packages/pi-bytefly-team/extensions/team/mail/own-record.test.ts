/**
 * The row a pane owns, and the one a join mints.
 *
 * A record used to belong to a transcript, so a `/new` and a `/reload` had to be recognised by the
 * lifecycle reason that produced them, and a start that could not recognise one left the pane a
 * reader. These cases pin the rule that replaced it: a row is looked up by the process that owns it,
 * so a `/new` and a `/reload` find the same one, a restart finds none, and another process's row
 * under the same id is found and refused. No reason and no clock is consulted by the lookup, and the
 * direction every guard fails in is unchanged — a start that cannot prove ownership mints or reads
 * nothing, because a wrong serve hands one peer's mail and work to another.
 *
 * The word a record is filed under is not derived from Pi's title (#1099): it is the name the record
 * carries, else the id's tail, which is what a mint keeps from the row it succeeds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Pane } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
import { sessionRecord } from "../../../../../test/helpers/bus.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { continues, mintRecord, type PaneFacts, rowOfPane } from "./own-record.ts";
import { createBusStore } from "./store.ts";
import type { SessionRecord } from "./types.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
const PID = 4_242;
/** The process's start time: the one fact a reused pid cannot fake. */
const TOKEN = "started-here";
const HOST = "a1b2c3d4e5f60718";

/** This process, as a row records it. */
const PANE: Pane = { pid: PID, host: HOST, startToken: TOKEN };

/** What a start knows about its own pane: the transcript's id included, which the lookup ignores. */
function facts(over: Partial<PaneFacts> = {}): PaneFacts {
	return { pane: PANE, id: "new-session", cwd: "/repo", repoRoot: "/repo", mode: "tui", now: NOW, ...over };
}

/** An empty bus, with the store a case writes rows through. */
async function bus(): Promise<{ store: ReturnType<typeof createBusStore> }> {
	const dir = scratchDir(temps, "pi-own-record-");
	const store = createBusStore({ dir, host: HOST });
	await store.ensure();
	return { store };
}

/** One row as this build writes it, with the fields a case varies. */
async function row(
	store: ReturnType<typeof createBusStore>,
	over: Partial<SessionRecord> = {},
): Promise<SessionRecord> {
	const record: SessionRecord = {
		...sessionRecord("new-session", NOW - 1_000),
		label: "tom",
		pid: PID,
		host: HOST,
		startToken: TOKEN,
		...over,
	};
	await store.writeSession(record);
	return record;
}

describe("the row a pane owns", () => {
	test("is the row filed under this transcript's id — the one a `/reload` kept", async () => {
		const { store } = await bus();
		await row(store);
		const found = await rowOfPane(store, PANE, "new-session");
		expect(found?.id).toBe("new-session");
		expect(found?.label).toBe("tom");
	});

	test("is the row a `/new` left: this pane's, under the transcript it replaced", async () => {
		const { store } = await bus();
		await row(store, { id: "old-session", startedAt: 500 });
		// The transcript's id moved; the pane did not, and the row is found by the pane.
		const found = await rowOfPane(store, PANE, "new-session");
		expect(found?.id).toBe("old-session");
		expect(found?.startedAt).toBe(500);
	});

	test("is nothing for a row another process wrote under this id", async () => {
		const { store } = await bus();
		await row(store, { pid: PID + 1 });
		expect(await rowOfPane(store, PANE, "new-session")).toBeUndefined();
		// A pid the machine reused is settled by the start time, and a stranger's pid by the machine.
		await row(store, { startToken: "another-start" });
		expect(await rowOfPane(store, PANE, "new-session")).toBeUndefined();
		await row(store, { host: "elsewhere0000000" });
		expect(await rowOfPane(store, PANE, "new-session")).toBeUndefined();
	});

	test("is nothing on a bus where this pane has no row — a restart, and a fork", async () => {
		const { store } = await bus();
		await row(store, { pid: PID + 1 });
		expect(await rowOfPane(store, { ...PANE, pid: PID + 9 }, "new-session")).toBeUndefined();
	});

	test("is the freshest row when more than one names this pane", async () => {
		const { store } = await bus();
		await row(store, { id: "older", lastSeen: NOW - 5_000 });
		await row(store, { id: "newer", lastSeen: NOW - 10 });
		expect((await rowOfPane(store, PANE, "new-session"))?.id).toBe("newer");
	});

	test("reads a row an older build wrote, which carries no machine and no start time", async () => {
		const { store } = await bus();
		// No evidence is not a difference: the pid still has to be this process's.
		await row(store, { id: "old-build", host: undefined, startToken: undefined, pid: PID });
		expect((await rowOfPane(store, PANE, "new-session"))?.id).toBe("old-build");
	});
});

describe("the row a join mints", () => {
	test("carries the pane, the transcript and the context that started it", () => {
		const minted = mintRecord(facts());
		expect(minted).toEqual({
			id: "new-session",
			label: "ession",
			pid: PID,
			host: HOST,
			startToken: TOKEN,
			cwd: "/repo",
			repoRoot: "/repo",
			mode: "tui",
			startedAt: NOW,
			lastSeen: NOW,
		});
	});

	test("takes over the age and the name of the row it succeeds", async () => {
		const { store } = await bus();
		const prior = await row(store, {
			id: "new-session",
			label: "tom",
			startedAt: 500,
			details: { team: { name: "tom" } },
		});
		const minted = mintRecord(facts(), { record: prior, state: "gone" });
		// The clock is the session's, not this join's: a resumed pane must not read as new.
		expect(minted.startedAt).toBe(500);
		expect(minted.label).toBe("tom");
		expect(minted.details).toEqual({ team: { name: "tom" } });
	});

	test("takes over the id of a row whose process died", async () => {
		const { store } = await bus();
		// A resumed transcript: the row under this id was written by a process that has since died, so
		// the id is this join's. Taking it is what makes the address a peer sends to resolve again.
		const prior = await row(store, { id: "new-session", pid: PID + 1, startToken: "gone-with-it", startedAt: 500 });
		const minted = mintRecord(facts(), { record: prior, state: "gone" });
		expect(minted.id).toBe("new-session");
		expect(minted.startedAt).toBe(500);
		expect(minted.pid).toBe(PID);
	});

	test("mints an id of its own for a row another process is still serving", async () => {
		const { store } = await bus();
		// Two live panes under one id: the second must not overwrite the first's row and strip the
		// claims a card is worked under, so it takes an id of its own and the row keeps what it has.
		const prior = await row(store, { id: "new-session", pid: PID + 1 });
		const minted = mintRecord(facts(), { record: prior, state: "live" });
		expect(minted.id.startsWith("new-session~")).toBe(true);
		expect(minted.pid).toBe(PID);
	});

	test("claims no watch, whatever the row it succeeds said", async () => {
		const { store } = await bus();
		const prior = await row(store, { watch: "wake", watching: { armed: true, wake: true } });
		const minted = mintRecord(facts(), { record: prior, state: "gone" });
		// A mode is a door's to write: a minted row that carried one would say a session listens
		// before anything armed it.
		expect(minted.watch).toBeUndefined();
		expect(minted.watching).toBeUndefined();
	});

	test("names no machine and no start time when the process cannot answer either", () => {
		const minted = mintRecord(facts({ pane: { pid: PID } }));
		expect(minted.host).toBeUndefined();
		expect(minted.startToken).toBeUndefined();
	});
});

describe("the reason that leaves the pane serving its row", () => {
	test("is a `/new` and a `/reload`, and nothing else", () => {
		expect(continues("new")).toBe(true);
		expect(continues("reload")).toBe(true);
		// A quit ends the pane; a `/resume` and a `/fork` load another session into it.
		for (const reason of ["quit", "resume", "fork", undefined] as const) {
			expect(continues(reason)).toBe(false);
		}
	});
});
