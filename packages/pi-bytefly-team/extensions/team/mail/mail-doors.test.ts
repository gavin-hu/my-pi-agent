import { describe, expect, test } from "bun:test";
import { createMailDoors, type MailDoorSeams } from "./mail-doors.ts";
import type { InboxPeek } from "./types.ts";
import type { BusStore } from "./store/bus.ts";

const PAGE: InboxPeek = {
	mail: [
		{
			id: "900-msg",
			from: "s-other",
			fromLabel: "api-other",
			to: "s-1",
			toLabel: "api-core",
			kind: "message",
			text: "hello",
			at: 10,
		},
	],
	unread: new Set(["900-msg"]),
	unreadable: [],
	remaining: 0,
	direction: "newer",
	cursor: "newest",
};

function harness() {
	const seen = { marked: [] as string[], cleared: [] as string[], refreshed: 0, rememberAsks: 0, askBatches: 0 };
	const store = {
		peek: async () => PAGE,
		clearTold: async ({ ids }: { ids: readonly string[] }) => {
			seen.cleared.push(...ids);
			return [...ids];
		},
	} as unknown as BusStore;
	const seams = {
		store: () => store,
		record: () => ({ id: "s-1", label: "api-core" }),
		self: () => undefined,
		member: async () => ({ id: "s-1", label: "api-core" }),
		stateOf: () => "live",
		shownFor: () => [],
		rememberAsks: () => {
			seen.rememberAsks += 1;
		},
		refresh: async () => {
			seen.refreshed += 1;
		},
		markReported: (ids: readonly string[]) => {
			seen.marked.push(...ids);
		},
		remove: async () => {
			throw new Error("not used");
		},
	} as unknown as MailDoorSeams;
	return { doors: createMailDoors(seams), seen };
}

describe("the mail doors' pure read and explicit ack", () => {
	test("read returns a page without marking told or clearing files", async () => {
		const { doors, seen } = harness();
		const page = await doors.read(20, undefined, undefined);
		expect(page.mail.map((message) => message.id)).toEqual(["900-msg"]);
		expect(seen.marked).toEqual([]);
		expect(seen.cleared).toEqual([]);
		expect(seen.refreshed).toBe(0);
		expect(seen.rememberAsks).toBe(1);
	});

	test("read refuses a malformed cursor instead of falling back", async () => {
		const { doors } = harness();
		await expect(doors.read(20, "not a message id", undefined)).rejects.toThrow("must be a message id");
		await expect(doors.read(20, "900-msg", "900-other")).rejects.toThrow("name `after` or `before`, not both");
	});

	test("ack marks told and clears only the ids accepted", async () => {
		const { doors, seen } = harness();
		const cleared = await doors.ack(["900-msg"]);
		expect(cleared).toEqual(["900-msg"]);
		expect(seen.marked).toEqual(["900-msg"]);
		expect(seen.cleared).toEqual(["900-msg"]);
		expect(seen.refreshed).toBe(1);
	});
});
