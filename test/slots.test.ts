/**
 * The machine's capacity, driven through its seams.
 *
 * No case starts a second process and none waits on a real clock: `now`, `alive`, `answers` and
 * `sleep` are injected, so a ten-minute TTL, a pane that died and a browser that stopped answering
 * are all answerable here in a millisecond. Every case takes a directory of its own, because the
 * real preload is leasing the real machine while this suite runs.
 *
 * What each case is really asking is one of the three things a naive slot directory gets wrong: two
 * panes claiming one slot between the read and the write, a reclaim deleting a lease somebody has
 * since taken, and a release unlinking a record that is no longer its own.
 */

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { describe, expect, test } from "bun:test";
import { PROFILE_PREFIX } from "../scripts/capture/profile.ts";
import {
	DEFAULT_BUDGET,
	machineRoot,
	readBudget,
	recordPath,
	SLOT_SCHEMA,
	slotDir,
	slotsRoot,
} from "./helpers/slots/dir.ts";
import { beginRun, runRecordPath, runsRoot } from "./helpers/slots/lease.ts";
import { type LeaseRecord, leaseSlot, processAlive, readRecord, type Seams } from "./helpers/slots/lease.ts";

/** A machine of the case's own, cleaned up by the caller. */
function machine(): string {
	return mkdtempSync(join(tmpdir(), "pi-slots-test-"));
}

/** A budget short enough that a wait costs no wall time. */
const BUDGET = { slots: 4, leaseTtlMs: 1_000, pollMs: 100, waitMs: 500 };

/** The seams one case drives: a clock, a liveness, an endpoint answer, and the lines a lease wrote. */
function world(): {
	seams: () => Seams;
	lines: string[];
	living: Set<number>;
	answering: Set<string>;
	killed: number[];
} {
	let at = 0;
	let fences = 0;
	const living = new Set<number>([process.pid]);
	const answering = new Set<string>();
	const lines: string[] = [];
	const killed: number[] = [];
	return {
		lines,
		living,
		answering,
		killed,
		seams: () => ({
			now: () => at,
			alive: (pid) => living.has(pid),
			answers: (ws) => answering.has(ws),
			sleep: async (ms) => void (at += ms),
			fence: () => `fence-${(fences += 1)}`,
			kill: (pid) => killed.push(pid),
			log: (line) => lines.push(line),
		}),
	};
}

/** A record some other pane left in a slot. */
function left(root: string, index: number, record: Partial<LeaseRecord>): void {
	mkdirSync(slotDir(root, index), { recursive: true });
	const whole: LeaseRecord = { fence: "theirs", pid: 999, purpose: "browser", tookAt: 0, ...record };
	writeFileSync(recordPath(root, index), `${JSON.stringify(whole)}\n`);
}

