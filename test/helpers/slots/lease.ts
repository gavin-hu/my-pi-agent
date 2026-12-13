/**
 * The machine's capacity, leased per expensive child instead of per run.
 *
 * A run used to take one file before any case and hold it until its last one, so a card's two
 * files queued behind a five-hundred-file sweep. What actually contends is a child process — a
 * browser drawing a page, a `git` born by a suite — so the unit is that child's life: a slot is
 * claimed before it is born and given back when it dies, and a case that only reads a string takes
 * nothing at all.
 *
 * Three facts decide the protocol, and each one is a bug a naive version had:
 *
 * - A claim is `link`, which fails when the name exists, so two panes cannot both take a slot. A
 *   leaf written in place would let both read a stale record and both write over it.
 * - A reclaim is a `rename` of the exact record it judged dead, so the winner of the rename is the
 *   only pane that acts on it, and a pane that lost the race rescans instead of deleting a live
 *   lease. The renamed file's fence is compared before anything is removed; a mismatch means the
 *   record was replaced between the read and the rename, and it is put back for its owner.
 * - A record is released only by the fence that wrote it, so a reclaim can never unlink a lease a
 *   third pane has since claimed.
 *
 * `now`, `alive` and `answers` are seams. The first two are how a case drives a ten-minute TTL
 * without waiting ten minutes; the third is what tells a live pid from a live browser, and only
 * the caller knows how to ask it.
 */

import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PROFILE_PREFIX } from "../../../scripts/capture/profile.ts";
import { reapBrowsers } from "./browsers.ts";
import { type Budget, DEFAULT_BUDGET, machineRoot, recordPath, readBudget, slotsRoot } from "./dir.ts";
import { droppedLine, joinedLine, outsideLine, reclaimedLine, runLine, waitingLine } from "./lines.ts";

/** What a lease is being taken for: a browser, or a file whose suite spawns children. */
export type Purpose = "browser" | "spawn";

/** What a slot's record holds. The fence is the right to act; the rest is what a waiter reads. */
export interface LeaseRecord {
	fence: string;
	pid: number;
	purpose: Purpose;
	tookAt: number;
	/** The Chrome this slot owns, once one has been booted into it. */
	wsEndpoint?: string;
	browserPid?: number;
}

/** One held seat, or a run that never got one. */
export interface Slot {
	/** The slot's index, or `-1` for a run that ran outside the lease. */
	readonly index: number;
	/**
	 * The slot's own directory: the record, and the browser files a boot puts beside it.
	 *
	 * Empty for a run outside the lease, which owns no directory to put anything in.
	 */
	readonly dir: string;
	/** The browser the previous holder left in this slot, when it still answered. */
	readonly joined: string | undefined;
	/** Whether this run holds no seat at all. */
	readonly outside: boolean;
	/** Record the Chrome this slot now owns. Ignored for a run outside the lease. */
	own(endpoint: { ws: string; browserPid?: number }): void;
	/** Give the seat back. Idempotent, and a no-op once another pane's fence owns the record. */
	release(): void;
}

/** Where a lease reads its clock, its liveness and its patience from. */
export interface Seams {
	now?: () => number;
	/** Whether a pid is still running. */
	alive?: (pid: number) => boolean;
	/** Whether a websocket endpoint still answers. A caller that cannot ask answers `true`. */
	answers?: (ws: string) => boolean;
	sleep?: (ms: number) => Promise<void>;
	/** A fresh fence, so a case can name it. */
	fence?: () => string;
	/** Kill a browser a dead run left standing. SIGKILL by default; a case asserts the call. */
	kill?: (pid: number) => void;
	/** One line per wait, reclaim or lapse. */
	log?: (line: string) => void;
}

/** Where a lease looks for its slots, and how many it may take. */
export interface LeaseOptions extends Seams {
	root?: string;
	budget?: Budget;
}

/** A fence nothing else will mint: a case that asserts on it passes its own. */
function defaultFence(): string {
	return randomBytes(8).toString("hex");
}

/** Whether an error is the OS refusing a name that is taken. */
function isTaken(error: unknown): boolean {
	return error instanceof Error && (error as { code?: string }).code === "EEXIST";
}

