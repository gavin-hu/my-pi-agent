/**
 * The plan's contract, written once: the sections a plan owes, and what a missing one costs.
 *
 * Four surfaces teach it — the always-on tool description, the per-turn planning prompt, the
 * refusal `write` hands back, and the review's gap row above the document — and each reads these
 * rows instead of spelling a copy. A section added, renamed or retired is one line.
 *
 * All eight are required and none is merely "expected": a heading a review only hopes for is a
 * prompt a writer skips and a gap the reader then works through. Where a section may honestly say
 * nothing, its own rule says so — `— none: why` — which is a statement a reviewer can read, not an
 * absence they have to interpret.
 *
 * The table sits inside `doc/` rather than in a leaf of its own: the parser's modules are already
 * in the entry's static graph, so naming this table from the entry costs no module against
 * `test/dependencies.test.ts`'s budget — and the table is what the parser's sections are for.
 *
 * Value-only: the caller brings the body.
 */

import { FENCE, hasSection, itemsOf, lineAttributeOf, scanDoc, sectionRange, sectionText } from "./scan.ts";
import type { PlanDocument, PlanPromise } from "./projections.ts";

/** One section a plan owes, and what a missing one earns from the reviewer. */
export interface SectionRule {
	/** The heading a plan writes, without its hashes: `## Outcome`. */
	title: string;
	/** What the section is for, in the words the refusal a missing one names. */
	refusal: string;
	/** What the section does, in the words a surface that describes it uses: the goal, the todo list. */
	note?: string;
	/**
	 * Another spelling a plan this build did not write may hold, read as this section.
	 *
	 * One rename is enough to need it: the step list was `## Approach` before `## Steps`, and the
	 * stored plans that say so are signed, with their approvals keyed by the old heading. A legacy
	 * spelling is read and never written — `write` names the title.
	 */
	legacy?: readonly string[];
}

/**
 * The sections a plan owes, in the order a reviewer settles them.
 *
 * Eight, all required, and none merely "expected": a heading a review only hopes for is a prompt
 * a writer skips and a gap the reader then works through, which is the boilerplate this table
 * exists to refuse. The order is the reviewer's, not the writer's — the claim, the constraint,
 * the boundary, the delta, the risks, the proof, the steps, the tree — and it is fixed, so the
 * same reader meets the same one twice. Everything a writer has to say grows underneath: a
 * surface is a `###` under `## Changes`, a kind of work is a key on `## Verification`, a fact is
 * a bullet.
 */
export const SECTION_RULES: readonly SectionRule[] = [
	{
		title: "Outcome",
		refusal: "one paragraph: what lands, and what this deliberately does not",
		note: "the claim; it becomes the session goal",
	},
	{ title: "Context", refusal: "why now, what exists, and what else was on the table" },
	{ title: "Not doing", refusal: "what this deliberately leaves out" },
	{
		title: "Changes",
		refusal:
			"one `###` per surface the change has, each naming its files (`— files: ~ a.ts · + b.ts`) and stating its medium in a line of its own, or `— list: why bullets carry it`",
		note: "one `###` per surface; the set is the writer's",
	},
	{ title: "Risks", refusal: "how it could go wrong and what would show it, or `— none: why`" },
	{
		title: "Verification",
		refusal: "the claims that show it is done, each `— run: `command`` or `— judged`",
		note: "a claim each, ending `— run: <the area's command>` or `— judged`; the close answers these",
	},
	{
		title: "Steps",
		legacy: ["Approach"],
		refusal: "the steps, one outcome per top-level item",
		note: "one outcome per top-level item; these become the todo list",
	},
	{
		title: "File changes",
		refusal: "a marked line per file — `+` added, `~` changed, `−` removed — then the path",
		note: "one line per file; the close compares it with the merge",
	},
];

/** Sections a review cannot be held without: `write` refuses a plan missing one. */
export const REQUIRED_SECTIONS: readonly string[] = SECTION_RULES.map((rule) => rule.title);

