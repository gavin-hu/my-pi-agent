/**
 * The mailbox: one message's shape and guard, the ask a reply names, and the order an inbox reads in.
 *
 * The queue a board draws, and the files no record accounts for, are `ledger.test.ts`'s — the same
 * files, read for a different question.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { landMessage, mailBusDir } from "../../test/helpers/session-mail.ts";
import { INBOX_DIR_NAME } from "./layout.ts";
import { askNamed, type BusMessage, isBusMessage, listArrivals, listMessages } from "./mail.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_700_000_000_000;

const busDir = (): string => mailBusDir(temps);

describe("the ask a reply names", () => {
	test("finds an ask by the key its asker gave it, and by the bus's own id", () => {
		const asked: BusMessage[] = [
			{
				id: "m-1",
				from: "s-1",
				fromLabel: "lead",
				to: "s-2",
				toLabel: "core",
				kind: "ask",
				text: "?",
				at: NOW,
				key: "a1b2c3",
			},
			{ id: "a1b2c4", from: "s-1", fromLabel: "lead", to: "s-2", toLabel: "core", kind: "ask", text: "?", at: NOW },
			{
				id: "m-2",
				from: "s-1",
				fromLabel: "lead",
				to: "s-2",
				toLabel: "core",
				kind: "message",
				text: "?",
				at: NOW,
				key: "a1b2c5",
			},
		];
		expect(askNamed(asked, "a1b2c3")?.id).toBe("m-1");
		expect(askNamed(asked, "a1b2c4")?.id).toBe("a1b2c4");
		// Only an ask answers a reply, and only its own words name it: a message's key is a resend's.
		expect(askNamed(asked, "a1b2c5")).toBeUndefined();
		expect(askNamed(asked, "a1b2c6")).toBeUndefined();
	});
});

describe("the message guard", () => {
	test("accepts a message the bus wrote and refuses a file that only looks like one", () => {
		const message: BusMessage = {
			id: "m-1",
			from: "s-1",
			fromLabel: "team-lead",
			to: "s-2",
			toLabel: "billing-core",
			kind: "message",
			text: "hello",
			at: NOW,
		};
		expect(isBusMessage(message)).toBe(true);
		expect(isBusMessage({ ...message, paths: ["lib/a.ts"] })).toBe(true);
		// The envelope's two references are opaque ids: a string is one, anything else is not a message
		// this build can read.
		expect(isBusMessage({ ...message, replyTo: "a1b2c3", about: "4" })).toBe(true);
		expect(isBusMessage({ ...message, replyTo: 4 })).toBe(false);
		expect(isBusMessage({ ...message, about: ["4"] })).toBe(false);
		expect(isBusMessage({ ...message, to: undefined })).toBe(false);
		expect(isBusMessage({ ...message, paths: [1] })).toBe(false);
		expect(isBusMessage(null)).toBe(false);
	});
});

describe("the inbox's own order", () => {
	test("names the files oldest first, and answers nothing for a directory that is not there", async () => {
		const dir = busDir();
		landMessage(dir, "hash-a", { id: "m-2" }, NOW + 2_000);
		landMessage(dir, "hash-a", { id: "m-1" }, NOW + 1_000);
		expect(await listMessages(join(dir, INBOX_DIR_NAME, "hash-a"))).toEqual(["m-1.json", "m-2.json"]);
		expect(await listMessages(join(dir, INBOX_DIR_NAME, "nobody"))).toEqual([]);
	});

	test("hands out the arrival beside the name, as the file's own clock", async () => {
		const dir = busDir();
		landMessage(dir, "hash-b", { id: "m-2" }, NOW + 2_000);
		landMessage(dir, "hash-b", { id: "m-1" }, NOW + 1_000);
		const arrivals = await listArrivals(join(dir, INBOX_DIR_NAME, "hash-b"));
		// The stamp is the file's mtime rather than the sender's `at`, which is the whole reason the
		// queue is ordered by arrival: `waitingMail` draws that age, and it must not stat for it again.
		expect(arrivals.map((arrival) => arrival.name)).toEqual(["m-1.json", "m-2.json"]);
		expect(arrivals[0]?.at).toBe(statSync(join(dir, INBOX_DIR_NAME, "hash-b", "m-1.json")).mtimeMs);
		expect(await listArrivals(join(dir, INBOX_DIR_NAME, "nobody"))).toEqual([]);
	});
});
