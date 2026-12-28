/**
 * The dispatch ledger: a file this build cannot read is preserved rather than replaced by an
 * empty ledger and written over on the next pass.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card } from "../board/card.ts";
import type { RosterSession } from "../session/roster.ts";
import { busPaths } from "../session/layout.ts";
import { dispatchPathOf, readDispatchLedger, readDispatchLedgerState, runDispatch } from "./dispatch.ts";
import { DISPATCH_RETRY_MS } from "./dispatch-rules.ts";

const CARD: Card = {
	v: CARD_VERSION,
	id: "4",
	title: "A ready card",
	lane: "execute",
	paths: ["src/api"],
	notes: [],
	notesDropped: 0,
	rev: 1,
	createdAt: 1,
	updatedAt: 1,
	by: "s-test",
};

const VALID_ENTRY = { key: "ready:4", kind: "ready", ref: "#4", at: 1, channel: "wake", target: "s-1" };

function row(id: string, over: Partial<RosterSession> = {}): RosterSession {
	return {
		id,
		label: id,
		mode: "tui",
		lastSeen: 100_000,
		startedAt: 1,
		mail: 0,
		watching: { armed: true, wake: true },
		...over,
	};
}

describe("the dispatch ledger", () => {
	let dir = "";

	function pass(over: Partial<Parameters<typeof runDispatch>[0]> = {}) {
		return {
			store: async () => ({ dir, lockDir: () => join(dir, "lock"), perOwner: 1 }),
			cards: async () => [],
			roster: async () => [],
			who: async () => ({ label: "lead" }),
			now: () => 100_000,
			roundOf: () => ({ ready: [CARD], unreviewed: [] }),
			send: async () => true,
			actingBusy: false,
			...over,
		};
	}

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-dispatch-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("reports an absent ledger as absent", async () => {
		expect(await readDispatchLedgerState(dir)).toEqual({
			state: "absent",
			file: { v: 1, entries: {} },
		});
	});

	test("reads a usable ledger and keeps its entries", async () => {
		writeFileSync(dispatchPathOf(dir), JSON.stringify({ v: 1, entries: { "ready:4": VALID_ENTRY } }), "utf-8");
		const read = await readDispatchLedgerState(dir);
		expect(read.state).toBe("ok");
		expect(read.file.entries["ready:4"]).toMatchObject({ key: "ready:4", channel: "wake", target: "s-1" });
	});

	test("refuses corrupt JSON, an unknown version and a malformed entry, while reading what it can", async () => {
		const path = dispatchPathOf(dir);
		for (const [body, needle] of [
			["not json", "JSON"],
			[JSON.stringify({ v: 2, entries: {} }), "version"],
			[JSON.stringify({ v: 1, entries: { bad: { kind: "nope" } } }), "bad"],
		] as const) {
			writeFileSync(path, body, "utf-8");
			const read = await readDispatchLedgerState(dir);
			expect(read.state).toBe("refused");
			if (read.state === "refused") expect(read.error).toContain(needle);
			expect(readFileSync(path, "utf-8")).toBe(body);
		}
		// The tolerant display read still shows the valid entry beside the malformed one.
		const partial = JSON.stringify({
			v: 1,
			entries: { "ready:4": VALID_ENTRY, bad: { kind: "nope" } },
		});
		writeFileSync(path, partial, "utf-8");
		expect(Object.keys((await readDispatchLedger(dir)).entries)).toEqual(["ready:4"]);
	});

	test("runDispatch refuses a corrupt ledger before writing anything", async () => {
		const path = dispatchPathOf(dir);
		const body = '{"v":1,"entries":';
		writeFileSync(path, body, "utf-8");
		const running = runDispatch(pass({ cards: async () => [CARD] }));

		await expect(running).rejects.toThrow("cannot be read");
		expect(readFileSync(path, "utf-8")).toBe(body);
		expect(readdirSync(dir).sort()).toEqual(["dispatch.json", "lock"]);
	});

	test("retargets a wake whose target is gone and records every tried id", async () => {
		writeFileSync(
			dispatchPathOf(dir),
			JSON.stringify({ v: 1, entries: { "ready:4": { ...VALID_ENTRY, at: 100_000 } } }),
		);
		const sent: Array<{ to: string }> = [];
		const outcome = await runDispatch(
			pass({
				roster: async () => [row("s-2")],
				send: async (input) => {
					sent.push({ to: input.to });
					return true;
				},
			}),
		);

		expect(sent.map((one) => one.to)).toEqual(["s-2"]);
		expect(outcome?.woken).toEqual(["ready:4"]);
		expect((await readDispatchLedger(dir)).entries["ready:4"]).toMatchObject({
			target: "s-2",
			tried: ["s-1", "s-2"],
		});
	});

	test("retries an idle target after the grace window and escalates when no target remains", async () => {
		const now = 100_000 + DISPATCH_RETRY_MS;
		writeFileSync(
			dispatchPathOf(dir),
			JSON.stringify({ v: 1, entries: { "ready:4": { ...VALID_ENTRY, at: 100_000, tried: ["s-1"] } } }),
		);
		const outcome = await runDispatch(pass({ now: () => now, roster: async () => [row("s-1", { lastSeen: now })] }));

		expect(outcome?.escalated).toEqual(["ready:4"]);
		expect((await readDispatchLedger(dir)).entries["ready:4"]).toMatchObject({ channel: "person" });
	});

	test("retries a resolved wake on the next idle session after the grace window", async () => {
		const now = 100_000 + DISPATCH_RETRY_MS;
		writeFileSync(
			dispatchPathOf(dir),
			JSON.stringify({ v: 1, entries: { "ready:4": { ...VALID_ENTRY, at: 100_000, tried: ["s-1"] } } }),
		);
		const sent: string[] = [];
		await runDispatch(
			pass({
				now: () => now,
				roster: async () => [row("s-1", { lastSeen: now }), row("s-2", { lastSeen: now, startedAt: 2 })],
				send: async (input) => {
					sent.push(input.to);
					return true;
				},
			}),
		);
		expect(sent).toEqual(["s-2"]);
		expect((await readDispatchLedger(dir)).entries["ready:4"]).toMatchObject({ target: "s-2", tried: ["s-1", "s-2"] });
	});

	test("honours team.wip.perOwner when waking a ready card", async () => {
		const held = { ...CARD, id: "9", lane: "plan" as const, owner: { id: "s-1", label: "s-1" } };
		writeFileSync(dispatchPathOf(dir), JSON.stringify({ v: 1, entries: {} }));
		const sent: string[] = [];
		const outcome = await runDispatch(
			pass({
				cards: async () => [CARD, held],
				roster: async () => [row("s-1")],
				store: async () => ({ dir, lockDir: () => join(dir, "lock"), perOwner: 2 }),
				send: async (input) => {
					sent.push(input.to);
					return true;
				},
			}),
		);
		expect(sent).toEqual(["s-1"]);
		expect(outcome?.woken).toEqual(["ready:4"]);
	});

	test("re-files a retargeted role ask from its previous target inbox", async () => {
		const paths = busPaths(dir);
		const message = {
			id: "m1",
			from: "s-ask",
			fromLabel: "asker",
			to: "role:reviewer",
			toLabel: "vacant (Unheld)",
			toRole: "reviewer",
			kind: "ask",
			text: "please review",
			at: 1,
		};
		mkdirSync(dirname(paths.messageOf("role:reviewer", "m1")), { recursive: true });
		writeFileSync(paths.messageOf("role:reviewer", "m1"), JSON.stringify(message));
		writeFileSync(
			dispatchPathOf(dir),
			JSON.stringify({
				v: 1,
				entries: { "ask:m1": { key: "ask:m1", kind: "ask", ref: "m1", at: 100_000, channel: "ask", target: "s-old" } },
			}),
		);
		let seen: unknown;
		const outcome = await runDispatch(
			pass({
				roundOf: () => ({ ready: [], unreviewed: [] }),
				roster: async () => [row("s-2")],
				refileAsk: async (input) => {
					seen = input;
					return true;
				},
			}),
		);
		expect(seen).toMatchObject({ role: "reviewer", messageId: "m1", target: "s-2", fromTarget: "s-old" });
		expect(outcome?.woken).toEqual(["ask:m1"]);
	});
});
