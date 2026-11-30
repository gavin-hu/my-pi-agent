/**
 * The shared label rules: the cap, the one-line flattening, and the address a session is
 * reached by.
 *
 * These live in `lib/` because the board records a label on a card and
 * `session-bus` addresses one, so the two must agree character for character — a card that
 * names `billing core` while the bus answers to `billing-core` cannot be assigned.
 */

import { describe, expect, test } from "bun:test";
import {
	agentLabel,
	defaultLabel,
	isTeammate,
	LABEL_KEY_JS,
	labelKey,
	MAX_LABEL,
	MAX_TEAMMATES,
	normalizeLabel,
	normalizeTeammates,
	sameLabel,
	SAME_LABEL_JS,
	sameOwner,
	SAME_OWNER_JS,
	shortId,
	TEAM_AGENT_PREFIX,
} from "./session-address.ts";

describe("normalizeLabel", () => {
	test("collapses whitespace and trims", () => {
		expect(normalizeLabel("  billing   core \n", "fallback")).toBe("billing core");
	});

	test("falls back when the name is empty or missing", () => {
		expect(normalizeLabel(undefined, "fallback")).toBe("fallback");
		expect(normalizeLabel("   ", "fallback")).toBe("fallback");
	});

	test("keeps one line, so a label cannot wrap a row or open a second line", () => {
		expect(normalizeLabel("a\r\nb", "fallback")).toBe("a b");
	});

	test("caps the label, and the cap is what a target may be", () => {
		const long = "x".repeat(MAX_LABEL + 20);
		expect(normalizeLabel(long, "fallback")).toHaveLength(MAX_LABEL);
	});
});

describe("shortId", () => {
	test("keeps the last six characters, punctuation and all", () => {
		expect(shortId("2026-10-25-abc123")).toBe("abc123");
		expect(shortId("s-core")).toBe("s-core");
	});

	test("survives an id with nothing alphanumeric in it", () => {
		expect(shortId("----")).toBe("----");
	});

	test("neutralizes a tail that carries an escape", () => {
		expect(shortId("abcde\u001bzzzzz")).toBe("zzzzz");
	});
});

describe("sameLabel", () => {
	test("reads one name in either case, because a label is a send target", () => {
		// `/team join Billing-Core` and a record's `billing-core` are one peer; a comparison that
		// said otherwise would record an owner no `session send` resolves.
		expect(sameLabel("billing-core", "Billing-Core")).toBe(true);
		expect(sameLabel("billing-core", "billing-core")).toBe(true);
	});

	test("keeps two different names apart, near spellings included", () => {
		expect(sameLabel("billing-core", "billing-core-2")).toBe(false);
		expect(sameLabel("billing core", "billing-core")).toBe(false);
	});

	test("keys a label the same way whichever spelling a map was written with", () => {
		// The comparison's other half: a map keyed by one spelling and looked up by another is the
		// same drift, so both sides ask this module for the key.
		const held = new Map([[labelKey("Billing-Core"), "cards"]]);
		expect(labelKey("billing-core")).toBe(labelKey("Billing-Core"));
		expect(held.get(labelKey("billing-core"))).toBe("cards");
	});

	test("crosses to the page as the same body, safe to splice into a script", () => {
		// The Team tab's history row calls this body (`HISTORY_OWNER_JS` is spliced beside it), and
		// a fragment has no import graph: the source has to stand alone, and it has to answer alike.
		expect(SAME_LABEL_JS).toBe(String(sameLabel));
		const browser = new Function(`return (${SAME_LABEL_JS});`)() as typeof sameLabel;
		for (const [a, b] of [
			["billing-core", "BILLING-CORE"],
			["billing-core", "billing-core-2"],
		] as const) {
			expect(browser(a, b)).toBe(sameLabel(a, b));
		}
	});

	test("carries the key half to the page too, because a fragment keys its own maps", () => {
		// The roster and active fragments write `owners[<key>]` and look it up with a label the
		// snapshot produced, so the key a page uses has to be this module's, not a third spelling.
		expect(LABEL_KEY_JS).toBe(String(labelKey));
		const browser = new Function(`return (${LABEL_KEY_JS});`)() as typeof labelKey;
		expect(browser("Billing-Core")).toBe(labelKey("Billing-Core"));
	});
});

describe("sameOwner", () => {
	/** A roster row as the page is handed one: both words, and the id. */
	const row = { id: "s-tom", name: "tom", label: "billing-core" };

	test("answers by id, even when the two words disagree", () => {
		// A card records the word its write knew, and a rename moves the row rather than the card.
		expect(sameOwner({ id: "s-tom", label: "billing-old" }, row)).toBe(true);
		expect(sameOwner({ id: "s-other", label: "tom" }, row)).toBe(false);
	});

	test("matches an owner that recorded the team's name, which is the card #1081 is about", () => {
		// The comparison that never matched: the row's address against the card's name.
		expect(sameOwner({ label: "tom" }, row)).toBe(true);
	});

	test("matches an owner that recorded the bus's address, as a resolved handoff does", () => {
		expect(sameOwner({ label: "billing-core" }, row)).toBe(true);
	});

	test("keeps two sessions apart whose name and address merely meet across the vocabularies", () => {
		// One row's name may spell another row's address; the pair is what decides which is which, so a
		// row with no name of its own is only ever its label.
		expect(sameOwner({ label: "sam" }, { id: "s-b", label: "sam" })).toBe(true);
		expect(sameOwner({ label: "sam" }, { id: "s-a", name: "tom", label: "billing-core" })).toBe(false);
	});

	test("crosses to the page as the same body", () => {
		// The Active column splices this body beside `sameLabel`, which it calls — the fragment holds
		// both bodies in that order, because a page has no import graph.
		const withLabel = new Function("sameLabel", `return (${SAME_OWNER_JS});`)(
			new Function(`return (${SAME_LABEL_JS});`)(),
		) as typeof sameOwner;
		for (const owner of [{ label: "tom" }, { id: "s-other", label: "tom" }, { label: "billing-core" }]) {
			expect(withLabel(owner, row)).toBe(sameOwner(owner, row));
		}
	});
});