describe("a lease", () => {
	test("takes the first free slot, records its fence, and gives it back", async () => {
		const root = machine();
		const { seams } = world();
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		expect(slot.outside).toBe(false);
		expect(readRecord(recordPath(root, 0))).toMatchObject({ pid: process.pid, purpose: "browser", tookAt: 0 });
		slot.release();
		expect(readRecord(recordPath(root, 0))).toBeUndefined();
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("a second pane takes the next slot while the first is still drawing", async () => {
		const root = machine();
		const { seams } = world();
		const first = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		const second = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect([first.index, second.index]).toEqual([0, 1]);
		first.release();
		second.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("reclaims a slot whose pid is gone, and says which", async () => {
		const root = machine();
		const { seams, lines } = world();
		left(root, 0, { pid: 999, tookAt: 0 });
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		expect(lines[0]).toContain("reclaimed slot 0 from pid 999");
		expect(lines[0]).toContain("pid 999 is gone");
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("reclaims a record that outlived its lease, though its pid answers", async () => {
		// The pid-reuse case: the OS handed 999 to something else, so liveness alone would hold the
		// machine for ever. The record's age is what says the holder is not this run.
		const root = machine();
		const { seams, lines, living } = world();
		living.add(999);
		left(root, 0, { pid: 999, tookAt: -BUDGET.leaseTtlMs - 1 });
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		expect(lines[0]).toContain("outlived its lease");
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("reclaims a slot whose pid answers while its browser does not", async () => {
		const root = machine();
		const { seams, lines, living } = world();
		living.add(999);
		left(root, 0, { pid: 999, tookAt: 0, wsEndpoint: "ws://hung" });
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		expect(lines[0]).toContain("its browser no longer answers");
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("joins the browser a reclaimed slot left behind instead of booting a second", async () => {
		const root = machine();
		const { seams, lines, answering, killed } = world();
		answering.add("ws://alive");
		left(root, 0, { pid: 999, tookAt: 0, wsEndpoint: "ws://alive", browserPid: 998 });
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		expect(slot.joined).toBe("ws://alive");
		expect(lines.some((line) => line.includes("joined slot 0's browser"))).toBe(true);
		// A browser that answers is inherited, not killed: the kill is for the one nobody can reach.
		expect(killed).toEqual([]);
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("kills the browser a dead run left standing, and sweeps its profile with it", async () => {
		// A browser closes with the run that booted it, so one still running belongs to a run that was
		// killed — and the record's pid is the only handle: sweeping the profile without killing it
		// would leave a browser writing to a directory that no longer exists.
		const root = machine();
		const { seams, lines, killed } = world();
		left(root, 0, { pid: 999, tookAt: 0, wsEndpoint: "ws://hung", browserPid: 4242 });
		const profile = join(slotDir(root, 0), `${PROFILE_PREFIX}debris`);
		mkdirSync(profile, { recursive: true });

		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });

		expect(slot.joined).toBeUndefined();
		expect(killed).toEqual([4242]);
		expect(lines.some((line) => line.includes("did not close it"))).toBe(true);
		expect(readdirSync(slot.dir)).not.toContain(`${PROFILE_PREFIX}debris`);
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("leaves a record another fence has since claimed", async () => {
		// A release is a delete, so it must ask whose the record is first: a reclaim can hand the slot
		// to a third pane between the lease's last write and its release.
		const root = machine();
		const { seams } = world();
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		left(root, slot.index, { fence: "somebody-else" });
		slot.release();
		expect(readRecord(recordPath(root, slot.index))?.fence).toBe("somebody-else");
		rmSync(root, { recursive: true, force: true });
	});

	test("records the browser it booted, and only while its fence still owns the slot", async () => {
		const root = machine();
		const { seams } = world();
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		slot.own({ ws: "ws://mine", browserPid: 4242 });
		expect(readRecord(recordPath(root, 0))).toMatchObject({ wsEndpoint: "ws://mine", browserPid: 4242 });
		left(root, 0, { fence: "theirs" });
		slot.own({ ws: "ws://late", browserPid: 4243 });
		expect(readRecord(recordPath(root, 0))?.wsEndpoint).toBeUndefined();
		rmSync(root, { recursive: true, force: true });
	});

	test("waits out its budget and runs outside the lease, saying so", async () => {
		const root = machine();
		const { seams, lines } = world();
		left(root, 0, { pid: process.pid, tookAt: 0 });
		const slot = await leaseSlot("browser", { root, budget: { ...BUDGET, slots: 1, waitMs: 200 }, ...seams() });
		expect(slot.outside).toBe(true);
		expect(slot.index).toBe(-1);
		expect(lines.some((line) => line.includes("running outside the lease"))).toBe(true);
		// A run outside the lease owns nothing, so neither verb may touch the holder's record.
		slot.own({ ws: "ws://not-mine" });
		slot.release();
		expect(readRecord(recordPath(root, 0))?.wsEndpoint).toBeUndefined();
		rmSync(root, { recursive: true, force: true });
	});

	test("hands the slot its own directory, and settles the browser files a dead slot left there", async () => {
		const root = machine();
		const { seams } = world();
		left(root, 0, { pid: 999, tookAt: 0 });
		// A browser booted into the slot put its profile beside the record, because the boot is told `slot.dir`.
		const profile = join(slotDir(root, 0), `${PROFILE_PREFIX}abc123`);
		mkdirSync(profile, { recursive: true });
		writeFileSync(join(profile, "Preferences"), "{}");

		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });

		expect(slot.dir).toBe(slotDir(root, 0));
		// The record was judged dead, so the files its browser left are debris and go with it.
		expect(readdirSync(slot.dir)).toEqual(["lease.json"]);
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("leaves a live slot's browser files where they are", async () => {
		const root = machine();
		const { seams } = world();
		const first = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		const profile = join(first.dir, `${PROFILE_PREFIX}live`);
		mkdirSync(profile, { recursive: true });

		const second = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });

		expect(second.index).toBe(1);
		expect(readdirSync(first.dir)).toContain(`${PROFILE_PREFIX}live`);
		first.release();
		second.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("announces the wait once, naming the slot and the pid it is behind", async () => {
		const root = machine();
		const { seams, lines } = world();
		left(root, 0, { pid: process.pid, tookAt: 0 });
		await leaseSlot("browser", { root, budget: { ...BUDGET, slots: 1, waitMs: 300, pollMs: 100 }, ...seams() });
		expect(lines.filter((line) => line.includes("waiting for slot 0"))).toHaveLength(1);
		rmSync(root, { recursive: true, force: true });
	});
});

describe("a bare run", () => {
	test("announces another run holding the box, and takes no seat from the browser pool", async () => {
		// A run is not an expensive child: it must not compete with the browser layer for the eight seats,
		// which is why its record lives in `runs/` and the slot directory is untouched.
		const root = machine();
		const { seams, lines, living } = world();
		living.add(999);
		mkdirSync(runsRoot(root), { recursive: true });
		writeFileSync(runRecordPath(root, 999), `${JSON.stringify({ pid: 999, runId: 999, tookAt: 0 })}\n`);

		const notice = beginRun({ root, ...seams() });

		expect(lines[0]).toContain("another run holds this box (pid 999");
		expect(notice.announced?.runId).toBe(999);
		const slot = await leaseSlot("browser", { root, budget: BUDGET, ...seams() });
		expect(slot.index).toBe(0);
		slot.release();
		rmSync(root, { recursive: true, force: true });
	});

	test("says nothing when alone, and speaks once for a run whose workers share its id", () => {
		// A `--parallel` run is one runner plus workers, all loading this preload; they answer the runner's
		// pid, so the first of them claims the record and its siblings meet it and stay silent.
		const root = machine();
		const { seams, lines, living } = world();
		living.add(50);
		const worker = { BUN_TEST_WORKER_ID: "1" };
		const first = beginRun({ root, ...seams(), pid: 100, ppid: 50, env: worker });
		const second = beginRun({ root, ...seams(), pid: 101, ppid: 50, env: worker });
		expect(first.announced).toBeUndefined();
		expect(second.announced).toBeUndefined();
		expect(lines).toEqual([]);
		// One record for the run, not one per worker: the second worker met the first's and stayed silent.
		expect(readdirSync(runsRoot(root))).toEqual(["run-50.json"]);
		// A serial run is a run of its own, so it is a different identity from the same box's parallel run.
		const whole = beginRun({ root, ...seams(), pid: 200, ppid: 50, env: {} });
		expect(whole.announced?.runId).toBe(50);
		expect(lines).toHaveLength(1);
		rmSync(root, { recursive: true, force: true });
	});

	test("reaps the record of a run that is gone, and announces only a live one", () => {
		const root = machine();
		const { seams, lines } = world();
		mkdirSync(runsRoot(root), { recursive: true });
		writeFileSync(runRecordPath(root, 111), `${JSON.stringify({ pid: 111, runId: 111, tookAt: 0 })}\n`);

		beginRun({ root, ...seams() });

		// 111 is not alive, so it is debris rather than a run to name: no line, and its record is reaped.
		expect(lines).toEqual([]);
		const left = readdirSync(runsRoot(root));
		expect(left).not.toContain("run-111.json");
		// This suite's own run keeps its record, and its name is the run's rather than the process's: under
		// `--parallel` a worker answers the runner's pid, which is the whole point of `runIdOf`.
		expect(left).toHaveLength(1);
		rmSync(root, { recursive: true, force: true });
	});
});

describe("a run past its lease", () => {
	test("is named as wedged rather than dropped from the line", () => {
		// The case #1726 was opened about: a run 20 minutes wedged with its pid still answering. The
		// announcement used to age it out at the lease, which is exactly when it stopped being noise.
		const root = machine();
		const { seams, lines, living } = world();
		living.add(999);
		mkdirSync(runsRoot(root), { recursive: true });
		const tookAt = -BUDGET.leaseTtlMs - 1_000;
		writeFileSync(runRecordPath(root, 999), `${JSON.stringify({ pid: 999, runId: 999, tookAt })}\n`);

		const notice = beginRun({ root, budget: BUDGET, ...seams() });

		expect(notice.announced?.runId).toBe(999);
		expect(lines[0]).toContain("another run holds this box (pid 999");
		expect(lines[0]).toContain("past its 1s lease");
		// The advice is about the group the run leads, and it says which run that is.
		expect(lines[0]).toContain("`kill -- -999` ends it whole");
		expect(lines[0]).toContain("`ps -p 999` says which");
		rmSync(root, { recursive: true, force: true });
	});

	test("leaves a run inside its lease without the wedge clause", () => {
		const root = machine();
		const { seams, lines, living } = world();
		living.add(999);
		mkdirSync(runsRoot(root), { recursive: true });
		writeFileSync(runRecordPath(root, 999), `${JSON.stringify({ pid: 999, runId: 999, tookAt: -500 })}\n`);

		beginRun({ root, budget: BUDGET, ...seams() });

		expect(lines[0]).toContain("another run holds this box (pid 999");
		expect(lines[0]).not.toContain("past its");
		rmSync(root, { recursive: true, force: true });
	});
});

describe("the machine's directory", () => {
	test("names the user and the schema, so two builds do not read one another", () => {
		// The root is joined with the platform's separator, so the case reads it that way too: a POSIX
		// path spelled by hand passes on two of the three systems CI runs and reds on the third.
		const base = join(sep, "base");
		const root = slotsRoot(base);
		expect(root.startsWith(join(base, "pi-"))).toBe(true);
		expect(root).toContain(`-slots-v${SLOT_SCHEMA}`);
	});

	test("keeps the machine's root while a launch holds TMPDIR, where slotsRoot() follows it", () => {
		// The defect #1626 is about, as one case: a boot runs while another file's launch has pointed
		// `TMPDIR` at a slot, and a root derived then lands *inside* that slot. The kept answer cannot move,
		// and the live one demonstrably does — which is the whole reason production asks the kept one.
		const kept = machineRoot();
		const saved = process.env.TMPDIR;
		const slot = join(kept, "slot-1");
		try {
			process.env.TMPDIR = slot;
			expect(machineRoot()).toBe(kept);
			expect(slotsRoot()).toBe(join(slot, kept.slice(kept.lastIndexOf(sep) + 1)));
		} finally {
			if (saved === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = saved;
		}
	});

	test("no production caller re-derives the root, which is how this bug survives its fix", () => {
		// The guard the plan asked for: `machineRoot()` is a decision, and a caller left asking `slotsRoot()`
		// with no base would take it back silently. Text rather than behaviour because the behaviour is a
		// browser launch, and what this pins is the wiring — the half that outlives a fix.
		for (const file of ["helpers/browser.ts", "helpers/slots/lease.ts"]) {
			const text = readFileSync(join(import.meta.dir, file), "utf-8");
			expect(text, `${file} asks the kept root`).toContain("machineRoot");
			// Prose is not a call: a comment naming the hazard is the opposite of the hazard.
			const code = text
				.split("\n")
				.filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
				.join("\n");
			expect(code.match(/slotsRoot\(\s*\)/g) ?? [], `${file} re-derives the machine's root`).toEqual([]);
		}
	});

	test("still answers for any base a suite names, so a machine of its own stays drivable", () => {
		// The suites hand in their own root everywhere; only the default argument is a kept fact.
		const base = join(sep, "somewhere");
		expect(slotsRoot(base)).toBe(join(base, `pi-${process.getuid?.() ?? 0}-slots-v${SLOT_SCHEMA}`));
	});

	test("honours a budget file, so a machine states its own slot count", () => {
		const root = machine();
		writeFileSync(join(root, "budget.json"), `${JSON.stringify({ slots: 2 })}\n`);
		expect(readBudget(root).slots).toBe(2);
		// A field the file leaves out keeps the default rather than becoming zero.
		expect(readBudget(root).leaseTtlMs).toBe(DEFAULT_BUDGET.leaseTtlMs);
		rmSync(root, { recursive: true, force: true });
	});

	test("falls back to the default for a directory with no budget, and for nonsense in one", () => {
		const root = machine();
		expect(readBudget(root)).toEqual(DEFAULT_BUDGET);
		writeFileSync(join(root, "budget.json"), `${JSON.stringify({ slots: -1, pollMs: "soon" })}\n`);
		expect(readBudget(root)).toEqual(DEFAULT_BUDGET);
		rmSync(root, { recursive: true, force: true });
	});
});

describe("process liveness", () => {
	test("answers for this process and for a pid that cannot be running", () => {
		expect(processAlive(process.pid)).toBe(true);
		// 2**22 is above macOS's default maximum pid, so the OS answers ESRCH.
		expect(processAlive(4_194_304)).toBe(false);
	});

	test("answers no for a pid of zero without asking the OS", () => {
		// `process.kill(0, 0)` signals the caller's own process group and answers happily, so a record
		// that somehow named zero would read as a live holder for ever.
		expect(processAlive(0)).toBe(false);
		expect(processAlive(-1)).toBe(false);
	});
});
