/**
 * The bus handshake's failure edges: a synchronous payload or emit throw settles once and cancels
 * the answer-bound timer instead of leaving it armed for another turn.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { requestOverBus } from "./bus-request.ts";
import type { ArmTimer } from "./timer.ts";

function countingTimer(): { timer: ArmTimer; cleared: () => number } {
	let cleared = 0;
	const timer: ArmTimer = () => () => {
		cleared += 1;
	};
	return { timer, cleared: () => cleared };
}

describe("requestOverBus", () => {
	test("cancels the bound timer when emit throws synchronously", async () => {
		const { timer, cleared } = countingTimer();
		const pi = {
			events: {
				emit: () => {
					throw new Error("bus down");
				},
			},
		} as unknown as Pick<ExtensionAPI, "events">;
		const answer = await requestOverBus<string, Record<string, never>>(
			pi,
			{
				channel: "test/emit-throw",
				payload: () => ({}),
				unclaimed: () => "unclaimed",
				failed: (error) => `failed: ${error instanceof Error ? error.message : String(error)}`,
			},
			{ timer },
		);
		expect(answer).toBe("failed: bus down");
		expect(cleared()).toBe(1);
	});

	test("cancels the bound timer when building the payload throws", async () => {
		const { timer, cleared } = countingTimer();
		const pi = { events: { emit: () => undefined } } as unknown as Pick<ExtensionAPI, "events">;
		const answer = await requestOverBus<string, Record<string, never>>(
			pi,
			{
				channel: "test/payload-throw",
				payload: () => {
					throw new Error("bad request");
				},
				unclaimed: () => "unclaimed",
			},
			{ timer },
		);
		expect(answer).toBe("unclaimed");
		expect(cleared()).toBe(1);
	});
});
