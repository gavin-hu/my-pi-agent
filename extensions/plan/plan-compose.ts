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

import { LEDGER_SCHEMA, renderLedger, spellsOpener, type LedgerClose } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import { extractChecks, extractPlanSteps } from "./doc/projections.ts";
import { HEADING, normalizeHeadingText, sectionText } from "./doc/scan.ts";
import { markedFiles } from "./doc/files.ts";
import { missingMedium, sectionGaps, sectionProblems, sectionRule } from "./doc/contract.ts";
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
	/**
	 * The plan's name, when the caller has one. The file's H1 is composed from it, because the
	 * document that names itself is the one a person can paste into a PR body — and a writer who
	 * has to remember a heading is a writer whose half the files start mid-thought.
	 */
	title?: string;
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
	if (extractPlanSteps(body).length === 0) {
		return "`## Steps` holds no step: one outcome per top-level item, nested bullets for detail. Nothing was written.";
	}
	if (extractChecks(body).length === 0) {
		return "`## Verification` holds no claim: each top-level item is a claim, ending `— run: `command`` or `— judged`. Nothing was written.";
	}
	// How a surface is shown: a medium and its drawing, `— list:` with its reason, or `— none: why`.
	// The write path only — every plan written before this rule says nothing about a medium, and the
	// review asking would light up the whole store for a rule it predates.
	const how = missingMedium(body);
	if (how !== undefined) return `${how}. Nothing was written.`;
	// The rules a section's own content earns: a surface that shows nothing, a file line with no
	// marker, a `## Risks` that states none. They live in the contract because the review reads
	// the same rows above a hand-edited file.
	const [problem] = sectionProblems(body);
	if (problem !== undefined) return `${problem}. Nothing was written.`;
	return undefined;
}

/** The heading a body opens with, when its first non-blank line is a level-1 heading. */
function openingHeading(body: string): string | undefined {
	const first = body.split("\n").find((line) => line.trim() !== "");
	if (first === undefined) return undefined;
	const match = HEADING.exec(first.trim());
	return match !== null && match[1] === "#" ? normalizeHeadingText(match[2] ?? "") : undefined;
}

/**
 * The body with the file's title on it, or the refusal a disagreement earns.
 *
 * The H1 *is* the title: a body that already opens with one keeps it — a refinement of a stored
 * plan must not grow a second — and a `title` that says something else is refused rather than
 * silently outvoted, because the slug, the review's rule and the document's first line would then
 * name three different plans.
 */
function withTitle(body: string, title: string | undefined): { body: string } | { message: string } {
	const wanted = title?.trim() ?? "";
	if (wanted === "") return { body };
	const carried = openingHeading(body);
	if (carried === undefined) return { body: `# ${wanted}\n\n${body}` };
	if (carried.toLowerCase() === normalizeHeadingText(wanted).toLowerCase()) return { body };
	return {
		message: `the body opens with \`# ${carried}\` and the title says "${wanted}": the H1 is the title, so pass the one the body already carries`,
	};
}

/** The 1-based line a text first spells a ledger opener on, or undefined when it spells none. */
function openerLineOf(text: string): number | undefined {
	const at = text.split("\n").findIndex((line) => spellsOpener(line));
	return at < 0 ? undefined : at + 1;
}

/**
 * The body this write leaves behind, from the three callers' shapes.
 *
 * A content that will not read as a file is the first write's ordinary shape — a body — with one
 * exception: a body that spells the ledger's opener. `readLedger` takes the first opener in a file
 * for its frame's, so a body holding one composes into a plan no build can read (#1389), and the
 * reader cannot tell a quote from the frame without parsing markdown the codec does not read. The
 * writer refuses the string instead, at the line it sits on; a body that merely *names* the frame is
 * ordinary prose and composes.
 */
function bodyOf(input: ComposeInput, previousBody: string | undefined): { body: string } | { message: string } {
	if (input.content.trim() === "") {
		if (previousBody === undefined) {
			return { message: "`write` needs content: the plan's body, `## Outcome` through `## File changes`." };
		}
		return { body: previousBody };
	}
	const passed = readPlanFile(input.content);
	if (passed.ok) return { body: passed.file.body };
	const spelled = openerLineOf(input.content);
	if (spelled !== undefined) {
		return {
			message: `\`content\` line ${String(spelled)} spells the ledger's frame opener: the frame is the machine's half, written after the body, and a reader takes the first opener in the file for the frame's — so a body holding one is saved as a plan no build can read. Nothing was written; re-word the line, or name the opener (\`LEDGER_SENTINEL\`, \`LEGACY_LEDGER_MARKER\`) instead of spelling it.`,
		};
	}
	// Not a file: the caller passed a body, which is the first write's ordinary shape.
	return { body: input.content.trim() };
}

/**
 * The body with `## File changes` composed from the surfaces' `— files:` marks.
 *
 * A writer names a file once, on the surface that changes it, and the section is written from those
 * marks in path order with the markers kept — so the plan says what it touches in one place and the
 * close still compares it with the merge. A body that already holds the section is left alone: a
 * refine of a stored plan keeps its own words, and a section that disagrees with the marks earns the
 * review's row rather than a silent correction here.
 */
function withFileChanges(body: string): string {
	if (sectionText(body, "File changes") !== undefined) return body;
	const marked = markedFiles(body);
	if (marked.length === 0) return body;
	const lines = marked.map((file) => `- ${file.mark} \`${file.path}\``);
	return `${body.trimEnd()}\n\n## File changes\n\n${lines.join("\n")}`;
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
	const titled = withTitle(bodyRead.body, input.title);
	if ("message" in titled) return refusalOf(titled.message);
	const body = withFileChanges(titled.body);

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
 *
 * A deviation the landing itself found — the files it touched against the ones the plan declared —
 * is appended on the way through: `deviations` is where this format already keeps "what happened
 * that the plan did not say", and one landing's answer is one write.
 */
export function stampClose(
	content: string,
	close: LedgerClose,
	deviation?: { section: string; did: string; because: string },
): StampResult {
	const parsed = readPlanFile(content);
	if (!parsed.ok) return { ok: false, message: parsed.error.message };
	const deviations =
		deviation === undefined ? parsed.file.ledger.deviations : [...parsed.file.ledger.deviations, deviation];
	return {
		ok: true,
		text: `${parsed.file.body}\n\n${renderLedger({ ...parsed.file.ledger, deviations, closed: close })}`,
	};
}
