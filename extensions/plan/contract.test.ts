/**
 * The plan's contract, bound to the one table that states it (`doc/contract.ts`'s `SECTION_RULES`).
 *
 * Every surface that teaches the contract is checked against the table: the per-turn planning
 * prompt, the always-on tool description, the `content` field's own description, and the refusal a
 * missing section earns. This is the suite that would have caught what it replaces — `index.ts`
 * injected a promise block and `## Execution Steps` while `plan-compose.ts` refused every one of those fields.
 */

import { describe, expect, test } from "bun:test";
import {
	contractBullets,
	contractSentence,
	declaredFiles,
	filesDeviation,
	kindOf,
	MOVED_FIELDS,
	REQUIRED_SECTIONS,
	SECTION_RULES,
	sectionOrderText,
	sectionRank,
	sectionTitles,
	SHAPE_RULES,
} from "./doc/contract.ts";
import { planModeContext } from "./index.ts";
import { composeSchemaTwo, stampApproval, stampClose } from "./plan-compose.ts";
import { readPlanDocument } from "./doc/projections.ts";
import { signatureMap, signaturesAgree } from "./signature.ts";
import { DESCRIPTION, PlanParams } from "./tools.ts";

/**
 * Every section the table names, with a body a compose accepts, in the table's order. The optional
 * row belongs here: holding only the required ones is why no case ever composed one in its own slot
 * (#1572), and "the contract table" holds this list to the table, so a new row fails there first.
 */
const SECTION_BODIES: ReadonlyArray<readonly [string, string]> = [
	["Goal & Non-Goals", "It still works."],
	["Context & Reference Patterns", "Why it is needed."],
	["Domain Rules & State Invariants", "— invariant: a retry reuses the key it was given."],
	["Data & Interface Contracts", "— none: no interface moves."],
	["Not doing", "- Nothing else."],
	["Changes", "### API\n\n— list: one option, defaulted\n\n- `fetch(url, { limit })` — one option, defaulted"],
	["Edge Cases & Failure Modes", "- A bucket per host could leak — the suite shows it"],
	["Definition of Done", "- It still shows — run: `bun test`."],
	["Execution Steps", "- One move."],
	["File Changes", "- ~ `src/fetch.ts` — a bucket per host"],
];

/** The required sections as a body a composer accepts, with one of them left out. */
function bodyWithout(title: string): string {
	return SECTION_BODIES.filter(([name]) => name !== title)
		.map(([name, text]) => `## ${name}\n\n${text}`)
		.join("\n\n");
}

/** The same body with one section moved to the front: the order the writer refused before #1572. */
function bodyStartingWith(title: string): string {
	const head = SECTION_BODIES.filter(([name]) => name === title);
	return [...head, ...SECTION_BODIES.filter(([name]) => name !== title)]
		.map(([name, text]) => `## ${name}\n\n${text}`)
		.join("\n\n");
}

/** A refactor's body: the required sections, with a kind line as `## Definition of Done`'s first line. */
function kindBody(kind: string): string {
	return SECTION_BODIES.map(([name, text]) =>
		name === "Definition of Done"
			? `## Definition of Done\n\n— ${kind}: \`bun test\` · all green → all green\n\n- It still shows — run: \`bun test\`.`
			: `## ${name}\n\n${text}`,
	).join("\n\n");
}

/** A composed, approved file whose `## Definition of Done` opens with a kind line. */
function approvedKindFile(kind: string): string {
	const composed = composeSchemaTwo({ content: kindBody(kind) });
	expect(composed.ok).toBe(true);
	if (!composed.ok) return "";
	const stamped = stampApproval(composed.text, "2026-12-05T12:00:00.000Z");
	expect(stamped.ok).toBe(true);
	return stamped.ok ? stamped.text : "";
}

/** The prompt a planning session reads each turn, and one parameter's published description. */
const prompt = planModeContext();
const content = (PlanParams.properties.content as { description?: string }).description ?? "";

/** Whether every entry of `positions` is ascending: the order a table reads in. */
function ascending(positions: readonly number[]): boolean {
	return positions.every((position, at) => at === 0 || position > (positions[at - 1] ?? -1));
}

