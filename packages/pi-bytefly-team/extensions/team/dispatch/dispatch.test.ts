/**
 * The locked dispatch pass: one wake per new debt, no wake without a debt, prompt escalation when no
 * session can take it, parked role asks re-filed, and resolution cleaning the person message up.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { readHumanQueue } from "@gavin-hu/pi-bytefly/lib/record/team/human-queue.ts";
import { writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { rosterSession } from "../../../../../test/helpers/fixtures/session-roster.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { buildRound } from "../board/round.ts";
import { buildView } from "../card/view.ts";
import { leadState, type LeadFacts } from "../lead-context.ts";
import {
	dispatchFacts,
	dispatchPathOf,
	readDispatchLedger,
	runDispatch,
	type DispatchInput,
	type DispatchSend,
} from "./dispatch.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 2_000_000;
const ME = { id: "s-me", name: "me" };

function dirOf(): string {
	return temps.track(tempDir("team-dispatch-"));
}

function row(id: string, label: string, overrides: Parameters<typeof rosterSession>[3] = {}) {
	return rosterSession(NOW, id, label, {
		startedAt: 1,
		watching: { armed: true, wake: true },
		...overrides,
	});
}

function readyCard(id: string) {
	const base = boardCard(id, {
		title: `ready ${id}`,
		planPath: "plan.md",
		contract: { goal: "G", acceptance: "A", scopeOut: "S", verify: "bun test" },
	});
	const evidence = promiseEvidence(base);
	return {
		...base,
		contract: {
			...base.contract!,
			approved: { by: "the person", at: NOW - 10, person: true as const, evidence },
		},
	};
}

function reviewCard(id: string) {
	return boardCard(id, {
		title: `review ${id}`,
		lane: "execute",
		owner: { id: "s-holder", label: "holder" },
		contract: {
			goal: "G",
			acceptance: "A",
			scopeOut: "S",
			verify: "bun test",
			request: { id: "s-holder", by: "holder", at: NOW - 5 },
		},
	});
}

function askMessage(id: string, to: string, toLabel: string, overrides: Record<string, unknown> = {}) {
	return {
		id,
		from: "s-asker",
		fromLabel: "asker",
		to,
		toLabel,
		kind: "ask",
		text: "is this free?",
		at: NOW - 1_000,
		...overrides,
	};
}

function senderFixture(): { send: (input: DispatchSend) => Promise<boolean>; sends: DispatchSend[] } {
	const sends: DispatchSend[] = [];
	return {
		sends,
		send: async (input) => {
			sends.push(input);
			return true;
		},
	};
}

function inputOf(
	dir: string,
	cards: readonly Card[],
	rows: ReturnType<typeof row>[],
	send: (input: DispatchSend) => Promise<boolean>,
	overrides: Partial<DispatchInput> = {},
): DispatchInput {
	return {
		store: async () => ({ dir, lockDir: () => join(dir, "presence") }),
		cards: async () => cards,
		roster: async () => rows,
		who: async () => ({ id: ME.id, label: ME.name }),
		now: () => NOW,
		roundOf: (input, now) => {
			const round = buildRound(input, now);
			return { ready: round.ready, unreviewed: round.unreviewed };
		},
		send,
		actingBusy: true,
		...overrides,
	};
}

async function putAsk(dir: string, message: ReturnType<typeof askMessage>): Promise<void> {
	await writeJsonAtomic(busPaths(dir).messageOf(message.to, message.id), message);
}

describe("one locked pass", () => {
	test("does nothing when there is no debt", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const outcome = await runDispatch(inputOf(dir, [], [row("s-one", "one")], send));
		expect(outcome).toEqual({ woken: [], escalated: [], pruned: [], changed: false });
		expect(sends).toEqual([]);
		expect((await readDispatchLedger(dir)).entries).toEqual({});
		expect(existsSync(dispatchPathOf(dir))).toBe(false);
	});

	test("wakes one deterministic idle session per ready card, then never again for the same debt", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const rows = [
			row("s-two", "two", { startedAt: 2 }),
			row("s-one", "one", { startedAt: 1 }),
			row("s-busy", "busy", { startedAt: 0, turnAt: NOW - 1 }),
		];
		const first = await runDispatch(inputOf(dir, [readyCard("12")], rows, send));
		expect(first?.woken).toEqual(["ready:12"]);
		expect(sends).toHaveLength(1);
		expect(sends[0]).toMatchObject({
			to: "s-one",
			key: "dispatch:ready:12",
			about: "#12",
		});
		expect(sends[0]?.text).toContain("card take 12");
		expect((await readDispatchLedger(dir)).entries["ready:12"]).toMatchObject({
			channel: "wake",
			target: "s-one",
		});
		await runDispatch(inputOf(dir, [readyCard("12")], rows, send));
		expect(sends).toHaveLength(1);
	});

	test("escalates to the person queue when no session can take the debt, and keeps one row", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const busy = [row("s-busy", "busy", { turnAt: NOW - 1 })];
		const first = await runDispatch(inputOf(dir, [reviewCard("13")], busy, send));
		expect(first?.escalated).toEqual(["review:13:" + (NOW - 5)]);
		expect(sends).toEqual([]);
		expect(await readHumanQueue(dir)).toHaveLength(1);
		expect((await readHumanQueue(dir))[0]?.message.text).toContain("card sign 13");
		expect((await readDispatchLedger(dir)).entries[`review:13:${NOW - 5}`]).toMatchObject({
			channel: "person",
		});
		await runDispatch(inputOf(dir, [reviewCard("13")], busy, send));
		expect(await readHumanQueue(dir)).toHaveLength(1);
		expect(sends).toEqual([]);
	});

	test("discards its own human message when the debt resolves", async () => {
		const dir = dirOf();
		const { send } = senderFixture();
		await runDispatch(inputOf(dir, [readyCard("12")], [], send));
		expect(await readHumanQueue(dir)).toHaveLength(1);
		const second = await runDispatch(inputOf(dir, [], [], send));
		expect(second?.pruned).toEqual(["ready:12"]);
		expect(await readHumanQueue(dir)).toHaveLength(0);
		expect((await readDispatchLedger(dir)).entries).toEqual({});
	});

	test("records a direct ask's recipient as its inbox path without sending a second notice", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const rows = [row("s-one", "one", { turnAt: NOW - 1 }), row("s-asker", "asker")];
		await putAsk(dir, askMessage("m-direct", "s-one", "one"));
		const first = await runDispatch(inputOf(dir, [], rows, send));
		expect(first?.woken).toEqual(["ask:m-direct"]);
		expect(sends).toEqual([]);
		expect((await readDispatchLedger(dir)).entries["ask:m-direct"]).toMatchObject({
			channel: "inbox",
			target: "s-one",
		});
		await writeJsonAtomic(
			busPaths(dir).messageOf("s-asker", "reply-1"),
			askMessage("reply-1", "s-asker", "asker", { kind: "message", replyTo: "m-direct" }),
		);
		const second = await runDispatch(inputOf(dir, [], rows, send));
		expect(second?.pruned).toEqual(["ask:m-direct"]);
	});

	test("re-files a parked role ask into the chosen idle session inbox under its original identity", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const rows = [row("s-asker", "asker", { startedAt: 0 }), row("s-reviewer", "reviewer", { startedAt: 2 })];
		await putAsk(dir, askMessage("m-role", "role:reviewer", "vacant (Unheld)", { toRole: "reviewer" }));
		const outcome = await runDispatch(inputOf(dir, [], rows, send));
		expect(outcome?.woken).toEqual(["ask:m-role"]);
		expect(sends).toEqual([]);
		expect((await readDispatchLedger(dir)).entries["ask:m-role"]).toMatchObject({
			channel: "ask",
			target: "s-reviewer",
		});
		const paths = busPaths(dir);
		expect(existsSync(paths.messageOf("role:reviewer", "m-role"))).toBe(false);
		expect(existsSync(paths.messageOf("s-reviewer", "m-role"))).toBe(true);
	});

	test("routes a parked lead ask to the live seat, or escalates when the seat is vacant", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const rows = [row("s-seat", "seat")];
		await putAsk(dir, askMessage("m-lead", "role:lead", "vacant (Unheld)", { toRole: "lead" }));
		const vacant = await runDispatch(inputOf(dir, [], rows, send));
		expect(vacant?.escalated).toEqual(["ask:m-lead"]);
		expect(sends).toEqual([]);
		expect(await readHumanQueue(dir)).toHaveLength(1);
	});

	test("state and the board view print the same dispatch entries", async () => {
		const dir = dirOf();
		const { send } = senderFixture();
		await runDispatch(inputOf(dir, [readyCard("12")], [row("s-one", "one")], send));
		const facts = dispatchFacts(Object.values((await readDispatchLedger(dir)).entries), () => "one");
		const state: LeadFacts = {
			authority: "lead",
			standing: { kind: "absent" },
			approve: [],
			review: [],
			land: [],
			untold: [],
			requested: [],
			pool: [],
			ready: [],
			blocked: [],
			mail: 0,
			peers: [],
			gates: { plan: 0, review: 0, land: 0 },
			escalations: [],
			dispatch: facts,
		};
		expect(leadState(state)).toContain("#12 ready \u2192 one");
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: "where",
			repo: "repo",
			root: "/repo",
			dispatch: facts,
		});
		expect(view.dispatch).toEqual(facts);
		expect(view.sig).toContain("|dispatch:ready:12@");
	});

	test("skips a pass when the wiring's gate says this session cannot dispatch", async () => {
		const dir = dirOf();
		const { send, sends } = senderFixture();
		const outcome = await runDispatch(
			inputOf(dir, [readyCard("12")], [row("s-one", "one")], send, {
				enabled: async () => false,
			}),
		);
		expect(outcome).toBeUndefined();
		expect(sends).toEqual([]);
		expect(existsSync(dispatchPathOf(dir))).toBe(false);
	});
});
