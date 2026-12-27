/**
 * The landing door's refusals before any git call: the id, the card, the seat, the board's pen, the
 * lane and the spot-check evidence. A landing that passes these is `land.ts`'s own suite.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Actor } from "../board/contract.ts";
import { personActor } from "../board/sign.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { createStore, type BoardStore } from "./door.ts";
import { landCardDoor, type LandSeat } from "./land-door.ts";
import type { BoardSession } from "./session.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const NOW = 10_000;
const CORE: Actor = { id: "s-core", label: "api-core" };
const PERSON = personActor();
const LINES = {
	goal: "an order is stored once",
	acceptance: "a retry leaves one order",
	scopeOut: "no refunds",
	verify: "bun run check",
};
const PLAN = { record: "plan.md" };

function scratch(config: BoardConfig = boardConfig()) {
	const root = mkdtempSync(join(tmpdir(), "pi-land-door-"));
	roots.push(root);
	const dir = join(root, "team");
	const store = createStore(dir, { lockDir: join(root, "presence"), config });
	return { dir, store };
}

function runtimeFor(store: BoardStore) {
	return {
		store: async () => store,
		cross: async () => undefined,
	} as unknown as BoardSession;
}

function piStub(): Pick<ExtensionAPI, "exec" | "events" | "getAllTools"> {
	return {
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
		events: { on: () => () => {}, emit: () => {} },
		getAllTools: () => [],
	} as unknown as Pick<ExtensionAPI, "exec" | "events" | "getAllTools">;
}

function ctxStub(cwd: string): ExtensionContext {
	return { cwd, ui: { notify: () => {} } } as unknown as ExtensionContext;
}

function seatStub(holderId: string, now = NOW): LandSeat {
	return {
		read: {
			kind: "lease",
			lease: {
				v: 2,
				holder: { id: holderId },
				acquiredAt: now,
				renewedAt: now,
				leaseUntil: now + 600_000,
			},
		},
		now,
		namer: (id) => id,
		renew: async () => {},
	};
}

function doorOptions(
	store: BoardStore,
	dir: string,
	overrides: {
		card?: string;
		me?: Actor;
		seat?: () => Promise<LandSeat>;
	} = {},
) {
	return {
		pi: piStub(),
		runtime: runtimeFor(store),
		ctx: ctxStub(dir),
		me: overrides.me ?? CORE,
		seat: overrides.seat ?? (async () => seatStub(CORE.id ?? "s-core")),
		card: overrides.card,
	};
}

describe("landCardDoor refusals", () => {
	test("refuses a missing or malformed id before reading the store", async () => {
		const runtime = {
			store: async () => {
				throw new Error("should not open the store");
			},
			cross: async () => undefined,
		} as unknown as BoardSession;
		for (const card of [undefined, "", "x", "#x"]) {
			const answer = await landCardDoor({
				pi: piStub(),
				runtime,
				ctx: ctxStub("/tmp"),
				me: CORE,
				seat: async () => seatStub(CORE.id ?? "s-core"),
				card,
			});
			expect(answer).toMatchObject({ kind: "refused" });
			if (answer.kind === "refused") expect(answer.error).toContain("land needs a card id");
		}
	});

	test("refuses a card that does not exist", async () => {
		const { store, dir } = scratch();
		const answer = await landCardDoor(doorOptions(store, dir, { card: "4" }));
		expect(answer).toMatchObject({ kind: "refused", error: "#4 does not exist." });
	});

	test("refuses a host that reports no session id", async () => {
		const { store, dir } = scratch();
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		const answer = await landCardDoor(doorOptions(store, dir, { card: "1", me: { label: "gavin" } }));
		expect(answer).toMatchObject({ kind: "refused" });
		if (answer.kind === "refused") expect(answer.error).toContain("land needs a seat");
	});

	test("refuses a seated session on a person board, naming the keyboard", async () => {
		const { store, dir } = scratch(boardConfig({ authority: "person" }));
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		const answer = await landCardDoor(
			doorOptions(store, dir, {
				card: "1",
				me: { id: "s-lead", label: "gavin", seat: "held" },
				seat: async () => seatStub("s-lead"),
			}),
		);
		expect(answer).toMatchObject({ kind: "refused" });
		if (answer.kind === "refused") {
			expect(answer.error).toContain("lands under a person's pen");
			expect(answer.error).toContain("`/board land 1` at a keyboard");
		}
	});

	test("refuses a lead-board landing that is not in execute, then one with no spot-check", async () => {
		const { store, dir } = scratch(boardConfig({ authority: "lead" }));
		const card = await store.create({ title: "One", paths: [] }, CORE, NOW);
		const claimed = await store.mutate(card.id, { kind: "claim" }, CORE, NOW + 1);
		if (!claimed.ok) throw new Error(claimed.error);
		const notExecuting = await landCardDoor(
			doorOptions(store, dir, {
				card: "1",
				me: { id: "s-lead", label: "gavin", seat: "held" },
				seat: async () => seatStub("s-lead"),
			}),
		);
		expect(notExecuting).toMatchObject({ kind: "refused" });
		if (notExecuting.kind === "refused")
			expect(notExecuting.error).toContain("is in plan; a landing is what its spot-check opened");

		// Move the card into execute through the real gates, then land it without a review.
		const contracted = await store.mutate("1", { kind: "contract", artifact: PLAN, ...LINES } as never, CORE, NOW + 2);
		if (!contracted.ok) throw new Error(contracted.error);
		const presented = await store.mutate(
			"1",
			{ kind: "present", sign: "approve", artifact: PLAN } as never,
			CORE,
			NOW + 3,
		);
		if (!presented.ok) throw new Error(presented.error);
		const approved = await store.mutate("1", { kind: "approve", artifact: PLAN } as never, PERSON, NOW + 4);
		if (!approved.ok) throw new Error(approved.error);
		const noReview = await landCardDoor(
			doorOptions(store, dir, {
				card: "1",
				me: { id: "s-lead", label: "gavin", seat: "held" },
				seat: async () => seatStub("s-lead"),
			}),
		);
		expect(noReview).toMatchObject({ kind: "refused" });
		if (noReview.kind === "refused") expect(noReview.error).toContain("has no spot-check recorded");
	});

	test("refuses a spot-check whose recorded run names no tree", async () => {
		const { store, dir } = scratch(boardConfig({ authority: "lead" }));
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		const steps: Array<[Record<string, unknown>, Actor, number]> = [
			[{ kind: "claim" }, CORE, NOW + 1],
			[{ kind: "contract", artifact: PLAN, ...LINES }, CORE, NOW + 2],
			[{ kind: "present", sign: "approve", artifact: PLAN }, CORE, NOW + 3],
			[{ kind: "approve", artifact: PLAN }, PERSON, NOW + 4],
			[{ kind: "present", sign: "review", verified: { cmd: "bun run check", exit: 0, at: NOW + 5 } }, CORE, NOW + 5],
			[{ kind: "review", text: "read it" }, PERSON, NOW + 6],
		];
		for (const [op, actor, at] of steps) {
			const result = await store.mutate("1", op as never, actor, at);
			if (!result.ok) throw new Error(result.error);
		}
		const read = await store.read("1");
		const answer = await landCardDoor(
			doorOptions(store, dir, {
				card: "1",
				me: { id: "s-lead", label: "gavin", seat: "held" },
				seat: async () => seatStub("s-lead"),
			}),
		);
		expect(read?.review).toBeDefined();
		expect(answer).toMatchObject({ kind: "refused" });
		if (answer.kind === "refused") {
			expect(answer.error).toContain("spot-check records no tree");
		}
	});
});