/** One section's row, by title. */
export function sectionRule(title: string): SectionRule | undefined {
	return SECTION_RULES.find((rule) => rule.title === title);
}

/** Every required section as its heading, with what it does when it has a note: `` `## Outcome` (the claim; …) ``. */
function owedSections(): string {
	return SECTION_RULES.map((rule) =>
		rule.note === undefined ? `\`## ${rule.title}\`` : `\`## ${rule.title}\` (${rule.note})`,
	).join(", ");
}

/** The planning prompt's lines: the contract a planner is held to, in the order it needs it. */
export function contractBullets(): string[] {
	return [
		"- The plan is a document, and its promise is its sections: pass `title` and `content`, never `outcome`, `checks`, `not_doing` or `alternatives` — each is refused and names the section to write instead.",
		`- \`content\` owes ${owedSections()}.`,
	];
}

/** The same contract as one sentence, for the always-on tool description. */
export function contractSentence(): string {
	return (
		"`write` saves the plan as markdown over a ledger. A plan owes these sections, in this order, each refused by name when missing: " +
		`${SECTION_RULES.map((rule) => `\`## ${rule.title}\``).join(", ")}. ` +
		"The promise is the document, so `outcome`, `checks`, `not_doing` and `alternatives` are refused — write the section."
	);
}

/** The required sections a plan body does not hold. */
export interface SectionGaps {
	/** Titles `write` refuses a plan without. */
	required: string[];
}

/**
 * The gaps a review names, derived from the sections the body holds.
 *
 * Derived, never stored: a gap is a fact about the file as it reads now, so a hand-added
 * `## Risks` clears it with no tool write, and a section renamed is a gap again.
 */
export function sectionGaps(body: string): SectionGaps {
	return { required: SECTION_RULES.filter((rule) => !holdsSection(body, rule)).map((rule) => rule.title) };
}

/**
 * Whether a body holds a section, in the spelling this build writes or one a stored plan kept.
 *
 * The one rule both readers of the table ask: a gap is a section nobody wrote, and an order is a
 * sequence of the sections that are there — so a plan whose step list still says `## Approach` is
 * neither missing a section nor out of order, while the words a writer is given name `## Steps`.
 */
function holdsSection(body: string, rule: SectionRule): boolean {
	return hasSection(body, rule.title) || (rule.legacy ?? []).some((title) => hasSection(body, title));
}

/**
 * A `## File changes` line: the marker, then the path — backticked, or the first run of non-space.
 *
 * Both forms are read because the refusal, the contract row and the page all say "then the path",
 * and three voices that never name the markup cannot require it (#1434). A path with a space is
 * backticked; a bare one stops where the space is, which is the one caveat the form carries.
 */
const FILE_MARK = /^[-*+]\s+`?([+~−-])`?\s+(?:`([^`]+)`|([^\s`]+))/;

/** A line that opens with a marker and names nothing after it: the path is what it lacks. */
const MARKER_ONLY = /^[-*+]\s+`?([+~−-])`?\s*$/;

/** The keys a `## Verification` first line may open with, and what each declares. */
export const KIND_KEYS = ["keeps", "reproduces"] as const;

/** The work a plan declares, or undefined for a plan that declares nothing — a feature. */
export type PlanKind = (typeof KIND_KEYS)[number];

/** A claimed reading and the reading it must become: the pair a reviewer compares. */
export interface Readings {
	/** What the command or the case shows now. */
	before: string;
	/** What it must show once the plan has landed. */
	after: string;
}

/**
 * The two readings a kind line carries, split on the arrow a person types.
 *
 * `→` is the frame's, and `->` is what a keyboard produces when the habit wins; both are read, and
 * a side that is blank is not a reading. This is the whole of what is checked in a kind line's
 * value: whether the reading is honest is the reviewer's question, never a parser's.
 */