describe("the contract table", () => {
	test("derives the required list from its own rows, in the order a reviewer reads", () => {
		expect(REQUIRED_SECTIONS).toEqual(SECTION_RULES.filter((rule) => rule.optional !== true).map((rule) => rule.title));
		expect(REQUIRED_SECTIONS).toEqual([
			"Goal & Non-Goals",
			"Context & Reference Patterns",
			"Data & Interface Contracts",
			"Edge Cases & Failure Modes",
			"Definition of Done",
			"Execution Steps",
			"File Changes",
		]);
	});

	test("gives every row the refusal a missing section earns", () => {
		for (const rule of SECTION_RULES) expect(rule.refusal.trim()).not.toBe("");
	});

	test("holds a body for every row the table names, in the table's order", () => {
		// Derived from both sides: a ninth row fails here until it has a body, and no case counts
		// sections, so the optional row can be ruled on (#1573) without rewriting a fixture.
		const named = SECTION_BODIES.map(([title]) => title).filter((title) => sectionRank(title) !== undefined);
		expect(named).toEqual(sectionTitles());
	});

	test("ranks the optional row where the table puts it, and a heading it never named nowhere", () => {
		// Read from the neighbours rather than from a literal: the defect was a lookup answering `-1`
		// for this one row, so what has to hold is that it sits between the two rows either side.
		const rules = sectionRank("Domain Rules & State Invariants");
		expect(rules).toBeDefined();
		expect(rules ?? 0).toBeGreaterThan(sectionRank("Context & Reference Patterns") ?? 0);
		expect(rules ?? 0).toBeLessThan(sectionRank("Data & Interface Contracts") ?? 0);
		// A legacy spelling ranks as the section it names, and a writer's own heading has no rank.
		expect(sectionRank("Approach")).toBe(sectionRank("Execution Steps"));
		expect(sectionRank("Appendix")).toBeUndefined();
	});
});

describe("the planning prompt", () => {
	test("names every required section, in the table's own order", () => {
		const at = REQUIRED_SECTIONS.map((title) => prompt.indexOf(`## ${title}`));
		for (const [index, position] of at.entries())
			expect(position, `## ${REQUIRED_SECTIONS[index]}`).toBeGreaterThan(-1);
		expect(ascending(at)).toBe(true);
	});

	test("is the table's own bullets", () => {
		for (const bullet of contractBullets()) expect(prompt).toContain(bullet);
	});

	test("teaches the verification attributes the close asks about", () => {
		expect(prompt).toContain("— run:");
		expect(prompt).toContain("— judged");
		// The command is the area's: #1424's claim 3 and #1434's claims 2 and 4 each named one test
		// file after its case moved, and the tick matches the command's text, so no box could tick.
		const teaches = SHAPE_RULES.find((rule) => rule.id === "verification")?.teaches ?? "";
		expect(teaches).toContain("<the area's command>");
		expect(prompt).toContain("<the area's command>");
	});

	test("teaches the heading this build writes, and no field it refuses", () => {
		// The heading moved: the prompt names the one a writer types, never the alias a stored plan kept.
		expect(prompt).toContain("## Execution Steps");
		expect(prompt).not.toContain("## Approach");
		// Present is not enough: a field named anywhere the prompt is read could be read as a
		// field to pass. Every line that names one has to forbid it, and `MOVED_FIELDS` says
		// which fields those are, so a fifth cannot appear untaught.
		for (const { name } of MOVED_FIELDS) {
			const lines = prompt.split("\n").filter((line) => line.includes(`\`${name}\``));
			expect(lines.length, `the prompt names \`${name}\``).toBeGreaterThan(0);
			for (const line of lines) expect(line).toContain("never");
		}
	});
});

describe("the tool's own schema and description", () => {
	test("names every required section in the `content` field a caller reads", () => {
		for (const title of REQUIRED_SECTIONS) expect(content).toContain(`## ${title}`);
	});

	test("names every required and no expected section in the description", () => {
		for (const title of REQUIRED_SECTIONS) expect(DESCRIPTION).toContain(`## ${title}`);
		// The four headings this build retired must not be taught as sections anywhere.
		for (const retired of ["Design", "Visual", "Considered"]) {
			expect(contractSentence()).not.toContain(`## ${retired}`);
		}
	});

	test("is the table's own sentence, so the two emitters cannot drift", () => {
		expect(DESCRIPTION).toContain(contractSentence());
	});
});

