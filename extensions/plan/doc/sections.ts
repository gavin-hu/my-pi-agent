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
 * What each row carries is deliberately small: who it is (`id`), how it reads (`title`), what a plan
 * that omits it is told (`refusal`), another spelling a stored plan may hold (`legacy`), and whether
 * it may honestly answer with a declared absence (`optional`). What the *body* owes — the marks, the
 * claims, the steps — is `./shape.ts`'s row for the same id, held to this table by a test, because
 * the shape rules need the parser and this table must stay readable by the prompt and the refusal.
 *
 * Value-only: the caller brings the body.
 */

/** The identity of a plan's section, which outlives its heading. */
export type SectionId =
	| "outcome"
	| "context"
	| "rules"
	| "contracts"
	| "changes"
	| "risks"
	| "verification"
	| "steps"
	| "files";

/** One section a plan owes, and what a missing one earns from the writer. */
export interface SectionRule {
	/** The identity: the ledger's key, the renderer's key, the projection's key. */
	id: SectionId;
	/** The heading a plan writes, without its hashes: `## Outcome`. */
	title: string;
	/**
	 * Another spelling a plan this build did not write may hold, read as this section.
	 *
	 * One rename is enough to need it: the step list was `## Approach` before `## Steps`, and the
	 * stored plans that say so are signed, with their approvals keyed by the old heading. A legacy
	 * spelling is read and never written — `write` names the title.
	 */
	legacy?: readonly string[];
	/** Whether a plan may answer this section with a declared absence, `— none: why`. */
	optional?: true;
	/** What the section is for, in the words the refusal a missing one names. */
	refusal: string;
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
 * The headings are the team brief's own words — `## Goal & Non-Goals`, `## Edge Cases & Failure
 * Modes`, `## Definition of Done` — because a plan written for another tool has to read the same as
 * one written here. The ids are shorter on purpose: they are keys, and a key that reads as prose is a
 * key someone renames.
 */
export const PLAN_SECTIONS: readonly SectionRule[] = [
	{
		id: "outcome",
		title: "Goal & Non-Goals",
		refusal: "one paragraph: what lands, and what this deliberately does not",
	},
	{
		id: "context",
		title: "Context & Reference Patterns",
		refusal: "why now, what exists, and what else was on the table",
	},
	{
		id: "rules",
		title: "Domain Rules & State Invariants",
		optional: true,
		refusal:
			"the rules this change must not break: an invariant, a transition `A -> B`, a role, an idempotency key — or `— none: why` there are none",
	},
	{
		id: "contracts",
		title: "Data & Interface Contracts",
		refusal:
			"the types, payloads, events or schema this change settles, one bullet each — or `— none: why` nothing at the boundary moves",
	},
	{
		id: "changes",
		title: "Changes",
		refusal:
			"one `###` per surface the change has, each naming its files (`— files: ~ a.ts · + b.ts`) and stating its medium in a line of its own, or `— list: why bullets carry it`",
	},
	{
		id: "risks",
		title: "Edge Cases & Failure Modes",
		refusal: "how it could go wrong and what would show it, or `— none: why`",
	},
	{
		id: "verification",
		title: "Definition of Done",
		refusal: "the claims that show it is done, each `— run: `command`` or `— judged`",
	},
	{ id: "steps", title: "Execution Steps", legacy: ["Approach"], refusal: "the steps, one outcome per top-level item" },
	{
		id: "files",
		title: "File Changes",
		refusal: "a marked line per file — `+` added, `~` changed, `−` removed — then the path",
	},
];

/** The sections a review cannot be held without: `write` refuses a plan missing one. */
export const REQUIRED_SECTIONS: readonly string[] = PLAN_SECTIONS.filter((row) => row.optional !== true).map(
	(row) => row.title,
);

/** One section's row, by title, in the spelling this build writes or one a stored plan kept. */
export function sectionRule(title: string): SectionRule | undefined {
	const wanted = title.toLowerCase();
	return PLAN_SECTIONS.find(
		(row) => row.title.toLowerCase() === wanted || (row.legacy ?? []).some((old) => old.toLowerCase() === wanted),
	);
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

/** The headings a section may be written under: this build's title, then any spelling a stored plan kept. */
export function sectionHeadings(id: SectionId): string[] {
	const row = sectionById(id);
	return row === undefined ? [] : [row.title, ...(row.legacy ?? [])];
}

/** Every title, in the order a plan reads. */
export function sectionTitles(): string[] {
	return PLAN_SECTIONS.map((row) => row.title);
}
