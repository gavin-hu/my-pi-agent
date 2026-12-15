import { afterAll, describe, expect, test } from "bun:test";
import { recordEscalation } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { writeHumanMessage } from "@gavin-hu/pi-bytefly/lib/record/team/human-queue.ts";
import { busMessage } from "../../../../../test/helpers/bus.ts";
import { boardHarness, stubDeferred } from "../../../../../test/helpers/board.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { dispatchPathOf } from "../dispatch/dispatch.ts";
import { createSnapshot } from "../snapshot.ts";
import { seatPlaceOf } from "./seat-text.ts";
import { BOARD_CLIENT_JS } from "../view/client.ts";
import { buildView, type ViewHumanDebt } from "./view.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;
const BASE = { cards: [], now: NOW, bytes: 0, where: "~/.pi/agent/team/x", repo: "repo", root: "/repo" };

function human(id: string, at: number, text = "approve #42?", reason?: ViewHumanDebt["reason"]): ViewHumanDebt {
	return {
		id,
		from: "s-tom",
		fromLabel: "tom",
		kind: "ask",
		text,
		at,
		toRole: "person",
		...(reason === undefined ? {} : { reason }),
	};
}

describe("the board's human queue", () => {
	test("carries the queue and moves its signature when a message or its arrival changes", () => {
		const empty = buildView(BASE);
		expect(empty.human).toEqual([]);
		const first = buildView({ ...BASE, human: [human("100-a", 100)] });
		expect(first.human).toEqual([human("100-a", 100)]);
		const differentId = buildView({ ...BASE, human: [human("200-b", 200)] });
		expect(differentId.sig).not.toBe(first.sig);
		const differentArrival = buildView({ ...BASE, human: [human("100-a", 200)] });
		expect(differentArrival.sig).not.toBe(first.sig);
	});

	test("snapshot reads the human queue from the team store and repaints on a new message", async () => {
		const board = boardHarness({ now: NOW, track: temps.track });
		const store = await board.runtime.store(board.cwd);
		const snapshot = createSnapshot({
			readSeat: async (dir) => (await stubDeferred().seatLease.get()).readSeat(dir),
			seatPlaceOf: (read, holder, at) => seatPlaceOf(read, holder, at),
			namedRows: async (rows) => (await stubDeferred().teammate.get()).namedRows(rows),
			store,
			now: () => NOW,
			bus: async () => ({ roster: undefined, waiting: { messages: [], replies: new Set<string>() } }),
			host: async () => undefined,
			planDir: () => board.runtime.planDir(board.cwd),
		});
		const before = await snapshot.view();
		expect(before.human).toEqual([]);

		await writeHumanMessage(store.dir, {
			...busMessage("100-a", "person", 100),
			from: "s-tom",
			fromLabel: "tom",
			toLabel: "human queue",
			toRole: "person",
			kind: "ask",
			text: "approve #42?",
		});
		const one = await snapshot.view();
		expect(one.human).toEqual([human("100-a", one.human[0]?.at ?? 0)]);
		expect(one.human[0]?.toRole).toBe("person");
		expect(one.sig).not.toBe(before.sig);

		await recordEscalation(store.dir, {
			id: "100-a",
			trigger: "ask",
			reason: "judgment",
			why: "approve #42?",
			by: "tom",
			at: 100,
		});
		const withReason = await snapshot.view();
		expect(withReason.human[0]?.reason).toBe("judgment");
		expect(withReason.sig).not.toBe(one.sig);
		expect(buildView({ ...BASE, human: [human("100-a", 100, "approve #42?", "judgment")] }).sig).not.toBe(
			buildView({ ...BASE, human: [human("100-a", 100)] }).sig,
		);

		await writeHumanMessage(store.dir, {
			...busMessage("200-b", "person", 200),
			from: "s-tom",
			fromLabel: "tom",
			toLabel: "human queue",
			toRole: "person",
			kind: "ask",
			text: "approve #43?",
		});
		const two = await snapshot.view();
		expect(two.human.map((entry) => entry.id)).toEqual(["100-a", "200-b"]);
		expect(two.sig).not.toBe(one.sig);
	});

	test("hides a dispatch escalation whose debt left the ledger, and repaints when it is pruned", async () => {
		const board = boardHarness({ now: NOW, track: temps.track });
		const store = await board.runtime.store(board.cwd);
		const snapshot = createSnapshot({
			readSeat: async (dir) => (await stubDeferred().seatLease.get()).readSeat(dir),
			seatPlaceOf: (read, holder, at) => seatPlaceOf(read, holder, at),
			namedRows: async (rows) => (await stubDeferred().teammate.get()).namedRows(rows),
			store,
			now: () => NOW,
			bus: async () => ({ roster: undefined, waiting: { messages: [], replies: new Set<string>() } }),
			host: async () => undefined,
			planDir: () => board.runtime.planDir(board.cwd),
		});
		const add = (id: string, at: number, fields: { text: string; key?: string }) =>
			writeHumanMessage(store.dir, {
				...busMessage(id, "person", at),
				from: "s-tom",
				fromLabel: "tom",
				toLabel: "human queue",
				toRole: "person",
				kind: "event",
				...fields,
			});
		await add("100-manual", 100, { text: "manual person mail" });
		await add("200-active", 200, { text: "active debt", key: "dispatch:ready:12" });
		await add("300-orphan", 300, { text: "orphaned debt", key: "dispatch:ask:m-4" });
		await add("400-by-id", 400, { text: "ledger points at it", key: "dispatch:legacy:4" });
		await writeJsonAtomic(dispatchPathOf(store.dir), {
			v: 1,
			entries: {
				"ready:12": {
					key: "ready:12",
					kind: "ready",
					ref: "#12",
					at: 200,
					channel: "person",
					humanId: "200-active",
				},
				"ask:m-9": {
					key: "ask:m-9",
					kind: "ask",
					ref: "m-9",
					at: 400,
					channel: "person",
					humanId: "400-by-id",
				},
			},
		});
		const withDebts = await snapshot.view();
		expect(withDebts.human.map((entry) => entry.id)).toEqual(["100-manual", "200-active", "400-by-id"]);

		await writeJsonAtomic(dispatchPathOf(store.dir), { v: 1, entries: {} });
		const pruned = await snapshot.view();
		expect(pruned.human.map((entry) => entry.id)).toEqual(["100-manual"]);
		expect(pruned.sig).not.toBe(withDebts.sig);
	});

	test("the client band draws human rows under the reader's caption from any pane", () => {
		expect(BOARD_CLIENT_JS).toContain("var human = view.human || [];");
		expect(BOARD_CLIENT_JS).toContain("function humanRow(mail)");
		expect(BOARD_CLIENT_JS).toContain('head.appendChild(el("span", N.queueRef, "person"));');
		expect(BOARD_CLIENT_JS).toContain("if (mail.reason) labels.appendChild");
		expect(BOARD_CLIENT_JS).toContain("|| human.length > 0");
	});
});