/**
 * Whether a process still runs, which is the only liveness a lock can ask for.
 *
 * `EPERM` is the interesting answer: the OS refuses a signal to a process that exists but belongs to
 * another user, which is alive, where `ESRCH` is one that is gone. It lives here now that the lease is
 * the machine's only lock. A pid of zero is answered before it is asked, because `process.kill(0, 0)`
 * signals the caller's own group and answers happily — which would read as a live holder for ever.
 */
export function processAlive(pid: number): boolean {
	if (pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error instanceof Error && (error as { code?: string }).code === "EPERM";
	}
}

/** Whether an error is the OS saying the name is no longer there. */
function isGone(error: unknown): boolean {
	return error instanceof Error && (error as { code?: string }).code === "ENOENT";
}

/** What a record says, or nothing when there is none or it is not readable as one. */
export function readRecord(path: string): LeaseRecord | undefined {
	let text: string;
	try {
		text = readFileSync(path, "utf-8");
	} catch {
		return undefined;
	}
	const value = ((): unknown => {
		try {
			return JSON.parse(text);
		} catch {
			return undefined;
		}
	})();
	if (typeof value !== "object" || value === null) return undefined;
	const held = value as Partial<Record<keyof LeaseRecord, unknown>>;
	if (typeof held.fence !== "string" || typeof held.pid !== "number" || typeof held.tookAt !== "number") {
		return undefined;
	}
	if (held.purpose !== "browser" && held.purpose !== "spawn") return undefined;
	return {
		fence: held.fence,
		pid: held.pid,
		purpose: held.purpose,
		tookAt: held.tookAt,
		...(typeof held.wsEndpoint === "string" ? { wsEndpoint: held.wsEndpoint } : {}),
		...(typeof held.browserPid === "number" ? { browserPid: held.browserPid } : {}),
	};
}

/** Take the slot's name, atomically: the temp file is written whole and linked into place. */
function claim(path: string, record: LeaseRecord): boolean {
	mkdirSync(dirname(path), { recursive: true });
	const temp = `${path}.${record.fence}.tmp`;
	writeFileSync(temp, `${JSON.stringify(record)}\n`);
	try {
		linkSync(temp, path);
		return true;
	} catch (error) {
		if (!isTaken(error)) throw error;
		return false;
	} finally {
		rmSync(temp, { force: true });
	}
}

/** Replace the record under our fence, and only while it is still ours. */
function rewrite(path: string, record: LeaseRecord): void {
	const held = readRecord(path);
	if (held === undefined || held.fence !== record.fence) return;
	writeFileSync(path, `${JSON.stringify(record)}\n`);
}

/**
 * Move aside the exact record judged dead, so exactly one pane acts on it.
 *
 * `rename` is the compare: whichever pane wins it owns the decision, and the loser rescans. The
 * content is then checked against the fence that was judged — a record replaced between the read
 * and the rename is not the one that was judged, so it goes back rather than being deleted.
 */
function reclaim(path: string, judged: LeaseRecord): boolean {
	const moved = `${path}.stale-${judged.fence}`;
	try {
		renameSync(path, moved);
	} catch (error) {
		if (isGone(error)) return false;
		throw error;
	}
	const found = readRecord(moved);
	if (found !== undefined && found.fence !== judged.fence) {
		try {
			linkSync(moved, path);
		} catch {
			// Its owner's next read finds it absent and re-claims, which is the same answer.
		}
	}
	rmSync(moved, { force: true });
	return true;
}

/** Why a record is dead, or `undefined` while its holder is still working. */
function deathOf(record: LeaseRecord, now: number, budget: Budget, seams: Seams): string | undefined {
	const alive = seams.alive ?? processAlive;
	const answers = seams.answers ?? (() => true);
	if (!alive(record.pid)) return `pid ${record.pid} is gone`;
	if (record.wsEndpoint !== undefined && !answers(record.wsEndpoint)) return "its browser no longer answers";
	if (now - record.tookAt > budget.leaseTtlMs) return "the record outlived its lease";
	return undefined;
}

/** What a reader outside this file may ask of a record: its clock, its budget and its two seams. */
export interface HeldOptions {
	now: number;
	budget?: Budget;
	/** Whether a pid is still running. `processAlive` by default. */
	alive?: (pid: number) => boolean;
	/** Whether a websocket endpoint answers. A reader that cannot ask answers "still there" — the safe way. */
	answers?: (ws: string) => boolean;
}

