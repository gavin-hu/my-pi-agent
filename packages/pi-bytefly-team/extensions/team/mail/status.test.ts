/**
 * The mail no session record accounts for: the page the board draws, and how the ledger counts it.
 *
 * Every case writes real files into a temp bus directory — a missing record, a misfiled message, a
 * file that will not parse — because those are properties of a directory, not of a value.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { landMessage, mailBusDir } from "../../../../../test/helpers/session-mail.ts";
import { MAIL_DIR_NAME, storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { type MailRecord, readMailLedger } from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";
import { unaccountedMail, unaccountedOf } from "./status.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_700_000_000_000;

const busDir = (): string => mailBusDir(temps);

/** A record the ledger can count against: the id, the name, and what it was told. */
const record = (id: string, told: string[] = []): MailRecord => ({ id, label: id, told });

describe("the mail no record accounts for", () => {
	test("answers the message no record carries, and not the one it does", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-live"), { id: "m-known", to: "s-live" }, NOW);
		landMessage(
			dir,
			storedName("s-gone"),
			{ id: "m-orphan", to: "s-gone", fromLabel: "gavin", kind: "ask" },
			NOW + 1_000,
		);
		// An inbox is named after the session it serves, and the roster counts mail by that record, so an
		// inbox no record names is mail with no row to hang a number on.
		const found = await unaccountedMail(dir, new Set(["s-live"]));
		expect(found.messages.map((entry) => entry.message.id)).toEqual(["m-orphan"]);
		expect(found.count).toBe(1);
		// The arrival travels with it: a message that sat for hours is the fact a reader judges by.
		expect(found.messages[0]?.at).toBe(
			statSync(join(dir, MAIL_DIR_NAME, storedName("s-gone"), "m-orphan.json")).mtimeMs,
		);
		expect(found.messages[0]?.message.toLabel).toBe("billing-core");
		expect(await unaccountedMail(dir, new Set(["s-live", "s-gone"]))).toEqual({ messages: [], count: 0 });
	});

	test("reads the inbox, not the field a message was written with", async () => {
		const dir = busDir();
		// The writer files a message under its recipient's name, so the two agree on a real bus. Where
		// they would not, the inbox decides: a record that still holds the directory can read what is
		// in it, so calling that mail ownerless would offer a person a drop of mail a session still has.
		landMessage(dir, storedName("s-live"), { id: "m-misfiled", to: "s-gone" }, NOW);
		expect(await unaccountedMail(dir, new Set(["s-live"]))).toEqual({ messages: [], count: 0 });
	});

	test("answers a fan-out file by file, oldest first", async () => {
		const dir = busDir();
		landMessage(
			dir,
			storedName("s-gone-2"),
			{ id: "m-all", kind: "event", to: "s-gone-2", toLabel: "ben" },
			NOW + 2_000,
		);
		landMessage(
			dir,
			storedName("s-gone-1"),
			{ id: "m-all", kind: "event", to: "s-gone-1", toLabel: "amy" },
			NOW + 1_000,
		);
		// Two dead records are two files, which is what a drop has to name: the page draws the fan-out
		// as one row, and a listing that did the same could not be acted on.
		const found = await unaccountedMail(dir, new Set());
		expect(found.messages.map((entry) => entry.message.toLabel)).toEqual(["amy", "ben"]);
	});

	test("skips a file this build cannot parse, as the queue does", async () => {
		const dir = busDir();
		mkdirSync(join(dir, MAIL_DIR_NAME, storedName("s-broken")), { recursive: true });
		writeFileSync(join(dir, MAIL_DIR_NAME, storedName("s-broken"), "broken.json"), "{", "utf-8");
		landMessage(dir, storedName("s-gone"), { id: "m-orphan", to: "s-gone" }, NOW);
		// A file with no readable `to` cannot be named or dropped, so the TTL stays its only end. It is
		// still counted: the page's number is the files nobody holds, which is what a drop addresses.
		const found = await unaccountedMail(dir, new Set());
		expect(found.messages.map((entry) => entry.message.id)).toEqual(["m-orphan"]);
		expect(found.count).toBe(2);
	});

	test("counts a file it cannot read and names only the ones it can", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-gone"), { id: "m-orphan", to: "s-gone" }, NOW);
		mkdirSync(join(dir, MAIL_DIR_NAME, storedName("s-broken")), { recursive: true });
		writeFileSync(join(dir, MAIL_DIR_NAME, storedName("s-broken"), "broken.json"), "{", "utf-8");
		// A file no build can parse counts: it is a file nobody's record holds, and a drop addresses
		// it by the id in its name — while the page names only the ones it can read.
		const page = await unaccountedMail(dir, new Set());
		expect(page.count).toBe(2);
		expect(page.messages.map((entry) => entry.message.id)).toEqual(["m-orphan"]);
	});

	test("is empty where no bus has ever written", async () => {
		expect(await unaccountedMail(busDir(), new Set())).toEqual({ messages: [], count: 0 });
	});

	test("an inbox no record holds is unaccounted for, and not counted against anybody", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-1"), { id: "m-1", to: "s-1" }, NOW);
		landMessage(dir, storedName("s-gone"), { id: "m-2", to: "s-gone", toLabel: "gone-peer" }, NOW + 1_000);
		const ledger = await readMailLedger(dir, [record("s-1")]);
		expect(ledger.untold).toBe(1);
		const orphan = ledger.inboxes.find((inbox) => !inbox.held);
		expect(orphan?.id).toBe("s-gone");
		expect(orphan?.label).toBe("gone-peer");
		expect(unaccountedOf(ledger).count).toBe(1);
		expect(unaccountedOf(ledger).messages.map((row) => row.message.id)).toEqual(["m-2"]);
	});
});
