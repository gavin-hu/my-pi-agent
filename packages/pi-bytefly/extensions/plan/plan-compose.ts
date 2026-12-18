/**
 * Composing a schema-2 plan file from what a caller passed (pure).
 *
 * Three callers reach this: a first write (a body and a title), a refinement naming the plan it
 * changes, and a caller handing the whole file back. All three end as the same thing — markdown a
 * person reads, then a ledger a machine reads — so the rules live here rather than in the tool:
 *
 * - The promise *is* the sections. A caller passing `outcome`, `checks`, `not_doing` or
 *   `alternatives` is refused at the tool boundary by one sentence, because a field and a section
 *   holding the same sentence in different words is the drift this format ends. Nothing here has to
 *   say it twice: a composer is reached by a document, never by a field.
 * - A plan a review cannot be held without is refused **before** it is written: `## Goal`, `## Context`,
 *   a step under `## Steps`, a claim under `## Verification`.
 * - A v1 plan arrives here refuseable: its promise block is refused where a plan is read, so nobody
 *   re-types a promise into a body, and a file signed as four fields keeps no signature as a document.
 */

import {
	LEDGER_SCHEMA,
	renderLedger,
	spellsOpener,
	type LedgerClose,
} from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { opensPromiseBlock, readPlanFile } from "@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts";
import { HEADING, lineAttributeOf, normalizeHeadingText, sectionBodyOf, sectionRange } from "./doc/scan.ts";
import { markedFiles } from "./doc/files.ts";
import { sectionProblems } from "./doc/contract.ts";
import { signatureMap, signaturesAgree } from "./signature.ts";
import { sectionTitle } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";

/** What `write` was given, and what it found on disk. */
export interface ComposeInput {
	/** The content the caller passed: a whole file, a body, or `""` for a body-only refinement. */
	content: string;
	/** The file already on disk, when this write refines one. */
	previous?: string;
	/**
	 * The plan's name, when the caller has one. The file's H1 is composed from it, because the
	 * document that names itself is the one a person can paste into a PR body — and a writer who
	 * has to remember a heading is a writer whose half the files start mid-thought.
	 */
	title?: string;
}

/** A composed file, or the refusal that stopped it being written. */
export type ComposeResult = { ok: true; text: string; body: string; name?: string } | { ok: false; message: string };

/** The refusal a caller's own file carries: a broken ledger or block is not composed over. */
function refusalOf(message: string): ComposeResult {
	return { ok: false, message };
}

/**
 * The refusal a body earns before it is written: every fault it has, a missing section among them,
 * each named and the count stated.
 *
 * `write` used to stop at the first one the walk reached, which is how one plan cost four writes — and
 * `— list:` with nothing under it used to pass one rule and fail the next. A missing section is not a
 * separate branch: `sectionProblems` renders the table's own sentence for it beside every shape fault,
 * so one path answers both.
 */
function gapsOf(body: string): string | undefined {
	const problems = sectionProblems(body, "write");
	if (problems.length === 1) return `${problems[0]}. Nothing was written.`;
	if (problems.length > 1) {
		return `the plan has ${problems.length} shape faults — ${problems.join("; ")}. Nothing was written.`;
	}
	return undefined;
}

/**
 * The heading a body opens with, when its first non-blank line is a level-1 heading.
 *
 * Exported because it is the plan's own name: `write` reads it from the file it refines when the
 * caller passed no title, and the composer reads it from the body it was handed, so a fifth caller
 * cannot spell a second answer to "what is this plan called" (#1743).
 */
export function planHeadingOf(source: string): string | undefined {
	const first = source.split("\n").find((line) => line.trim() !== "");
	if (first === undefined) return undefined;
	const match = HEADING.exec(first.trim());
	return match !== null && match[1] === "#" ? normalizeHeadingText(match[2] ?? "") : undefined;
}

/**
 * The body with the file's title on it, and the name the document carries.
 *
 * The H1 *is* the title: a body that already opens with one keeps it — a refinement of a stored plan
 * must not grow a second — and that heading is the name the file is filed under, because the
 * document naming itself is one fact a slug follows rather than a second fact to compare. A `title`
 * the body contradicts used to be refused; it is now outvoted by the heading the writer actually
 * wrote, and the write says which name it filed the plan under (#1743).
 */
