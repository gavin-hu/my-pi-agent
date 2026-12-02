/**
 * The `[Unreleased]` list: which heading a card earns, how a title opens, and where its bullet goes.
 *
 * Every case here is a shape the real file holds: a section with entries, a section that is only a
 * heading, a window with no sections yet, and a window that is not `[Unreleased]`. The insertion is
 * text-to-text, so the strongest assertion — the whole file, before and after — is also the cheapest.
 */

import { describe, expect, test } from "bun:test";
import { CHANGELOG_SECTIONS, headingFor, insertBullet, lowerFirst } from "./changelog.ts";

/** A miniature changelog: `[Unreleased]` over the sections given, then a released window beneath it. */
function changelog(...sections: string[]): string {
	return [
		"# Clog",
		"",
		"## [Unreleased]",
		"",
		...sections,
		"",
		"## [0.31.0] - 2026-01-01",
		"",
		"### Added",
		"",
		"- shipped",
		"",
	].join("\n");
}

describe("the heading a card earns", () => {
	test("a feature is Added and a bug is Fixed", () => {
		expect(headingFor("feature")).toBe("Added");
		expect(headingFor("bug")).toBe("Fixed");
	});

	test("the four types that add no surface land under Changed", () => {
		for (const type of ["refactor", "docs", "test", "chore"] as const) expect(headingFor(type)).toBe("Changed");
	});

	test("a card with no type lands under Changed rather than being guessed at", () => {
		// The absence is an authoring gap: `board add` takes a `type`, so a bug filed here is a card
		// written without one. Nothing reads a title for a type, because a guess would be unchecked.
		expect(headingFor(undefined)).toBe("Changed");
	});

	test("every answer is a section the file knows", () => {
		expect(CHANGELOG_SECTIONS).toContain(headingFor("chore"));
		expect(CHANGELOG_SECTIONS).toContain(headingFor(undefined));
	});
});

describe("the first word of a bullet", () => {
	test("a plain word loses its capital, because every bullet beside it opens lowercase", () => {
		expect(lowerFirst("The landing writes the bullet")).toBe("the landing writes the bullet");
	});

	test("an article loses its capital, because neither `A` nor `An` is ever a name", () => {
		// The opener a word-length rule gets wrong: one and two letters, and a card title this board
		// really holds — "A card's `paths` are claims". A bullet is permanent once it lands.
		expect(lowerFirst("A card's paths are claims")).toBe("a card's paths are claims");
		expect(lowerFirst("An extension factory only registers")).toBe("an extension factory only registers");
	});

	test("a two-letter name keeps it, which is what protects `Pi`", () => {
		expect(lowerFirst("Pi loads each extension once")).toBe("Pi loads each extension once");
		// The residual, pinned so the header's claim stays the code's: a two-letter word that is not an
		// article is left alone, and so is the three-letter name the header names.
		expect(lowerFirst("In a landing the order is the promise")).toBe("In a landing the order is the promise");
		expect(lowerFirst("Bun installs once per worktree")).toBe("bun installs once per worktree");
	});

	test("an acronym keeps it, and so does a code span that opens the title", () => {
		expect(lowerFirst("JSON is parsed once")).toBe("JSON is parsed once");
		expect(lowerFirst("`board` is the tool")).toBe("`board` is the tool");
	});

	test("prose already in lowercase is handed back unchanged", () => {
		expect(lowerFirst("a round read puts the ids above the board")).toBe("a round read puts the ids above the board");
	});
});

