/**
 * The mail a board counts: the page the bus holds, the asks a reply names, and the files no record holds.
 *
 * Every case writes real files into a temp bus directory — arrival order, a message that will not
 * parse, a fan-out folded by recipient — because those are properties of a directory, not of a
 * value. The mailbox's own cases are `mail.test.ts`'s.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { landMessage, mailBusDir } from "../../../../../test/helpers/session-mail.ts";
import { MAIL_DIR_NAME, storedName } from "./layout.ts";
import {
	type MailRecord,
	ASK_BOUND_MS,
	mailOf,
	overdue,
	readMailLedger,
	untoldIn,
	type WaitingPage,
} from "./ledger.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_700_000_000_000;

const busDir = (): string => mailBusDir(temps);

describe("the asks nobody answered", () => {
	test("counts an ask past the bound, with the arrival that makes its age", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "a-old", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-1"), { id: "a-new", kind: "ask" }, NOW + ASK_BOUND_MS);
		const ledger = await readMailLedger(dir, [record("s-1")]);
		// The bound is exclusive: a message exactly on it is still a peer's turn in flight.
		expect(overdue(ledger, "s-1", NOW + ASK_BOUND_MS)).toEqual({ count: 1, since: NOW, gone: 0 });
		expect(overdue(ledger, "s-1", NOW)).toBeUndefined();
	});

	test("is cleared by a reply naming the id, and by one naming the key the asker minted", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "a-by-id", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-1"), { id: "a-by-key", key: "k-1", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-2"), { id: "r-1", replyTo: "a-by-id" }, NOW + 1_000);
		landMessage(dir, storedName("s-2"), { id: "r-2", replyTo: "k-1" }, NOW + 1_000);
		const ledger = await readMailLedger(dir, [record("s-1"), record("s-2")]);
		expect(overdue(ledger, "s-1", NOW + 60_000)).toBeUndefined();
	});

	test("is one inbox's debt, though the answer is the whole bus's", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "a-1", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-2"), { id: "b-1", kind: "ask" }, NOW + 5_000);
		const ledger = await readMailLedger(dir, [record("s-1"), record("s-2")]);
		expect(overdue(ledger, "s-1", NOW + 60_000)).toEqual({ count: 1, since: NOW, gone: 0 });
		expect(overdue(ledger, "s-2", NOW + 60_000)).toEqual({ count: 1, since: NOW + 5_000, gone: 0 });
		// An inbox no record holds, and one the bus holds but nobody wrote to: both owe nothing.
		expect(overdue(ledger, "nobody", NOW + 60_000)).toBeUndefined();
		const empty = await readMailLedger(busDir(), [record("s-3")]);
		expect(overdue(empty, "s-3", NOW + 60_000)).toBeUndefined();
	});

	test("leaves a handoff out: a message that assigns no answer is not a debt", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "h-1" }, NOW);
		const ledger = await readMailLedger(dir, [record("s-1")]);
		expect(overdue(ledger, "s-1", NOW + 60_000)).toBeUndefined();
	});

	test("names an ask whose asker left as gone, not as a debt nobody can pay", async () => {
		// An answer is a file in the asker's inbox, so an ask from a session the bus has pruned is one
		// no reply can reach. It is still counted, and counted apart (#1395).
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "a-departed", kind: "ask", from: "s-9" }, NOW);
		landMessage(dir, storedName("s-1"), { id: "a-live", kind: "ask", from: "s-2" }, NOW + 5_000);
		const ledger = await readMailLedger(dir, [record("s-1"), record("s-2")]);
		expect(overdue(ledger, "s-1", NOW + 60_000, new Set(["s-1", "s-2"]))).toEqual({
			count: 1,
			since: NOW,
			gone: 1,
		});
		// With no liveness read every ask is a debt, which is the answer for a caller that read no records.
		expect(overdue(ledger, "s-1", NOW + 60_000)).toEqual({ count: 2, since: NOW, gone: 0 });
	});
});

/** The page a caller draws from one read of the bus: the projection every surface uses. */
const busPage = async (dir: string): Promise<WaitingPage> => mailOf(await readMailLedger(dir, []));

