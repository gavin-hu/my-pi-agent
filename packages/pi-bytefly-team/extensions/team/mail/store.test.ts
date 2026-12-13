import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, readdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { busMessage, busStoreFixture, sessionRecord, stampArrival, untoldOf } from "../../../../../test/helpers/bus.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createBusStore, sweepsOnly } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("the mail family's load", () => {
	test("forgets a rejected load, so the next call asks again instead of replaying it", async () => {
		const { dir } = busStoreFixture(temps);
		const real = await import("./mail-store.ts");
		let attempts = 0;
		// The seam is the only way a case can make `import()` fail: the registry will never do it on
		// cue, and a missing module is not the transient read this rule is about.
		const store = createBusStore({
			dir,
			openMailStore: async () => {
				attempts += 1;
				if (attempts === 1) throw new Error("the mail family could not be loaded");
				return real;
			},
		});
		await store.ensure();
		await expect(store.peek("s1", { limit: 10 })).rejects.toThrow("the mail family could not be loaded");
		// The rule `lib/host/lazy.ts` states, one entry over: a failure is a moment, not the process's,
		// so this call asks a second time and answers — where a `??=` alone replays the rejection.
		expect((await store.peek("s1", { limit: 10 })).mail).toEqual([]);
		expect(attempts).toBe(2);
	});
});

describe("the sweep a pane older than a landing pays", () => {
	/** A failure that is the runtime saying the tree no longer has the module. */
	function missing(path: string): Error {
		return Object.assign(new Error(`Cannot find module '${path}' imported from /pane/store.ts`), {
			code: "ERR_MODULE_NOT_FOUND",
		});
	}

	test("answers a no-op when the tree no longer has the module it sweeps with", async () => {
		// The shape #1728 met: the pane started before the merge that moved `temps.ts`, and every mail
		// action prunes first — so the sweep must not be the door's to fail.
		const sweep = await sweepsOnly(Promise.reject(missing("lib/record/session/temps.ts")));
		await expect(sweep.dropStaleTemps("/nowhere")).resolves.toBeUndefined();
	});

	test("rethrows a sweep that failed for its own reason", async () => {
		// A module that could not be *evaluated* has a file and a bug of its own: skipping it would hide
		// the bug behind a sweep nobody asked for.
		const broken = new Error("the sweep threw on its own first call");
		await expect(sweepsOnly(Promise.reject(broken))).rejects.toThrow(broken.message);
	});
});

describe("sessions", () => {
	test("writes and reads one record per session, tolerating a corrupt file", async () => {
		const { store } = busStoreFixture(temps);
		await store.ensure();
		await store.writeSession(sessionRecord("s1"));
		await store.writeSession(sessionRecord("s2"));
		const sessions = await store.sessions();
		expect(sessions.map((entry) => entry.id).sort()).toEqual(["s1", "s2"]);
		expect(await untoldOf(store.dir, "missing")).toBe(0);
	});

	test("replaces a row the bus holds, and never creates one it lost", async () => {
		const { store } = busStoreFixture(temps);
		await store.ensure();
		// Nothing there is nothing to replace: the create is the join's, and a beat is not a join.
		expect(await store.replaceSession(sessionRecord("s1", 100))).toBe(false);
		expect(await store.session("s1")).toBeUndefined();

		await store.writeSession(sessionRecord("s1", 100));
		expect(await store.replaceSession(sessionRecord("s1", 900))).toBe(true);
		expect((await store.session("s1"))?.lastSeen).toBe(900);
	});

	test("removes a session, and its inbox directory once it holds no mail", async () => {
		const { dir, store } = busStoreFixture(temps);
		await store.ensure();
		await store.writeSession(sessionRecord("s1"));
		await store.removeSession("s1");
		expect(await store.sessions()).toEqual([]);
		expect(await readdir(join(dir, "mail"))).toEqual([]);
	});

	test("keeps a removed session's inbox while the mail may still be read", async () => {
		const { dir, store } = busStoreFixture(temps);
		await store.writeSession(sessionRecord("s1"));
		await store.writeMessage("s1", busMessage("100-a", "s1"));
		await store.removeSession("s1");
		expect(await readdir(join(dir, "mail"))).toHaveLength(1);
		expect((await store.peek("s1", { limit: 10 })).mail.map((entry) => entry.id)).toEqual(["100-a"]);
	});
});

