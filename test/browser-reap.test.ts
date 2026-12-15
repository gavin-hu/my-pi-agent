/**
 * A browser outliving its run, and the record that is the only reach on it.
 *
 * Two things were measured on 2026-12-11 and each case here is one of them. A clean close left its
 * profile behind — 763 directories holding 4.9 GB across eight slots — because `release()` unlinked
 * the record and nothing swept the directory it had just emptied. And a killed run left its browser
 * standing: the slot's record dies with the run and only a later lease of that same index settles it,
 * so a run that held no seat at all left browsers nothing would ever revisit (29 mains against a
 * budget of eight).
 *
 * No case starts a browser: the record, the liveness, the command line and the kill are seams, so the
 * pid-reuse case is a string this suite chooses rather than a race it hopes for.
 */

import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { describe, expect, test } from "bun:test";
import { lastSegment, posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { PROFILE_PREFIX } from "../scripts/capture/profile.ts";
import { browserRecordPath, reapBrowsers, recordBrowser, type ReapSeams } from "./helpers/slots/browsers.ts";
import { recordPath, slotDir, slotsRoot } from "./helpers/slots/dir.ts";
import { beginRun, leaseSlot, type Seams } from "./helpers/slots/lease.ts";

/** A machine of the case's own, cleaned up by the case. */
function machine(): string {
	return mkdtempSync(join(tmpdir(), "pi-reap-test-"));
}

/** A profile directory inside `dir`, as a boot leaves it. */
function profileAt(dir: string, name = "debris"): string {
	const path = join(dir, `${PROFILE_PREFIX}${name}`);
	mkdirSync(path, { recursive: true });
	writeFileSync(join(path, "Preferences"), "{}");
	return path;
}

/** What a reaper reads, and what it did: the liveness, the command line, the kill and the report. */
function world(order: string[] = []): {
	seams: () => ReapSeams;
	killed: number[];
	lines: string[];
	living: Set<number>;
	args: Map<number, string>;
} {
	const killed: number[] = [];
	const lines: string[] = [];
	const living = new Set<number>();
	const args = new Map<number, string>();
	return {
		killed,
		lines,
		living,
		args,
		seams: () => ({
			alive: (pid) => living.has(pid),
			argsOf: (pid) => args.get(pid),
			kill: (pid) => {
				order.push("kill");
				killed.push(pid);
			},
			log: (line) => lines.push(line),
		}),
	};
}

describe("a boot's record", () => {
	test("is written where the reaper looks, and taken away by the close that ends it", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });
		expect(readdirSync(join(root, "browsers"))).toEqual(["browser-111.json"]);

		rmSync(browserRecordPath(root, 111), { force: true });

		expect(readdirSync(join(root, "browsers"))).toEqual([]);
		rmSync(root, { recursive: true, force: true });
	});
});