describe("the kind a plan declares", () => {
	// The overturn, and the reason the kind lives in the body rather than in a ledger key: the
	// signature is per section, so the section that carries the kind is the section that pins it.
	test("a kind line edited after approval voids the signature", () => {
		const file = approvedKindFile("keeps");
		const read = readPlanDocument(file);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		const signed = read.document.approved?.sections ?? {};
		expect(signaturesAgree(signed, signatureMap(read.document.body))).toBe(true);

		// A hand edit, not a write: the words of `## Definition of Done` move and nothing else does.
		const flipped = file.replace("— keeps:", "— reproduces:");
		const after = readPlanDocument(flipped);
		expect(after.ok).toBe(true);
		if (!after.ok) return;
		expect(signaturesAgree(signed, signatureMap(after.document.body))).toBe(false);
	});

	test("reads the pair a kind line carries, and nothing when a side is blank", () => {
		expect(kindOf(kindBody("keeps"))).toEqual({
			kind: "keeps",
			readings: { before: "`bun test` · all green", after: "all green" },
		});
		expect(kindOf(kindBody("reproduces"))?.kind).toBe("reproduces");
		// A plan whose first line is a claim declares nothing: it is a feature.
		expect(kindOf(bodyWithout("none"))).toBeUndefined();
	});

	test("refuses a kind line that names only one reading", () => {
		const composed = composeSchemaTwo({
			content: kindBody("keeps").replace(" · all green → all green", ""),
		});
		expect(composed.ok).toBe(false);
		if (composed.ok) return;
		expect(composed.message).toContain("`— keeps:`");
		expect(composed.message).toContain("→");
	});
});

describe("the rules a section's own shape earns", () => {
	/** The same sections, in an order the contract does not fix. */
	function reordered(): string {
		const wanted = [
			"Goal & Non-Goals",
			"Definition of Done",
			"Context & Reference Patterns",
			"Data & Interface Contracts",
			"Changes",
			"Edge Cases & Failure Modes",
			"Execution Steps",
			"File Changes",
		];
		return wanted
			.map((title) => `## ${title}\n\n${SECTION_BODIES.find(([name]) => name === title)?.[1] ?? ""}`)
			.join("\n\n");
	}

	const refusal = (content: string): string => {
		const composed = composeSchemaTwo({ content });
		return composed.ok ? "" : composed.message;
	};

	test("refuses a file line with no marker and path, and takes `— none:` as an answer", () => {
		expect(refusal(bodyWithout("none").replace("- ~ `src/fetch.ts` — a bucket per host", "- src/fetch.ts"))).toContain(
			"`## File Changes` has a line with no marker and path",
		);
		expect(
			refusal(bodyWithout("none").replace("- ~ `src/fetch.ts` — a bucket per host", "— none: nothing in the tree")),
		).toBe("");
	});

	test("refuses a `## Edge Cases & Failure Modes` that states none, and takes the line that says so", () => {
		expect(
			refusal(bodyWithout("none").replace("- A bucket per host could leak — the suite shows it", "Nothing much.")),
		).toContain("`## Edge Cases & Failure Modes` states no risk");
		expect(
			refusal(
				bodyWithout("none").replace("- A bucket per host could leak — the suite shows it", "— none: no gate can fail"),
			),
		).toBe("");
	});

	test("refuses the wrong order, naming the row it found and the one it must precede", () => {
		const message = refusal(reordered());
		expect(message).toContain(
			"`## Context & Reference Patterns` is out of place: found after `## Definition of Done`, expected before it",
		);
		// The order it judges against is the table's own sentence, not a second list of titles.
		expect(message).toContain(sectionOrderText());
	});

	test("refuses the optional row first, so the order the bug once accepted cannot return", () => {
		// Before #1572 this composed: the optional row ranked `-1`, so every pair it led was ascending.
		const message = refusal(bodyStartingWith("Domain Rules & State Invariants"));
		expect(message).toContain(
			"`## Goal & Non-Goals` is out of place: found after `## Domain Rules & State Invariants`, expected before it",
		);
	});

	test("composes the title as the file's H1, keeps a body's own, and refuses a title that disagrees", () => {
		const titled = composeSchemaTwo({ content: bodyWithout("none"), title: "A plan" });
		expect(titled.ok).toBe(true);
		if (!titled.ok) return;
		expect(titled.body.startsWith("# A plan\n")).toBe(true);

		const kept = composeSchemaTwo({ content: `# A plan\n\n${bodyWithout("none")}`, title: "A plan" });
		expect(kept.ok && kept.body.split("# A plan").length).toBe(2);

		const disagreed = composeSchemaTwo({
			content: `# Another plan\n\n${bodyWithout("none")}`,
			title: "A plan",
		});
		expect(disagreed.ok).toBe(false);
		if (disagreed.ok) return;
		expect(disagreed.message).toContain("the H1 is the title");
	});
});

