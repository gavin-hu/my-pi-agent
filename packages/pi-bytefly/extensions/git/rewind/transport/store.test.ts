import { describe, expect, test } from "bun:test";
import type { RunGit } from "./git.ts";
import {
	META_MARKER,
	META_VERSION,
	belongsToRoot,
	encodeMessage,
	listSnapshots,
	parseMessage,
	pruneSnapshots,
	readStoredRefs,
	sweepStaleRefs,
	type SnapshotMeta,
} from "./store.ts";

interface Stored {
	commit: string;
	message: string;
}

function meta(id: string, overrides: Partial<SnapshotMeta> = {}): SnapshotMeta {
	return {
		v: META_VERSION,
		id,
		reason: "auto",
		prompt: `prompt ${id}`,
		timestamp: 1_000,
		root: "/repo",
		branch: "main",
		head: "head",
		clean: false,
		includeUntracked: true,
		sessionId: "session",
		entryId: null,
		...overrides,
	};
}

function messageOf(value: SnapshotMeta): string {
	return encodeMessage(value);
}

function fakeGit(refs: Record<string, Stored>): { runGit: RunGit; deleted: string[] } {
	const deleted: string[] = [];
	const ok = (stdout = ""): { stdout: string; stderr: string; code: number } => ({ stdout, stderr: "", code: 0 });
	const runGit: RunGit = async (args) => {
		if (args[0] === "for-each-ref") {
			const lines = Object.entries(refs).map(([ref, stored]) => `${stored.commit} ${ref}`);
			return ok(lines.length > 0 ? `${lines.join("\n")}\n` : "");
		}
		if (args[0] === "log") {
			const commits = args.slice(args.indexOf("--format=%H%x00%B%x1e") + 1);
			const records: string[] = [];
			for (const commit of commits) {
				const stored = Object.values(refs).find((entry) => entry.commit === commit);
				if (stored && stored.message !== "") records.push(`${commit}\x00${stored.message}\x1e`);
			}
			return ok(records.join(""));
		}
		if (args[0] === "update-ref" && args[1] === "-d") {
			deleted.push(args[2] ?? "");
			return ok();
		}
		return { stdout: "", stderr: `unexpected git args: ${args.join(" ")}`, code: 1 };
	};
	return { runGit, deleted };
}

describe("rewind snapshot metadata", () => {
	test("round-trips a current snapshot body", () => {
		const value = meta("c-1", { entryId: "entry-1", prompt: "a {brace} prompt" });
		expect(parseMessage(messageOf(value))).toEqual(value);
	});

	test("rejects a missing, malformed, incomplete, or other-version body", () => {
		expect(parseMessage("plain commit")).toBeUndefined();
		expect(parseMessage(`${META_MARKER}{`)).toBeUndefined();
		expect(parseMessage(`${META_MARKER}${JSON.stringify({ v: META_VERSION })}`)).toBeUndefined();
		expect(parseMessage(messageOf(meta("c-old", { v: META_VERSION - 1 })))).toBeUndefined();
		expect(parseMessage(messageOf(meta("c-new", { v: META_VERSION + 1 })))).toBeUndefined();
	});

	test("trusts the ref name for identity", () => {
		const message = messageOf(meta("c-body"));
		const { runGit } = fakeGit({
			"refs/pi/rewind/c-ref": { commit: "commit-1", message },
		});
		return readStoredRefs(runGit, "/repo", "refs/pi/rewind").then((stored) => {
			expect(stored[0]?.verdict).toBe("current");
			if (stored[0]?.verdict === "current") expect(stored[0].snapshot.id).toBe("c-ref");
		});
	});

	test("distinguishes unmarked, older, newer, malformed, and unread refs", async () => {
		const { runGit } = fakeGit({
			"refs/pi/rewind/c-current": { commit: "h-current", message: messageOf(meta("c-current")) },
			"refs/pi/rewind/c-old": {
				commit: "h-old",
				message: messageOf(meta("c-old", { v: META_VERSION - 1 })),
			},
			"refs/pi/rewind/c-new": {
				commit: "h-new",
				message: messageOf(meta("c-new", { v: META_VERSION + 1 })),
			},
			"refs/pi/rewind/c-bad": { commit: "h-bad", message: `${META_MARKER}{` },
			"refs/pi/rewind/c-unmarked": { commit: "h-unmarked", message: "ordinary commit" },
			"refs/pi/rewind/c-unread": { commit: "h-missing", message: "" },
		});
		const stored = await readStoredRefs(runGit, "/repo", "refs/pi/rewind");
		const verdicts = Object.fromEntries(stored.map((entry) => [entry.ref.split("/").at(-1), entry.verdict]));
		expect(verdicts).toEqual({
			"c-current": "current",
			"c-old": "older",
			"c-new": "newer",
			"c-bad": "malformed",
			"c-unmarked": "unmarked",
			"c-unread": "unread",
		});
	});

	test("belongsToRoot compares the recorded root", () => {
		expect(belongsToRoot({ root: "/repo" }, "/repo")).toBe(true);
		expect(belongsToRoot({ root: "/repo" }, "/other")).toBe(false);
	});
});