describe("the reap", () => {
	test("kills the browser a dead run left, and sweeps the profile beside it", () => {
		// The measured case: the run is gone, the Chrome is not, and the record's pid is the only handle.
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		const profile = profileAt(dir);
		const { seams, killed, living, args, lines } = world();
		living.add(222);
		args.set(222, `... --user-data-dir=${dir} ...`);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });

		const reaped = reapBrowsers(root, seams());

		expect(killed).toEqual([222]);
		expect(reaped).toEqual([{ ownerPid: 111, browserPid: 222, dir }]);
		expect(readdirSync(dir)).not.toContain(lastSegment(profile));
		expect(readdirSync(join(root, "browsers"))).toEqual([]);
		expect(lines[0]).toContain("dropped browser pid 222 left by pid 111");
		rmSync(root, { recursive: true, force: true });
	});

	test("recognises a quoted argument, as a Windows command line spells it", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		const { seams, killed, living, args } = world();
		living.add(222);
		args.set(222, `... --user-data-dir="${posixPath(dir)}" ...`);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });

		reapBrowsers(root, seams());

		expect(killed).toEqual([222]);
		rmSync(root, { recursive: true, force: true });
	});

	test("recognises a backslash-spelled argument, comparing both paths through posixPath", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		const { seams, killed, living, args } = world();
		living.add(222);
		args.set(222, `... --user-data-dir=${posixPath(dir).split(posix.sep).join(win32.sep)} ...`);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });

		reapBrowsers(root, seams());

		expect(killed).toEqual([222]);
		rmSync(root, { recursive: true, force: true });
	});

	test("kills nothing whose command line does not name our own directory", () => {
		// The pid-reuse case, and the reason a name match is not allowed: the OS handed 222 to somebody
		// else's process. Its directory is swept anyway — the browser that wrote it is gone.
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		const { seams, killed, living, args } = world();
		living.add(222);
		args.set(222, "--user-data-dir=/tmp/somebody-elses-profile");
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });

		reapBrowsers(root, seams());

		expect(killed).toEqual([]);
		expect(readdirSync(dir)).toEqual([]);
		rmSync(root, { recursive: true, force: true });
	});

	test("leaves a live owner's browser and record where they are", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		const { seams, killed, living, args } = world();
		living.add(111);
		living.add(222);
		args.set(222, `--user-data-dir=${dir}`);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });

		expect(reapBrowsers(root, seams())).toEqual([]);

		expect(killed).toEqual([]);
		expect(readdirSync(dir)).toHaveLength(1);
		expect(readdirSync(join(root, "browsers"))).toEqual(["browser-111.json"]);
		rmSync(root, { recursive: true, force: true });
	});

	test("refuses a directory the machine never made", () => {
		// A record is a file on disk, so it can say anything; the sweep may only touch the root's own.
		const root = machine();
		const elsewhere = mkdtempSync(join(tmpdir(), "pi-not-ours-"));
		profileAt(elsewhere);
		const { seams } = world();
		recordBrowser(root, { ownerPid: 111, dir: elsewhere });

		reapBrowsers(root, seams());

		expect(readdirSync(elsewhere)).toHaveLength(1);
		expect(readdirSync(join(root, "browsers"))).toEqual([]);
		rmSync(root, { recursive: true, force: true });
		rmSync(elsewhere, { recursive: true, force: true });
	});

	test("kills before it sweeps, so a browser never loses the directory it writes", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		const { seams, living, args } = world();
		living.add(222);
		args.set(222, `--user-data-dir=${dir}`);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir });
		/** What the directory held when the signal was sent. */
		let atKill: string[] | undefined;
		const reap = { ...seams(), kill: () => void (atKill = readdirSync(dir)) };

		reapBrowsers(root, reap);

		expect(atKill).toHaveLength(1);
		expect(readdirSync(dir)).toEqual([]);
		rmSync(root, { recursive: true, force: true });
	});

	test("stands when two panes reap the same record", () => {
		const root = machine();
		const dir = slotDir(root, 0);
		mkdirSync(dir, { recursive: true });
		profileAt(dir);
		recordBrowser(root, { ownerPid: 111, dir });

		const first = reapBrowsers(root, world().seams());
		const second = reapBrowsers(root, world().seams());

		expect(first).toHaveLength(1);
		expect(second).toEqual([]);
		rmSync(root, { recursive: true, force: true });
	});
});

describe("a slot that is given back", () => {
	test("sweeps the profile its browser left, which nothing collected before", async () => {
		// The 763 directories: a clean close released the record and left its profile for ever.
		const root = machine();
		const slot = await leaseSlot("browser", { root, budget: { slots: 1, leaseTtlMs: 1_000, pollMs: 1, waitMs: 1 } });
		profileAt(slot.dir);

		slot.release();

		expect(readdirSync(slot.dir)).toEqual([]);
		expect(slot.dir).toBe(slotDir(root, 0));
		rmSync(root, { recursive: true, force: true });
	});

	test("settles a reclaimed slot only after the browser nobody can reach is killed", async () => {
		// The order the slot's own reclaim had backwards: it swept the profile first, so the browser
		// was still writing into a directory that had just been deleted under it.
		const root = machine();
		mkdirSync(slotDir(root, 0), { recursive: true });
		writeFileSync(
			recordPath(root, 0),
			`${JSON.stringify({ fence: "theirs", pid: 999, purpose: "browser", tookAt: 0, browserPid: 4242 })}\n`,
		);
		const dir = slotDir(root, 0);
		profileAt(dir);
		let atKill: string[] | undefined;
		const seams: Seams = {
			now: () => 5_000,
			alive: (pid) => pid === process.pid,
			answers: () => false,
			sleep: async () => undefined,
			kill: () => void (atKill = readdirSync(dir)),
			log: () => undefined,
		};

		const slot = await leaseSlot("browser", {
			root,
			budget: { slots: 1, leaseTtlMs: 1_000, pollMs: 1, waitMs: 1 },
			...seams,
		});

		expect(atKill).toHaveLength(1);
		expect(readdirSync(dir)).toEqual(["lease.json"]);
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});
});

describe("a run that begins", () => {
	test("reaps what a killed run left, whether or not it held a seat", () => {
		// The reach the lease cannot have: a record named by its owner is found from the directory, so a
		// run that never leased a slot is collected by the next run all the same.
		const root = machine();
		const outside = join(slotsRoot(root), "outside");
		mkdirSync(outside, { recursive: true });
		profileAt(outside);
		recordBrowser(root, { ownerPid: 111, browserPid: 222, dir: outside });

		beginRun({
			root,
			now: () => 0,
			alive: (pid) => pid === process.pid,
			log: () => undefined,
			pid: process.pid,
			ppid: process.pid,
			env: {},
		});

		expect(readdirSync(outside)).toEqual([]);
		expect(readdirSync(join(root, "browsers"))).toEqual([]);
		rmSync(root, { recursive: true, force: true });
	});
});