/**
 * Whether a record still names a holder working, asked by a caller that is not this lease.
 *
 * One death policy, stated positively: the three reasons live in {@link deathOf} and this is that
 * judgment read the other way, so a sweep deciding what is debris does not derive liveness from a pid
 * and a timestamp of its own. An unanswerable browser counts as held, because a directory left alone
 * one more day costs nothing and one removed under a running browser costs a run.
 */
export function heldRecord(record: LeaseRecord, options: HeldOptions): boolean {
	// The clock is an argument to `deathOf`, not a seam, so only the two answers it reads are handed on.
	const seams: Seams = {
		...(options.alive === undefined ? {} : { alive: options.alive }),
		...(options.answers === undefined ? {} : { answers: options.answers }),
	};
	return deathOf(record, options.now, options.budget ?? DEFAULT_BUDGET, seams) === undefined;
}

/** One attempt at one slot: the seat taken, or the record that is still somebody's. */
type Attempt = { kind: "taken"; slot: Slot } | { kind: "busy"; held: LeaseRecord | undefined };

/**
 * Remove the browser files a dead slot left in its own directory.
 *
 * A slotted browser is left running for the next file, so the Playwright profile it booted with
 * outlives the run that started it. The record's death is what says those files are debris, and
 * `PROFILE_PREFIX` is what says which of them belong to the browser — one owner for that name, so
 * this and `sweep-profiles.ts` cannot drift apart. A live slot never reaches here: its record never
 * passes {@link deathOf}.
 */
function settleProfiles(dir: string): void {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return;
	}
	for (const name of names) {
		if (!name.startsWith(PROFILE_PREFIX)) continue;
		rmSync(join(dir, name), { recursive: true, force: true });
	}
}

/**
 * Kill the browser a dead run left standing.
 *
 * A browser closes with the run that booted it — `slotHandle.close()` calls `browser.close()`, and
 * measured after a file exits there are none left — so one still running belongs to a run that was
 * killed before it could close it. The record's `browserPid` is the only handle on it, and sweeping the
 * profile without killing the process would leave it writing to a directory that no longer exists.
 */
function dropBrowser(index: number, pid: number | undefined, seams: Seams): void {
	if (pid === undefined) return;
	const kill = seams.kill ?? ((target: number) => process.kill(target, "SIGKILL"));
	try {
		kill(pid);
	} catch {
		return; // Already gone, which is the ordinary case: the profile is swept either way.
	}
	seams.log?.(droppedLine(index, pid));
}

/** A record that is this run's only while its fence is; every write checks it. */
function slotOf(index: number, path: string, record: LeaseRecord, joined: string | undefined): Slot {
	let held: LeaseRecord = record;
	let released = false;
	return {
		index,
		dir: dirname(path),
		joined,
		outside: false,
		own: (endpoint) => {
			if (released) return;
			held = {
				...held,
				wsEndpoint: endpoint.ws,
				...(endpoint.browserPid === undefined ? {} : { browserPid: endpoint.browserPid }),
			};
			rewrite(path, held);
		},
		release: () => {
			if (released) return;
			released = true;
			const now = readRecord(path);
			if (now === undefined || now.fence !== held.fence) return;
			// The browser this file booted is closed by the time it releases, so the profile beside the
			// record is debris — and it is this file that leaves it, which is why the settle belongs here.
			// Measured 2026-12-11: nothing collected a clean close's profile, and eight slots over one
			// sweep of the package left 763 directories holding 4.9 GB. The fence check above is what keeps
			// the sweep inside this run's own directory rather than a second pane's, which may boot here next.
			settleProfiles(dirname(path));
			rmSync(path, { force: true });
		},
	};
}

