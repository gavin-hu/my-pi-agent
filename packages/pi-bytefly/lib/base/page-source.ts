/**
 * How a function's body crosses into a page's bundle: the splice boundary.
 *
 * A body is text a page receives, so nothing in it is rewritten for the page's scope: it may
 * reference only its own declarations and the names the page scope provides. The two entry points
 * emit that text either bare ({@link pageSource}) or as a served module's declaration
 * ({@link moduleSource}), and both refuse a body that spells a page's unfilled token.
 */

/**
 * A page's hole: a name wrapped in double underscores, which is the one shape a body must never
 * spell. (Said that way round because this module splices, so the tree's own scan reads it as a
 * builder and would report a spelled-out token here as a hole.)
 *
 * A body crosses into a host as text, and the host's own tokens are filled before it arrives, so
 * a token inside a body is a hole nothing can fill. Nothing reads it as a hole either: it is
 * served as written, or — what the board's page did — refused after assembly under the *host's*
 * name, because the scan that catches it reads the host's source. The case that produced it was a
 * comment, and no `bun` suite sees one: `bun` strips a body's comments out of `String(fn)` and the
 * host (node, stripping types) keeps them. `scripts/page-source-holes.test.ts` scans declaration
 * text from source with comments intact so that case fails the gate rather than a browser page.
 */
const HOLE = /__(?!PROTO__)[A-Z][A-Z0-9_]*__/;

/** The first hole `source` spells, if it spells one. */
export function holeIn(source: string): string | undefined {
	return HOLE.exec(source)?.[0];
}

/**
 * A function's source as a page receives it, unchanged.
 *
 * Bodies are written to reference only their own declarations and the names their page scope
 * provides; no namespace rewriting happens here. A body that spells a page's hole (`holeIn`) is
 * refused: the host fills its own tokens, and a token that arrives inside a body is text nothing
 * fills again.
 */
export function pageSource(fn: (...args: never[]) => unknown): string {
	const source = String(fn);
	const hole = holeIn(source);
	if (hole !== undefined) {
		throw new Error(
			`a spliced body may not spell \`${hole}\`: the page's template fills that token, a body is not one`,
		);
	}
	return source;
}

/**
 * A function's source as a served module exports it: {@link pageSource} under an `export`.
 *
 * A page that imports its kit instead of splicing it needs the same bodies as a module's own
 * top-level declarations, and the only thing a bundle and a module disagree about is that one
 * keyword. Writing it here keeps the two renderings of one body next to the reason they are
 * the same text, so a page that changes between them changes once.
 *
 * Only a declaration can carry it: an arrow or a class has no name to export, and a source that
 * already says `export` would be served as `export export`. Both are refused at load rather
 * than served as a file that is a syntax error no static check in this repo reads.
 */
export function moduleSource(fn: (...args: never[]) => unknown): string {
	const source = pageSource(fn);
	if (!/^(?:async\s+)?function[\s*]/.test(source)) {
		throw new Error(
			"a served module exports a function declaration: an arrow, a class or a named binding has no `export ` to add",
		);
	}
	return `export ${source}`;
}

/**
 * Fill a page source's holes with the bodies it carries, in the order given.
 *
 * The replacement is a function rather than a string, so a body's `$&`/`$'` text is
 * inserted literally instead of interpreted as a `String.replace` pattern.
 */
export function fillSource(source: string, fills: readonly (readonly [token: string, value: string])[]): string {
	return fills.reduce((text, [token, value]) => text.replace(token, () => value), source);
}