export function readingsOf(value: string | undefined): Readings | undefined {
	if (value === undefined) return undefined;
	const at = value.search(/→|->/);
	if (at < 0) return undefined;
	const before = value.slice(0, at).trim();
	const after = value
		.slice(at)
		.replace(/^(→|->)/, "")
		.trim();
	return before === "" || after === "" ? undefined : { before, after };
}

/**
 * The kind a plan declares, and the line that declared it.
 *
 * The first non-blank line of `## Verification` — the section that already holds proof — so a fix
 * or a refactor costs no heading at all: a key, a pair of readings, and the checks below it. A
 * plan whose first line is a claim declares nothing, which is the default every stored plan has.
 */
export function kindOf(body: string): { kind: PlanKind; readings: Readings } | undefined {
	const first = firstLineOf(body, "Verification");
	if (first === undefined) return undefined;
	const attribute = lineAttributeOf(first);
	if (attribute === undefined) return undefined;
	const kind = KIND_KEYS.find((key) => key === attribute.key);
	if (kind === undefined) return undefined;
	const readings = readingsOf(attribute.value);
	return readings === undefined ? undefined : { kind, readings };
}

/**
 * The media a surface's change can be drawn in, in the design skill's names.
 *
 * One list, because three readers quote it: the refusal a writer sees, the review's row, and the
 * page. `skills/design/references/shape.md` is the source — a name that changes there changes here
 * in the same commit, or the test that names the list fails.
 */
export const MEDIA = [
	"component-graph",
	"sequence",
	"frame",
	"action-table",
	"protocol-delta",
	"record",
	"page-outline",
] as const;

/** The medium a surface says it is drawn in: its `— medium:` attribute, lowercased, or undefined. */
export function mediumOf(text: string): string | undefined {
	for (const line of text.split("\n")) {
		const attribute = lineAttributeOf(line.trim());
		if (attribute?.key === "medium") return attribute.value?.toLowerCase();
	}
	return undefined;
}

/** Whether a surface holds a drawing: a fence opened with `text`, which a code quote is not. */
export function hasDrawing(text: string): boolean {
	return text.split("\n").some((line) => {
		const fence = FENCE.exec(line);
		return fence !== null && line.slice(fence[0].length).trim().toLowerCase() === "text";
	});
}

/**
 * Whether a surface says how it is shown: a medium, a drawing of it, the line that bullets carry the
 * change, or `— none: why` for a surface the change does not touch.
 */
function statesHow(text: string): boolean {
	if (mediumOf(text) !== undefined) return true;
	if (hasDrawing(text)) return true;
	for (const line of text.split("\n")) {
		const attribute = lineAttributeOf(line.trim());
		if (attribute?.key === "list" || attribute?.key === "none") return true;
	}
	return false;
}

/**
 * Every surface's own claim, as a reviewer reads it: a medium that is not one of the seven, or a
 * medium claimed with no drawing under it.
 *
 * A lie is always a row, in any file: no stored plan claims a medium, so this lights nothing up
 * that was written before the rule.
 */
export function surfaceProblems(body: string): string[] {
	const problems: string[] = [];
	for (const surface of subsectionsOf(body, "Changes")) {
		const medium = mediumOf(surface.text);
		if (medium === undefined) continue;
		if (!(MEDIA as readonly string[]).includes(medium)) {
			problems.push(`\`### ${surface.title}\`: \`— medium: ${medium}\` is not a medium: ${MEDIA.join(", ")}`);
			continue;
		}
		if (!hasDrawing(surface.text)) {
			problems.push(
				`\`### ${surface.title}\` says \`— medium: ${medium}\` and draws nothing: a \`text\` fence is the sketch`,
			);
		}
	}
	return problems;
}

/**
 * The first surface that states neither how it is shown nor why bullets are enough — the write
 * path's rule, and only the write path's.
 *
 * It is not a review row: every plan written before the rule says nothing about a medium, and a
 * review that asked would light up the whole store for a rule it predates.
 */
