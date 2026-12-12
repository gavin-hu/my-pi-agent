/**
 * The text invariants `lib/base/text.ts` promises, over generated inputs.
 *
 * `sanitizeLine` is the boundary every surface sanitizes at, and it is defined as
 * `sanitize(stripControlChars(text))` — which is why its two properties are provable rather than
 * incidental: applying it twice changes nothing, and what comes out carries no character a terminal
 * would act on. `stripControlChars` is asserted on its own because it is the layer that owns half of
 * that class, and `clipText` because a clip that can return more than its limit is not a clip.
 *
 * Every case walks `SEEDS` and names the seed in its message, so a red is one line from a re-run.
 */

import { describe, expect, test } from "bun:test";
import { clipText, sanitizeLine, stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { rng, SEEDS, text } from "./generators.ts";

/** Printable text beside everything a model, a page title or a log line can carry that no surface may draw. */
const PIECES = ["a", "b", " ", "\n", "\t", "\u0007", "\u001b[31m", "\u001b]8;;x\u0007", "\u009c", "é"];

/** The class `sanitizeLine` promises to remove: every C0 (bar none), DEL, and the C1 block. */
const ANY_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

describe("text invariants", () => {
	test("sanitizeLine is idempotent and leaves nothing a terminal would act on", () => {
		for (const seed of SEEDS) {
			const raw = text(rng(seed), PIECES, 8);
			const once = sanitizeLine(raw);
			const where = `seed ${seed}: ${JSON.stringify(raw)}`;

			expect(sanitizeLine(once), where).toBe(once);
			expect(ANY_CONTROL.test(once), where).toBe(false);
		}
	});

	test("stripControlChars is idempotent", () => {
		for (const seed of SEEDS) {
			const raw = text(rng(seed), PIECES, 8);
			const once = stripControlChars(raw);
			const where = `seed ${seed}: ${JSON.stringify(raw)}`;

			expect(stripControlChars(once), where).toBe(once);
		}
	});

	test("clipText never exceeds its limit, and leaves a short input alone", () => {
		for (const seed of SEEDS) {
			const next = rng(seed);
			const raw = text(next, PIECES, 8);
			// The domain starts at 1 because that is the domain: every caller passes a positive constant
			// and the helper does not guard 0 (`slice(0, -1)…` returns the input minus its last character).
			// A property that walked 0 would be reporting an unstated precondition, not a broken promise.
			const limit = 1 + Math.floor(next() * 6);
			const where = `seed ${seed}: ${JSON.stringify(raw)} at ${limit}`;

			expect(clipText(raw, limit).length, where).toBeLessThanOrEqual(limit);
			if (raw.length <= limit) expect(clipText(raw, limit), where).toBe(raw);
		}
	});
});
