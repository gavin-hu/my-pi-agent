import { describe, expect, test } from "bun:test";
import { ESCALATION_DIR_NAME, ESCALATION_REASONS, isEscalationMark, isEscalationReason } from "./escalation.ts";
import { isWaiting, normalizeWaiting } from "./lane.ts";

const NOW = 10_000;

describe("the escalation vocabulary", () => {
	test("is the closed four-code list, and nothing else", () => {
		expect(ESCALATION_REASONS).toEqual(["authority", "judgment", "context", "risk"]);
		for (const code of ESCALATION_REASONS) expect(isEscalationReason(code)).toBe(true);
		for (const bad of ["", "judgement", "AUTHORITY", 5, undefined]) expect(isEscalationReason(bad)).toBe(false);
	});

	test("names the ledger directory from the one exported constant", () => {
		expect(ESCALATION_DIR_NAME).toBe("escalations");
	});
});

describe("the escalation mark", () => {
	test("validates an escalation mark on a park", () => {
		expect(isEscalationMark({ trigger: "park", reason: "context" })).toBe(true);
		for (const bad of [undefined, null, {}, { trigger: "ask" }, { trigger: "park", reason: "nope" }]) {
			expect(isEscalationMark(bad)).toBe(false);
		}
		const parsed = normalizeWaiting("later", undefined, "core", false, NOW, undefined, {
			trigger: "decision",
			reason: "authority",
		});
		expect(parsed).toEqual({
			waiting: {
				why: "later",
				by: "core",
				at: NOW,
				escalation: { trigger: "decision", reason: "authority" },
			},
		});
		expect(parsed).toHaveProperty("waiting");
		if ("waiting" in parsed) expect(isWaiting(parsed.waiting)).toBe(true);
		expect(isWaiting({ why: "later", by: "core", at: NOW, escalation: { trigger: "park", reason: "nope" } })).toBe(
			false,
		);
	});
});
