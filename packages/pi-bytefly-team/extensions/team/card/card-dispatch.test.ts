/**
 * The `card` tool's dispatch through `runCard`: the collection verbs routed to `runAction`, the
 * pre-store refusals, and a card verb's contract/note path over a real temp store.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { boardConfig } from "./config.ts";
import { createStore } from "./door.ts";
import { personActor } from "../board/sign.ts";
import { createDeferred } from "../round/register.ts";
import type { BoardSession } from "./session.ts";
import { runCard } from "./card-dispatch.ts";
import { runAction } from "./dispatch.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const NOW = 10_000;

function scratch() {
	const root = mkdtempSync(join(tmpdir(), "pi-card-dispatch-"));
	roots.push(root);
	const dir = join(root, "team");
	const store = createStore(dir, { lockDir: join(root, "presence"), config: boardConfig() });
	return { dir, store };
}

function piStub(): ExtensionAPI {
	return {
		events: { on: () => () => {}, emit: () => {} },
		getAllTools: () => [],
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
	} as unknown as ExtensionAPI;
}

function ctxStub(cwd: string): ExtensionContext {
	return { cwd, ui: { notify: () => {} } } as unknown as ExtensionContext;
}

function runtimeFor(
	store: ReturnType<typeof createStore>,
	_dir?: string,
	teamName = "api-core",
	id = "s-core",
	member = false,
) {
	const defer = createDeferred();
	const verifications = new Map<string, import("../board/verification.ts").Verification>();
	return {
		defer,
		rememberVerification: (key: string, run: import("../board/verification.ts").Verification) => {
			verifications.set(key, run);
		},
		takeVerification: (key: string) => {
			const run = verifications.get(key);
			verifications.delete(key);
			return run;
		},
		store: async () => store,
		who: async () => ({ id, name: teamName, ...(member ? { member: true as const } : {}) }),
		now: () => NOW,
		roster: async () => undefined,
		ownRoster: async () => undefined,
		holderLabel: async () => undefined,
		planDir: async () => join(dirname(store.dir), "plans"),
		cross: async () => undefined,
	} as unknown as BoardSession;
}

function textOf(result: { content?: Array<{ text?: string }> }): string {
	return (result.content ?? []).map((entry) => entry.text ?? "").join("\n");
}

function failed(result: object): boolean {
	return (result as { isError?: boolean }).isError === true;
}

function seams(extra: Record<string, unknown> = {}) {
	return {
		dispatch: async () => ({ runAction }),
		...extra,
	} as never;
}

describe("runCard", () => {
	test("routes add, then show and note a card over a real store", async () => {
		const { dir, store } = scratch();
		const runtime = runtimeFor(store, dir);
		const ctx = ctxStub(dir);
		const pi = piStub();

		const added = await runCard({
			pi,
			runtime,
			ctx,
			deps: seams(),
			args: { action: "add", title: "One", paths: ["src/api"] } as never,
		});
		const addedText = textOf(added);
		expect(addedText).toContain("#1 backlog · One");
		expect((added.details as { card?: { id: string } }).card?.id).toBe("1");

		const shown = await runCard({ pi, runtime, ctx, deps: seams(), args: { action: "show", id: "#1" } as never });
		expect(textOf(shown)).toContain("#1 backlog · One");

		const noted = await runCard({
			pi,
			runtime,
			ctx,
			deps: seams(),
			args: { action: "note", id: "1", note: "from the tool" } as never,
		});
		expect((noted.details as { card?: { notes: Array<{ text: string }> } }).card?.notes.at(-1)?.text).toBe(
			"from the tool",
		);
		expect((await store.read("1"))?.notes.at(-1)?.text).toBe("from the tool");
	});

	test("refuses an unknown action, a missing or malformed id, and a stray field", async () => {
		const { dir, store } = scratch();
		const runtime = runtimeFor(store, dir);
		const ctx = ctxStub(dir);
		const pi = piStub();

		const unknown = await runCard({ pi, runtime, ctx, deps: seams(), args: { action: "bogus" } as never });
		expect(failed(unknown)).toBe(true);
		expect(textOf(unknown)).toContain('unknown action "bogus"');

		const missing = await runCard({ pi, runtime, ctx, deps: seams(), args: { action: "show" } as never });
		expect(failed(missing)).toBe(true);
		expect(textOf(missing)).toContain("card needs an id");

		const malformed = await runCard({ pi, runtime, ctx, deps: seams(), args: { action: "show", id: "x" } as never });
		expect(failed(malformed)).toBe(true);
		expect(textOf(malformed)).toContain('"x" is not a card id');

		const stray = await runCard({
			pi,
			runtime,
			ctx,
			deps: seams(),
			args: { action: "show", id: "1", goal: "stray" } as never,
		});
		expect(failed(stray)).toBe(true);
		expect(textOf(stray)).toContain("does not act on goal");
		expect(textOf(stray)).toContain("belongs to no action");
	});

	test("refuses a contract without a plan path, and names the plan call", async () => {
		const { dir, store } = scratch();
		await store.create({ title: "One", paths: [] }, { id: "s-core", label: "api-core" }, NOW);
		const claimed = await store.mutate("1", { kind: "claim" }, { id: "s-core", label: "api-core" }, NOW + 1);
		if (!claimed.ok) throw new Error(claimed.error);
		const result = await runCard({
			pi: piStub(),
			runtime: runtimeFor(store, dir),
			ctx: ctxStub(dir),
			deps: seams(),
			args: {
				action: "contract",
				id: "1",
				contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" },
			} as never,
		});
		expect(failed(result)).toBe(true);
		expect(textOf(result)).toContain("contract needs the approved plan file");
	});

	test("a refusal carries the card it left alone", async () => {
		const { dir, store } = scratch();
		await store.create({ title: "One", paths: [] }, { id: "s-core", label: "api-core" }, NOW);
		const result = await runCard({
			pi: piStub(),
			runtime: runtimeFor(store, dir),
			ctx: ctxStub(dir),
			deps: seams(),
			args: { action: "note", id: "1", note: "x".repeat(4001) } as never,
		});
		expect(failed(result)).toBe(true);
		expect((result.details as { card?: { id: string } }).card?.id).toBe("1");
	});

	test("routes the collection's list verb to the board read", async () => {
		const { dir, store } = scratch();
		await store.create({ title: "One", paths: [] }, { id: "s-core", label: "api-core" }, NOW);
		const runtime = runtimeFor(store, dir);
		const result = await runAction({
			pi: piStub(),
			runtime,
			ctx: ctxStub(dir),
			deps: seams(),
			args: { action: "list" } as never,
		});
		expect(textOf(result)).toContain("#1 backlog · One");
		expect((result.details as { cards?: Array<{ id: string }> }).cards?.map((card) => card.id)).toEqual(["1"]);
	});

	test("the holder runs verify for its own card and presents that run", async () => {
		const { dir, store } = scratch();
		const author = { id: "s-core", label: "api-core" };
		await store.create({ title: "One", paths: [] }, author, NOW);
		const apply = async (
			op: Parameters<typeof store.mutate>[1],
			at: number,
			actor: Parameters<typeof store.mutate>[2] = author,
		) => {
			const written = await store.mutate("1", op, actor, at);
			if (!written.ok) throw new Error(written.error);
		};
		await apply({ kind: "claim" }, NOW + 1);
		await apply(
			{
				kind: "contract",
				artifact: { record: "plan.md" },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			NOW + 2,
		);
		await apply({ kind: "present", sign: "approve", artifact: { record: "plan.md" } }, NOW + 3);
		await apply({ kind: "approve", artifact: { record: "plan.md" } }, NOW + 4, personActor());
		let runs = 0;
		const runtime = runtimeFor(store, dir);
		const deps = seams({
			verify: async () => {
				runs++;
				return { exit: 0, output: "", killed: false };
			},
		});
		const verified = await runCard({
			pi: piStub(),
			runtime,
			ctx: ctxStub(dir),
			deps,
			args: { action: "verify", id: "1" } as never,
		});
		expect(failed(verified)).toBe(false);
		expect(textOf(verified)).toContain("Verified #1");
		expect(runs).toBe(1);
		const presented = await runCard({
			pi: piStub(),
			runtime,
			ctx: ctxStub(dir),
			deps,
			args: { action: "present", id: "1" } as never,
		});
		expect(failed(presented)).toBe(false);
		expect(runs).toBe(1);
	});

	test("a member reviewer runs and records its own verification", async () => {
		const { dir, store } = scratch();
		const author = { id: "s-core", label: "api-core" };
		await store.create({ title: "One", paths: [] }, author, NOW);
		const apply = async (
			op: Parameters<typeof store.mutate>[1],
			at: number,
			actor: Parameters<typeof store.mutate>[2] = author,
		) => {
			const written = await store.mutate("1", op, actor, at);
			if (!written.ok) throw new Error(written.error);
		};
		await apply({ kind: "claim" }, NOW + 1);
		await apply(
			{
				kind: "contract",
				artifact: { record: "plan.md" },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			NOW + 2,
		);
		await apply({ kind: "present", sign: "approve", artifact: { record: "plan.md" } }, NOW + 3);
		await apply({ kind: "approve", artifact: { record: "plan.md" } }, NOW + 4, personActor());
		await apply(
			{
				kind: "present",
				sign: "review",
				verified: { cmd: "bun run check", exit: 0, at: NOW + 5 },
			},
			NOW + 5,
		);
		let runs = 0;
		const runtime = runtimeFor(store, dir, "api-other", "s-other", true);
		const deps = seams({
			verify: async () => {
				runs++;
				return { exit: 0, output: "", killed: false };
			},
		});
		const verified = await runCard({
			pi: piStub(),
			runtime,
			ctx: ctxStub(dir),
			deps,
			args: { action: "verify", id: "1" } as never,
		});
		expect(failed(verified)).toBe(false);
		expect(runs).toBe(1);
		const result = await runCard({
			pi: piStub(),
			runtime,
			ctx: ctxStub(dir),
			deps,
			args: { action: "review", id: "1" } as never,
		});
		expect(failed(result)).toBe(false);
		expect((await store.read("1"))?.review).toMatchObject({
			by: "api-other",
			authority: "reviewer",
			verified: { cmd: "bun run check", exit: 0 },
		});
		expect(runs).toBe(1);
	});
});
