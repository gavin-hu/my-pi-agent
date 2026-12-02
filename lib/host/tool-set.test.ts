/**
 * One registry over the modes that narrow the tool set.
 *
 * The cases are about composition, which is the thing the two captured lists got wrong: what one
 * mode hides survives another's leave, a mode's own verbs are never dropped by a re-derive, and a
 * write only happens when the derived set actually moved — `setActiveTools` re-declares the list to
 * the model, so a redundant write costs a prompt delta.
 */

import { describe, expect, test } from "bun:test";
import { createToolSetNarrowings, type Narrowing, type ToolSetHost } from "./tool-set.ts";

/** A policy over one allowlist, as a mode states it. */
function policy(allowed: readonly string[]) {
	return { isAllowed: (name: string) => allowed.includes(name) };
}

/** A host whose active set is the one array it is given, and the writes it was asked for. */
function host(initial: string[]): {
	host: ToolSetHost;
	active(): string[];
	writes(): number;
	replace(names: string[]): void;
} {
	let active = [...initial];
	let writes = 0;
	return {
		host: {
			getActiveTools: () => [...active],
			setActiveTools: (names) => {
				writes += 1;
				active = [...names];
			},
		},
		active: () => [...active],
		writes: () => writes,
		// The host replacing the set itself, which is what a `/tree` or a `/resume` does.
		replace: (names) => {
			active = [...names];
		},
	};
}

/** Plan mode: readers, the board's verbs, and its own `plan`. */
const plan: Narrowing = {
	owner: "plan",
	policy: policy(["read", "grep", "board", "session"]),
	tools: ["plan"],
};

/** The board's envelope: readers, the board's verbs, and the two tools the seat keeps. */
const envelope: Narrowing = {
	owner: "board-envelope",
	policy: policy(["read", "grep", "board", "session", "git"]),
	tools: ["plan", "git"],
};

