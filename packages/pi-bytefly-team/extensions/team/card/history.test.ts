/**
 * A label no record answers: the one question both surfaces ask before they draw an owner.
 *
 * Split out of `round-text.test.ts`, which sits near the suite bar, when the rule grew the id beside
 * the label (#925). The page no longer holds a copy of it: the snapshot marks the group `absent` and
 * the fragment reads the flag, so what is proved here is the server's answer and the rollup's skip.
 */

import { describe, expect, test } from "bun:test";
import { noRecordOf } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";

describe("an owner no record answers", () => {
	test("is absent, and a word decides when neither side carries an id", () => {
		expect(noRecordOf({ label: "billing-old" }, [])).toBe(true);
		expect(noRecordOf({ label: "Billing-Old" }, [{ label: "billing-old" }])).toBe(false);
		// No roster is "no bus here", not "no record": a machine that has recorded nobody cannot call
		// an owner absent, which is the difference a ledger keeps for the same reason.
		expect(noRecordOf({ label: "billing-old" }, undefined)).toBe(false);
	});

	test("pairs by the id when both sides carry one, because a name may repeat", () => {
		// An owner whose id the bus still holds is somebody, whatever word the row draws; and an owner
		// whose id it dropped is nobody's, even when a stranger's row holds the same name.
		expect(noRecordOf({ id: "s-core", label: "billing-old" }, [{ id: "s-core", label: "renamed" }])).toBe(false);
		expect(noRecordOf({ id: "s-gone", label: "billing-core" }, [{ id: "s-core", label: "billing-core" }])).toBe(true);
	});
});
