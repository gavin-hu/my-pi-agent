/**
 * One plan mode with relevance-driven optional sections: Contracts and Risks join Alternatives and
 * Rules as optional, while Goal, Context, Verification and Steps remain the review's core.
 *
 * The cases pin both sides of the table: an omitted optional section composes and shows no gap, a
 * present optional section is still shape-checked by the review, and the signature covers exactly
 * the sections the document holds.
 */

import { describe, expect, test } from "bun:test";
import { PLAN_SECTIONS, REQUIRED_SECTIONS } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { sectionProblems } from "./doc/contract.ts";
import { readPlanDocument } from "./doc/projections.ts";
import { composePlan, stampApproval } from "./plan-compose.ts";
import { signatureMap, signaturesAgree } from "./signature.ts";

const OPTIONAL = ["Alternatives", "Rules", "Contracts", "Risks"];

/** A complete plan body, every section present and clean. */
const FULL = [
	"# Quick fix",
	"",
	"## Goal",
	"",
	"Fix the broken example.",
	"",
	"## Context",
	"",
	"The README example no longer runs.",
	"",
	"— files: ~ `README.md`",
	"",
	"## Alternatives",
	"",
	"- Edit in place over rewriting the section — because one line is wrong",
	"",
	"## Rules",
	"",
	"- Leave the surrounding commands untouched.",
	"",
	"## Contracts",
	"",
	"— none: no interface moves.",
	"",
	"## Risks",
	"",
	"— none: docs only.",
	"",
	"## Verification",
	"",
	"- [ ] The example runs — judged",
	"",
	"## Steps",
	"",
	"1. Correct the example — gate: judged",
].join("\n");

/** The body with one section removed, heading included. */
function withoutSection(body: string, title: string): string {
	const lines = body.split("\n");
	const start = lines.findIndex((line) => line === `## ${title}`);
	if (start < 0) throw new Error(`no section ${title}`);
	let end = lines.length;
	for (let index = start + 1; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		if (line.startsWith("## ") || line.startsWith("# ")) {
			end = index;
			break;
		}
	}
	return [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n");
}

describe("the optional sections", () => {
	test("are exactly the four rows with optional presence, beside the required four", () => {
		expect(REQUIRED_SECTIONS).toEqual(["Goal", "Context", "Verification", "Steps"]);
		expect(PLAN_SECTIONS.filter((row) => row.presence === "optional").map((row) => row.title)).toEqual(OPTIONAL);
	});

	test("each one may be omitted, and the composition shows no gap for it", () => {
		for (const title of OPTIONAL) {
			const body = withoutSection(FULL, title);
			const composed = composePlan({ content: body });
			expect(composed.ok, title).toBe(true);
			expect(sectionProblems(body, "write").join("\n")).not.toContain(`## ${title}`);
			expect(sectionProblems(body, "review").join("\n")).not.toContain(`## ${title}`);
		}
	});

	test("all four may be omitted at once: the four required sections compose cleanly", () => {
		let body = FULL;
		for (const title of OPTIONAL) body = withoutSection(body, title);
		const composed = composePlan({ content: body });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readPlanDocument(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.body).toContain("## Goal");
		expect(read.document.body).toContain("## Verification");
		expect(read.document.body).toContain("## Steps");
		expect(read.document.body).toContain("## Files");
	});

	test("each required section is still refused when missing", () => {
		for (const title of REQUIRED_SECTIONS) {
			const composed = composePlan({ content: withoutSection(FULL, title) });
			expect(composed.ok, title).toBe(false);
			if (!composed.ok) expect(composed.message).toContain(`## ${title}`);
		}
	});

	test("a present optional section is shape-checked by write and review", () => {
		const proseRisks = FULL.replace("— none: docs only.", "Nothing much.");
		const risks = composePlan({ content: proseRisks });
		expect(risks.ok).toBe(false);
		if (!risks.ok) expect(risks.message).toContain("states no risk");
		expect(sectionProblems(proseRisks, "review").join("\n")).toContain("states no risk");

		const proseContracts = FULL.replace("— none: no interface moves.", "Nothing at the boundary.");
		const contracts = composePlan({ content: proseContracts });
		expect(contracts.ok).toBe(false);
		if (!contracts.ok) expect(contracts.message).toContain("settles nothing");
		expect(sectionProblems(proseContracts, "review").join("\n")).toContain("settles nothing");
	});

	test("the signature covers the minimal plan's present sections, and an optional section is signed when present", () => {
		let minimal = FULL;
		for (const title of OPTIONAL) minimal = withoutSection(minimal, title);
		const composed = composePlan({ content: minimal });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const stamped = stampApproval(composed.text, "2026-12-26T00:00:00.000Z");
		expect(stamped.ok).toBe(true);
		if (!stamped.ok) return;
		const read = readPlanDocument(stamped.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		const signed = read.document.approved?.sections;
		expect(signed).toBeDefined();
		if (signed === undefined) return;
		expect(Object.keys(signed).sort()).toEqual(["context", "files", "outcome", "steps", "verification"]);
		expect(signaturesAgree(signed, signatureMap(read.document.body))).toBe(true);

		const withRisk = composePlan({ content: FULL });
		expect(withRisk.ok).toBe(true);
		if (!withRisk.ok) return;
		expect(Object.keys(signatureMap(withRisk.body)).sort()).toEqual([
			"alternatives",
			"context",
			"contracts",
			"files",
			"outcome",
			"risks",
			"rules",
			"steps",
			"verification",
		]);
	});
});