export function missingMedium(body: string): string | undefined {
	for (const surface of subsectionsOf(body, "Changes")) {
		if (statesHow(surface.text)) continue;
		return `\`### ${surface.title}\` states how it is shown — on a line of its own under the \`###\`, never in the heading: \`— medium: <${MEDIA.join(" | ")}>\` with a \`\`\`text fence under it, or \`— list: why bullets carry the change\`, or \`— none: why\``;
	}
	return undefined;
}

/**
 * Whether a section holds something a reviewer can look at: a list, a fenced block, a capture, or
 * the one line that says there is nothing to look at.
 *
 * The distinction is the frame's whole point — a surface a change touches is *shown* — so a
 * paragraph standing in for a sketch is the one thing `## Changes` refuses. Prose around the
 * structure is free: a subsection may say whatever it likes beside the block that carries it.
 */
function hasStructure(text: string): boolean {
	if (itemsOf(text).length > 0) return true;
	return text.split("\n").some((line) => {
		if (FENCE.test(line)) return true;
		if (/^\s*!\[/.test(line)) return true;
		return lineAttributeOf(line)?.key === "none";
	});
}

/**
 * What a body says that its own shape cannot carry, section by section, in the order a reader
 * meets it.
 *
 * Four rules live here rather than in the composer, because the review reads them too: `## Outcome`
 * holds the claim, every surface under `## Changes` shows something, every line of `## File changes`
 * names a file and what happens to it, and `## Risks` is either a risk or the line that says there is
 * none. Each message names the thing to fix, since that is the whole cost of a refusal.
 *
 * The Outcome rule is first among the four because the claim is what every other section is read
 * against — and what the session goal is set from — so a body whose Outcome says nothing is the one
 * problem a writer should fix before the rest.
 */
export function sectionProblems(body: string): string[] {
	const problems: string[] = [];

	const order = orderProblem(body);
	if (order !== undefined) problems.push(order);

	// The claim, and the one section with no `— none` escape: a plan may not honestly claim nothing,
	// and `planObjective` would fall back to the H1, setting the session goal from the plan's title
	// (`tools/approve.ts:147`). A section that is not there earns the missing-section refusal instead,
	// and a claim that merely mentions the word is a claim: only a line that is the escape alone counts.
	const claim = firstLineOf(body, "Outcome");
	const escape = claim === undefined ? undefined : lineAttributeOf(claim);
	if (hasSection(body, "Outcome") && (claim === undefined || (escape?.key === "none" && escape.text === ""))) {
		problems.push("`## Outcome` is empty: one paragraph — what lands, and what this deliberately does not");
	}

	const first = firstLineOf(body, "Verification");
	const declared = first === undefined ? undefined : lineAttributeOf(first);
	if (declared !== undefined && (KIND_KEYS as readonly string[]).includes(declared.key)) {
		// A key with no pair is the one refusal this line earns: the readings are what a reviewer
		// compares, and an empty side is a comparison against nothing.
		if (readingsOf(declared.value) === undefined) {
			problems.push(
				`\`— ${declared.key}:\` names both readings: what it shows now, \`→\`, and what it must show after`,
			);
		}
	}

	const surfaces = subsectionsOf(body, "Changes");
	if (surfaces.length === 0) {
		problems.push(
			"`## Changes` holds no `###`: one per surface the change has, each stating its medium and drawing it, or `— list: why bullets carry it`",
		);
	}
	for (const surface of surfaces) {
		if (hasStructure(surface.text)) continue;
		problems.push(`\`### ${surface.title}\` shows nothing: a fenced sketch, a list, or \`— none: why\``);
	}
	problems.push(...surfaceProblems(body));

	const files = sectionText(body, "File changes");
	for (const item of files === undefined ? [] : itemsOf(files)) {
		if (isFileLine(item)) continue;
		problems.push(
			MARKER_ONLY.test(`- ${item.raw}`)
				? "`## File changes` line `—` names no file: the path follows the marker, `- ~ src/a.ts` or with the path backticked"
				: "`## File changes` has a line with no marker and path: `- ~ src/a.ts` — `+` added, `~` changed, `−` removed, then the path",
		);
	}
	if (files !== undefined && itemsOf(files).length === 0 && !hasStructure(files)) {
		problems.push("`## File changes` names no file: a marked line each, or `— none: why`");
	}

	// Two spellings of one list: the section a writer typed, and the marks on the surfaces. A
	// refine can leave both, so a review that silently preferred one would hide the disagreement
	// from the only reader who can settle it.
	const written = writtenFiles(body);
	const marked = markedFiles(body);
	if (written.length > 0 && marked.length > 0) {
		const onlyWritten = written.filter((path) => !marked.some((file) => file.path === path));
		const onlyMarked = marked.filter((file) => !written.includes(file.path));
		if (onlyWritten.length > 0 || onlyMarked.length > 0) {
			problems.push(
				`\`## File changes\` and the surfaces' \`— files:\` marks disagree: ${[
					...(onlyWritten.length === 0 ? [] : [`only the section: ${onlyWritten.join(", ")}`]),
					...(onlyMarked.length === 0 ? [] : [`only the marks: ${onlyMarked.map((file) => file.path).join(", ")}`]),
				].join("; ")}`,
			);
		}
	}

	const risks = sectionText(body, "Risks");
	if (risks !== undefined && !hasStructure(risks)) {
		problems.push("`## Risks` states no risk: a bullet each, or `— none: why`");
	}

	return problems;
}

/** Whether one `## File changes` item says what happens to which file. */
function isFileLine(item: { raw: string }): boolean {
	return FILE_MARK.test(`- ${item.raw}`);
}

/** One file a surface named, and the surface that named it. */
export interface MarkedFile {
	/** `~` changed, `+` added, `−` removed: the markers `## File changes` takes too. */
	mark: string;
	/** Root-relative path, as the surface wrote it. */
	path: string;
	/** The `###` heading of the surface that named it. */
	surface: string;
}

/** One entry of a `— files:` value: a marker, then a bare or backticked path. */
const FILE_MARK_ITEM = /^([+~−-])\s+(?:`([^`]+)`|(\S+))$/;

/**
 * The files one surface names, from its `— files:` attribute: `~ a.ts · + b.ts`.
 *
 * The line is the surface's own body, beside the `— medium:` that says how the change is drawn, so
 * a surface states its change and the files it lands in one place. A path with a space is
 * backticked; the marker is the one `## File changes` takes, so the section composed from these is
 * the marks with nothing added.
 */
