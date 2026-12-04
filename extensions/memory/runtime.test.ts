import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { memorySuite, type MemorySuite } from "../../test/helpers/fixtures/memory.ts";
import { STORE_HEADER } from "./record.ts";
import { createMemoryRuntime, type MemoryRuntime } from "./runtime.ts";
import { MAX_READ_BYTES } from "./store.ts";
import { DEFAULT_MEMORY_CONFIG } from "./config.ts";

describe("memory runtime", () => {
	let suite: MemorySuite;
	let runtime: MemoryRuntime;

	beforeEach(async () => {
		suite = memorySuite();
		await suite.start();
		runtime = createMemoryRuntime(suite.pi);
		await runtime.load(suite.cwd, true);
	});

	afterEach(() => {
		suite.dispose();
	});

	/** A store's text, or "" when the file has never been written. */
	function read(scope: "project" | "global"): string {
		return suite.exists(scope) ? suite.read(scope) : "";
	}

	/** A runtime loaded over the suite's stores at the given trust level. */
	async function load(trusted: boolean): Promise<MemoryRuntime> {
		const other = createMemoryRuntime(suite.pi);
		await other.load(suite.cwd, trusted);
		return other;
	}

	test("loads both stores, anchoring the project at the repository root", async () => {
		suite.write("project", "- repo fact\n");
		suite.write("global", "- global fact\n");

		const loaded = await load(true);
		expect(loaded.paths()).toEqual({ project: suite.projectPath, global: suite.globalPath });
		expect(loaded.entries().project.map((note) => note.text)).toEqual(["repo fact"]);
		expect(loaded.entries().global.map((note) => note.text)).toEqual(["global fact"]);
	});

	test("returns copies of the notes so a caller cannot mutate the cache", () => {
		suite.write("project", "- repo fact\n");

		const entries = runtime.entries();
		entries.project.push({ text: "mutated" });

		expect(runtime.entries().project.map((note) => note.text)).toEqual(["repo fact"]);
	});

	test("add writes a record with a handle, a kind and the assertion's moment", async () => {
		const result = await runtime.add("project", { text: "Use bun for scripts" });

		expect(result.changed).toBe(true);
		expect(result.note?.id).toMatch(/^[0-9a-f]{6}$/);
		expect(result.note?.kind).toBe("fact");
		// The moment is always minted, even with no label to attribute it to: recall orders by it.
		expect(result.note?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(result.note?.by).toBeUndefined();
		expect(read("project")).toContain("- Use bun for scripts");
	});

	test("add stamps the label this session resolved", async () => {
		runtime.setActor("jack");
		const result = await runtime.add("project", { text: "attributed" });

		expect(result.note?.by).toBe("jack");
		expect(result.note?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(read("project")).toContain("by: jack @");
	});

	test("a status takes an expiry from its ttl, or from the config default", async () => {
		runtime.setConfig({ ...DEFAULT_MEMORY_CONFIG, statusTtlDays: 7 });
		const short = await runtime.add("project", { text: "at 389 lines", kind: "status", ttlDays: 2 });
		const config = await runtime.add("project", { text: "another status", kind: "status" });

		const span = (note: { at?: string; expires?: string }): number =>
			Date.parse(note.expires ?? "") - Date.parse(note.at ?? "");
		expect(span(short.note ?? {})).toBe(2 * 86_400_000);
		expect(span(config.note ?? {})).toBe(7 * 86_400_000);
	});

	test("add reports the stored note for an exact or near duplicate", async () => {
		suite.write("project", "- Use tabs\n");
		const loaded = await load(true);

		const result = await loaded.add("project", { text: "use  tabs." });

		expect(result.changed).toBe(false);
		expect(result.existing).toBe("Use tabs");
		expect(read("project")).toBe("- Use tabs\n");
	});

	test("add with a live key leaves one value and answers with the one it replaced", async () => {
		await runtime.add("project", { text: "trim 2 lines", key: "bar-margin" });
		const result = await runtime.add("project", { text: "measure at the tip", key: "bar-margin" });

		expect(result.superseded?.text).toBe("trim 2 lines");
		expect(result.note?.key).toBe("bar-margin");
		const stored = runtime.entries().project.filter((note) => note.key === "bar-margin");
		expect(stored.map((note) => note.text)).toEqual(["measure at the tip"]);
	});

	test("update names a record by its handle or its belief, and keeps it in place", async () => {
		const added = await runtime.add("project", { text: "old note", key: "a-note" });

		expect(await runtime.update("project", added.note?.id ?? "", { to: "corrected note" })).toBeDefined();
		const byKey = await runtime.update("project", "a-note", { to: "corrected again" });

		expect(byKey?.id).toBe(added.note?.id);
		expect(runtime.entries().project.map((note) => note.text)).toEqual(["corrected again"]);
	});

	test('an update that changes no field is a no-op, and the tool says "already set"', async () => {
		const added = await runtime.add("project", { text: "same" });
		expect(await runtime.update("project", added.note?.id ?? "", { to: "same" })).toBeUndefined();
		expect(suite.read("project").match(/^- same/gm)?.length).toBe(1);
	});

	test("a status renews: the same text with a fresh ttl moves its expiry", async () => {
		const added = await runtime.add("project", { text: "at 389 lines", kind: "status", ttlDays: 2 });
		const renewed = await runtime.update("project", added.note?.id ?? "", { to: "at 389 lines", ttlDays: 9 });

		expect(renewed?.id).toBe(added.note?.id);
		expect(renewed?.expires).not.toBe(added.note?.expires);
	});

	test("forget removes a record by its handle and persists across a reload", async () => {
		await runtime.add("project", { text: "keep" });
		const gone = await runtime.add("project", { text: "gone" });

		expect(await runtime.forget("project", gone.note?.id ?? "")).toBe(true);

		const reloaded = await load(true);
		expect(reloaded.entries().project.map((note) => note.text)).toEqual(["keep"]);
	});

	test("clear removes every note and reports whether anything changed", async () => {
		await runtime.add("global", { text: "one" });
		await runtime.add("global", { text: "two" });

		expect(await runtime.clear("global")).toBe(true);
		expect(read("global")).not.toContain("- one");
		expect(runtime.entries().global.map((note) => note.text)).toEqual([]);
		expect(await runtime.clear("global")).toBe(false);
	});

	test("merge folds two notes into the first one's record", async () => {
		const first = await runtime.add("project", { text: "one" });
		await runtime.add("project", { text: "two" });

		const merged = await runtime.merge("project", first.note?.id ?? "", "two", "one and two");

		expect(merged?.id).toBe(first.note?.id);
		expect(runtime.entries().project.map((note) => note.text)).toEqual(["one and two"]);
	});

	test("merge changes nothing when either note is missing", async () => {
		await runtime.add("project", { text: "one" });
		expect(await runtime.merge("project", "one", "missing", "merged")).toBeUndefined();
		expect(runtime.entries().project.map((note) => note.text)).toEqual(["one"]);
	});

	test("expired lists the statuses past their expiry, with the store each sits in", async () => {
		suite.write(
			"project",
			`${STORE_HEADER}\n\n- stale <!-- id: a1b2c3 key: s kind: status expires: 2020-01-01T00:00:00.000Z -->\n- live <!-- id: b2c3d4 key: t kind: status expires: 2099-01-01T00:00:00.000Z -->\n`,
		);
		const loaded = await load(true);

		const expired = loaded.expired();

		expect(expired.map((entry) => entry.note.text)).toEqual(["stale"]);
		expect(expired[0]?.scope).toBe("project");
	});

	test("changedBeliefs names a peer's reassertion once, and never my own write", async () => {
		runtime.setActor("gavin");
		await runtime.add("project", { text: "mine", key: "k" });
		expect(runtime.changedBeliefs()).toEqual([]);

		const peer = await load(true);
		peer.setActor("jack");
		await peer.add("project", { text: "theirs", key: "k" });

		const changes = runtime.changedBeliefs();
		expect(changes.map((change) => change.key)).toEqual(["k"]);
		expect(changes[0]?.by).toBe("jack");
		// Reported once: the next run has nothing new to say.
		expect(runtime.changedBeliefs()).toEqual([]);
	});

	test("a pane with no label does not report its own supersede of a labelled belief", async () => {
		// The live shape: the store holds a belief a peer wrote, this pane supersedes it, and the
		// supersede keeps the label the row already carried. The old test compared that label with
		// this session's and, having none, called the pane's own write a peer's.
		suite.write("project", "- theirs <!-- id: a1b2c3 key: k kind: fact by: jack @ 2026-11-01T00:00:00.000Z -->");
		const unlabelled = await load(true);
		unlabelled.setActor(undefined);
		expect(unlabelled.changedBeliefs()).toEqual([]);

		await unlabelled.add("project", { text: "mine now", key: "k" });

		expect(unlabelled.changedBeliefs()).toEqual([]);

		// The label the row kept is not this session's, and a peer's later assertion is still news.
		const peer = await load(true);
		peer.setActor("jack");
		await peer.add("project", { text: "theirs again", key: "k" });
		expect(unlabelled.changedBeliefs().map((change) => change.by)).toEqual(["jack"]);
	});

	test("a move into the project is this session's write, not a change", async () => {
		await runtime.add("global", { text: "shared", key: "shared-key" });

		await runtime.move("global", "project", "shared-key");

		expect(runtime.changedBeliefs()).toEqual([]);
	});

	test("a reset cannot resurrect a report for a key the session wrote", async () => {
		await runtime.add("project", { text: "mine", key: "k" });
		runtime.reset();
		await runtime.load(suite.cwd, true);

		expect(runtime.changedBeliefs()).toEqual([]);
	});

	test("a belief that appeared is not one that moved", async () => {
		const peer = await load(true);
		peer.setActor("jack");
		// A key this session has never seen: the block already carries its line, so naming it as
		// a reassertion would report news back at the reader that it just read.
		await peer.add("project", { text: "brand new", key: "fresh-key" });

		expect(runtime.changedBeliefs()).toEqual([]);

		// Gone and back is an appearance again, not a move twice: the snapshot follows the store.
		await peer.forget("project", "fresh-key");
		expect(runtime.changedBeliefs()).toEqual([]);
		await peer.add("project", { text: "brand new", key: "fresh-key" });
		expect(runtime.changedBeliefs()).toEqual([]);
	});

	test("write replaces one store's raw text for the editor", async () => {
		await runtime.write("global", "# manual\n- written by hand\n");

		expect(runtime.raw("global")).toBe("# manual\n- written by hand\n");
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["written by hand"]);
	});

	test("sizes reports each store's bytes and hides an untrusted project", async () => {
		suite.write("project", "- one\n");
		const trusted = await load(true);
		expect(trusted.sizes()).toEqual({ project: Buffer.byteLength("- one\n"), global: undefined });

		const untrusted = await load(false);
		expect(untrusted.sizes().project).toBeUndefined();
	});

	test("an untrusted load drops project notes but keeps the global store", async () => {
		suite.write("project", "- secret\n");
		suite.write("global", "- shared\n");

		const untrusted = await load(false);

		expect(untrusted.entries().project).toEqual([]);
		expect(untrusted.entries().global.map((note) => note.text)).toEqual(["shared"]);
		expect(untrusted.trusted()).toBe(false);
	});

	test("refuses every project mutation while untrusted and leaves the store untouched", async () => {
		suite.write("project", "- secret\n");
		const untrusted = await load(false);

		await expect(untrusted.add("project", { text: "x" })).rejects.toThrow(/untrusted/);
		await expect(untrusted.update("project", "secret", { to: "x" })).rejects.toThrow(/untrusted/);
		await expect(untrusted.forget("project", "secret")).rejects.toThrow(/untrusted/);
		await expect(untrusted.clear("project")).rejects.toThrow(/untrusted/);
		await expect(untrusted.merge("project", "secret", "secret", "x")).rejects.toThrow(/untrusted/);
		await expect(untrusted.write("project", "- replaced\n")).rejects.toThrow(/untrusted/);

		expect(read("project")).toBe("- secret\n");
	});

	test("allows a global mutation while the project is untrusted", async () => {
		const untrusted = await load(false);

		expect((await untrusted.add("global", { text: "shared fact" })).changed).toBe(true);
		expect(read("global")).toContain("- shared fact");
	});

	test("refuses every mutation before load", async () => {
		const unloaded = createMemoryRuntime(suite.pi);

		expect(unloaded.paths()).toBeUndefined();
		await expect(unloaded.add("global", { text: "x" })).rejects.toThrow(/not initialized/);
		await expect(unloaded.forget("global", "a")).rejects.toThrow(/not initialized/);
		expect(() => unloaded.raw("global")).toThrow(/not initialized/);
	});

	test("load warns about an unreadable store and still reads the other", async () => {
		suite.write("project", "a".repeat(MAX_READ_BYTES + 1));
		suite.write("global", "- shared\n");

		const warning = await runtime.load(suite.cwd, true);

		expect(warning).toMatch(/larger than/);
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["shared"]);
	});

	test("refresh re-reads a store changed on disk and reports only that scope", async () => {
		suite.write("project", "- old fact\n");
		await runtime.load(suite.cwd, true);
		suite.write("project", "- fresh fact\n");

		const result = runtime.refresh();

		expect(result.changed).toEqual(["project"]);
		expect(runtime.entries().project.map((note) => note.text)).toEqual(["fresh fact"]);
	});

	test("refresh is a no-op for an unchanged store, and a self-write is not an external change", async () => {
		expect(runtime.refresh()).toEqual({ changed: [] });
		await runtime.add("project", { text: "mine" });
		expect(runtime.refresh().changed).toEqual([]);
	});

	test("moves a project note into global memory, keeping its handle and belief", async () => {
		const added = await runtime.add("project", { text: "Use bun for scripts", key: "test-command" });

		const result = await runtime.move("project", "global", added.note?.id ?? "");

		expect(result.moved).toBe(true);
		expect(runtime.entries().project).toEqual([]);
		expect(runtime.entries().global.map((note) => note.key)).toEqual(["test-command"]);
		expect(read("global")).toContain("- Use bun for scripts");
	});

	test("refuses a move into an untrusted project and leaves the source alone", async () => {
		await runtime.add("global", { text: "global fact" });
		const untrusted = await load(false);

		await expect(untrusted.move("global", "project", "global fact")).rejects.toThrow(/untrusted/);

		expect(read("global")).toContain("- global fact");
		expect(read("project")).not.toContain("- global fact");
	});

	test("does not duplicate a note the target already holds, and still removes the source", async () => {
		await runtime.add("project", { text: "Use bun" });
		await runtime.add("global", { text: "use bun." });

		const result = await runtime.move("project", "global", "Use bun");

		expect(result).toEqual({ moved: true, existing: "use bun." });
		expect(runtime.entries().project).toEqual([]);
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["use bun."]);
	});

	test("refuses a note the source does not hold, writing nothing to the target", async () => {
		await runtime.add("project", { text: "only this" });

		await expect(runtime.move("project", "global", "something else")).rejects.toThrow(/No project memory note/);
		expect(read("global")).not.toContain("something else");
	});

	test("refuses a move that does not change scope", async () => {
		await runtime.add("project", { text: "here" });
		await expect(runtime.move("project", "project", "here")).rejects.toThrow(/already in project memory/);
	});

	test("reset drops the session view, paths, trust, config and what it had seen", async () => {
		await runtime.add("project", { text: "mine" });
		runtime.setConfig({ inject: false, maxInjectBytes: 1024, statusTtlDays: 3 });

		runtime.reset();

		expect(runtime.paths()).toBeUndefined();
		expect(runtime.trusted()).toBe(false);
		expect(runtime.entries()).toEqual({ project: [], global: [] });
		expect(runtime.config()).toEqual(DEFAULT_MEMORY_CONFIG);
		expect(() => runtime.raw("global")).toThrow(/not initialized/);
	});

	test("reloads after reset", async () => {
		await runtime.add("project", { text: "persisted" });
		runtime.reset();

		await runtime.load(suite.cwd, true);

		expect(runtime.entries().project.map((note) => note.text)).toEqual(["persisted"]);
	});
});
