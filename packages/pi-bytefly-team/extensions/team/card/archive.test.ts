/**
 * A sweep given both a card and a bound is refused before the store is read: the refusal is an
 * error result carrying the state it left, so a caller knows the call did nothing rather than
 * reading it as a successful no-op.
 */

import { describe, expect, test } from "bun:test";
import type { BoardStore } from "./door.ts";
import { archiveCards } from "./archive.ts";

describe("archiveCards", () => {
	test("refuses a sweep that names both a card and a bound, marked isError with its state", async () => {
		const result = await archiveCards(
			{} as BoardStore,
			{ label: "s-1" } as Parameters<typeof archiveCards>[1],
			{ card: "4", olderThan: "30d" },
			0,
		);
		expect((result as { isError?: boolean }).isError).toBe(true);
		expect(result.details.error).toBe("A sweep names one card or a bound, not both.");
		expect(result.details.archive).toEqual({ moved: [], kept: [], held: [], failed: [] });
	});
});