describe("rewind snapshot sweep and prune", () => {
	test("deletes only marked older/malformed refs and keeps unmarked/newer/unread/current", async () => {
		const { runGit, deleted } = fakeGit({
			"refs/pi/rewind/c-current": { commit: "h-current", message: messageOf(meta("c-current")) },
			"refs/pi/rewind/c-old": {
				commit: "h-old",
				message: messageOf(meta("c-old", { v: META_VERSION - 1 })),
			},
			"refs/pi/rewind/c-new": {
				commit: "h-new",
				message: messageOf(meta("c-new", { v: META_VERSION + 1 })),
			},
			"refs/pi/rewind/c-bad": { commit: "h-bad", message: `${META_MARKER}{` },
			"refs/pi/rewind/c-unmarked": { commit: "h-unmarked", message: "ordinary commit" },
			"refs/pi/rewind/c-unread": { commit: "h-missing", message: "" },
		});
		expect(await sweepStaleRefs(runGit, "/repo", "refs/pi/rewind")).toBe(2);
		expect(deleted.sort()).toEqual(["refs/pi/rewind/c-bad", "refs/pi/rewind/c-old"]);
	});

	test("prunes the oldest refs beyond max for one root only", async () => {
		const refs: Record<string, Stored> = {};
		for (let i = 1; i <= 4; i++) {
			const id = `a-${i}`;
			refs[`refs/pi/rewind/${id}`] = {
				commit: `h-${id}`,
				message: messageOf(meta(id, { root: "/a", timestamp: i })),
			};
		}
		for (let i = 1; i <= 2; i++) {
			const id = `b-${i}`;
			refs[`refs/pi/rewind/${id}`] = {
				commit: `h-${id}`,
				message: messageOf(meta(id, { root: "/b", timestamp: 10 + i })),
			};
		}
		const { runGit, deleted } = fakeGit(refs);
		const listed = await listSnapshots(runGit, "/repo", "refs/pi/rewind", { root: "/a" });
		expect(listed.map((snapshot) => snapshot.id)).toEqual(["a-4", "a-3", "a-2", "a-1"]);

		expect(await pruneSnapshots(runGit, "/repo", "refs/pi/rewind", 2, "/a")).toBe(2);
		expect(deleted.sort()).toEqual(["refs/pi/rewind/a-1", "refs/pi/rewind/a-2"]);
	});

	test("a max cap keeps the newest entries under the bound", async () => {
		const refs: Record<string, Stored> = {};
		for (let i = 1; i <= 3; i++) {
			const id = `c-${i}`;
			refs[`refs/pi/rewind/${id}`] = {
				commit: `h-${id}`,
				message: messageOf(meta(id, { timestamp: i })),
			};
		}
		const { runGit, deleted } = fakeGit(refs);
		expect(await pruneSnapshots(runGit, "/repo", "refs/pi/rewind", 3, "/repo")).toBe(0);
		expect(deleted).toEqual([]);
	});
});
