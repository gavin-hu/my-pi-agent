/**
 * A plan's sections: their identity, their heading, and what a missing one earns.
 *
 * One row per section, and the only place a section exists. A row's `id` is what every reader below
 * asks for — the ledger keys a signature by it, the renderers key a primitive by it, the projections
 * ask for it — and its `title` is presentation, so a heading can be renamed without moving a
 * signature or a stored approval. That split is why this table exists rather than a list of strings:
 * before it, a title was the identity, the digest included the heading line, and a rename voided
 * every approval in the store.
 *
 * What each row carries is deliberately small: who it is (`id`), how it reads (`title`), what its body
 * owes (`rule`, with the `specimen` a writer copies), what a plan that omits it is told (`refusal`),
 * and whether it is required, optional, or composed from the surfaces' marks (`presence`). One
 * heading per section: a spelling this build does not write is not a second row, it is a plan the
 * refusal names; `aliases` is a stored heading a reader still accepts but no writer is taught. What
 * the *body* owes is still checked by `extensions/plan/doc/shape.ts`, which needs the parser — this table stays
 * readable by the prompt and the refusal, so a section added here is a section the skeleton teaches.
 *
 * Value-only: the caller brings the body.
 */

/** The identity of a plan's section, which outlives its heading. */
export type SectionId =
	| "outcome"
	| "context"
	| "alternatives"
	| "rules"
	| "contracts"
	| "risks"
	| "verification"
	| "steps"
	| "files";

/** How a section participates in a plan: written and required, written and optional, or composed. */
export type SectionPresence = "required" | "optional" | "composed";

/**
 * One section a plan owes: who it is, how it reads, what its body owes, and what a missing one earns.
 *
 * Everything a section is, in one row — identity, heading, presence, the sentence a body owes (with a
 * specimen a writer can copy rather than reconstruct), the words a plan that omits it is refused with,
 * and the stored headings a reader still accepts but a writer is never taught.
 */
export interface SectionRule {
	/** The identity: the ledger's key, the renderer's key, the projection's key. */
	id: SectionId;
	/** The heading a plan writes, without its hashes: `## Goal`. */
	title: string;
	/** Whether a plan must write it, may omit it, or has it composed from the surfaces' marks. */
	presence: SectionPresence;
	/** Stored headings a reader still accepts, never written or taught. */
	aliases?: readonly string[];
	/** What the section is for, in the words the refusal a missing one names. */
	refusal: string;
	/** What its body owes, in one sentence: the words `write` teaches and a fault quotes. */
	rule: string;
	/** One line a writer can copy, so the shape arrives as a document rather than as a clause. */
	specimen: string;
	/** A copyable specimen for an optional shape the section accepts beside its body, taught as a note. */
	sketch?: string;
}

/**
 * The sections a plan owes, in the order a reviewer settles them.
 *
 * The order is the reviewer's, not the writer's, and it is fixed, so the same reader meets the same
 * one twice: the claim, the constraint, the boundary, the delta, the risks, the proof, the steps, the
 * tree. What each section's body owes is `SHAPE_RULES`' row for the same id.
 *
 * `## Not doing` is not a section any more: the boundary is `— not-doing:` lines under the goal, where
 * the brief puts it, so the plan states one thing where it used to state two.
 *
 * Presence follows relevance, not mode: `## Goal`, `## Context`, `## Verification` and `## Steps` are
 * required — the claim, the context the composed `## Files` reads, the proof and the steps a review
 * cannot be held without. `## Alternatives`, `## Rules`, `## Contracts` and `## Risks` are optional: a
 * task may honestly not touch a boundary or carry a risk, and where a writer does want to state that,
 * `— none: why` is still accepted.
 *
 * The headings are one word each — `## Goal`, `## Risks` — because a rail 232px wide reads them and
 * a sentence there is a sentence truncated. `## Verification` is the exception the rule paid for: it
 * was `## Done`, which collides with the board's lane, a step's own `done` and the todo list, so the
 * section is spelled once, in the word that says what it holds, and a plan that still says `## Done`
 * or `## Definition of Done` is refused by that name rather than read as this one. One spelling per
 * section, and the refusal is where a stored file learns the new one.
 */
