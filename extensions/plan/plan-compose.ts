/**
 * Composing a schema-2 plan file from what a caller passed (pure).
 *
 * Three callers reach this: a first write (a body and a title), a refinement naming the plan it
 * changes, and a caller handing the whole file back. All three end as the same thing — markdown a
 * person reads, then a ledger a machine reads — so the rules live here rather than in the tool:
 *
 * - The promise *is* the sections. A caller passing `outcome`, `checks`, `not_doing` or
 *   `alternatives` is refused and told the section that replaced it, because a field and a
 *   section holding the same sentence in different words is the drift this format ends.
 * - A plan a review cannot be held without is refused **before** it is written: `## Outcome`,
 *   `## Context`, a step under `## Approach`, a claim under `## Verification`, `## Not doing`.
 * - A v1 plan arrives here already migrated: `readPlanFile` transposes its promise block into the
 *   sections it names and its `## Steps` into `## Approach`, so nobody re-types a promise and the
 *   file that was signed as four fields does not keep that signature as a document.
 */

import { LEDGER_SCHEMA, renderLedger, type LedgerClose } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import { extractChecks, extractPlanSteps } from "./doc/projections.ts";
import { sectionGaps, sectionRule } from "./doc/contract.ts";
import { signatureMap, signaturesAgree } from "./signature.ts";

/**
 * A promise field, and the section schema 2 puts it in.
 *
 * The test in `contract.test.ts` reads this list rather than keeping its own, so a field added here
 * without a case that checks where it points fails that suite.
 */
export interface MovedField {
	name: string;
	section: string;
}

/** The four fields the schema-1 block held, each with the section that replaced it. */
export const MOVED_FIELDS: readonly MovedField[] = [
	{ name: "outcome", section: "## Outcome" },
	{ name: "checks", section: "## Verification" },
	{ name: "not_doing", section: "## Not doing" },
	{ name: "alternatives", section: "## Considered" },
];

/** What `write` was given, and what it found on disk. */
export interface ComposeInput {
	/** The content the caller passed: a whole file, a body, or `""` for a body-only refinement. */
	content: string;
	/** The file already on disk, when this write refines one. */
	previous?: string;
	/** The promise fields the caller passed, by name, so the refusal can name the section. */
	given: readonly string[];
}

/** A composed file, or the refusal that stopped it being written. */
export type ComposeResult = { ok: true; text: string; body: string } | { ok: false; message: string };

/** The refusal a caller's own file carries: a broken ledger or block is not composed over. */
function refusalOf(message: string): ComposeResult {
	return { ok: false, message };
}

/**
 * The refusal a body earns before it is written: a missing required section, or a list that
 * carries nothing. Both name the section and say what it is for.
 */
function gapsOf(body: string): string | undefined {
	const gaps = sectionGaps(body);
	const missing = gaps.required.map((title) => `\`## ${title}\` — ${sectionRule(title)?.refusal ?? "required"}`);
	if (missing.length > 0) {
		return `a plan a review can be held to needs ${missing.join("; ")}. Nothing was written; add the section${missing.length === 1 ? "" : "s"} to \`content\` and call \`plan\` action \`write\` again.`;
	}
	if (extractPlanSteps(body, "approach").length === 0) {
		return "`## Approach` holds no step: one outcome per top-level item, nested bullets for detail. Nothing was written.";
	}
	if (extractChecks(body).length === 0) {
		return "`## Verification` holds no claim: each top-level item is a claim, ending `— run: `command`` or `— judged`. Nothing was written.";
	}
	return undefined;
}

/** The body this write leaves behind, from the three callers' shapes. */
function bodyOf(input: ComposeInput, previousBody: string | undefined): { body: string } | { message: string } {
	if (input.content.trim() === "") {
		if (previousBody === undefined) {
			return { message: "`write` needs content: the plan's body — `## Outcome` through `## Considered`." };
		}
		return { body: previousBody };
	}
	const passed = readPlanFile(input.content);
	if (passed.ok) return { body: passed.file.body };
	// Not a file: the caller passed a body, which is the first write's ordinary shape.
	return { body: input.content.trim() };
}

/**
 * A composed plan file, or the refusal that stopped it.
 *
 * An approval survives a refinement only while every section it signed still agrees. A v1 approval
 * never arrives here: the migration clears it, because it named four fields of a block the document
 * no longer has, and a stamp over words nobody read in that shape is worse than none.
 */
export function composeSchemaTwo(input: ComposeInput): ComposeResult {
	const moved = MOVED_FIELDS.find((field) => input.given.includes(field.name));
	if (moved !== undefined) {
		return refusalOf(
			`\`${moved.name}\` is \`${moved.section}\` now: a plan's promise is its sections, so write it in \`content\` and pass no promise field.`,
		);
	}

	// The stored file is the base for a refinement, and reading it is also the check that the
	// plan being refined is still one this build can read.
	const stored = input.previous === undefined ? undefined : readPlanFile(input.previous);
	if (stored !== undefined && !stored.ok) return refusalOf(stored.error.message);

	const bodyRead = bodyOf(input, stored?.ok === true ? stored.file.body : undefined);
	if ("message" in bodyRead) return refusalOf(bodyRead.message);
	const body = bodyRead.body;

	const gaps = gapsOf(body);
	if (gaps !== undefined) return refusalOf(gaps);

	const before = stored?.ok === true ? stored.file : undefined;
	const previousLedger = before?.ledger;
	const sections = signatureMap(body);
	const approved = previousLedger?.approved;
	const ledger = {
		schema: LEDGER_SCHEMA,
		...(previousLedger?.id === undefined ? {} : { id: previousLedger.id }),
		...(previousLedger?.card === undefined ? {} : { card: previousLedger.card }),
		revision: (before === undefined ? 0 : before.ledger.revision) + 1,
		sections,
		...(approved === undefined || !signaturesAgree(approved.sections, sections) ? {} : { approved }),
		// A write is an edit, and a close answered the text it closed: the answer does not travel
		// to a document whose words moved.
		deviations: previousLedger?.deviations ?? [],
	};
	const text = `${body.trimEnd()}\n\n${renderLedger(ledger)}`;
	return { ok: true, text, body: body.trim() };
}

/** A file with an approval written into it, or the refusal that stopped it. */
export type StampResult = { ok: true; text: string } | { ok: false; message: string };

/**
 * The same plan file with an approval stamped into it.
 *
 * One stamp, one meaning: the document is signed section by section, so a tick or a re-wrap never
 * voids it and one edited sentence names its section.
 *
 * An approval is not an edit: the revision does not move, so "approved at revision 3" still names
 * the text the person read.
 */
export function stampApproval(content: string, at: string): StampResult {
	const parsed = readPlanFile(content);
	if (!parsed.ok) return { ok: false, message: parsed.error.message };
	const body = parsed.file.body;
	return {
		ok: true,
		text: `${body}\n\n${renderLedger({ ...parsed.file.ledger, approved: { at, sections: signatureMap(body) } })}`,
	};
}

/**
 * The same plan file with a close stamped into it.
 *
 * A close answers the words it closed, so it replaces whatever the file carried rather than adding
 * to it: one landing speaks for one plan. The revision does not move, for the same reason an
 * approval does not — neither is an edit to what a person read.
 */
export function stampClose(content: string, close: LedgerClose): StampResult {
	const parsed = readPlanFile(content);
	if (!parsed.ok) return { ok: false, message: parsed.error.message };
	return {
		ok: true,
		text: `${parsed.file.body}\n\n${renderLedger({ ...parsed.file.ledger, closed: close })}`,
	};
}