function withTitle(body: string, title: string | undefined): { body: string; name?: string } {
	const wanted = title?.trim() ?? "";
	const carried = planHeadingOf(body);
	if (carried !== undefined) return { body, name: carried };
	if (wanted === "") return { body };
	return { body: `# ${wanted}\n\n${body}`, name: wanted };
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
			return {
				message: `\`write\` needs a body: the plan's sections, \`## ${sectionTitle("outcome")}\` through \`## ${sectionTitle("files")}\`.`,
			};
		}
		return { body: previousBody };
	}
	const passed = readPlanFile(input.content);
	if (passed.ok) return { body: passed.file.body };
	const spelled = openerLineOf(input.content);
	if (spelled !== undefined) {
		return {
			message: `\`body\` line ${String(spelled)} spells the ledger's frame opener: the frame is the machine's half, written after the body, and a reader takes the first opener in the file for the frame's — so a body holding one is saved as a plan no build can read. Nothing was written; re-word the line, or name the opener (\`LEDGER_SENTINEL\`, \`LEGACY_LEDGER_MARKER\`) instead of spelling it.`,
		};
	}
	// Not a file: the caller passed a body, which is the first write's ordinary shape.
	return { body: input.content.trim() };
}

/**
 * The body with `## Files` composed from the `## Context` `— files:` marks.
 *
 * A writer names a file once, under `## Context`, and the section is written from those marks in
 * path order with the markers kept — never hand-written. A hand-written section alongside marks is
 * replaced by the composition; a hand-written section with no marks is refused, naming the Context
 * line that should carry them. The review reader still reports disagreement on a hand-edited stored
 * plan, where no composition runs.
 */
function withFileChanges(body: string): { body: string } | { message: string } {
	const marked = markedFiles(body);
	const range = sectionRange(body, sectionTitle("files"));
	const context = sectionBodyOf(body, "context");
	if (marked.length === 0) {
		// A malformed `— files:` line is the shape gate's to name: returning the body lets it
		// teach the canonical line instead of blaming a hand-written section the writer may
		// have copied from an older skeleton.
		const namedLine = context?.split("\n").some((line) => lineAttributeOf(line.trim())?.key === "files") === true;
		if (range !== undefined && context !== undefined && !namedLine) {
			return {
				message: `\`## ${sectionTitle("files")}\` is composed from the \`## Context\` \`— files:\` line and must not be hand-written: name each file on one — files: ~ \`<path>\` · + \`<path>\` line under \`## Context\`. Nothing was written.`,
			};
		}
		return { body };
	}
	const composed = [`## ${sectionTitle("files")}`, "", ...marked.map((file) => `- ${file.mark} \`${file.path}\``)];
	if (range === undefined) return { body: `${body.trimEnd()}\n\n${composed.join("\n")}` };
	const lines = body.split("\n");
	const before = lines.slice(0, range.start);
	while (before.length > 0 && before[before.length - 1]?.trim() === "") before.pop();
	const after = lines.slice(range.end);
	while (after.length > 0 && after[0]?.trim() === "") after.shift();
	const next = [
		...before,
		...(before.length === 0 ? [] : [""]),
		...composed,
		...(after.length === 0 ? [] : ["", ...after]),
	];
	return { body: next.join("\n").trimEnd() };
}

/**
 * A composed plan file, or the refusal that stopped it.
 *
 * An approval survives a refinement only while every section it signed still agrees.
 *
 * A file a v1 build wrote is not a draft to refine: its block is refused where a plan is read, and a
 * write that accepted it would put one above a body this build signs. That is the one shape this
 * composer answers before it parses anything.
 */
export function composeSchemaTwo(input: ComposeInput): ComposeResult {
	if (opensPromiseBlock(input.content)) {
		return refusalOf(
			"a schema-1 promise block is no longer read: this build reads schema 3, so write the plan again with `plan write` — its sections are the document now",
		);
	}
	// The stored file is the base for a refinement, and reading it is also the check that the
	// plan being refined is still one this build can read.
	const stored = input.previous === undefined ? undefined : readPlanFile(input.previous);
	if (stored !== undefined && !stored.ok) return refusalOf(stored.error.message);

	const bodyRead = bodyOf(input, stored?.ok === true ? stored.file.body : undefined);
	if ("message" in bodyRead) return refusalOf(bodyRead.message);
	const titled = withTitle(bodyRead.body, input.title);
	const fileChanges = withFileChanges(titled.body);
	if ("message" in fileChanges) return refusalOf(fileChanges.message);
	const body = fileChanges.body;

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
	return { ok: true, text, body: body.trim(), ...(titled.name === undefined ? {} : { name: titled.name }) };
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