export const SECTION_TABLE: readonly SectionRule[] = [
	{
		id: "outcome",
		title: "Goal",
		presence: "required",
		rule: "one paragraph: what lands, then `— not-doing:` a line each thing it leaves out",
		specimen: "<what lands>\n\n— not-doing: <what this deliberately leaves out>",
		refusal: "one paragraph: what lands, and what this deliberately does not",
	},
	{
		id: "context",
		title: "Context",
		presence: "required",
		rule: "why now, what exists, what to mirror; when files change, one — files: ~ `<path>` · + `<path>`; for a UI change, a `— surface: <name> · <width> · <state>` line directly above one ```wireframe or ```text fence",
		specimen: "<why now, what exists, what to mirror>\n\n— files: ~ `<path>` · + `<path>`",
		sketch:
			"— surface: <name> · 390 · <state>\n```wireframe\n<BEFORE / AFTER sketch — mark + new, ~ changed, = stands, − removed>\n```",
		refusal: "why now, what exists, and what else was on the table",
	},
	{
		id: "alternatives",
		title: "Alternatives",
		presence: "optional",
		aliases: ["Considered"],
		rule: "a bullet each: chosen `over` rejected, `— because <reason>`",
		specimen: "- <chosen approach> over <rejected approach> — because <reason>",
		refusal: "the approaches it chose over the ones it rejected, each with `— because <reason>`",
	},
	{
		id: "rules",
		title: "Rules",
		presence: "optional",
		rule: "a bullet each — invariant, `A -> B`, role, key — or `— none: why`",
		specimen: "- <rule>",
		refusal:
			"the rules this change must not break: an invariant, a transition `A -> B`, a role, an idempotency key — or `— none: why` there are none",
	},
	{
		id: "contracts",
		title: "Contracts",
		presence: "optional",
		rule: "a bullet each: type, payload, event or schema; or `— none: why`",
		specimen: "- <contract>",
		refusal:
			"the types, payloads, events or schema this change settles, one bullet each — or `— none: why` nothing at the boundary moves",
	},
	{
		id: "risks",
		title: "Risks",
		presence: "optional",
		rule: "each with `— guard:`, or `— none: why`",
		specimen: "- <risk> — guard: <guard>",
		refusal: "how it could go wrong and what would show it, or `— none: why`",
	},
	{
		id: "verification",
		title: "Verification",
		presence: "required",
		rule: "a `- [ ]` claim each, ending `— run: <command>` or `— judged`",
		specimen: "- [ ] <claim> — run: `<command>`\n- [ ] <claim> — judged",
		refusal:
			"the claims that show it is done, each `— run: `command`` or `— judged` — this section was `## Done` and `## Definition of Done` before that: write `## Verification`",
	},
	{
		id: "steps",
		title: "Steps",
		presence: "required",
		rule: "one outcome each, ending `— gate: <command>` or `— gate: judged`",
		specimen: "1. <step outcome> — gate: `<command>`\n2. <step outcome> — gate: judged",
		refusal: "the steps, one outcome per top-level item, each ending `— gate:`",
	},
	{
		id: "files",
		title: "Files",
		presence: "composed",
		rule: "composed by withFileChanges from the Context marks — never hand-written",
		specimen: "- ~ `<path>`",
		refusal: "a marked line per file — `+` added, `~` changed, `−` removed — then the path",
	},
];

/**
 * The table, by the name every reader already asks for: one list, two names.
 *
 * A section's identity, heading and shape were three exports in two files before this; a reader that
 * asks for `PLAN_SECTIONS` and a reader that asks for a specimen were reading the same rows apart.
 */
export const PLAN_SECTIONS: readonly SectionRule[] = SECTION_TABLE;

/**
 * The sections a review cannot be held without: `write` refuses a plan missing one.
 *
 * Presence only, never position. This list is the table with the optional rows taken out, so an index
 * into it is not a section's place in a plan — `sectionRank` answers that, and it reads every row.
 * The day a comparison asks this list where a section goes, the optional row answers `-1` and the
 * documented order is refused; that is #1572, and this sentence is why the list stays a filter.
 */
