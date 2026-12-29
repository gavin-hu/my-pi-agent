import { describe, expect, test } from "bun:test";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { accepted, type Channel, decodeVoid, defineChannel, isRecord, refused } from "./channel.ts";

function host() {
	return { events: createEventBus() };
}

describe("defineChannel", () => {
	test("delivers a valid payload and drops one the decoder refuses", () => {
		const seen: number[] = [];
		const channel: Channel<{ value: number }> = defineChannel<{ value: number }>("test/value", (data) => {
			if (!isRecord(data) || typeof data.value !== "number") return refused();
			return accepted({ value: data.value });
		});
		const target = host();
		channel.on(target, (payload) => seen.push(payload.value));
		channel.emit(target, { value: 4 });
		target.events.emit("test/value", { value: "wrong" });
		channel.emit(target, { value: 7 });
		expect(seen).toEqual([4, 7]);
	});

	test("accepts a void signal and tolerates a host without an event bus", () => {
		let signals = 0;
		const channel = defineChannel<void>("test/signal", decodeVoid);
		const target = host();
		channel.on(target, () => {
			signals += 1;
		});
		channel.emit(target, undefined);
		channel.emit(target, undefined);
		expect(signals).toBe(2);

		const offline = {};
		channel.emit(offline, undefined);
		const unsubscribe = channel.on(offline, () => undefined);
		expect(typeof unsubscribe).toBe("function");
		unsubscribe();
	});
});