describe("agentLabel", () => {
	test("names the session after the tail of its id", () => {
		expect(agentLabel("session-9f21ac3b")).toBe("team-agent-21ac3b");
	});

	test("derives the same name every time, whatever the user calls the session", () => {
		// The point of deriving it: a rename cannot strand the card that recorded the name.
		expect(agentLabel("session-9f21ac3b")).toBe(agentLabel("session-9f21ac3b"));
		expect(agentLabel("session-9f21ac3b")).not.toBe(agentLabel("session-00000000"));
	});

	test("stays one line and inside the cap, because it is a target", () => {
		const label = agentLabel(`x-${"y".repeat(MAX_LABEL * 2)}`);
		expect(label.length).toBeLessThanOrEqual(MAX_LABEL);
		expect(label.startsWith(TEAM_AGENT_PREFIX)).toBe(true);
		expect(agentLabel("a\nb")).toBe("team-agent-ab");
	});

	test("keeps a name even when the id has nothing alphanumeric in it", () => {
		expect(agentLabel("----")).toBe("team-agent-----");
	});
});

describe("normalizeTeammates", () => {
	test("keeps the labels the file states, in the order it states them", () => {
		expect(normalizeTeammates(["sam", "gavin", "tom"])).toEqual(["sam", "gavin", "tom"]);
	});

	test("keeps any name, because the project's list is the whole vocabulary", () => {
		expect(normalizeTeammates(["billing-core", "api-core"])).toEqual(["billing-core", "api-core"]);
	});

	test("a name is one line, lowercased, and capped like every label", () => {
		// `Gavin` is `gavin` compared without case, the way a label is addressed.
		expect(normalizeTeammates(["  Gavin  ", "billing\r\ncore"])).toEqual(["gavin", "billing core"]);
		expect(normalizeTeammates(["x".repeat(MAX_LABEL + 20)])[0]).toHaveLength(MAX_LABEL);
	});

	test("drops a value that is not a string, a blank name, and a duplicate", () => {
		expect(normalizeTeammates(["gavin", 7, "  ", "Gavin", "tom", null])).toEqual(["gavin", "tom"]);
	});

	test("keeps the base it is handed when the file states none", () => {
		expect(normalizeTeammates(undefined, ["tom"])).toEqual(["tom"]);
		expect(normalizeTeammates("gavin", ["tom"])).toEqual(["tom"]);
	});

	test("an empty list is a project saying nobody is on its team, not a file that said nothing", () => {
		expect(normalizeTeammates([])).toEqual([]);
		expect(normalizeTeammates([], ["tom"])).toEqual([]);
	});

	test("keeps at most MAX_TEAMMATES names, which is the cap this change introduced", () => {
		const many = Array.from({ length: MAX_TEAMMATES + 5 }, (_, index) => `mate-${index}`);
		expect(normalizeTeammates(many)).toHaveLength(MAX_TEAMMATES);
		expect(normalizeTeammates(many).at(-1)).toBe(`mate-${MAX_TEAMMATES - 1}`);
	});
});

describe("isTeammate", () => {
	const team = ["gavin", "billing-core"];

	test("compares without case, the way a label is addressed", () => {
		expect(isTeammate("Gavin", team)).toBe(true);
		expect(isTeammate("team-agent-21ac3b", team)).toBe(false);
	});

	test("answers false for a name nobody has", () => {
		expect(isTeammate(null, team)).toBe(false);
		expect(isTeammate(undefined, team)).toBe(false);
		expect(isTeammate("", team)).toBe(false);
		expect(isTeammate("gavin", [])).toBe(false);
	});
});

describe("defaultLabel", () => {
	test("prefers the title Pi holds for the session", () => {
		expect(defaultLabel("billing lead", "01a22c82-1e38-7319-bed1-60da4e4a7647")).toBe("billing lead");
	});

	test("a blank title is no title, so the id answers", () => {
		for (const blank of [undefined, "", "   ", "\n"]) {
			expect(defaultLabel(blank, "01a22c82-1e38-7319-bed1-60da4e4a7647"), String(blank)).toBe(
				"01a22c82-1e38-7319-bed1-60da4e4a7647",
			);
		}
	});

	test("the id is answered whole, past the cap a typed name is held to", () => {
		// A truncated id is an address `send` cannot resolve, so the id is not a name that
		// can be shortened to keep a row one line.
		const id = "0123456789abcdef".repeat(3);
		expect(id.length).toBeGreaterThan(40);
		expect(defaultLabel(undefined, id)).toBe(id);
	});

	test("`session` when the host reports neither", () => {
		expect(defaultLabel(undefined, undefined)).toBe("session");
		expect(defaultLabel("", "  ")).toBe("session");
	});

	test("a title is flattened and capped like every label", () => {
		expect(defaultLabel("  billing\nlead  ", "id-1")).toBe("billing lead");
		expect(defaultLabel("x".repeat(60), "id-1")).toBe("x".repeat(40));
	});
});
