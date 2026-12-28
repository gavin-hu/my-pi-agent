/**
 * The contract's drift guards: every model-facing sentence names real verbs and fields, the bullets
 * and skeleton come from the table's presence, and the validator refuses what the table teaches.
 */

import { describe, expect, test } from "bun:test";
import { contractBullets, contractSentence, REQUIRED_SECTIONS, sectionGaps } from "./contract.ts";
import { shapeProblems } from "./shape.ts";
import {
	PLAN_SECTIONS,
	planSkeleton,
	sectionOrderText,
	skeletonNotes,
} from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { PLAN_FIELDS, PLAN_WRITE_INPUTS } from "./verbs.ts";
import { planModeContext } from "../index.ts";
import { composePlan } from "../plan-compose.ts";
import { readPlanDocument } from "./projections.ts";
import { DESCRIPTION } from "../tools/register.ts";
import { enteredText } from "../tools/enter.ts";
import { PLAN_ACTIONS } from "../runtime.ts";

const BODY = [
	"## Goal",
	"It lands.",
	"",
	"— not-doing: Nothing else.",
	"",
	"## Context",
	"Why it is needed.",
	"",
	"— files: ~ `src/a.ts`",
	"",
	"## Alternatives",
	"- One over two — because three",
	"",
	"## Rules",
	"- Keep it true",
	"",
	"## Contracts",
	"— none: no boundary moves",
	"",
	"## Risks",
	"- A risk — guard: the suite shows it",
	"",
	"## Verification",
	"- [ ] It works — judged",
	"",
	"## Steps",
	"1. Do it — gate: judged",
].join("\n");

function surfaces(): string[] {
	return [
		DESCRIPTION,
		contractSentence(),
		contractBullets().join("\n"),
		planModeContext(),
		enteredText(),
		skeletonNotes(),
	];
}

describe("the model-facing contract", () => {
	test("names no verb outside PLAN_ACTIONS, and never the retired approve call", () => {
		const actions = PLAN_ACTIONS as readonly string[];
		for (const text of surfaces()) {
			expect(text).not.toContain("`approve`");
			for (const match of text.matchAll(/(?:`plan` action |\baction )`([a-z]+)`/g)) {
				expect(actions, match[1]).toContain(match[1]);
			}
		}
	});

	test("names no field the tool refuses, and spells the write inputs from the schema", () => {
		expect(PLAN_FIELDS.write).toContain(PLAN_WRITE_INPUTS.title);
		expect(PLAN_FIELDS.write).toContain(PLAN_WRITE_INPUTS.body);
		expect(PLAN_FIELDS.write).not.toContain("content");
		for (const text of surfaces()) {
			expect(text).not.toContain("`content`");
			expect(text).not.toContain("pass `title` and `content`");
		}
		expect(contractBullets().join("\n")).toContain(
			`pass \`${PLAN_WRITE_INPUTS.title}\` and \`${PLAN_WRITE_INPUTS.body}\``,
		);
	});

	test("claims no exact skeleton heading list, and every listed title is the table's", () => {
		expect(contractSentence()).not.toContain("exactly those headings");
		const order = sectionOrderText();
		for (const row of PLAN_SECTIONS) expect(order).toContain(`## ${row.title}`);
		expect(contractSentence()).toContain(order);
	});

	test("renders required, optional and composed rows from their presence", () => {
		const bullets = contractBullets();
		for (const row of PLAN_SECTIONS) {
			const line = `\`## ${row.title}\` — ${row.rule}`;
			if (row.presence === "required") {
				expect(bullets).toContain(`- ${line}`);
				expect(REQUIRED_SECTIONS).toContain(row.title);
			} else if (row.presence === "optional") {
				expect(bullets.some((bullet) => bullet.startsWith("- Optional:") && bullet.includes(line))).toBe(true);
				expect(sectionGaps(`## ${row.title}\n\n${row.specimen}`).required).not.toContain(row.title);
			} else {
				expect(bullets.some((bullet) => bullet.startsWith("- Composed:") && bullet.includes(line))).toBe(true);
				expect(sectionGaps(BODY).required).not.toContain(row.title);
			}
		}
	});

	test("the skeleton carries the writable rows, and notes the optional and composed ones", () => {
		const headings = planSkeleton()
			.split("\n")
			.filter((line) => line.startsWith("## "))
			.map((line) => line.slice(3));
		expect(headings).toEqual(PLAN_SECTIONS.filter((row) => row.presence !== "composed").map((row) => row.title));
		expect(skeletonNotes()).toContain("Optional, may be omitted:");
		expect(skeletonNotes()).toContain("Composed from the Context `— files:` marks");
	});
});

describe("the validator and the table", () => {
	test("reads Alternatives as a section and keeps the stored Considered alias readable", () => {
		const composed = composePlan({ content: BODY });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readPlanDocument(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.alternatives).toEqual([{ chose: "One", over: "two", because: "three" }]);
		const legacy = composePlan({ content: BODY.replace("## Alternatives", "## Considered") });
		expect(legacy.ok).toBe(true);
		if (!legacy.ok) return;
		const oldRead = readPlanDocument(legacy.text);
		expect(oldRead.ok).toBe(true);
		if (!oldRead.ok) return;
		expect(oldRead.document.promise.alternatives).toEqual([{ chose: "One", over: "two", because: "three" }]);
	});

	test("refuses a bare — none: on write, and accepts an empty guard and a loose Alternatives line", () => {
		const bare = composePlan({ content: BODY.replace("— none: no boundary moves", "— none:") });
		expect(bare.ok).toBe(false);
		if (!bare.ok) expect(bare.message).toContain("settles nothing");
		const cases: readonly string[] = [
			BODY.replace("- A risk — guard: the suite shows it", "- A risk — guard:"),
			BODY.replace("- One over two — because three", "- One"),
		];
		for (const body of cases) expect(composePlan({ content: body }).ok).toBe(true);
	});

	test("accepts fullwidth colons and CJK-adjacent `over` / `because`, and reads the parts back", () => {
		const localized = BODY.replace(
			"- One over two — because three",
			"- 元数据驱动（projectFields.ts）over 手写 — because：少一处漂移",
		).replace("- A risk — guard: the suite shows it", "- 中文风险 — guard：测试兜住");
		const composed = composePlan({ content: localized });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readPlanDocument(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.alternatives).toEqual([
			{ chose: "元数据驱动（projectFields.ts）", over: "手写", because: "少一处漂移" },
		]);
	});

	test("accepts a guardless risk on write and keeps it clean on review", () => {
		const stored = BODY.replace("- A risk — guard: the suite shows it", "- A risk — guard:");
		expect(shapeProblems(stored).join("\n")).not.toContain("has no guard");
		expect(shapeProblems(stored, "write").join("\n")).not.toContain("has no guard");
	});

	test("accepts natural Chinese punctuation and prose shapes on write", () => {
		const localized = BODY.replace("- One over two — because three", "- 元数据驱动 而不是 手写 — 因为 少一处漂移")
			.replace("- A risk — guard: the suite shows it", "- 中文风险）— guard: 测试兜住")
			.replace("- [ ] The suite passes — run: `bun test`", "- [ ] 中文结论 — judged（理由）")
			.replace("- One — gate: judged", "- 一步—— gate: judged");
		const composed = composePlan({ content: localized });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readPlanDocument(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.alternatives).toEqual([{ chose: "元数据驱动", over: "手写", because: "少一处漂移" }]);
	});
});