export const REQUIRED_SECTIONS: readonly string[] = SECTION_TABLE.filter((row) => row.presence === "required").map(
	(row) => row.title,
);

/** One section's row, by the heading this build writes: the one spelling a plan may hold. */
export function sectionRule(title: string): SectionRule | undefined {
	const wanted = title.toLowerCase();
	return PLAN_SECTIONS.find((row) => row.title.toLowerCase() === wanted);
}

/** One section's row by identity, for a reader that holds the id and not the heading. */
export function sectionById(id: SectionId): SectionRule | undefined {
	return PLAN_SECTIONS.find((row) => row.id === id);
}

/** The id a heading reads as, or undefined for a heading that is the writer's own. */
export function sectionIdOf(heading: string): SectionId | undefined {
	return sectionRule(heading)?.id;
}

/** The heading this build writes for an id: what a `###`-free body and a refusal both name. */
export function sectionTitle(id: SectionId): string {
	return sectionById(id)?.title ?? id;
}

/** The heading a section is written under: this build's title, and only that one. */
export function sectionHeadings(id: SectionId): string[] {
	const row = sectionById(id);
	return row === undefined ? [] : [row.title];
}

/** Stored headings a reader still accepts for a section, never written or taught. */
export function sectionAliasHeadings(id: SectionId): string[] {
	return [...(sectionById(id)?.aliases ?? [])];
}

/** Every title, in the order a plan reads. */
export function sectionTitles(): string[] {
	return PLAN_SECTIONS.map((row) => row.title);
}

/**
 * Where a heading sits in the plan, from the one ordered table.
 *
 * Every row ranks — the optional one included: a plan that omits that section is missing a section,
 * not moving one, so its place is still fixed. A heading the table does not name, a writer's own
 * `## Appendix`, has no rank at all rather than the first place: an order check skips it instead of
 * reading it as a section that arrived too early.
 */
export function sectionRank(heading: string): number | undefined {
	const rule = sectionRule(heading);
	if (rule === undefined) return undefined;
	const at = PLAN_SECTIONS.indexOf(rule);
	return at < 0 ? undefined : at;
}

/**
 * The order a plan reads, in the words a writer is given: every row's heading, joined.
 *
 * One string, because three surfaces print it — the tool description, the refusal an out-of-order
 * body earns, and the review's gap row — and a second spelling of it is a second order.
 */
export function sectionOrderText(): string {
	return sectionTitles()
		.map((title) => `## ${title}`)
		.join(", ");
}

/** The one line a writer replaces with the plan's own short title. */
export const SKELETON_TITLE = "# <short title>";

/**
 * The document a writer fills: the table, rendered as headings over their specimens.
 *
 * It lives here, beside the rows it reads, because it is the table and nothing else — a second module
 * for it would hold one order and cost the entry a module, and that budget only shrinks. `enter`
 * answers it, and `write` before the mode answers it too: it is a request's answer, never an ambient
 * hint, so nothing shows it to a writer who did not ask.
 */
export function planSkeleton(): string {
	return [
		SKELETON_TITLE,
		...SECTION_TABLE.filter((row) => row.presence !== "composed").map((row) => `## ${row.title}\n${row.specimen}`),
	].join("\n\n");
}

/**
 * What the skeleton leaves out: the optional rows it may omit, and the composed row it never writes.
 * Derived from the table so a new optional or composed section arrives with its note.
 */
export function skeletonNotes(): string {
	const titles = (presence: SectionPresence): string =>
		SECTION_TABLE.filter((row) => row.presence === presence)
			.map((row) => `## ${row.title}`)
			.join(", ");
	const notes: string[] = [];
	const optional = titles("optional");
	if (optional !== "") notes.push(`Optional, may be omitted: ${optional}.`);
	for (const row of SECTION_TABLE) {
		if (row.sketch !== undefined)
			notes.push(
				`A sketch under \`## ${row.title}\` sits directly above one \`\`\`wireframe or \`\`\`text fence:\n${row.sketch}`,
			);
	}
	const composed = titles("composed");
	if (composed !== "")
		notes.push(
			`Composed from the Context \`— files:\` marks; a hand-written section is kept when no marks name files: ${composed}.`,
		);
	return notes.join("\n");
}
