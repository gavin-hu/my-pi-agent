/**
 * The Unheld section's order: the mail no record holds, oldest arrival first, with the id breaking
 * a tie so a live re-sort cannot swap rows between frames.
 */

import { describe, expect, test } from "bun:test";
import type { BusMessage } from "../../session/mail.ts";
import type { SessionStatus, UnaccountedMessage } from "../types.ts";
import { unheldMessages } from "./store.ts";

function message(id: string, at: number): BusMessage {
	return {
		id,
		from: "peer",
		fromLabel: "sam",
		to: "me",
		toLabel: "me",
		kind: "message",
		text: id,
		at,
	};
}

function unaccounted(entries: UnaccountedMessage[]): SessionStatus {
	return {
		me: { id: "me", label: "me" },
		onBus: true,
		sessions: [],
		claims: [],
		unaccounted: { messages: entries, count: entries.length },
	};
}

describe("unheldMessages", () => {
	test("answers nothing for a status with no unaccounted mail", () => {
		expect(unheldMessages(undefined)).toEqual([]);
		expect(unheldMessages(unaccounted([]))).toEqual([]);
	});

	test("sorts by arrival (the file's own stamp), not the sender's clock, and breaks a tie by id", () => {
		const entries: UnaccountedMessage[] = [
			{ message: message("m-c", 100), at: 30 },
			{ message: message("m-b", 500), at: 10 },
			{ message: message("m-a", 1), at: 10 },
		];
		const original = entries.map((entry) => entry.message.id);
		expect(unheldMessages(unaccounted(entries)).map((entry) => entry.id)).toEqual(["m-a", "m-b", "m-c"]);
		expect(entries.map((entry) => entry.message.id)).toEqual(original);
	});
});
