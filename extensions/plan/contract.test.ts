/**
 * The plan's contract, bound to the one table that states it (`document.ts`'s `SECTION_RULES`).
 *
 * Every surface that teaches the contract is checked against the table: the per-turn planning
 * prompt, the always-on tool description, the `content` field's own description, and the refusal a
 * missing section earns. This is the suite that would have caught what it replaces — `index.ts`
 * injected a promise block and `## Steps` while `plan-compose.ts` refused every one of those fields.
 */

import { describe, expect, test } from "bun:test";
import {
	contractBullets,
	contractSentence,
	EXPECTED_SECTIONS,
	REQUIRED_SECTIONS,
	SECTION_RULES,
} from "./doc/contract.ts";
import { planModeContext } from "./index.ts";
import { composeSchemaTwo, MOVED_FIELDS } from "./plan-compose.ts";
import { DESCRIPTION, PlanParams } from "./tools.ts";

/** The five required sections as a body a composer accepts, with one of them left out. */
function bodyWithout(title: string): string {
	const sections: ReadonlyArray<readonly [string, string]> = [
		["Outcome", "It works."],
		["Context", "Why it is needed."],
		["Approach", "- One step."],
		["Verification", "- It shows — run: `bun test`."],
		["Not doing", "- Nothing else."],
	];
	return sections
		.filter(([name]) => name !== title)
		.map(([name, text]) => `## ${name}\n\n${text}`)
		.join("\n\n");
}

/** The prompt a planning session reads each turn, and one parameter's published description. */
const prompt = planModeContext();
const content = (PlanParams.properties.content as { description?: string }).description ?? "";

describe("the contract table", () => {
	test("derives both title lists from its own rows", () => {
		expect(REQUIRED_SECTIONS).toEqual(SECTION_RULES.filter((rule) => rule.required).map((rule) => rule.title));
		expect(EXPECTED_SECTIONS).toEqual(SECTION_RULES.filter((rule) => !rule.required).map((rule) => rule.title));
		expect(SECTION_RULES.length).toBe(REQUIRED_SECTIONS.length + EXPECTED_SECTIONS.length);
	});

	test("gives every row what its reader needs: a refusal when required, a gap when expected", () => {
		for (const rule of SECTION_RULES) {
			if (rule.required) {
				expect(rule.refusal.trim()).not.toBe("");
			} else {
				expect(rule.gap ?? "").not.toBe("");
			}
		}
	});
});

describe("the planning prompt", () => {
	test("names every required section", () => {
		for (const title of REQUIRED_SECTIONS) expect(prompt).toContain(`## ${title}`);
	});

	test("names every expected section as one a review wants", () => {
		for (const title of EXPECTED_SECTIONS) expect(prompt).toContain(`## ${title}`);
	});

	test("is the table's own bullets", () => {
		for (const bullet of contractBullets()) expect(prompt).toContain(bullet);
	});

	test("teaches the verification attributes the close asks about", () => {
		expect(prompt).toContain("— run:");
		expect(prompt).toContain("— judged");
	});

	test("teaches no heading or field this build refuses", () => {
		expect(prompt).not.toContain("## Steps");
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

	test("names every required and expected section in the description", () => {
		for (const title of [...REQUIRED_SECTIONS, ...EXPECTED_SECTIONS]) expect(DESCRIPTION).toContain(`## ${title}`);
	});

	test("is the table's own sentence, so the two emitters cannot drift", () => {
		expect(DESCRIPTION).toContain(contractSentence());
	});
});

describe("the refusal a missing section earns", () => {
	test("accepts the body every case below removes one section from", () => {
		expect(composeSchemaTwo({ content: bodyWithout("none"), given: [] }).ok).toBe(true);
	});

	test("names each required section, one at a time", () => {
		for (const title of REQUIRED_SECTIONS) {
			const composed = composeSchemaTwo({ content: bodyWithout(title), given: [] });
			expect(composed.ok).toBe(false);
			if (!composed.ok) expect(composed.message).toContain(`## ${title}`);
		}
	});

	test("refuses every retired promise field, naming the section that replaced it", () => {
		for (const field of MOVED_FIELDS) {
			const composed = composeSchemaTwo({ content: bodyWithout("none"), given: [field.name] });
			expect(composed.ok).toBe(false);
			if (composed.ok) continue;
			expect(composed.message).toContain(field.section);
			// A message that listed every heading would satisfy the line above while naming
			// nothing: the refusal is this field's own section, so no other one may appear.
			for (const other of MOVED_FIELDS) {
				if (other.name === field.name) continue;
				expect(composed.message).not.toContain(other.section);
			}
		}
	});
});