export function filesMarkOf(text: string): Array<{ mark: string; path: string }> {
	const files: Array<{ mark: string; path: string }> = [];
	for (const line of text.split("\n")) {
		const attribute = lineAttributeOf(line.trim());
		if (attribute?.key !== "files" || attribute.value === undefined) continue;
		for (const part of attribute.value.split("·")) {
			const item = FILE_MARK_ITEM.exec(part.trim());
			if (item === null) continue;
			const path = item[2] ?? item[3];
			if (path !== undefined && path !== "") files.push({ mark: item[1] ?? "~", path });
		}
	}
	return files;
}

/**
 * Every file the plan's surfaces name, with the surface that named it, in path order.
 *
 * Path order rather than surface order, because this is what `## File changes` is composed from:
 * the same marks have to compose the same section however the writer ordered the change, and the
 * close's deviation names one of these by path.
 */
export function markedFiles(body: string): MarkedFile[] {
	const files: MarkedFile[] = [];
	for (const surface of subsectionsOf(body, "Changes")) {
		for (const file of filesMarkOf(surface.text)) files.push({ ...file, surface: surface.title });
	}
	return files.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * The paths a plan's `## File changes` section names, in file order.
 *
 * The close compares this with the merge's own list, so what a plan promised to touch and what it
 * actually touched are the same fact told twice — the prediction is signed with its section, the
 * record is written beside it. A plan this build wrote carries its files on the surfaces, and the
 * section is composed from those marks, so the fallback is for a file written by hand or refined
 * before the composition: the written section wins while it says anything.
 */
export function declaredFiles(body: string): string[] {
	const written = writtenFiles(body);
	return written.length > 0 ? written : markedFiles(body).map((file) => file.path);
}

/** The paths a written `## File changes` section names, in file order. */
function writtenFiles(body: string): string[] {
	const section = sectionText(body, "File changes");
	if (section === undefined) return [];
	return itemsOf(section)
		.map((item) => {
			const match = FILE_MARK.exec(`- ${item.raw}`);
			return match?.[2] ?? match?.[3] ?? "";
		})
		.filter((path) => path !== "");
}

/**
 * A landing's difference from the list its plan declared, as one deviation, or undefined when the
 * two agree — or when the plan declared nothing to compare.
 *
 * Named paths on both sides, because "a deviation" a person cannot act on is a line they learn to
 * skip: the sentence says which files the landing added and which the plan never touched.
 *
 * `surfaces` is the plan's own marks, and passing it — even empty — is what makes the row answer
 * "who promised this": the surface that named the path, or the fact that no surface did. A caller
 * that leaves it out gets the bare paths, which is what a plan written before the marks earns.
 */
export function filesDeviation(
	declared: readonly string[],
	landed: readonly string[],
	sha: string,
	surfaces?: readonly MarkedFile[],
): { section: string; did: string; because: string } | undefined {
	if (declared.length === 0) return undefined;
	const undeclared = landed.filter((path) => !declared.includes(path));
	const untouched = declared.filter((path) => !landed.includes(path));
	if (undeclared.length === 0 && untouched.length === 0) return undefined;
	/** A path, and the surface that named it when the plan's marks were read. */
	const named = (path: string): string => {
		if (surfaces === undefined) return path;
		const surface = surfaces.find((file) => file.path === path);
		return `${path} (${surface === undefined ? "no surface claimed it" : `promised by ### ${surface.surface}`})`;
	};
	const parts = [
		undeclared.length === 0
			? ""
			: `landed ${undeclared.length} file(s) the plan did not declare: ${undeclared.map(named).join(", ")}`,
		untouched.length === 0
			? ""
			: `left ${untouched.length} file(s) of the plan untouched: ${untouched.map(named).join(", ")}`,
	].filter((part) => part !== "");
	return { section: "File changes", did: parts.join("; "), because: `the diff of merge ${sha.slice(0, 7)}` };
}

/**
 * The argv that names the files a landing touched.
 *
 * `-m` because a merge carries no diff without it: `git show --name-only` on a `--no-ff` merge
 * prints nothing, which is how a close came to record every declared file as untouched (#1416).
 * `--first-parent` because a landing's delta is its first parent's — the other parent is the trunk
 * as it stood, so a conflict resolution that pulled a trunk file in is not the card's own work.
 */
export function LANDING_FILES_ARGV(sha: string): string[] {
	return ["show", "-m", "--first-parent", "--name-only", "--format=", sha];
}

/** The first non-blank line of a section, trimmed, or undefined when the section is not there. */
function firstLineOf(body: string, title: string): string | undefined {
	return (sectionText(body, title) ?? "")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line !== "");
}