describe("three plans of three kinds", () => {
	/** A body whose `## Definition of Done` opens with `first`, and is otherwise the one above. */
	function ofKind(first: string): string {
		return SECTION_BODIES.map(([name, text]) =>
			name === "Definition of Done"
				? `## Definition of Done\n\n${first}\n\n- It still shows — run: \`bun test\`.`
				: `## ${name}\n\n${text}`,
		).join("\n\n");
	}

	test("compose to three bodies that differ by one line, and that line is the proof", () => {
		const bodies = [
			ofKind("- [ ] it lands — run: `bun test`"),
			ofKind("— reproduces: `bun test` · fails at readLedger → passes"),
			ofKind("— keeps: `bun test` · all green → all green"),
		].map((content) => {
			const composed = composeSchemaTwo({ content, title: "One change" });
			expect(composed.ok).toBe(true);
			return composed.ok ? composed.body : "";
		});

		const lines = bodies.map((body) => body.split("\n"));
		expect(new Set(lines.map((rows) => rows.length)).size).toBe(1);
		const differing = (lines[0] ?? [])
			.map((line, at) => (lines.slice(1).every((rows) => rows[at] === line) ? undefined : line))
			.filter((line): line is string => line !== undefined);
		expect(differing).toHaveLength(1);
		// The one line is the proof: a claim for a feature, and a key with both readings for the
		// other two — which is the whole difference a writer pays for a kind.
		expect(differing[0]).toContain("bun test");
	});

	test("declare exactly the kind their first line names", () => {
		expect(kindOf(ofKind("- [ ] it lands — run: `bun test`"))).toBeUndefined();
		expect(kindOf(ofKind("— reproduces: `bun test` · fails → passes"))?.kind).toBe("reproduces");
		expect(kindOf(ofKind("— keeps: `bun test` · all green → all green"))?.kind).toBe("keeps");
	});
});

describe("what the close compares", () => {
	test("reads the paths a plan declared, in the order it wrote them", () => {
		const body = bodyWithout("none").replace(
			"- ~ `src/fetch.ts` — a bucket per host",
			[
				"- ~ `src/fetch.ts` — a bucket per host",
				"- + `src/bucket.ts` — the counter",
				"- − `src/old.ts` — its work moved",
			].join("\n"),
		);
		expect(declaredFiles(body)).toEqual(["src/fetch.ts", "src/bucket.ts", "src/old.ts"]);
	});

	test("names both sides of a difference, and nothing when the two agree", () => {
		expect(filesDeviation(["a.ts", "b.ts"], ["a.ts", "b.ts"], "0123456789")).toBeUndefined();
		expect(filesDeviation([], ["a.ts"], "0123456789")).toBeUndefined();
		const deviation = filesDeviation(["a.ts", "b.ts"], ["a.ts", "c.ts"], "0123456789");
		expect(deviation?.section).toBe("File Changes");
		expect(deviation?.did).toContain("landed 1 file(s) the plan did not declare: c.ts");
		expect(deviation?.did).toContain("left 1 file(s) of the plan untouched: b.ts");
		expect(deviation?.because).toContain("0123456");
	});

	test("a close carries the deviation the landing found, beside what it left unproven", () => {
		const composed = composeSchemaTwo({ content: bodyWithout("none"), title: "A plan" });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const stamped = stampClose(
			composed.text,
			{ at: "2026-12-05T12:00:00.000Z", merge: "0123456789", unproven: [] },
			{ section: "File Changes", did: "landed a file the plan did not declare", because: "the diff of merge 0123456" },
		);
		expect(stamped.ok).toBe(true);
		if (!stamped.ok) return;
		const read = readPlanDocument(stamped.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.deviations).toEqual([
			{ section: "File Changes", did: "landed a file the plan did not declare", because: "the diff of merge 0123456" },
		]);
		expect(read.document.ledger.closed?.merge).toBe("0123456789");
	});
});

describe("the refusal a missing section earns", () => {
	test("accepts the body every case below removes one section from", () => {
		expect(composeSchemaTwo({ content: bodyWithout("none") }).ok).toBe(true);
	});

	test("names each required section, one at a time", () => {
		for (const title of REQUIRED_SECTIONS) {
			const composed = composeSchemaTwo({ content: bodyWithout(title) });
			expect(composed.ok).toBe(false);
			if (!composed.ok) expect(composed.message).toContain(`## ${title}`);
		}
	});
});
