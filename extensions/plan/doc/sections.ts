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
export type SectionId = "outcome" | "context" | "rules" | "contracts" | "risks" | "verification" | "steps" | "files";

/**
 * One section a plan owes: who it is, how it reads, what its body owes, and what a missing one earns.
 *
 * Everything a section is, in one row — identity, heading, the sentence a body owes (with a specimen a
 * writer can copy rather than reconstruct), the words a plan that omits it is refused with, and the two
 * facts a reader needs to compose or draw one: whether it may answer with a declared absence, and
 * whether it is derived from the surfaces' marks rather than written by hand.
 */
export interface SectionRule {
	/** The identity: the ledger's key, the renderer's key, the projection's key. */
	id: SectionId;
	/** The heading a plan writes, without its hashes: `## Goal`. */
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
	/** Whether the section is derived from the surfaces' marks rather than written by the writer. */
	composed?: true;
	/** What the section is for, in the words the refusal a missing one names. */
	refusal: string;
	/** What its body owes, in one sentence: the words `write` teaches and a fault quotes. */
	rule: string;
	/** One line a writer can copy, so the shape arrives as a document rather than as a clause. */
	specimen: string;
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
 * The headings are one word each — `## Goal`, `## Risks`, `## Done` — because a rail 232px wide
 * reads them and a sentence there is a sentence truncated. The long spellings a plan written for
 * another tool carries (`## Goal & Non-Goals`, `## Definition of Done`) are accepted input through
 * `legacy`, and never written again; the ids are the keys, and a key that reads as prose is a key
 * someone renames.
 */
export const SECTION_TABLE: readonly SectionRule[] = [
	{
		id: "outcome",
		title: "Goal",
		rule: "one paragraph: what lands, then `— not-doing:` a line each for what this leaves out",
		specimen: "It lands, and it says what it leaves out.\n\n— not-doing: nothing else moves",
		legacy: ["Goal & Non-Goals"],
		refusal: "one paragraph: what lands, and what this deliberately does not",
	},
	{
		id: "context",
		title: "Context",
		rule: "why now, what exists, what to mirror; files as `— files: ~ a.ts`",
		specimen: "Why now, what exists, and what to mirror.\n\n— files: ~ `a.ts`",
		legacy: ["Context & Reference Patterns"],
		refusal: "why now, what exists, and what else was on the table",
	},
	{
		id: "rules",
		title: "Rules",
		rule: "a bullet each — invariant, `A -> B`, role, key — or `— none: why`",
		specimen: "— none: no rule moves",
		legacy: ["Domain Rules & State Invariants"],
		optional: true,
		refusal:
			"the rules this change must not break: an invariant, a transition `A -> B`, a role, an idempotency key — or `— none: why` there are none",
	},
	{
		id: "contracts",
		title: "Contracts",
		rule: "a bullet each: type, payload, event or schema; or `— none: why`",
		specimen: "— none: no interface moves",
		legacy: ["Data & Interface Contracts"],
		refusal:
			"the types, payloads, events or schema this change settles, one bullet each — or `— none: why` nothing at the boundary moves",
	},
	{
		id: "risks",
		title: "Risks",
		rule: "each with `— guard:`, or `— none: why`",
		specimen: "— none: nothing to break",
		legacy: ["Edge Cases & Failure Modes"],
		refusal: "how it could go wrong and what would show it, or `— none: why`",
	},
	{
		id: "verification",
		title: "Done",
		rule: "`— keeps:`/`— reproduces:` first as `now → after`, then a `- [ ]` claim each, `— run: <the area's command>` or `— judged`",
		specimen: "— keeps: a → a\n\n- [ ] It shows — run: `bun test`\n- [ ] The page reads — judged",
		legacy: ["Definition of Done"],
		refusal: "the claims that show it is done, each `— run: `command`` or `— judged`",
	},
	{
		id: "steps",
		title: "Steps",
		rule: "one outcome each, `— gate:` each",
		specimen: "- One move — gate: judged",
		legacy: ["Execution Steps", "Approach"],
		refusal: "the steps, one outcome per top-level item",
	},
	{
		id: "files",
		title: "Files",
		composed: true,
		rule: "the marks' union; or `- ~ path`",
		specimen: "- ~ `a.ts`",
		legacy: ["File Changes"],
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
export const REQUIRED_SECTIONS: readonly string[] = SECTION_TABLE.filter(
	(row) => row.optional !== true && row.composed !== true,
).map((row) => row.title);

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