describe("the waiting queue", () => {
	test("is empty where no bus has ever written, and where only records exist", async () => {
		const dir = busDir();
		expect((await busPage(dir)).messages).toEqual([]);
		mkdirSync(join(dir, MAIL_DIR_NAME), { recursive: true });
		expect((await busPage(dir)).messages).toEqual([]);
	});

	test("reads the front of the queue first, by when it landed", async () => {
		const dir = busDir();
		landMessage(dir, "hash-a", { id: "m-2" }, NOW + 2_000);
		landMessage(dir, "hash-a", { id: "m-1" }, NOW + 1_000);
		landMessage(dir, "hash-b", { id: "m-3" }, NOW + 3_000);
		expect((await busPage(dir)).messages.map((row) => row.id)).toEqual(["m-1", "m-2", "m-3"]);
	});

	test("orders by arrival, not by the sender's own clock", async () => {
		const dir = busDir();
		// A peer whose clock runs a day ahead stamps its message with 1970 and lands it last:
		// the queue is the inbox's clock, so it is read last.
		landMessage(dir, "hash-a", { id: "m-ahead", at: NOW + 86_400_000 }, NOW + 1_000);
		landMessage(dir, "hash-a", { id: "m-late-stamp", at: 1 }, NOW + 2_000);
		expect((await busPage(dir)).messages.map((row) => row.id)).toEqual(["m-ahead", "m-late-stamp"]);
	});

	test("draws a broadcast once, naming every recipient it waits for", async () => {
		const dir = busDir();
		landMessage(dir, "hash-a", { id: "m-all", kind: "event", to: "s-2", toLabel: "billing-core" }, NOW);
		landMessage(dir, "hash-b", { id: "m-all", kind: "event", to: "s-3", toLabel: "ops-helper" }, NOW);
		landMessage(dir, "hash-c", { id: "m-all", kind: "event", to: "s-4", toLabel: "team-lead" }, NOW);
		const page = await busPage(dir);
		expect(page.messages).toHaveLength(1);
		expect(page.messages[0]?.to).toEqual([
			// No record holds any of these inboxes, so every copy is `held: false` — the fact the Waiting
			// pane leaves a message out by (#1491).
			{ id: "s-2", label: "billing-core", held: false },
			{ id: "s-3", label: "ops-helper", held: false },
			{ id: "s-4", label: "team-lead", held: false },
		]);
		expect(page.messages[0]?.kind).toBe("event");
	});

	test("folds a fan-out by recipient id, so a shared name stays two and one session stays one", async () => {
		const dir = busDir();
		// Two different sessions wear one label — the case a name cannot answer for.
		landMessage(dir, "hash-a", { id: "m-shared", kind: "event", to: "s-2", toLabel: "billing-core" }, NOW);
		landMessage(dir, "hash-b", { id: "m-shared", kind: "event", to: "s-3", toLabel: "billing-core" }, NOW);
		// One session's message reached two inboxes, which is one recipient twice over.
		landMessage(dir, "hash-a", { id: "m-twice", kind: "event", to: "s-5", toLabel: "ops-helper" }, NOW + 1_000);
		landMessage(dir, "hash-b", { id: "m-twice", kind: "event", to: "s-5", toLabel: "ops-helper" }, NOW + 1_000);
		const page = await busPage(dir);
		expect(page.messages.map((row) => row.to)).toEqual([
			[
				{ id: "s-2", label: "billing-core", held: false },
				{ id: "s-3", label: "billing-core", held: false },
			],
			[{ id: "s-5", label: "ops-helper", held: false }],
		]);
	});

	test("is the whole bus in arrival order: the cap belongs to the surface that draws it", async () => {
		const dir = busDir();
		for (let index = 0; index < 9; index++) {
			landMessage(dir, "hash-a", { id: `m-${String(index).padStart(2, "0")}` }, NOW + index * 1_000);
		}
		const page = await busPage(dir);
		expect(page.messages).toHaveLength(9);
		expect(page.messages[0]?.id).toBe("m-00");
	});

	test("skips a file that will not parse or is not a message, and keeps the queue behind it", async () => {
		const dir = busDir();
		const inbox = join(dir, MAIL_DIR_NAME, "hash-a");
		mkdirSync(inbox, { recursive: true });
		writeFileSync(join(inbox, "broken.json"), "{ not json\n", "utf-8");
		writeFileSync(join(inbox, "half.json"), JSON.stringify({ id: "m-half", from: "s-1" }), "utf-8");
		writeFileSync(join(inbox, "notes.txt"), "not mail\n", "utf-8");
		landMessage(dir, "hash-a", { id: "m-1" }, NOW);
		expect((await busPage(dir)).messages.map((row) => row.id)).toEqual(["m-1"]);
	});

	test("never consumes: every file is byte-identical after a read", async () => {
		const dir = busDir();
		landMessage(dir, "hash-a", { id: "m-1" }, NOW);
		landMessage(dir, "hash-b", { id: "m-all", kind: "event" }, NOW);
		const before = inboxSnapshot(dir);
		await busPage(dir);
		await busPage(dir);
		expect(inboxSnapshot(dir)).toEqual(before);
	});

	test("carries the text whole, because a row shows a title and the hover says the rest", async () => {
		const dir = busDir();
		landMessage(
			dir,
			"hash-a",
			{ id: "m-1", text: "the gateway owner is on holiday; take the webhook drift card" },
			NOW,
		);
		expect((await busPage(dir)).messages[0]?.text).toBe("the gateway owner is on holiday; take the webhook drift card");
	});
});