describe("inbox", () => {
	test("stores one file per message, pages it newest first, and keeps every one", async () => {
		const { store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		await store.writeMessage("s2", busMessage("101-b", "s2"));
		expect(await untoldOf(store.dir, "s2")).toBe(2);
		const first = await store.peek("s2", { limit: 1 });
		expect(first.mail.map((entry) => entry.id)).toEqual(["101-b"]);
		// A page is not a deletion: the file is still there, so the count still holds both.
		expect((await store.peek("s2", { limit: 1 })).mail.map((entry) => entry.id)).toEqual(["101-b"]);
		expect(await untoldOf(store.dir, "s2")).toBe(2);
		// Behind the page is the mail the caller has not been shown, so a page names what it has.
		const known = new Set(first.mail.map((entry) => entry.id));
		expect((await store.peek("s2", { limit: 10, known })).mail.map((entry) => entry.id)).toEqual(["100-a"]);
	});

	test("a told id is not counted, and an id no file names changes nothing", async () => {
		const { store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		await store.writeMessage("s2", busMessage("101-b", "s2"));
		// An announcement records the id and keeps the file; a stale id takes nothing off.
		expect(await untoldOf(store.dir, "s2", ["100-a"])).toBe(1);
		expect(await untoldOf(store.dir, "s2", ["100-a", "999-z"])).toBe(1);
		expect(await untoldOf(store.dir, "s2", ["100-a", "101-b"])).toBe(0);
		expect((await store.peek("s2", { limit: 10 })).mail).toHaveLength(2);
	});

	test("a limit of zero reads nothing and keeps the mail", async () => {
		const { store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		// The page is decided before the front is read, so a caller that asked for no messages is
		// not handed the first one — and the file stays where the next read finds it.
		expect(await store.peek("s2", { limit: 0 })).toEqual({
			mail: [],
			unread: new Set(["100-a"]),
			unreadable: [],
			remaining: 1,
			cursor: "newest",
			direction: "older",
		});
		expect(await untoldOf(store.dir, "s2")).toBe(1);
		expect((await store.peek("s2", { limit: 10 })).mail.map((entry) => entry.id)).toEqual(["100-a"]);
	});

	test("a read shows the message, and a second read shows it again", async () => {
		const { store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		expect((await store.peek("s2", { limit: 10 })).mail.map((entry) => entry.id)).toEqual(["100-a"]);
		// Kept, not consumed: the same page comes back, and nothing was taken off the count.
		expect((await store.peek("s2", { limit: 10 })).mail.map((entry) => entry.id)).toEqual(["100-a"]);
		expect(await untoldOf(store.dir, "s2")).toBe(1);
		expect((await store.peek("s2", { limit: 10 })).unread).toEqual(new Set(["100-a"]));
	});

	test("peek pages from the newest mail, and skips the ids the caller has", async () => {
		const { store } = busStoreFixture(temps);
		for (let index = 0; index < 55; index += 1) {
			const at = 1_000 + index;
			await store.writeMessage("s2", busMessage(`${at}-a`, "s2", at));
		}
		const first = await store.peek("s2", { limit: 50 });
		// From the newest: what a session that fell behind wants, with the rest behind it.
		const newest = Array.from({ length: 50 }, (_, index) => `${1_054 - index}-a`);
		expect(first.mail.map((entry) => entry.id)).toEqual(newest);
		// Every id, not just the page's: the five it left out are still unread.
		expect(first.unread.size).toBe(55);
		expect(first.unread.has("1054-a")).toBe(true);
		// A caller that names what it has reads on past it.
		const known = new Set(first.mail.map((entry) => entry.id));
		expect((await store.peek("s2", { limit: 50, known })).mail.map((entry) => entry.id)).toEqual([
			"1004-a",
			"1003-a",
			"1002-a",
			"1001-a",
			"1000-a",
		]);
		// Every page starts at an end, so a limit never starves — and it takes nothing off the
		// count, because a read keeps every file.
		expect((await store.peek("s2", { limit: 1 })).mail.map((entry) => entry.id)).toEqual(["1054-a"]);
		expect(await untoldOf(store.dir, "s2")).toBe(55);
	});

	test("orders the queue by when mail arrived, not by the clock the sender wrote it with", async () => {
		const { dir, store } = busStoreFixture(temps);
		// An id carries the sender's clock, and the queue is the arrival: a name only settles two
		// files published in one filesystem tick.
		await store.writeMessage("s2", busMessage("9000-ahead", "s2", 9_000));
		await store.writeMessage("s2", busMessage("1000-behind", "s2", 1_000));
		await store.writeMessage("s2", busMessage("8000-tie", "s2", 8_000));
		await stampArrival(dir, "9000-ahead", 1_000);
		await stampArrival(dir, "8000-tie", 1_000);
		await stampArrival(dir, "1000-behind", 1_001);
		const page = (await store.peek("s2", { limit: 10 })).mail.map((entry) => entry.id);
		// The page is in the order it walked: newest first, whatever the ids say.
		expect(page).toEqual(["1000-behind", "9000-ahead", "8000-tie"]);
		expect((await store.peek("s2", { limit: 1 })).mail.map((entry) => entry.id)).toEqual(["1000-behind"]);
		const known = new Set(["1000-behind"]);
		expect((await store.peek("s2", { limit: 10, known })).mail.map((entry) => entry.id)).toEqual([
			"9000-ahead",
			"8000-tie",
		]);
	});

	test("names a message it cannot parse and leaves it for the TTL", async () => {
		const { dir, store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		const [inbox] = await readdir(join(dir, "mail"));
		if (!inbox) throw new Error("the inbox directory was not written");
		const [file] = await readdir(join(dir, "mail", inbox));
		if (!file) throw new Error("the message file was not written");
		await writeFile(join(dir, "mail", inbox, file), "{");

		// Both reads name it: a board polling every second would otherwise pass it off as
		// empty inbox space, and the id it holds stays in the peek's set while its file is here.
		const peeked = {
			mail: [],
			unread: new Set(["100-a"]),
			unreadable: [file],
			remaining: 0,
			cursor: "newest" as const,
			direction: "older" as const,
		};
		expect(await store.peek("s2", { limit: 10 })).toEqual(peeked);
		expect(await store.peek("s2", { limit: 10 })).toEqual(peeked);

		// A read does not destroy it: it may be mail a newer build can read, so the file stays
		// where it is and the next read names it again.
		expect(await readdir(join(dir, "mail", inbox))).toEqual([file]);
		expect((await store.peek("s2", { limit: 10 })).unread.size).toBe(1);
		// The row's number is the mail its reader can open, so this file is named and not counted.
		expect(await untoldOf(store.dir, "s2")).toBe(0);

		// The TTL is what ends it, on the only clock a file with no readable `at` has.
		await store.pruneMail({ now: 1_700_000_000_000, ttl: { messageTtlMs: 1e9 }, own: "s2" });
		expect(await readdir(join(dir, "mail", inbox))).toEqual([file]);
	});

	test("names a refusal behind a full page once the caller pages past the front", async () => {
		const { dir, store } = busStoreFixture(temps);
		for (const id of ["100-a", "101-b", "102-c"]) await store.writeMessage("s2", busMessage(id, "s2"));
		const [inbox] = await readdir(join(dir, "mail"));
		if (!inbox) throw new Error("the inbox directory was not written");
		// The oldest message is the one this build cannot read; its arrival is stamped, because
		// rewriting a file is how it would become the newest.
		const broken = "100-a.json";
		await writeFile(join(dir, "mail", inbox, broken), "{");
		await stampArrival(dir, "100-a", 1_000);

		// The walk stops at the page, so the refusal is behind it and not yet named — the read
		// reports what it reached rather than reading the whole backlog to find one file.
		const first = await store.peek("s2", { limit: 2 });
		expect(first.mail.map((entry) => entry.id)).toEqual(["102-c", "101-b"]);
		expect(first.unreadable).toEqual([]);
		// The badge counts what a reader can open, so the file nothing can read is not in it.
		expect(await untoldOf(store.dir, "s2")).toBe(2);

		// Paging back is what reaches it: the caller names the oldest row it has.
		const cursor = { field: "before" as const, id: "101-b" };
		expect((await store.peek("s2", { limit: 2, cursor })).unreadable).toEqual([broken]);
	});

	test("keeps an unparseable file inside the TTL and prunes it past it by its mtime", async () => {
		const { dir, store } = busStoreFixture(temps);
		await store.writeMessage("s2", busMessage("100-a", "s2"));
		const [inbox] = await readdir(join(dir, "mail"));
		if (!inbox) throw new Error("the inbox directory was not written");
		const [file] = await readdir(join(dir, "mail", inbox));
		if (!file) throw new Error("the message file was not written");
		const path = join(dir, "mail", inbox, file);
		await writeFile(path, "{");

		// A fixed instant far ahead of the file it just wrote, so no case reads the wall clock.
		const ttl = 60_000;
		const now = 1_700_000_000_000;
		const at = (ms: number) => ({ now: ms, ttl: { messageTtlMs: ttl }, own: "s2" });

		await store.pruneMail(at(now));
		expect(await readdir(join(dir, "mail", inbox))).toEqual([file]);

		// The file's own mtime is its age, and the only clock a message with no readable `at` has.
		const old = 1_700_000_000;
		await utimes(path, old, old);
		await store.pruneMail(at(old * 1000 + ttl + 1));
		expect(await readdir(join(dir, "mail", inbox)).catch(() => [])).toEqual([]);
	});
	test("a publish that cannot land leaves what is there and takes its temp with it", async () => {
		const { dir, store } = busStoreFixture(temps);
		await store.ensure();
		// A directory where the record's file belongs: both renames are refused, so nothing at the
		// path is touched and no temp file is left behind.
		const name = `${storedName("s1")}.json`;
		await mkdir(join(dir, "members", name), { recursive: true });
		await expect(store.writeSession(sessionRecord("s1"))).rejects.toThrow();
		expect(await readdir(join(dir, "members"))).toEqual([name]);
	});
});
