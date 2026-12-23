/**
 * What a claim tells the holder to do next: the planning order with the plan's own approval in it.
 *
 * `plan present` approves the plan and `card present` asks the contract's signature — two doors with
 * one word — so the next-step line names both and keeps them apart.
 */

import { describe, expect, test } from "bun:test";
import { claimNext } from "./row.ts";

describe("claimNext", () => {
	test("names plan write -> plan present -> contract, distinct from card present", () => {
		const next = claimNext({ lane: "plan" });
		expect(next).toContain("`plan` action `write`");
		expect(next).toContain("`plan` action `present`");
		expect(next).toContain("not `card present`");
		expect(next).toContain("`contract` with the path `write` returned");
		const write = next.indexOf("`plan` action `write`");
		const present = next.indexOf("`plan` action `present`");
		const contract = next.indexOf("`contract` with the path");
		expect(write).toBeGreaterThanOrEqual(0);
		expect(present).toBeGreaterThan(write);
		expect(contract).toBeGreaterThan(present);
	});

	test("an execute card keeps the spot-check as the next call", () => {
		const next = claimNext({ lane: "execute" });
		expect(next).toContain("`card present`");
		expect(next).toContain("spot-check");
		expect(next).not.toContain("`plan` action");
	});
});
