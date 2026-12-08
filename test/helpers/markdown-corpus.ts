/**
 * One document, written once, rendered twice: the sources two hosts must agree on.
 *
 * The point of the corpus is that it is *the document's*, not either host's: every source here is
 * Markdown a plan or a README holds, and every construct it uses is one both hosts claim to draw —
 * headings, paragraphs, the shared inline grammar, fences with and without an info string, an
 * aligned table, a task list, a quote holding a fence, a nested and an ordered run, and one fence
 * line too long to fold. A construct only one host draws is not silent here: it is a row of
 * {@link EXPECTED_DIFFS}, with the reason it is allowed to differ.
 *
 * Inline stays inside `lib/shared/markdown/inline.ts`'s grammar on purpose. Browse's own inline
 * reader knows references, images, `~~del~~` and character references; the shared body does not, and
 * that parity is a card of its own — so a source that used one would report a difference this corpus
 * is not the place to decide. When that card lands, its constructs move here and its row in
 * `EXPECTED_DIFFS` goes.
 */

/** One source the corpus renders through both hosts. */
export interface CorpusSource {
	/** A short name, used as the case's label. */
	name: string;
	/** The document, as a plan or a README would write it. */
	source: string;
	/** Why the source is in the corpus: the construct it puts under the comparator. */
	why: string;
}

/** A fence line with no break opportunity in it at all, so a fold has nowhere to land. */
const RUN = "x".repeat(5000);

/** Every source the two hosts must render the same document from. */
export const CORPUS: readonly CorpusSource[] = [
	{
		name: "the heading ladder",
		source: [
			"# One",
			"",
			"A paragraph under the first.",
			"",
			"## Two",
			"",
			"### Three",
			"",
			"And one under the third.",
		].join("\n"),
		why: "a level is the document's, and a lost one reorders an outline",
	},
	{
		name: "a paragraph of the shared inline grammar",
		source: [
			"A `code span`, **a strong run**, *an emphasised one*, and [a link](https://example.com/doc).",
			"",
			"A bare URL — https://example.com/bare — is linked by both.",
		].join("\n"),
		why: "one inline grammar for two hosts, and one link policy",
	},
	{
		name: "fences with and without an info string",
		source: ["```ts", "const retries = 3;", "```", "", "```", "npm run check", "```"].join("\n"),
		why: "a fence is a fence, and its info string is not its content",
	},
	{
		name: "an aligned table",
		source: [
			"| Step | Owner | Proof |",
			"| :--- | :---: | ---: |",
			"| `scan` | lib | 3 cases |",
			"| draw | **both** | a corpus |",
		].join("\n"),
		why: "a table's cells are the document's, and its frame is the page's",
	},
	{
		name: "a task list",
		source: ["- [x] one done", "- [ ] one open", "- a plain item"].join("\n"),
		why: "a task box is drawn by both, and the item's text is beside it",
	},
	{
		name: "a quote that holds a fence",
		source: ["> A quoted sentence.", ">", "> ```sh", "> npm run check", "> ```"].join("\n"),
		why: "a quote splits into blocks again, and a fence inside it stays one",
	},
	{
		name: "a nested run and an ordered one",
		source: ["- a parent", "  - a nested item", "", "3. third", "4. fourth"].join("\n"),
		why: "the review draws an item per block and browse one run, so a run folds",
	},
	{
		name: "a fence line with nowhere to fold",
		source: ["```text", RUN, "second row", "```"].join("\n"),
		why: "a row leaves an emitter whole: the fold is CSS's, at whatever width",
	},
];

/** A difference the two hosts are allowed to keep, and who owns closing it. */
export interface ExpectedDiff {
	/** What differs, in one line. */
	what: string;
	/** Which host draws the other thing. */
	host: "browse" | "review";
	/** Why it is allowed to stand: the card that closes it, or the reason it never will. */
	why: string;
}

/**
 * The differences the corpus does not decide — named, so a divergence is never silence.
 *
 * A row here is a *choice*: the reading part of the comparator skips what it names, so a new
 * difference fails the suite instead of being absorbed into this list.
 */
export const EXPECTED_DIFFS: readonly ExpectedDiff[] = [
	{
		what: "a reference link, a shortcut reference, or an image",
		host: "browse",
		why: "browse resolves reference definitions and renders images; the shared inline body does not, and inline parity is a card of its own",
	},
	{
		what: "strikethrough, and a named or numeric character reference",
		host: "browse",
		why: "the same card as the row above: browse's inline reader is richer than the shared one until they are merged",
	},
	{
		what: "raw HTML in a document",
		host: "browse",
		why: "the review's body has no HTML sink at all — a sanitized raw block is browse's server-side allowance, never a client one",
	},
	{
		what: "a plan row: `bf-row`, `data-primitive`, and its two cells",
		host: "review",
		why: "a claim/proof row is the plan's own primitive; browse renders a pipe row as a table, so the row is asserted on the review's side alone",
	},
	{
		what: "a heading's anchor id, and a page's own wrapper around a block",
		host: "browse",
		why: "an id serves the page's outline and a wrapper serves its rail; neither is the document, and the comparator compares blocks rather than ids",
	},
];

/**
 * The block a plan's row notation becomes once the plan's shape rules have read it: two cells and
 * the primitive that names them.
 *
 * Built here rather than imported from the plan's document layer, because a corpus fixture is the
 * document's input, not plan's reader — and because a helper that reached into an extension would
 * be the boundary this tree spends a suite refusing.
 */
export const BY_MARK_ROW = {
	start: 0,
	end: 0,
	kind: "row",
	lines: ["| + | src/x.ts |"],
	primitive: "by-mark",
	rowCells: ["+", "src/x.ts"],
} as const;
