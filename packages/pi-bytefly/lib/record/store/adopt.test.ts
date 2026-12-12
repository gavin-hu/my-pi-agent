/**
 * The adoption maker: the cases a store's first read after this upgrade depends on.
 *
 * Every case runs against real directories, because the properties that matter — a destination
 * that already holds a peer's state, an entry left exactly as it was, a half-copied entry removed
 * while its source stays readable — are properties of the filesystem rather than of a mock.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { adoptStoreDir } from "./adopt.ts";

const temps = makeTempTracker();

/** An old root holding the entries named, one file each, at a directory of its own. */
function oldRoot(entries: readonly string[]): string {
	const root = temps.track(tempDir("pi-adopt-old-"));
	for (const name of entries) {
		mkdirSync(join(root, name), { recursive: true });
		writeFileSync(join(root, name, "0004.json"), `${name} here`);
	}
	return root;
}

/** A new root that does not exist yet, so the only thing that can make it is the pass. */
function newRoot(): string {
	return join(temps.track(tempDir("pi-adopt-agent-")), "repos", "abc", "team");
}

describe("adoptStoreDir", () => {
	test("carries each entry the old root has and leaves an absent one alone", async () => {
		const from = oldRoot(["cards", "next-id.json"]);
		const to = newRoot();
		const answer = await adoptStoreDir(from, to, ["cards", "ended", "next-id.json"]);
		expect(answer.status).toBe("moved");
		expect(answer.moved).toEqual(["cards", "next-id.json"]);
		expect(answer.kept).toEqual([]);
		expect(readFileSync(join(to, "cards", "0004.json"), "utf-8")).toBe("cards here");
		// An entry the old root never had is not made, and the old root goes once it is empty.
		expect(existsSync(join(to, "ended"))).toBe(false);
		expect(existsSync(from)).toBe(false);
	});

	test("keeps a destination that already holds state, and says so", async () => {
		const from = oldRoot(["cards"]);
		const to = newRoot();
		mkdirSync(join(to, "cards"), { recursive: true });
		writeFileSync(join(to, "cards", "0009.json"), "the newer card");
		const answer = await adoptStoreDir(from, to, ["cards"]);
		expect(answer.status).toBe("already-moved");
		expect(answer.kept).toEqual(["cards"]);
		expect(answer.moved).toEqual([]);
		// Neither side lost anything: the destination is the newer state and the source is untouched.
		expect(readFileSync(join(to, "cards", "0009.json"), "utf-8")).toBe("the newer card");
		expect(existsSync(join(to, "cards", "0004.json"))).toBe(false);
		expect(readFileSync(join(from, "cards", "0004.json"), "utf-8")).toBe("cards here");
	});

	test("adopts the concept one release behind while leaving the one already there", async () => {
		// The machine this exists for: last release moved the board, this one moves the bus too, and
		// the board must sit still through it.
		const from = oldRoot(["cards", "mail", "claims"]);
		const to = newRoot();
		mkdirSync(join(to, "cards"), { recursive: true });
		writeFileSync(join(to, "cards", "0012.json"), "already here");
		const answer = await adoptStoreDir(from, to, ["cards", "mail", "claims"]);
		expect(answer.status).toBe("moved");
		expect(answer.moved).toEqual(["mail", "claims"]);
		expect(answer.kept).toEqual(["cards"]);
		expect(readFileSync(join(to, "mail", "0004.json"), "utf-8")).toBe("mail here");
		// The kept entry keeps its old root alive, so a later pass can still find it.
		expect(existsSync(from)).toBe(true);
	});

	test("answers nothing-to-move for a fresh install and makes no directory", async () => {
		const to = newRoot();
		const answer = await adoptStoreDir(join(newRoot(), "absent"), to, ["cards", "mail"]);
		expect(answer.status).toBe("nothing-to-move");
		expect(existsSync(to)).toBe(false);
	});

	test("is idempotent: a second pass over a kept entry moves nothing and says the same thing", async () => {
		const from = oldRoot(["cards"]);
		const to = newRoot();
		mkdirSync(join(to, "cards"), { recursive: true });
		writeFileSync(join(to, "cards", "0009.json"), "the newer card");
		expect((await adoptStoreDir(from, to, ["cards"])).status).toBe("already-moved");
		expect((await adoptStoreDir(from, to, ["cards"])).status).toBe("already-moved");
		expect(readFileSync(join(to, "cards", "0009.json"), "utf-8")).toBe("the newer card");
		expect(readFileSync(join(from, "cards", "0004.json"), "utf-8")).toBe("cards here");
	});

	test("stops at the first entry it cannot carry, so the counter stays behind its pile", async () => {
		// The failure path is the one that can lose a card: a counter that crosses without the pile it
		// counts reissues ids, so the entry after the failure must not move at all.
		const from = oldRoot(["cards", "next-id.json"]);
		const blocker = join(temps.track(tempDir("pi-adopt-blocked-")), "file");
		writeFileSync(blocker, "not a directory");
		const to = join(blocker, "repos", "abc", "team");
		const answer = await adoptStoreDir(from, to, ["cards", "next-id.json"]);
		expect(answer.status).toBe("failed");
		expect(answer.failed).toEqual(["cards"]);
		expect(answer.moved).toEqual([]);
		// The old store is readable, whole, and where it was — and nothing half-written is left behind.
		expect(readFileSync(join(from, "cards", "0004.json"), "utf-8")).toBe("cards here");
		expect(readFileSync(join(from, "next-id.json", "0004.json"), "utf-8")).toBe("next-id.json here");
		expect(existsSync(to)).toBe(false);
	});

	test("a skipped entry does not stop the pass, and an empty old root goes", async () => {
		const from = oldRoot(["mail"]);
		const to = newRoot();
		const answer = await adoptStoreDir(from, to, ["cards", "mail", "hosts"]);
		expect(answer.status).toBe("moved");
		expect(answer.moved).toEqual(["mail"]);
		expect(answer.failed).toEqual([]);
		expect(existsSync(from)).toBe(false);
	});
});