describe("one bullet at the head of its list", () => {
	test("the entry goes above the one already there, and nothing else moves", () => {
		const before = changelog("### Added", "", "- older");
		expect(insertBullet(before, "Added", "- newer")).toBe(changelog("### Added", "", "- newer", "", "- older"));
	});

	test("a wrapped bullet keeps its own second line", () => {
		// The file wraps its prose on a two-space indent, and `test/release.test.ts` reads that line as
		// the bullet above it. An insertion that landed between the two would rewrite a neighbour.
		const before = changelog("### Added", "", "- older", "  and its second line");
		const after = insertBullet(before, "Added", "- newer");
		expect(after).toBe(changelog("### Added", "", "- newer", "", "- older", "  and its second line"));
	});

	test("a section that is only a heading is given its first entry under it", () => {
		const before = changelog("### Added");
		expect(insertBullet(before, "Added", "- first")).toBe(changelog("### Added", "", "- first"));
	});

	test("a section the window lacks is created where Keep a Changelog orders it", () => {
		const before = changelog("### Added", "", "- a", "", "### Removed", "", "- gone");
		expect(insertBullet(before, "Deprecated", "- old")).toBe(
			changelog("### Added", "", "- a", "", "### Deprecated", "", "- old", "", "### Removed", "", "- gone"),
		);
	});

	test("a section that belongs last becomes the window's last, keeping the gap before the next window", () => {
		const before = changelog("### Added", "", "- a");
		expect(insertBullet(before, "Fixed", "- crash")).toBe(
			changelog("### Added", "", "- a", "", "### Fixed", "", "- crash"),
		);
	});

	test("a window with no sections yet is given the one the card earns", () => {
		const before = ["# Clog", "", "## [Unreleased]", "", "## [0.31.0] - 2026-01-01", ""].join("\n");
		expect(insertBullet(before, "Added", "- first")).toBe(
			["# Clog", "", "## [Unreleased]", "", "### Added", "", "- first", "", "## [0.31.0] - 2026-01-01", ""].join("\n"),
		);
	});

	test("a file with no Unreleased window refuses rather than writing into a release", () => {
		// A released window is frozen history; a bullet written there would rewrite a version's record.
		expect(insertBullet("# Clog\n\n## [0.31.0] - 2026-01-01\n", "Added", "- late")).toBeUndefined();
	});
});

describe("one card, one line", () => {
	test("a section that already names the card is left alone, whatever the prose says", () => {
		// The re-land this card is for: the title may have moved since the first landing, and the id is
		// what says both lines are one card.
		const before = changelog("### Fixed", "", "- older (#7)");
		expect(insertBullet(before, "Fixed", "- newer (#7)")).toBe(before);
	});

	test("another card's line does not stop this one", () => {
		const before = changelog("### Fixed", "", "- older (#8)");
		expect(insertBullet(before, "Fixed", "- newer (#7)")).toBe(
			changelog("### Fixed", "", "- newer (#7)", "", "- older (#8)"),
		);
	});

	test("a mention of the id mid-sentence is not the suffix the landing writes", () => {
		const before = changelog("### Fixed", "", "- see (#7) for why");
		expect(insertBullet(before, "Fixed", "- newer (#7)")).toBe(
			changelog("### Fixed", "", "- newer (#7)", "", "- see (#7) for why"),
		);
	});

	test("a line without an id is compared whole", () => {
		const before = changelog("### Added", "", "- older");
		expect(insertBullet(before, "Added", "- older")).toBe(before);
		expect(insertBullet(before, "Added", "- older still")).toBe(
			changelog("### Added", "", "- older still", "", "- older"),
		);
	});

	test("a card stated under another section is left alone, and no empty section is made", () => {
		// A retyped card is still one card: searching only the target section would add a second line.
		const before = changelog("### Changed", "", "- a change (#7)");
		expect(insertBullet(before, "Fixed", "- a bug (#7)")).toBe(before);
		expect(before).not.toContain("### Fixed");
	});

	test("a released window's line is not the one a new landing is checked against", () => {
		const before = [
			"# Clog",
			"",
			"## [Unreleased]",
			"",
			"### Added",
			"",
			"- open",
			"",
			"## [0.31.0] - 2026-01-01",
			"",
			"### Fixed",
			"",
			"- shipped (#7)",
			"",
		].join("\n");
		// The released line is history; the same card landing again is a new line in the open window.
		expect(insertBullet(before, "Fixed", "- newer (#7)")).toBe(
			[
				"# Clog",
				"",
				"## [Unreleased]",
				"",
				"### Added",
				"",
				"- open",
				"",
				"### Fixed",
				"",
				"- newer (#7)",
				"",
				"## [0.31.0] - 2026-01-01",
				"",
				"### Fixed",
				"",
				"- shipped (#7)",
				"",
			].join("\n"),
		);
	});

	test("inserting the same line twice changes nothing the second time", () => {
		const before = changelog("### Added", "", "- older");
		const once = insertBullet(before, "Added", "- newer (#7)");
		if (once === undefined) throw new Error("expected a window");
		expect(insertBullet(once, "Added", "- newer (#7)")).toBe(once);
	});

	test("a wrapped second line under the bullet does not hide its card", () => {
		const before = changelog("### Fixed", "", "- older (#7)", "  and its second line");
		expect(insertBullet(before, "Fixed", "- newer (#7)")).toBe(before);
	});
});