/** Try one slot once: take it when it is free or dead, and say so when somebody else is working. */
function attempt(root: string, index: number, mine: () => LeaseRecord, budget: Budget, seams: Seams): Attempt {
	const path = recordPath(root, index);
	const held = readRecord(path);
	if (held !== undefined) {
		const now = (seams.now ?? Date.now)();
		const why = deathOf(held, now, budget, seams);
		if (why === undefined) return { kind: "busy", held };
		if (!reclaim(path, held)) return { kind: "busy", held };
		seams.log?.(reclaimedLine(index, held.pid, held.tookAt, now, why));
		const answers = seams.answers ?? (() => true);
		const joined = held.wsEndpoint !== undefined && answers(held.wsEndpoint) ? held.wsEndpoint : undefined;
		// Kill before sweeping, and only the browser nobody can reach: one that answers is inherited,
		// and its profile is the one it is still writing. A profile removed under a running browser is a
		// directory that browser keeps writing into, which the next boot in this slot inherits.
		if (joined === undefined) {
			dropBrowser(index, held.browserPid, seams);
			settleProfiles(dirname(path));
		}
		const record = mine();
		if (!claim(path, record)) return { kind: "busy", held };
		if (joined !== undefined) seams.log?.(joinedLine(index, held.pid));
		return { kind: "taken", slot: slotOf(index, path, record, joined) };
	}
	const record = mine();
	if (!claim(path, record)) return { kind: "busy", held: readRecord(path) };
	return { kind: "taken", slot: slotOf(index, path, record, undefined) };
}

/** One live run's record: the process that claimed it, the run it belongs to, and when it started. */
export interface RunRecord {
	/** The process that wrote the record — the first of this run to load the preload. */
	pid: number;
	/** The run's identity: the runner's pid under `--parallel`, or a serial run's own pid. */
	runId: number;
	tookAt: number;
}

/** Where a machine's run records live, beside the slots and never inside them. */
export function runsRoot(root: string): string {
	return join(root, "runs");
}

/** One run's record, named by the run rather than by the process that wrote it. */
export function runRecordPath(root: string, runId: number): string {
	return join(runsRoot(root), `run-${runId}.json`);
}

/**
 * Which run a process belongs to.
 *
 * Bun says it: a `--parallel` run is one runner plus worker processes, and only a worker carries
 * `BUN_TEST_WORKER_ID` — measured, serial `pid=63579 ppid=63577 parent=/bin/bash`, parallel
 * `pid=63586 ppid=63582 parent=bun`. So a worker answers the runner's pid, which every worker of one
 * run shares and which outlives them all; a whole serial run answers its own pid, which no other run
 * shares.
 */
export function runIdOf(
	env: Readonly<Record<string, string | undefined>> = process.env,
	pid: number = process.pid,
	ppid: number = process.ppid,
): number {
	return env.BUN_TEST_WORKER_ID === undefined ? pid : ppid;
}

/** What a run has to say: whether it announced another one. */
export interface RunNotice {
	/** The run this process announced, or `undefined` when it was alone or not the first to speak. */
	announced: RunRecord | undefined;
}

/** The seams a run's announcement reads, so a case drives it without a machine. */
export interface RunOptions {
	root?: string;
	now?: () => number;
	/** Whether a pid is still running — asked of a run's `runId`, which outlives its workers. */
	alive?: (pid: number) => boolean;
	log?: (line: string) => void;
	pid?: number;
	ppid?: number;
	env?: Readonly<Record<string, string | undefined>>;
	/** The machine's budget; defaults to the one in the slot directory. A case keeps it short. */
	budget?: Budget;
}

/** What a record says, or nothing when the file is not one. */
function readRun(path: string): RunRecord | undefined {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf-8"));
		if (typeof value !== "object" || value === null) return undefined;
		const held = value as Partial<Record<keyof RunRecord, unknown>>;
		if (typeof held.pid !== "number" || typeof held.runId !== "number" || typeof held.tookAt !== "number") {
			return undefined;
		}
		return { pid: held.pid, runId: held.runId, tookAt: held.tookAt };
	} catch {
		return undefined;
	}
}

/** Take a run's record exclusively: `link` fails when this run already has one. */
function claimRun(path: string, record: RunRecord): boolean {
	mkdirSync(dirname(path), { recursive: true });
	const temp = `${path}.${record.pid}.tmp`;
	writeFileSync(temp, `${JSON.stringify(record)}\n`);
	try {
		linkSync(temp, path);
		return true;
	} catch (error) {
		if (!isTaken(error)) throw error;
		return false;
	} finally {
		rmSync(temp, { force: true });
	}
}

