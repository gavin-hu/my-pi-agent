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
 * - A schema-1 plan refined here is **transposed** on the way through: its promise block becomes
 *   the sections it names, and its `## Steps` becomes `## Approach`. Nobody re-types a promise,
 *   and the file that was signed as four fields does not keep that signature as a document.
 *
 * The transposition fills only what the body lacks, so a v1 plan that already grew a `## Context`
 * by hand keeps it.
 */

import { FENCE, HEADING, normalizeHeadingText } from "./headings.ts";
import { renderLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import { promisesHash } from "./record.ts";
import { renderRecord } from "./record-write.ts";
import type { PlanRecord } from "./record.ts";
import { hasSection, sectionGaps } from "./document.ts";
import { signatureMap, signaturesAgree } from "./signature.ts";
import { extractPlanSteps } from "./steps.ts";
import { extractChecks } from "./verification.ts";

/** A promise field, and the section schema 2 puts it in. */
interface MovedField {
	name: string;
	section: string;
}

/** The four fields the schema-1 block held, each with the section that replaced it. */
const MOVED_FIELDS: readonly MovedField[] = [
	{ name: "outcome", section: "## Outcome" },
	{ name: "checks", section: "## Verification" },
	{ name: "not_doing", section: "## Not doing" },
	{ name: "alternatives", section: "## Considered" },
];

/** Why each required section is required, in the words a refusal hands back. */
const REQUIRED_REASONS: Record<string, string> = {
	Outcome: "one paragraph: what lands, and what deliberately does not",
	Context: "why now, what exists, and the constraint that shapes the answer",
	Approach: "the steps, one outcome per top-level item",
	Verification: "the claims that show it is done, each `— run: `command`` or `— judged`",
	"Not doing": "what this deliberately leaves out",
};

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

/** One section as the file writes it. */
function sectionOf(title: string, lines: readonly string[]): string {
	return [`## ${title}`, "", ...lines].join("\n");
}

/** The sections a schema-1 promise becomes, for the ones the body does not already hold. */
function transposed(record: PlanRecord, body: string): string[] {
	const blocks: string[] = [];
	if (!hasSection(body, "Outcome")) blocks.push(sectionOf("Outcome", [record.outcome.trim()]));
	if (!hasSection(body, "Verification") && record.checks.length > 0) {
		blocks.push(
			sectionOf(
				"Verification",
				record.checks.map((check) =>
					check.run === undefined ? `- [ ] ${check.claim} — judged` : `- [ ] ${check.claim} — run: \`${check.run}\``,
				),
			),
		);
	}
	if (!hasSection(body, "Not doing") && record.not_doing.length > 0) {
		blocks.push(
			sectionOf(
				"Not doing",
				record.not_doing.map((item) => `- ${item}`),
			),
		);
	}
	if (!hasSection(body, "Considered") && record.alternatives.length > 0) {
		blocks.push(
			sectionOf(
				"Considered",
				record.alternatives.map((alternative) =>
					alternative.over === undefined
						? `- **${alternative.chose}** — because ${alternative.because}`
						: `- **${alternative.chose}** over ${alternative.over} — because ${alternative.because}`,
				),
			),
		);
	}
	return blocks;
}

/**
 * A body with its `## Steps` heading renamed, when the plan has not moved to `## Approach` yet.
 *
 * One heading, outside a fence: a `## Steps` written inside an example is the example's.
 */
function renamedSteps(body: string): string {
	if (hasSection(body, "Approach")) return body;
	let fence: string | undefined;
	let renamed = false;
	const lines = body.split("\n").map((line) => {
		const fenceMatch = line.match(FENCE);
		if (fenceMatch) {
			if (fence === undefined) fence = fenceMatch[1][0];
			else if (fence === fenceMatch[1][0]) fence = undefined;
			return line;
		}
		if (fence !== undefined || renamed) return line;
		const heading = line.match(HEADING);
		if (heading === null || normalizeHeadingText(heading[2]).toLowerCase() !== "steps") return line;
		renamed = true;
		return line.replace(HEADING, (_whole: string, hashes: string) => `${hashes} Approach`);
	});
	return lines.join("\n");
}

/**
 * A v1 file's promise written into the body it came with: the sections it lacks, added around the
 * body — `## Outcome` under the title, where a reader starts, and the rest at the end.
 */
function upgrade(record: PlanRecord, body: string): string {
	const blocks = transposed(record, body);
	if (blocks.length === 0) return renamedSteps(body);
	const [outcome, ...rest] = blocks;
	let text = renamedSteps(body);
	if (outcome !== undefined) {
		const title = /^#\s+.+$/m.exec(text);
		text =
			title === null
				? `${outcome}\n\n${text}`
				: `${text.slice(0, title.index + title[0].length)}\n\n${outcome}\n${text.slice(title.index + title[0].length)}`;
	}
	for (const block of rest) text = `${text.trimEnd()}\n\n${block}\n`;
	return text.trim();
}

/**
 * The refusal a body earns before it is written: a missing required section, or a list that
 * carries nothing. Both name the section and say what it is for.
 */
function gapsOf(body: string): string | undefined {
	const gaps = sectionGaps(body);
	const missing = gaps.required.map((title) => `\`## ${title}\` — ${REQUIRED_REASONS[title] ?? "required"}`);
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
 * A schema-2 plan file, or the refusal that stopped it.
 *
 * An approval survives a refinement only while every section it signed still agrees, and only
 * within schema 2: a v1 file's approval named four fields and the file that leaves here is a
 * document, so it is cleared — a stamp over text nobody read in that shape is worse than none.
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
	const body =
		stored?.ok === true && stored.file.schema === 1 ? upgrade(stored.file.record, bodyRead.body) : bodyRead.body;

	const gaps = gapsOf(body);
	if (gaps !== undefined) return refusalOf(gaps);

	const before = stored?.ok === true ? stored.file : undefined;
	const previousLedger = before?.schema === 2 ? before.ledger : undefined;
	const sections = signatureMap(body);
	const approved = previousLedger?.approved;
	const ledger = {
		schema: 2,
		...(previousLedger?.id === undefined ? {} : { id: previousLedger.id }),
		...(previousLedger?.card === undefined ? {} : { card: previousLedger.card }),
		revision: (before === undefined ? 0 : before.schema === 2 ? before.ledger.revision : before.record.revision) + 1,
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
 * Two stamps, one meaning: schema 2 signs the document, one digest per section, so a tick or a
 * re-wrap never voids it and one edited sentence names its section; schema 1 signs its four fields,
 * which is what a plan already on disk was approved as.
 *
 * An approval is not an edit: the revision does not move, so "approved at revision 3" still names
 * the text the person read.
 */
export function stampApproval(content: string, at: string): StampResult {
	const parsed = readPlanFile(content);
	if (!parsed.ok) return { ok: false, message: parsed.error.message };
	if (parsed.file.schema === 1) {
		const text = renderRecord(
			{ ...parsed.file.record, approved: { at, promises: promisesHash(parsed.file.record) } },
			parsed.file.body,
		);
		return { ok: true, text };
	}
	const body = parsed.file.body;
	return {
		ok: true,
		text: `${body}\n\n${renderLedger({ ...parsed.file.ledger, approved: { at, sections: signatureMap(body) } })}`,
	};
}
