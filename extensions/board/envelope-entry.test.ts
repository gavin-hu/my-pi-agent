/**
 * The board's narrowing as the branch carries it (#1156).
 *
 * What these cases hold is the reader's two rules: the last valid entry wins, so a `/tree` hop
 * follows the branch it lands on, and nothing in an entry is trusted — a malformed `data`, a
 * `hidden` that is not an array, or a non-string name is skipped rather than read as a set that is
 * narrower than it is. An entry saying `[]` is an answer too: the envelope stood aside, so the next
 * process has nothing to give back.
 */

import { describe, expect, test } from "bun:test";
import { envelopeEntry } from "../../test/helpers/board.ts";
import { ENVELOPE_ENTRY_TYPE, readEnvelope } from "./envelope-entry.ts";

describe("readEnvelope", () => {
	test("reads the names the envelope hid", () => {
		expect(readEnvelope([envelopeEntry(["bash", "write"])])).toEqual({ hidden: ["bash", "write"] });
	});

	test("is nothing on a branch that never narrowed", () => {
		expect(readEnvelope([])).toBeUndefined();
		expect(readEnvelope([{ type: "message", role: "user", content: "hi" }])).toBeUndefined();
	});

	test("the last valid entry wins, so a jump follows the branch it landed on", () => {
		expect(readEnvelope([envelopeEntry(["bash"]), envelopeEntry(["write", "edit"])])).toEqual({
			hidden: ["write", "edit"],
		});
	});

	test("an entry saying nothing was hidden is an answer, not an absence", () => {
		expect(readEnvelope([envelopeEntry(["bash"]), envelopeEntry([])])).toEqual({ hidden: [] });
	});

	test("skips an entry it cannot read rather than reading it as empty", () => {
		const broken = [
			{ type: "custom", customType: ENVELOPE_ENTRY_TYPE },
			{ type: "custom", customType: ENVELOPE_ENTRY_TYPE, data: "bash" },
			{ type: "custom", customType: ENVELOPE_ENTRY_TYPE, data: { hidden: "bash" } },
			{ type: "custom", customType: "board-context", data: { hidden: ["edit"] } },
			{ type: "custom", customType: ENVELOPE_ENTRY_TYPE, data: { hidden: ["read", 4, null] } },
		];
		expect(readEnvelope(broken)).toEqual({ hidden: ["read"] });
	});

	test("reads the last entry even when an earlier one is unreadable", () => {
		const entries = [{ type: "custom", customType: ENVELOPE_ENTRY_TYPE, data: {} }, envelopeEntry(["bash"])];
		expect(readEnvelope(entries)).toEqual({ hidden: ["bash"] });
	});
});
