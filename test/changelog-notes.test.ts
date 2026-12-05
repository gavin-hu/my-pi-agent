/**
 * The release's changelog, as a contract: what a landing means, what a window keeps, and what the
 * file may never carry.
 *
 * The landing writes no bullet, so the release derives one per card the range landed — and the two
 * facts it derives them from are the board's own: `card.landing.sha` is the merge's second parent
 * (the landing merges exactly the commit the spot-check signed), and a subject's trailing `(#<id>)`
 * is the declaration grammar `landing.ts` reads for a landing no merge carries.
 *
 * The file half is asserted on this checkout's own `CHANGELOG.md`: a public list that named a card
 * would render a link to a record nobody outside this machine can open.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	addLandings,
	bulletFor,
	firstParentCommits,
	headingFor,
	joinLandings,
	type MergedCommit,
	type NotesCard,
	windowBullets,
} from "../scripts/changelog.ts";

const repo = join(import.meta.dir, "..");

/** A landed card: the words a bullet is made of, and the sha its landing stored. */
function card(id: string, title: string, sha: string, type?: NotesCard["type"]): NotesCard {
	return { id, title, paths: ["extensions/board/land.ts"], landing: { sha }, ...(type === undefined ? {} : { type }) };
}

/** A merge that carried `second` on its right-hand side. */
function merge(sha: string, second: string, subject = "merge(board): something (#1)"): MergedCommit {
	return { sha, parents: ["parent-one", second], subject };
}

/** A file with one `[Unreleased]` window and one released window beneath it. */
const FILE = [
	"# Changelog",
	"",
	"## [Unreleased]",
	"",
	"### Added",
	"",
	"- an older line",
	"",
	"## [1.0.0] - 2026-01-01",
	"",
	"### Added",
	"",
	"- shipped",
	"",
].join("\n");

describe("bulletFor", () => {
	test("is the card's scope and title, opening lowercase, and names no card", () => {
		expect(bulletFor({ title: "board: The landing names no card", paths: ["extensions/board/x.ts"] })).toBe(
			"- `board`: the landing names no card",
		);
		// A title's own `scope:` prefix is dropped, so the line states the surface once.
		expect(bulletFor({ title: "docs(board): the page's rule", paths: ["extensions/board/x.ts"] })).toBe(
			"- `board`: the page's rule",
		);
		expect(bulletFor({ title: "A card names no surface", paths: ["README.md"] })).toBe(
			"- `docs`: a card names no surface",
		);
	});
});

describe("headingFor", () => {
	test("files a feature under Added, a bug under Fixed, and everything else under Changed", () => {
		expect(headingFor("feature")).toBe("Added");
		expect(headingFor("bug")).toBe("Fixed");
		expect(headingFor("refactor")).toBe("Changed");
		expect(headingFor("docs")).toBe("Changed");
		expect(headingFor("test")).toBe("Changed");
		expect(headingFor("chore")).toBe("Changed");
		// An authoring gap, not a landing one: the heading that promises nothing false.
		expect(headingFor(undefined)).toBe("Changed");
	});
});

describe("joinLandings", () => {
	test("names a card by the second parent the landing merged", () => {
		const joined = joinLandings([merge("m1", "s1")], [card("8", "board: one", "s1")]);
		expect(joined.notes.map((note) => note.id)).toEqual(["8"]);
		expect(joined.gaps).toEqual([]);
	});

	test("falls back to the subject's declared id, which is how a squash landing is named", () => {
		const squash: MergedCommit = { sha: "m1", parents: ["p1"], subject: "board: one (#8)" };
		expect(joinLandings([squash], [card("8", "board: one", "elsewhere")]).notes.map((note) => note.id)).toEqual(["8"]);
	});

	test("reports a commit that names no card, and skips a release's own commit", () => {
		const release: MergedCommit = {
			sha: "m2",
			parents: ["p2"],
			subject: "chore(release): land #1, and fold a bullet",
		};
		const stranger: MergedCommit = { sha: "m3", parents: ["p3"], subject: "a hand commit" };
		const joined = joinLandings([release, stranger], []);
		expect(joined.notes).toEqual([]);
		expect(joined.gaps.map((commit) => commit.sha)).toEqual(["m3"]);
	});

	test("states one card once, keeping the newer landing", () => {
		const joined = joinLandings([merge("m1", "s1"), merge("m2", "s2")], [card("8", "board: one", "s1")]);
		expect(joined.notes).toHaveLength(1);
	});
});

describe("addLandings", () => {
	test("puts a new bullet at the head of its section and keeps the file's own lines", () => {
		const written = addLandings(FILE, [card("8", "board: a new line", "s1", "feature")]);
		expect(written).toBeDefined();
		if (written === undefined) return;
		expect(written.added).toBe(1);
		expect(written.text).toContain("### Added\n\n- `board`: a new line\n\n- an older line");
		expect(written.text).toContain("- shipped");
	});

	test("is a no-op the second time, because the window already carries the line", () => {
		const once = addLandings(FILE, [card("8", "board: a new line", "s1")]);
		if (once === undefined) throw new Error("the fixture has a window");
		const twice = addLandings(once.text, [card("8", "board: a new line", "s1")]);
		if (twice === undefined) throw new Error("the fixture has a window");
		expect(twice.added).toBe(0);
		expect(twice.text).toBe(once.text);
	});

	test("opens a section the window does not carry yet, in Keep a Changelog's order", () => {
		const written = addLandings(FILE, [card("9", "board: a fix", "s1", "bug")]);
		expect(written?.text).toContain("### Added\n\n- an older line\n\n### Fixed\n\n- `board`: a fix");
	});

	test("refuses a file with no [Unreleased] window", () => {
		expect(addLandings("# Changelog\n\n## [1.0.0] - 2026-01-01\n", [])).toBeUndefined();
	});
});

describe("windowBullets", () => {
	test("reads the window's own bullets by section, and nothing under a released heading", () => {
		const sections = windowBullets(FILE);
		expect([...(sections?.get("Added") ?? [])]).toEqual(["an older line"]);
	});
});

describe("firstParentCommits", () => {
	test("reads a commit's parents from one line, and an empty range as no commits", () => {
		const read = (): string => "abc def ghi\tmerge(board): one (#8)";
		expect(firstParentCommits("tag", read)).toEqual([
			{ sha: "abc", parents: ["def", "ghi"], subject: "merge(board): one (#8)" },
		]);
		expect(firstParentCommits("tag", () => "")).toEqual([]);
		expect(firstParentCommits("tag", () => undefined)).toBeUndefined();
	});
});

describe("this repository's changelog", () => {
	const text = readFileSync(join(repo, "CHANGELOG.md"), "utf-8");

	test("names no card anywhere, so no renderer invents a link to a local record", () => {
		expect(text.match(/\(#\d+\)/g) ?? []).toEqual([]);
	});

	test("still reads as release windows, each with at least one bullet", () => {
		const windows = text.split(/^## \[/m).slice(1);
		expect(windows.length).toBeGreaterThan(1);
		for (const window of windows) {
			// A release commit moves every bullet under its dated heading and leaves
			// `[Unreleased]` in place and empty — that is the tree a publish checks out,
			// so the window a cut empties is the one window allowed to hold nothing.
			if (window.startsWith("Unreleased]")) continue;
			expect(window.split("\n").some((line) => line.startsWith("- "))).toBe(true);
		}
	});
});