/**
 * The order a plan reads in, when a body breaks it.
 *
 * Only the sections the body holds are compared, so a plan missing one earns the missing-section
 * refusal instead of a second complaint about order. The order is the reviewer's, and it is fixed,
 * which is what lets a reader who has read one plan read the next one the same way.
 */
function requiredTitleOf(heading: string): string | undefined {
	const wanted = heading.toLowerCase();
	return SECTION_RULES.find(
		(rule) =>
			rule.title.toLowerCase() === wanted || (rule.legacy ?? []).some((title) => title.toLowerCase() === wanted),
	)?.title;
}

function orderProblem(body: string): string | undefined {
	const present = scanDoc(body)
		.headings.filter((heading) => heading.level === 2)
		.map((heading) => ({
			title: requiredTitleOf(heading.title),
			line: heading.line,
		}))
		.filter((entry): entry is { title: string; line: number } => entry.title !== undefined);

	for (let at = 1; at < present.length; at += 1) {
		const earlier = present[at - 1];
		const here = present[at];
		if (earlier === undefined || here === undefined) continue;
		if (REQUIRED_SECTIONS.indexOf(here.title) >= REQUIRED_SECTIONS.indexOf(earlier.title)) continue;
		return `\`## ${here.title}\` comes after \`## ${earlier.title}\`: a plan reads ${REQUIRED_SECTIONS.map((title) => `## ${title}`).join(", ")}`;
	}
	return undefined;
}