/**
 * Announce another run holding the box, once per run, and take nothing from it.
 *
 * A run is not an expensive child, so it claims no seat: it writes one record under `runs/` and reads the
 * others, which is why four browser files and a bare run can coexist without the pool moving. The record
 * is claimed by `link` and named by the run, so a `--parallel` run's own workers meet it and stay silent —
 * one line per run rather than one per file, which the first measurement of this feature proved the hard
 * way: 22 files announced 22 times.
 *
 * The line names the oldest live run, and ages it against the lease rather than filtering on it: a run
 * that outlived its lease is wedged unless it is a long gate, and that is news rather than noise.
 */
export function beginRun(options: RunOptions = {}): RunNotice {
	const root = options.root ?? machineRoot();
	const now = (options.now ?? Date.now)();
	const alive = options.alive ?? processAlive;
	const log = options.log ?? ((line: string) => console.error(line));
	const pid = options.pid ?? process.pid;
	const runId = runIdOf(options.env ?? process.env, pid, options.ppid ?? process.ppid);
	const dir = runsRoot(root);
	try {
		mkdirSync(dir, { recursive: true });
		// A record whose run is gone is debris, and reaping it here is what keeps the directory from
		// growing one file per run of the machine's life.
		for (const name of readdirSync(dir)) {
			const record = readRun(join(dir, name));
			if (record !== undefined && record.runId !== runId && !alive(record.runId))
				rmSync(join(dir, name), { force: true });
		}
		// A run that begins is the only thing left to collect a killed run's browser. A slot's record dies
		// with its run and is settled by whoever leases that index next, but a run that held no seat boots
		// browsers nothing revisits — which is what left 29 mains against a budget of eight. One read of
		// `browsers/` per run, never one per file.
		reapBrowsers(root, { alive, log });
		if (!claimRun(runRecordPath(root, runId), { pid, runId, tookAt: now })) return { announced: undefined };
		const first = readdirSync(dir)
			.map((name) => readRun(join(dir, name)))
			.filter((record): record is RunRecord => record !== undefined)
			// Every live run is eligible, however old it is: a run past its lease is the one a reader
			// needs named, so aging it out of the line would hide exactly the wedge this exists for.
			.filter((record) => record.runId !== runId && alive(record.runId))
			.sort((left, right) => left.tookAt - right.tookAt)[0];
		if (first === undefined) return { announced: undefined };
		log(runLine(first.runId, first.tookAt, now, (options.budget ?? readBudget(root)).leaseTtlMs));
		return { announced: first };
	} catch {
		// A machine that cannot be written to is not a reason to fail a suite: the line is a report.
		return { announced: undefined };
	}
}

/**
 * Take a seat on the machine, waiting for one and then running outside the lease.
 *
 * The wait is bounded by `budget.waitMs` and every second of it is announced once: a wait that
 * never says who it is behind is a run a reader kills instead of reading. A run that never gets a
 * seat boots its child anyway and says so, because a pane that never starts is worse than one that
 * runs into contention it was told about.
 */
export async function leaseSlot(purpose: Purpose, options: LeaseOptions = {}): Promise<Slot> {
	const root = options.root ?? machineRoot();
	const budget = options.budget ?? readBudget(root);
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const fence = options.fence ?? defaultFence;
	const seams: Seams = { ...options, now };
	const mine = (): LeaseRecord => ({ fence: fence(), pid: process.pid, purpose, tookAt: now() });
	const started = now();
	let announced = false;
	let first: { index: number; held: LeaseRecord } | undefined;
	for (;;) {
		for (let index = 0; index < budget.slots; index += 1) {
			const result = attempt(root, index, mine, budget, seams);
			if (result.kind === "taken") return result.slot;
			if (result.held !== undefined) first ??= { index, held: result.held };
		}
		const waitedMs = now() - started;
		if (waitedMs >= budget.waitMs) {
			options.log?.(outsideLine(budget.slots, waitedMs));
			return { index: -1, dir: "", joined: undefined, outside: true, own: () => {}, release: () => {} };
		}
		if (!announced) {
			announced = true;
			if (first !== undefined) options.log?.(waitingLine(first.index, first.held.pid, first.held.tookAt, now()));
		}
		await sleep(budget.pollMs);
	}
}

export { DEFAULT_BUDGET, slotsRoot, readBudget, recordPath };
