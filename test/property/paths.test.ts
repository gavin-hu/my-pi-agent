/**
 * The path invariants `lib/base/path.ts` promises, over generated inputs.
 *
 * Two functions, two questions a caller actually asks. `posixPath` is what every comparison and
 * every encoded key in this package goes through, so "idempotent" and "no separator survives that is
 * not `/`" are the properties a Windows spelling breaks first. `isInside` is asserted against `join`
 * rather than against `relative`, because `relative` is how it is implemented: building the child with
 * the platform's own joiner asks the question a caller asks, and it reads win32 semantics on a win32
 * runner instead of hardcoding the posix answer.
 *
 * Every case walks `SEEDS` and names the seed in its message, so a red is one line from a re-run.
 */

import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { isInside, posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { rng, SEEDS, text } from "./generators.ts";

/** What a POSIX or Windows caller can put in a path, both separators and the awkward pieces. */
const PIECES = ["a", "b", "c", ".", "..", "dir name", ".hidden", "é", "/", "\\"];

describe("path invariants", () => {
	test("posixPath is idempotent and leaves no separator that is not /", () => {
		for (const seed of SEEDS) {
			const raw = text(rng(seed), PIECES, 6);
			const once = posixPath(raw);
			const where = `seed ${seed}: ${JSON.stringify(raw)}`;

			expect(posixPath(once), where).toBe(once);
			expect(once.includes("\\"), where).toBe(false);
		}
	});

	test("a child joined under a root is inside it, and a parent step is not", () => {
		for (const seed of SEEDS) {
			const next = rng(seed);
			const root = resolve("/tmp", text(next, ["a", "b", "c"], 3));
			const child = join(root, text(next, ["x", "y", "z"], 3));
			const where = `seed ${seed}: ${root} / ${child}`;

			// `join` is the platform's own, so this holds wherever the suite runs: the child cannot
			// leave the root without a `..`, and one that takes that step must not read as inside.
			expect(isInside(root, child), where).toBe(true);
			expect(isInside(root, join(root, "..", "outside")), where).toBe(false);
		}
	});
});