/**
 * The `###` subsections of one `##` section: where each starts and what it holds.
 *
 * The step list is the other reader that runs on through a deeper heading; this one is the same
 * question of a text whose subsections are the point rather than a grouping of it.
 */
function subsectionsOf(body: string, title: string): Array<{ title: string; text: string }> {
	const scan = scanDoc(body);
	const range = sectionRange(body, title, { throughDeeper: true });
	if (range === undefined) return [];
	const heads = scan.headings.filter((head) => head.line > range.start && head.line < range.end && head.level === 3);
	return heads.map((head, at) => {
		const end = heads[at + 1]?.line ?? range.end;
		return { title: head.title, text: scan.lines.slice(head.line + 1, end).join("\n") };
	});
}

/**
 * The gaps a schema-2 plan leaves, as rows the review draws above the document.
 *
 * A gap is a fact about the file as it reads now, derived on every draw: a hand-added `## Risks`
 * clears its row with no tool write. A missing *required* section cannot reach a review — the write
 * refuses it — so it is drawn here only for a file edited outside the tool, and says so.
 *
 * Schema 1 has no sections to be missing, and its promise is the block the bands already draw, so
 * this answers nothing for it.
 */
export function gapBands(document: PlanDocument): BandLine[] {
	const gaps = sectionGaps(document.body);
	return [
		...gaps.required.map((title) => ({ kind: "gap" as const, text: `\`## ${title}\` is required and missing` })),
		...sectionProblems(document.body).map((text) => ({ kind: "gap" as const, text })),
	];
}

/** A rendered band line: the text, and what kind of prompt it came from. */
export interface BandLine {
	kind: "outcome" | "check" | "run" | "exclusion" | "alternative" | "over" | "because" | "gap";
	text: string;
	/** The 0-based item, for the kinds that have one. */
	index?: number;
}

/**
 * The bands a review shows for a promise: one line per item, in the order a person judges them.
 *
 * The promise is the document's, derived from its sections, so these are the rows a field note
 * anchors to — the vocabulary a comment names its row by.
 *
 * A command is its own row under the claim it would prove, and an alternative is three rows — the
 * choice, the approach it was chosen over, and the reason — so a reader meets each as its own fact
 * rather than as one line a surface has to clip.
 */
export function bands(promise: PlanPromise): BandLine[] {
	const lines: BandLine[] = [{ kind: "outcome", text: promise.outcome }];
	promise.checks.forEach((check, index) => {
		lines.push({ kind: "check", text: check.claim, index });
		if (check.run !== undefined) lines.push({ kind: "run", text: check.run, index });
	});
	for (const item of promise.not_doing) lines.push({ kind: "exclusion", text: item });
	promise.alternatives.forEach((alternative, index) => {
		lines.push({ kind: "alternative", text: alternative.chose, index });
		// The rejected approach and its reason are rows of their own: one concatenated string put
		// the `because` past the end of whatever column a surface had left.
		if (alternative.over !== undefined) lines.push({ kind: "over", text: alternative.over, index });
		lines.push({ kind: "because", text: alternative.because, index });
	});
	return lines;
}
