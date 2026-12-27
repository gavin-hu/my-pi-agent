/**
 * The gate dialog's choices: every label maps to one outcome, a dismissal cancels, and the default
 * is the tool-first refusal.
 */

import { describe, expect, test } from "bun:test";
import { GATE_CHOICES, gateChoice } from "./dialog.ts";

describe("gateChoice", () => {
	test("maps each label and a dismissal to its outcome", () => {
		expect(gateChoice(GATE_CHOICES[0])).toBe("use-tool");
		expect(gateChoice(GATE_CHOICES[1])).toBe("allow-once");
		expect(gateChoice(GATE_CHOICES[2])).toBe("allow-session");
		expect(gateChoice(GATE_CHOICES[3])).toBe("gate-off");
		expect(gateChoice(GATE_CHOICES[4])).toBe("cancel");
		expect(gateChoice(undefined)).toBe("cancel");
	});
});
