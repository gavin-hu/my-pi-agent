/**
 * The sweep: a ref this build cannot list is deleted, and one it cannot judge is kept.
 *
 * `refs/pi/rewind` is shared by every session, worktree and rewind version in a repository,
 * so deletion has to be evidence-based. A ref is swept only when its message was read and
 * was unusable: it is not a metadata line, it is not JSON, or it carries a version older
 * than this build's. A ref a *newer* build wrote is kept, because a downgrade must not
 * destroy it, and a ref whose message could not be read at all is kept, because one missing
 * object fails git's whole read and a failed read is not a failed message.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { clearChips } from "../../../../../../test/helpers/chips.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { commitTree, revParse, updateRef, type RunGit } from "./git.ts";
import { createSnapshot } from "./snapshot.ts";
import {
	listSnapshots,
	META_MARKER,
	META_VERSION,
	pruneSnapshots,
	readStoredRefs,
	refFor,
	sweepStaleRefs,
	type RefVerdict,
} from "./store.ts";
import { execP, makeRepo, makeTempTracker } from "../../../../../../test/helpers/git.ts";
import {
	branchWithUser,
	makeCtx,
	rewindRefs,
	runGit,
	setupRewind,
	snapshotInput,
} from "../../../../../../test/helpers/fixtures/rewind.ts";
import { emit } from "../../../../../../test/helpers/fakes.ts";

const NS = "refs/pi/rewind";
const temps = makeTempTracker();
afterAll(() => temps.flush());
// A prune repaints the rewind chip through a fake context, which never clears itself: the process
// record is given back here, so a later suite prices no row this one left up (#1401).
afterEach(() => clearChips());

/**
 * A message another rewind version wrote. Only the version is this build's business: a
 * version that is not `META_VERSION` is decided before its shape is ever read.
 */
function versionedMessage(version: number): string {
	return `${META_MARKER}${JSON.stringify({ v: version })}`;
}

/** A fresh repository for one case. */ async function repo(): Promise<string> {
	return temps.track(await makeRepo("pi-rw-sweep-"));
}

/** Point `id`'s ref at a commit whose body is `message`, over HEAD's tree. */
async function plantMessage(where: string, id: string, message: string): Promise<void> {
	const head = await revParse(runGit, where, "HEAD");
	const tree = await revParse(runGit, where, "HEAD^{tree}");
	if (!head || !tree) throw new Error("the test repository has no commit");
	await updateRef(runGit, where, refFor(NS, id), await commitTree(runGit, where, tree, head, message));
}

/** A ref pointing at a blob: git reads no message out of it. */
async function plantBlob(where: string, id: string): Promise<void> {
	writeFileSync(join(where, "blob.txt"), "not a commit\n");
	const blob = (await execP("git", ["hash-object", "-w", "blob.txt"], { cwd: where })).stdout.trim();
	await updateRef(runGit, where, refFor(NS, id), blob);
}

/** A stored snapshot of this build, at `timestamp`. */
async function plantSnapshot(where: string, id: string, timestamp: number): Promise<void> {
	await createSnapshot({ runGit, now: () => timestamp, idFactory: () => id }, snapshotInput(where));
}

async function verdictOf(where: string, id: string): Promise<RefVerdict | undefined> {
	const records = await readStoredRefs(runGit, where, NS);
	return records.find((record) => record.ref === refFor(NS, id))?.verdict;
}

/** A runner whose one message read fails, as a missing object makes git's batch read fail. */
const unreadMessages: RunGit = (args, options) =>
	args[0] === "log" ? Promise.resolve({ stdout: "", stderr: "fatal: bad object", code: 128 }) : runGit(args, options);

describe("reading the namespace", () => {
	test("classifies each ref once: current, older, newer, malformed, and unread", async () => {
		const where = await repo();
		await plantSnapshot(where, "live", 1000);
		await plantMessage(where, "old", versionedMessage(META_VERSION - 1));
		await plantMessage(where, "new", versionedMessage(META_VERSION + 1));
		await plantMessage(where, "junk", "no metadata here");
		await plantBlob(where, "blob");

		expect(await verdictOf(where, "live")).toBe("current");
		expect(await verdictOf(where, "old")).toBe("older");
		expect(await verdictOf(where, "new")).toBe("newer");
		expect(await verdictOf(where, "junk")).toBe("malformed");
		expect(await verdictOf(where, "blob")).toBe("unread");
	});
});