describe("createToolSetNarrowings", () => {
	test("one mode hides what its policy refuses, and keeps its own verb", () => {
		const fake = host(["read", "grep", "write", "edit"]);
		createToolSetNarrowings(fake.host).engage(plan);
		expect(fake.active()).toEqual(["read", "grep", "plan"]);
	});

	test("leaving gives back exactly what that mode hid", () => {
		const fake = host(["read", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		narrowings.disengage("plan");
		expect(fake.active()).toEqual(["read", "write"]);
	});

	test("two modes leave the intersection of their policies plus both verb sets", () => {
		const fake = host(["read", "grep", "write", "edit"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		narrowings.engage(envelope);
		expect(new Set(fake.active())).toEqual(new Set(["read", "grep", "plan", "git"]));
		expect(narrowings.engaged("plan")).toBe(true);
		expect(narrowings.engaged("board-envelope")).toBe(true);
	});

	test("the order the two engage in does not change the set", () => {
		const one = host(["read", "write", "git"]);
		const first = createToolSetNarrowings(one.host);
		first.engage(plan);
		first.engage(envelope);

		const other = host(["read", "write", "git"]);
		const second = createToolSetNarrowings(other.host);
		second.engage(envelope);
		second.engage(plan);

		expect(new Set(one.active())).toEqual(new Set(other.active()));
	});

	test("one mode's leave does not widen past the mode still engaged", () => {
		// Bug (a) on #1154: plan leaving used to re-add its captured list over the envelope's set.
		const fake = host(["read", "write", "edit"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(envelope);
		narrowings.engage(plan);
		narrowings.disengage("plan");
		expect(fake.active()).not.toContain("write");
		expect(fake.active()).not.toContain("edit");
	});

	test("a tool only the leaving mode hid comes back, and one both hide stays hidden", () => {
		// `git` is the envelope's own verb, `write` is refused by both, `board` by neither.
		const fake = host(["read", "board", "git", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		narrowings.engage(envelope);
		narrowings.disengage("plan");
		expect(fake.active()).toContain("git");
		expect(fake.active()).not.toContain("write");
	});

	test("a re-engage replaces the owner's own rule rather than stacking a second one", () => {
		const fake = host(["read", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		// The same mode, widened: one entry, so its leave gives back one list.
		narrowings.engage({ owner: "plan", policy: policy(["read", "write"]), tools: ["plan"] });
		expect(fake.active()).toEqual(["read", "write", "plan"]);
		narrowings.disengage("plan");
		expect(fake.active()).toEqual(["read", "write"]);
	});

	test("reset forgets what was hidden, leaving the set the host restored alone", () => {
		const fake = host(["read", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		// A `/tree` onto a branch that was not planning: the host replays that branch's tools.
		fake.replace(["read", "write", "edit"]);
		narrowings.disengage("plan");
		narrowings.reset();
		expect(fake.active()).toEqual(["read", "write", "edit"]);
	});

	test("a name taken away from outside is not put back by the next derive", () => {
		const fake = host(["read", "grep", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		// `memberTools` withdrawing the board's tools is the same shape: a writer outside the registry.
		fake.replace(["read", "plan"]);
		narrowings.engage(plan);
		expect(fake.active()).toEqual(["read", "plan"]);
	});

	test("a mode's own hides are the only ones a branch entry carries", () => {
		const fake = host(["read", "write", "git"]);
		const narrowings = createToolSetNarrowings(fake.host);
		// An envelope that keeps `write` engaged beside plan mode: the set is still the intersection, and
		// `write` is hidden by plan's rule alone, so it is the one list an entry carries.
		const wide: Narrowing = { ...envelope, policy: policy(["read", "git", "write"]) };
		narrowings.engage(plan);
		narrowings.engage(wide);
		expect(fake.active()).not.toContain("write");
		expect(narrowings.hidden("plan")).toEqual(["write"]);
		expect(narrowings.hidden("board-envelope")).toEqual([]);
	});

	test("an adopted list is given back by the last disengage", () => {
		// The state #1156 stranded a session in: a reload restored a narrow set, and the process that
		// narrowed it is gone. The branch entry is the only memory, so it is what the registry adopts.
		const fake = host(["read", "grep"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.adopt(["write", "bash"]);
		narrowings.engage(plan);
		expect(fake.active()).toEqual(["read", "grep", "plan"]);
		narrowings.disengage("plan");
		expect(new Set(fake.active())).toEqual(new Set(["read", "grep", "write", "bash"]));
	});

	test("an adopted list never widens past a mode still engaged", () => {
		const fake = host(["read"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.adopt(["write", "git"]);
		narrowings.engage(plan);
		// `git` is the envelope's verb and `write` is refused by both: one leave gives back neither while
		// the other mode still hides them.
		const wide: Narrowing = { ...envelope, policy: policy(["read", "git"]) };
		narrowings.engage(wide);
		narrowings.disengage("board-envelope");
		expect(fake.active()).not.toContain("write");
	});

	test("adopting writes nothing, and the derive after it writes once", () => {
		const fake = host(["read"]);
		const narrowings = createToolSetNarrowings(fake.host);
		// Seeding is a claim about names, not a set: the caller's own door is what moves the host, so a
		// seed and the rule that judges it cost one `setActiveTools` rather than a widen then a re-narrow.
		narrowings.adopt(["write"]);
		expect(fake.writes()).toBe(0);
		narrowings.disengage("plan");
		expect(fake.writes()).toBe(1);
		expect(new Set(fake.active())).toEqual(new Set(["read", "write"]));
	});

	test("adopting a name the host already shows, or one already hidden, adds nothing", () => {
		const fake = host(["read"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		const after = fake.writes();
		// `read` is active and `write` is a name the registry hid itself: a repeated adoption must not grow
		// the list, and nothing here may move the host again.
		narrowings.adopt(["read", "write", "write"]);
		narrowings.engage(plan);
		expect(fake.writes()).toBe(after);
		expect(narrowings.hidden("plan")).toEqual(["write"]);
	});

	test("a derive that changes nothing writes nothing", () => {
		const fake = host(["read", "write"]);
		const narrowings = createToolSetNarrowings(fake.host);
		narrowings.engage(plan);
		const after = fake.writes();
		// Every door re-derives on its own clock; a set that did not move must not cost a prompt delta.
		narrowings.engage(plan);
		narrowings.reset();
		narrowings.engage(plan);
		expect(fake.writes()).toBe(after);
	});
});
