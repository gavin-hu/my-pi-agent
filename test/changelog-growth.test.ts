/**
 * A changelog only grows: the landing appends one bullet, and a release cut moves lines under a dated
 * heading, so a commit whose `CHANGELOG.md` is shorter than its parent's emptied or truncated the
 * record rather than edited it.
 *
 * `a33bbd6b` is the instance (#1084): a hand-written bullet was staged while the edit that wrote it
 * was still truncating, so the commit recorded 9,653 deletions and the working tree got the file back
 * afterwards. A person found it by reading the commit. This contract is the red suite that should have
 * found it first.
 *
 * Two halves. `shrinks` is a predicate over line counts, proved with fixtures, because no case can
 * fabricate history; then one assertion applies it to this checkout's tip and its first parent and
 * skips when git cannot answer — no repository, or a shallow clone — the way `test/release.test.ts`
 * skips a version check when `git tag` fails.
 */

import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");

/** Lines in `text`, with the trailing newline ending the last line rather than opening another. */
function lines(text: string): number {
	const body = text.endsWith("\n") ? text.slice(0, -1) : text;
	return body === "" ? 0 : body.split("\n").length;
}

/** `current` holds fewer lines than `previous`: content went missing, which this file never loses. */
function shrinks(previous: string, current: string): boolean {
	return lines(current) < lines(previous);
}

/** `CHANGELOG.md` as it stood at `rev`, or `undefined` when git cannot read it. */
function changelogAt(rev: string): string | undefined {
	try {
		return execFileSync("git", ["show", `${rev}:CHANGELOG.md`], { cwd: repo, encoding: "utf-8" });
	} catch {
		return undefined;
	}
}

describe("a shrinking changelog", () => {
	test("is what an emptied file is, however the emptiness is spelled", () => {
		expect(shrinks("# Clog\n\n- one\n", "")).toBe(true);
		expect(shrinks("# Clog\n\n- one\n", "\n")).toBe(true);
	});

	test("is a lost line, not a lost byte", () => {
		expect(shrinks("# Clog\n\n- one\n- two\n", "# Clog\n\n- one\n")).toBe(true);
		// Rewriting a line in place is not a shrink: the bullet lands by adding, the release cut moves
		// existing lines under a heading, and neither takes one away.
		expect(shrinks("# Clog\n\n- one\n", "# Changelog\n\n- un\n")).toBe(false);
	});

	test("leaves a file that grew, or that did not move at all, alone", () => {
		expect(shrinks("# Clog\n", "# Clog\n\n- one\n")).toBe(false);
		expect(shrinks("", "")).toBe(false);
		expect(shrinks("# Clog\n", "# Clog\n")).toBe(false);
	});

	test("counts an empty file as zero lines rather than one", () => {
		// The counting is what the whole canary rests on: `"".split("\n")` is one empty line, which
		// would make every file read as a growth and the assertion below prove nothing.
		expect(shrinks("\n", "")).toBe(false);
		expect(shrinks("", "# Clog\n")).toBe(false);
	});

	test("never shortens this checkout's changelog against its first parent", () => {
		const tip = changelogAt("HEAD");
		const parent = changelogAt("HEAD^");
		if (tip === undefined || parent === undefined) return;
		expect(
			shrinks(parent, tip),
			"CHANGELOG.md is shorter than in the commit before it: a landing appends a bullet and a cut moves lines, so a commit that loses lines emptied or truncated the record",
		).toBe(false);
	});

	test("names the commit that emptied it, so the guard is proved against the instance", () => {
		// #1084's own commit, and the one before it: the assertion above passes on a tree that is whole,
		// so without this case nothing here would show that the predicate bites. Both reads skip in a
		// shallow clone, like the tip assertion.
		const emptied = changelogAt("a33bbd6b");
		const before = changelogAt("a33bbd6b^");
		if (emptied === undefined || before === undefined) return;
		expect(lines(emptied)).toBe(0);
		expect(shrinks(before, emptied)).toBe(true);
	});
});
