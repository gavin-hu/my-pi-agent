/**
 * The document's vocabulary: the names a Markdown emitter writes, in one place.
 *
 * Three surfaces render one document — the review page draws it in the browser from a JSON island,
 * the browse page writes it on the server from a file, and a card's note reads it in a dialog — and
 * each kept its own copy of these names, so a page's sheet styled one document while two emitters
 * typed the other. The names live here, with {@link MARKDOWN_WALK_SHAPE} for a page that draws with
 * the walk and does not wear the review's wrapper. The browser cannot import this module (there is no
 * build step, `web-client.ts` serves JS-source bodies), so {@link MARKDOWN_SHAPE_MODULE_JS} is the
 * same object as the module it imports — one source, two hosts, and a suite that fails if either host
 * types a name again.
 *
 * **A line is not a width.** No emitter is handed one, and nothing here splits, folds or truncates a
 * source line: the renderer writes the scan's line whole, and whether a row folds is CSS's decision
 * alone — `components/prose.ts` states the fence's answer (a row folds at its spaces, and one with no
 * space in it scrolls) and the box prose reads in, while `components/code.ts` states the file body's
 * panel. A name here is a class or an id prefix, never a measurement.
 */
export const MARKDOWN_SHAPE = {
	/** The plan's per-block wrapper: the element a comment is anchored to. */
	block: { wrapper: "bf-block" },
	/** A table, the box that scrolls it, and the three alignment classes a cell can carry. */
	table: {
		frame: "md-table-frame",
		wrap: "md-table-wrap",
		align: { left: "md-left", center: "md-center", right: "md-right" },
	},
	/**
	 * A fence: the per-line span the review's highlighter copies into, a language tag's prefix, and the
	 * caption above a fence that declared one — the language, written by both hosts.
	 */
	fence: { line: "bf-code__line", languagePrefix: "language-", label: "md-fence-label" },
	/** A task list's item — one class for both states, because the drawn checkbox carries which — and its box. */
	task: { item: "task", check: "md-check" },
	/** A heading's anchor id, so a document's outline and its sections cannot disagree. */
	heading: { anchor: "s-" },
} as const;

/** The names the walk writes: every entry of {@link MARKDOWN_SHAPE} but a page's own block wrapper.
 *
 * A page that hands the walk a vocabulary hands it this one: `block.wrapper` is the review's — the
 * element its rail and its comment anchors hang off — and a page that does not wear it must not be
 * made to serve its rule.
 */
export const MARKDOWN_WALK_SHAPE = {
	table: MARKDOWN_SHAPE.table,
	fence: MARKDOWN_SHAPE.fence,
	task: MARKDOWN_SHAPE.task,
} as const;

/** {@link MARKDOWN_SHAPE} as the served module a page's spliced body imports. */
export const MARKDOWN_SHAPE_MODULE_JS = `export const shape = ${JSON.stringify(MARKDOWN_SHAPE)};\n`;