describe("sweeping stale refs", () => {
	test("deletes a ref whose message is not a metadata line", async () => {
		const where = await repo();
		await plantSnapshot(where, "live", 1000);
		await plantMessage(where, "junk", "snapshot junk with no metadata");

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(1);
		expect(await rewindRefs(where)).toEqual([refFor(NS, "live")]);
	});

	test("deletes a ref whose metadata line is not JSON", async () => {
		const where = await repo();
		await plantMessage(where, "junk", `${META_MARKER}{not json`);

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(1);
		expect(await rewindRefs(where)).toEqual([]);
	});

	test("deletes a ref an older rewind wrote", async () => {
		const where = await repo();
		await plantMessage(where, "old", versionedMessage(META_VERSION - 1));

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(1);
		expect(await rewindRefs(where)).toEqual([]);
	});

	test("keeps a ref a newer rewind wrote", async () => {
		const where = await repo();
		await plantMessage(where, "new", versionedMessage(META_VERSION + 1));

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(0);
		expect(await rewindRefs(where)).toEqual([refFor(NS, "new")]);
	});

	test("keeps a ref it cannot read a message from, and still judges its neighbours", async () => {
		const where = await repo();
		await plantBlob(where, "blob");
		await plantMessage(where, "junk", "no metadata here");

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(1);
		expect(await rewindRefs(where)).toEqual([refFor(NS, "blob")]);
	});

	test("deletes nothing when the whole batch read fails", async () => {
		const where = await repo();
		await plantSnapshot(where, "live", 1000);
		await plantMessage(where, "junk", "no metadata here");

		// One unreadable object makes git's single message read fail for every ref, which
		// says the read failed rather than that any message is bad.
		expect(await sweepStaleRefs(unreadMessages, where, NS)).toBe(0);
		expect(await rewindRefs(where)).toHaveLength(2);
	});
});

describe("the cap", () => {
	test("sweeps and caps in one prune, counting both", async () => {
		const where = await repo();
		await plantMessage(where, "old-1", versionedMessage(META_VERSION - 1));
		await plantMessage(where, "old-2", versionedMessage(META_VERSION - 1));
		for (const [timestamp, id] of [
			[1000, "p1"],
			[2000, "p2"],
			[3000, "p3"],
		] as const) {
			await plantSnapshot(where, id, timestamp);
		}

		expect(await sweepStaleRefs(runGit, where, NS)).toBe(2);
		expect(await pruneSnapshots(runGit, where, NS, 2, where)).toBe(1);
		expect(await rewindRefs(where)).toEqual([refFor(NS, "p2"), refFor(NS, "p3")]);
	});

	test("a cap of zero keeps no valid ref, and leaves a stale one to the sweep", async () => {
		const where = await repo();
		await plantSnapshot(where, "p1", 1000);
		await plantSnapshot(where, "p2", 2000);
		await plantMessage(where, "junk", "no metadata here");

		// The cap is the cap: it does not read what it cannot list.
		expect(await pruneSnapshots(runGit, where, NS, 0, where)).toBe(2);
		expect(await rewindRefs(where)).toEqual([refFor(NS, "junk")]);
	});
});

describe("the listing", () => {
	test("ignores every ref it cannot use, before and after a sweep", async () => {
		const where = await repo();
		await plantSnapshot(where, "live", 1000);
		await plantMessage(where, "old", versionedMessage(META_VERSION - 1));
		await plantMessage(where, "junk", "no metadata here");

		expect((await listSnapshots(runGit, where, NS)).map((snapshot) => snapshot.id)).toEqual(["live"]);
		await sweepStaleRefs(runGit, where, NS);
		expect((await listSnapshots(runGit, where, NS)).map((snapshot) => snapshot.id)).toEqual(["live"]);
	});
});

describe("the automatic snapshot", () => {
	test("sweeps before it prunes", async () => {
		const where = await repo();
		await plantMessage(where, "stale", versionedMessage(META_VERSION - 1));
		const fake = setupRewind();
		const ctx = makeCtx(fake, { cwd: where, branch: branchWithUser("e1"), sessionId: "s1" });

		await emit(fake.pi, "session_start", { reason: "startup" }, ctx);
		await emit(fake.pi, "before_agent_start", { type: "before_agent_start", prompt: "do it" }, ctx);
		await emit(fake.pi, "tool_call", { toolName: "write", input: {} }, ctx);

		expect(await rewindRefs(where)).toHaveLength(1);
		expect(await verdictOf(where, "stale")).toBeUndefined();
	});
});
