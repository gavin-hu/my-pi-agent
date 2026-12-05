/**
 * A changelog only grows: `bun run sync:changelog` adds one bullet per card a release landed and a
 * cut moves lines under a dated heading, so a commit whose `CHANGELOG.md` is shorter than its
 * parent's emptied or truncated the record rather than edited it.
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
import { readFileSync } from "node:fs";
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

/**
 * Everything below the open window: from the first dated heading on.
 *
 * A cut condenses `[Unreleased]` into its dated section, and that window is the one a release may
 * lose lines in; the history under it is what a landing only ever appends to, so the canary
 * compares that half, and the open window's own shape is `test/release.test.ts`'s.
 */
function history(text: string): string {
	const rows = text.split("\n");
	const open = rows.findIndex((line) => /^## \[Unreleased\]\s*$/.test(line));
	if (open === -1) return text;
	const next = rows.findIndex((line, index) => index > open && /^## \[/.test(line));
	return next === -1 ? "" : rows.slice(next).join("\n");
}

/** `CHANGELOG.md` as it stood at `rev`, or `undefined` when git cannot read it. */
function changelogAt(rev: string): string | undefined {
	try {
		return execFileSync("git", ["show", `${rev}:CHANGELOG.md`], { cwd: repo, encoding: "utf-8" });
	} catch {
		return undefined;
	}
}

/**
 * The card ids the `[Unreleased]` window names twice, as `#123 at lines 7 and 9`.
 *
 * A landing writes one line per card, and the line ends with `(#123)`. The id is the identity, so a
 * duplicate is exact rather than a judgement about prose: the mechanism check in `test/release.test.ts`
 * reads eight shared words and one scope, which a retitled re-land does not repeat. A released
 * window is history and is not compared.
 */
function repeatedCardIds(text: string): string[] {
	const lines = text.split("\n");
	const open = lines.findIndex((line) => /^## \[Unreleased\]\s*$/.test(line));
	if (open === -1) return [];
	const next = lines.findIndex((line, index) => index > open && /^## \[/.test(line));
	const close = next === -1 ? lines.length : next;
	const seen = new Map<string, number>();
	const twice: string[] = [];
	for (let index = open + 1; index < close; index += 1) {
		const line = lines[index] ?? "";
		if (!line.startsWith("- ")) continue;
		const id = /\(#(\d+)\)\s*$/.exec(line)?.[1];
		if (id === undefined) continue;
		const first = seen.get(id);
		if (first === undefined) seen.set(id, index + 1);
		else twice.push(`#${id} at lines ${first} and ${index + 1}`);
	}
	return twice;
}

describe("a card named twice", () => {
	test("is two bullets ending in one id, wherever in the open window they sit", () => {
		const text = [
			"# Clog",
			"",
			"## [Unreleased]",
			"",
			"### Added",
			"",
			"- a (#1)",
			"",
			"### Fixed",
			"",
			"- b (#1)",
			"",
		].join("\n");
		expect(repeatedCardIds(text)).toEqual(["#1 at lines 7 and 11"]);
	});

	test("is not two cards, a mid-line mention, or a released window's line", () => {
		const two = ["## [Unreleased]", "", "### Added", "", "- a (#1)", "", "- b (#2)", ""].join("\n");
		expect(repeatedCardIds(two)).toEqual([]);
		const mention = ["## [Unreleased]", "", "### Added", "", "- see (#1) for why", ""].join("\n");
		expect(repeatedCardIds(mention)).toEqual([]);
		const released = ["## [Unreleased]", "", "### Added", "", "- a (#1)", "", "## [0.31.0]", "", "- b (#1)", ""].join(
			"\n",
		);
		expect(repeatedCardIds(released)).toEqual([]);
	});

	test("never names one card twice in this checkout's open window", () => {
		expect(
			repeatedCardIds(readFileSync(join(repo, "CHANGELOG.md"), "utf-8")),
			"one card, one bullet: a landing that runs twice must leave one line, not two",
		).toEqual([]);
	});
});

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

	test("never shortens the history this checkout's changelog holds", () => {
		const tip = changelogAt("HEAD");
		const parent = changelogAt("HEAD^");
		if (tip === undefined || parent === undefined) return;
		expect(
			shrinks(history(parent), history(tip)),
			"a released window shrank: a landing appends a bullet and a cut condenses only the open window, so the history under it never loses a line",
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