/** Every file under the inboxes, with its bytes and its mtime: what a read must not change. */
function inboxSnapshot(dir: string): Record<string, string> {
	const out: Record<string, string> = {};
	const root = join(dir, MAIL_DIR_NAME);
	for (const inbox of readdirSync(root)) {
		for (const name of readdirSync(join(root, inbox)).sort()) {
			const path = join(root, inbox, name);
			out[`${inbox}/${name}`] = `${readFileSync(path, "utf-8")}@${String(statSync(path).mtimeMs)}`;
		}
	}
	return out;
}

/** A record the ledger can count against: the id, the name, and what it was told. */
const record = (id: string, told: string[] = []): MailRecord => ({ id, label: id, told });

describe("the mail ledger", () => {
	test("one pass answers a row's count and the queue it sits in", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "m-1", to: "s-1" }, NOW + 1_000);
		landMessage(dir, storedName("s-1"), { id: "m-2", to: "s-1" }, NOW + 2_000);
		landMessage(dir, storedName("s-1"), { id: "m-3", to: "s-1" }, NOW + 3_000);
		const ledger = await readMailLedger(dir, [record("s-1", ["m-1"])]);
		expect(untoldIn(ledger, "s-1")).toBe(2);
		expect(ledger.untold).toBe(2);
		// Told mail is not waiting to hear about it, but it is still in the inbox until consumed.
		expect(ledger.messages.map((message) => message.id)).toEqual(["m-1", "m-2", "m-3"]);
	});

	test("names a file it cannot read instead of counting it as a message", async () => {
		const dir = busDir();
		const inbox = join(dir, MAIL_DIR_NAME, storedName("s-1"));
		mkdirSync(inbox, { recursive: true });
		writeFileSync(join(inbox, "m-bad.json"), "{ not json");
		landMessage(dir, storedName("s-1"), { id: "m-1", to: "s-1" }, NOW);
		const ledger = await readMailLedger(dir, [record("s-1")]);
		expect(ledger.inboxes[0]?.unreadable).toEqual(["m-bad.json"]);
		// Named, not counted: the row's number is the mail its reader can open, and this file is not
		// one — a card that counted it would promise mail no line explains.
		expect(untoldIn(ledger, "s-1")).toBe(1);
		expect(ledger.messages.map((message) => message.id)).toEqual(["m-1"]);
	});

	test("names the asks a reply answers, by the ask's id and by the key its asker minted", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "m-ask", kind: "ask", key: "a1b2c3d", to: "s-1" }, NOW);
		landMessage(dir, storedName("s-1"), { id: "m-reply", to: "s-1", replyTo: "m-ask" }, NOW + 1_000);
		landMessage(dir, storedName("s-1"), { id: "m-reply-key", to: "s-1", replyTo: "a1b2c3d" }, NOW + 2_000);
		const page = await busPage(dir);
		// The set holds what a reply carried, so an ask is answered by either word it may be named by.
		expect([...page.replies].sort()).toEqual(["a1b2c3d", "m-ask"]);
		expect(page.replies.has("m-other")).toBe(false);
	});
});
