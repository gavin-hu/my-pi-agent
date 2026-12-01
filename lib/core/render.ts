/**
 * How a helper reaches a served page, and how a path reads: `pageSource` splices a function's
 * body into a bundle, and `shortenPath`/`pathRef` are the two spellings of a path a surface
 * prints.
 *
 * The splice is here rather than in `text.ts` because a page has no import graph: the body
 * crosses as source, so a constant named `*_JS` is a copy of that body and belongs beside the
 * rule that makes one. Everything here is pure, and `homedir` is the only platform call.
 */

import { homedir } from "node:os";

/**
 * A call through a module namespace, the shape the host's transpiler writes: `(0, _mod.member)`.
 *
 * The `(0, …)` wrapper is the transpiler's alone — nothing a body is written with produces one —
 * so this form is safe to rewrite wherever it appears.
 */
const NAMESPACE_CALL = /\(0, _[A-Za-z$][\w$]*\.([A-Za-z$][\w$]*)\)/g;

/**
 * The same namespace read as a value rather than called: `_mod.member`.
 *
 * This one cannot be told from the body's own name: a `_cache.value` written by the body reads
 * exactly the same, and the rewrite would leave `value` behind. So a spliced body names nothing
 * of its own with a leading underscore, and `test/spliced-bodies.test.ts` fails a body that
 * writes the `_x.member` form this eats — a page reading the wrong value is the failure, not a
 * ReferenceError, so nothing else would say so.
 *
 * The guard reads the whole source, a string literal included, because this rewrite does: a body
 * that needs to print such text builds it (`"_x" + ".member"`) rather than relying on a scan that
 * skipped quotes, which would bless the one form this still breaks.
 */
const NAMESPACE_READ = /(?<![\w$.])_[A-Za-z$][\w$]*\.([A-Za-z$][\w$]*)/g;

/** A default import through one, whose local name the transpiler did not keep. */
const NAMESPACE_DEFAULT = /(?<![\w$.])_[A-Za-z$][\w$]*\.default\b/;

/**
 * A function's source as a page's bundle receives it.
 *
 * The body is JavaScript on its own there: a fragment splices the helper's *body*, under its
 * own name, because a page has no import graph. The host loads an extension through a
 * transpiler, though, and it rewrites a call to an *imported* binding into a member of that
 * module's namespace — `sameWord(a, b)` arrives as `(0, _sessionLabel.sameWord)(a, b)` — so
 * a body written in one module and spliced from another called a name the page never has:
 * `_sessionLabel is not defined`, on the first paint, with every static check green, because
 * `bun`'s transpiler leaves the call site alone.
 *
 * So the member is written back to the name it exports, in both forms a body can use. A
 * default import cannot be named back — the transpiler keeps only `_mod.default` — and a body
 * that needs one belongs with it, so that is refused at load rather than served as a page that
 * throws on the first click.
 */
export function pageSource(fn: (...args: never[]) => unknown): string {
	const source = String(fn);
	if (NAMESPACE_DEFAULT.test(source)) {
		throw new Error("a spliced body may not call a default import: declare the helper in the body's own module");
	}
	return source.replace(NAMESPACE_CALL, "$1").replace(NAMESPACE_READ, "$1");
}

/**
 * How a reference to lines reads: `path:12`, or `path:12-30` when it names a span, then ` (old)` or
 * ` (new)` when the caller names the side the diff drew it on.
 *
 * A span is two numbers on one side of a diff, so one spelling has to serve the page's dialog, the
 * notice it sends and the tool that reads it back — a review that named its span three ways would be
 * three chances to disagree. It crosses into the page's bundle as {@link PATH_REF_JS}, so the bar,
 * the dialog and a thread label read the body the notice and the tool print rather than a copy of it.
 */
export function pathRef(rel: string, line: number, endLine?: number, side?: "new" | "old"): string {
	return `${rel}:${line}${endLine === undefined ? "" : `-${endLine}`}${side === undefined ? "" : ` (${side})`}`;
}

/** {@link pathRef} as the review page's bundle receives it. */
export const PATH_REF_JS = pageSource(pathRef);

/**
 * Replace a home-directory prefix with `~`, matching at a path boundary so
 * `/home/bob` does not shorten `/home/bobby`. Separators are normalized to `/`
 * so a Windows home (`C:\Users\x`) still matches a forward-slash path and the
 * result reads uniformly in the UI.
 *
 * `home` defaults to the real home directory; pass one explicitly to keep a
 * renderer deterministic (and testable) against an injected home — which is also
 * what the page does, since `homedir` does not exist in a browser.
 *
 * {@link SHORTEN_PATH_JS} splices this body into the page's bundle, so it may spell
 * none of `.replace`'s replacement patterns.
 */
export function shortenPath(path: string, home: string = homedir()): string {
	const normalized = path.replace(/\\/g, "/");
	const root = home.replace(/\\/g, "/").replace(/\/+$/, "");
	if (!root) return normalized;
	if (normalized === root) return "~";
	return normalized.startsWith(root + "/") ? "~" + normalized.slice(root.length) : normalized;
}

/**
 * {@link shortenPath} as the page's bundle receives it.
 *
 * The page hands its own `home` down from the snapshot ({@link BoardView}), so the default
 * above never runs where `homedir` is not defined.
 */
export const SHORTEN_PATH_JS = pageSource(shortenPath);
