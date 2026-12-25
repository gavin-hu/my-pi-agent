/**
 * Text and numbers as a renderer shows them, and the one way a function's body crosses into a
 * page's bundle: {@link pageSource}.
 *
 * No terminal access and no theme: these turn numbers and text into the short strings a renderer
 * shows. The page boundary lives here because a spliced body is a string the same callers print,
 * and its `*_JS` constants sit beside the functions they wrap. The sentences a refusal prints are
 * `copy.ts`, because a refusal is not formatting.
 */

import { homedir } from "node:os";
import { isAbsolute, posix, relative, win32 } from "node:path";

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
 * of its own with a leading underscore, and no body may write the `_x.member` form this eats —
 * a page reading the wrong value is the failure, not a ReferenceError, so nothing else would say so.
 *
 * The guard reads the whole source, a string literal included, because this rewrite does: a body
 * that needs to print such text builds it (`"_x" + ".member"`) rather than relying on a scan that
 * skipped quotes, which would bless the one form this still breaks.
 */
const NAMESPACE_READ = /(?<![\w$.])(_[A-Za-z$][\w$]*)\.([A-Za-z$][\w$]*)/g;

/** Names the transpiler declared inside a spliced body: never an import namespace. */
function localNames(source: string): ReadonlySet<string> {
	const names = new Set<string>();
	for (const match of source.matchAll(/\b(?:var|let|const)\s+([^;]+);/g)) {
		for (const part of (match[1] ?? "").split(",")) {
			const name = /^\s*(_[A-Za-z$][\w$]*)\s*(?:=|$)/.exec(part)?.[1];
			if (name !== undefined) names.add(name);
		}
	}
	return names;
}

/** A default import through one, whose local name the transpiler did not keep. */
const NAMESPACE_DEFAULT = /(?<![\w$.])_[A-Za-z$][\w$]*\.default\b/;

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
 * host (node, stripping types) keeps them.
 */
const HOLE = /__(?!PROTO__)[A-Z][A-Z0-9_]*__/;

/** The first hole `source` spells, if it spells one. */
export function holeIn(source: string): string | undefined {
	return HOLE.exec(source)?.[0];
}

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
 *
 * And a body may not spell a page's hole (`holeIn`): the host fills its own tokens, and a
 * token that arrives inside a body is text, which nothing fills again.
 *
 * A transpiler that downlevels an optional chain declares a temp like `var _ref;` and then reads
 * `_ref.call(...)` or `_ref.key` — a shape this rewrite would otherwise eat, leaving a bare
 * `call(...)` or `key` and a ReferenceError in the page. A body may not declare a leading-underscore
 * name, so any `_x` the body itself declares is the transpiler's temp and is left alone.
 */
export function pageSource(fn: (...args: never[]) => unknown): string {
	const source = String(fn);
	if (NAMESPACE_DEFAULT.test(source)) {
		throw new Error("a spliced body may not call a default import: declare the helper in the body's own module");
	}
	const hole = holeIn(source);
	if (hole !== undefined) {
		throw new Error(
			`a spliced body may not spell \`${hole}\`: the page's template fills that token, a body is not one`,
		);
	}
	const locals = localNames(source);
	return source
		.replace(NAMESPACE_CALL, "$1")
		.replace(NAMESPACE_READ, (whole, ident: string, member: string) => (locals.has(ident) ? whole : member));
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
 * Compact token count: `999`, `1.0k`, `12k`, `1.5M`, `12M`. `?` when not a
 * number. The `k` → `M` switch sits below a million so a count that would round
 * to `1000k` prints as `1.0M` instead.
 */
export function formatTokens(count: number): string {
	if (!Number.isFinite(count)) return "?";
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 999500) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

/**
 * An integer grouped with thousands separators (`999`, `8,000`, `42,478`).
 * Hand-rolled rather than `toLocaleString`, so a count is identical under any
 * locale and ICU build.
 */
export function formatCount(count: number): string {
	if (!Number.isFinite(count)) return "0";
	const sign = count < 0 ? "-" : "";
	const digits = Math.abs(Math.trunc(count)).toString();
	let out = "";
	for (let i = 0; i < digits.length; i++) {
		if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
		out += digits[i];
	}
	return sign + out;
}

/**
 * A list in a sentence: `a, b, or c`, or the same with `and`.
 *
 * One body, because a refusal that names the lanes a card may move to, one that names the
 * fields a contract needs, and one that names the lanes a tool accepts are the same
 * sentence, and a second copy drifts on the comma.
 */
/** The first few names, then a `+N` for the rest: `a, b, c +2`. */
export function namesOf(labels: readonly string[]): string {
	const head = labels.slice(0, 3).join(", ");
	return labels.length > 3 ? `${head} +${labels.length - 3}` : head;
}

export function listOf(entries: readonly string[], conjunction: "or" | "and" = "or"): string {
	if (entries.length === 0) return "nothing";
	if (entries.length === 1) return entries[0] ?? "nothing";
	return `${entries.slice(0, -1).join(", ")}, ${conjunction} ${entries[entries.length - 1]}`;
}

/**
 * Compact duration: `450ms`, `3.2s`, `1m05s`, `2h03m`. Non-finite or
 * negative input reads `0ms`, so a missing timestamp never prints `NaN`.
 */
export function formatDuration(ms: number): string {
	if (!Number.isFinite(ms) || ms < 0) return "0ms";
	if (ms < 1000) return `${Math.round(ms)}ms`;
	const seconds = ms / 1000;
	if (seconds < 60) return `${seconds.toFixed(1)}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m${String(Math.floor(seconds % 60)).padStart(2, "0")}s`;
	const hours = Math.floor(minutes / 60);
	return `${hours}h${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * A coarse age, the way a reader says it: `now`, `3m`, `2h`, `5d`.
 *
 * One rule for both surfaces that print an age — a card's offer in the transcript, and
 * the same card on the page — so one fact cannot read `2h ago` in a tool result and `3h`
 * on the page. Its source crosses as `FORMAT_AGE_JS`, and a spliced body may spell none of
 * `.replace`'s replacement patterns.
 */
export function formatAge(now: number, at: number): string {
	const seconds = Math.max(0, Math.round((now - at) / 1000));
	if (seconds < 45) return "now";
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return minutes + "m";
	const hours = Math.round(minutes / 60);
	if (hours < 24) return hours + "h";
	return Math.round(hours / 24) + "d";
}

/** {@link formatAge} as the page's bundle receives it. */
export const FORMAT_AGE_JS = pageSource(formatAge);

/**
 * An age as {@link formatAge} spells it, in the words a reader is told: `just now`, `3m ago`.
 *
 * It takes the age string rather than the two numbers because a page holds `formatAge` under the
 * name `ageText`; the body crosses as {@link AGE_WORDS_JS}, so it may call nothing but itself.
 */
export function ageWords(age: string): string {
	return age === "now" ? "just now" : age + " ago";
}

/** {@link ageWords} as the page's bundle receives it. */
export const AGE_WORDS_JS = pageSource(ageWords);

/** One unit an age may name, in milliseconds. */
const AGE_UNITS: Readonly<Record<string, number>> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/**
 * An age as a width in milliseconds: `30d`, `12h`, `90m`, `45s`, and nothing else.
 *
 * The spelling is parsed once for every door that reads one — the board's archive bound and a
 * shelf's `until`, and the bus's `clean` — while each door keeps its own sentence for a spec it
 * cannot read, because "nothing was swept" and "no mail was cleared" are two promises. A whole
 * number and one unit letter, so the spec a person mistypes is refused here rather than reaching
 * a sweep, and refused again before it could read as a card id. Zero is not an age: a sweep that
 * means everything says nothing at all. Value-only: a caller turns a width into a moment against
 * its own now.
 */
export function parseAge(spec: string): number | undefined {
	const match = /^([0-9]{1,6})([smhd])$/.exec(spec.trim().toLowerCase());
	if (match === null) return undefined;
	const unit = AGE_UNITS[match[2] ?? ""];
	const amount = Number(match[1]);
	if (unit === undefined || !Number.isInteger(amount) || amount <= 0) return undefined;
	return amount * unit;
}

/** `1 tool`, `3 tools`: a tool count with the right word. */
export function formatToolCount(count: number): string {
	const n = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
	return `${formatCount(n)} ${n === 1 ? "tool" : "tools"}`;
}

/**
 * `1 owner`, `2 owners`.
 *
 * Its source crosses as `PLURAL_JS`, so a spliced body may spell none of `.replace`'s replacement
 * patterns.
 */
export function plural(count: number, noun: string): string {
	return count + " " + noun + (count === 1 ? "" : "s");
}

/** {@link plural} as a page's bundle receives it: one wording for `1 card`, not two. */
export const PLURAL_JS = pageSource(plural);

/** {@link plural} as a served module export. */
export const PLURAL_MODULE_JS = moduleSource(plural);

/**
 * A body bounded to `limit` characters, the ellipsis included, so the answer never exceeds what the
 * caller allowed — a cap is a cap, whether it is a 200-character preview or a 4,000-character
 * message. Counted in characters rather than terminal columns: `tui/fit.ts`'s `clip` measures
 * columns, and every caller here bounds prose against a number of characters.
 */
export function clipText(text: string, limit: number): string {
	if (text.length <= limit) return text;
	return `${text.slice(0, limit - 1)}…`;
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

/** {@link pathRef} as a served module export. */
export const PATH_REF_MODULE_JS = moduleSource(pathRef);

/**
 * A tail bounded to `maxChars`: the end of the joined lines, with the truncation
 * flag. The header and the truncation suffix belong to the caller, because each
 * surface says something different about where the rest of the output lives.
 */
export function boundedTail(lines: readonly string[], maxChars: number): { text: string; truncated: boolean } {
	const body = lines.join("\n");
	if (body.length <= maxChars) return { text: body, truncated: false };
	return { text: body.slice(body.length - maxChars), truncated: true };
}

/**
 * Replace terminal control characters (including ESC and the C1 block) with
 * spaces, keeping `\n` and `\t` for callers that render multi-line text.
 *
 * On its own this is not the boundary for a one-line surface: it leaves the
 * newlines, tabs, and space runs a caller meant to remove. Use
 * {@link sanitizeLine} for text that must not escape a single line.
 */
export function stripControlChars(text: string): string {
	return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, " ");
}

/**
 * Collapse newlines, tabs, and runs of spaces so text stays on one line.
 *
 * Layout only — this is deliberately *not* the terminal boundary: it leaves
 * control characters (ESC, BEL, the C1 block) untouched. That makes it the
 * right helper for trusted text and for text whose ANSI styling the caller
 * wants to keep, such as a themed status chip. For model-, file-, or
 * network-authored text, use {@link sanitizeLine}.
 */
export function sanitize(text: string): string {
	return text
		.replace(/[\r\n\t]/g, " ")
		.replace(/ +/g, " ")
		.trim();
}

/**
 * The boundary for untrusted, single-line text: neutralize control characters
 * (so an ANSI/OSC escape from a page title, a filename, a stored note, or a
 * prompt can never reach a widget or the terminal), then collapse the result to
 * one line.
 *
 * Call this *before* applying a theme colour, so the styled string is what the
 * renderer sees and nothing has to re-sanitize it.
 */
export function sanitizeLine(text: string): string {
	return sanitize(stripControlChars(text));
}

/** A string read as one sanitized line; any other value reads empty. */
export function lineOf(value: unknown): string {
	return typeof value === "string" ? sanitizeLine(value) : "";
}

/** Longest untrusted line kept for display; longer lines are clipped. */
export const MAX_OUTPUT_LINE = 200;

/** ESC-introduced sequences: OSC, CSI, and single-character escapes. */
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const CSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const OTHER_ESC = /\u001b[@-Z\\-_]/g;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * The boundary for one line of **program output**: a log file, a child's
 * stdout, a tailed file.
 *
 * Stronger than {@link sanitizeLine}, which strips control characters but leaves
 * the printable tail of an ANSI sequence behind. This removes whole OSC, CSI,
 * and single-character escapes first, then resolves carriage returns the way a
 * terminal would (keep the text after the last `\r`, so progress rewrites
 * collapse to their final state), squeezes whitespace, and clips the result.
 *
 * The escape-stripping has to happen before the control-character pass: once
 * ESC has become a space, the rest of the sequence is ordinary text.
 */
export function sanitizeUntrustedLine(raw: string, maxLength: number = MAX_OUTPUT_LINE): string {
	const withoutAnsi = raw.replace(OSC, "").replace(CSI, "").replace(OTHER_ESC, "");
	const afterCr = withoutAnsi.slice(withoutAnsi.lastIndexOf("\r") + 1);
	const cleaned = afterCr.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
	return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

/** {@link sanitizeUntrustedLine} for a block of output, one entry per line. */
export function sanitizeUntrustedText(raw: string, maxLength: number = MAX_OUTPUT_LINE): string[] {
	return raw.split("\n").map((line) => sanitizeUntrustedLine(line, maxLength));
}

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
 * The separators a path may arrive with, taken from `node:path` rather than typed.
 *
 * `base/path.ts` owns the package's spelling rule; this module cannot import it — it is the floor that
 * module stands on — so the two characters come from the same place, spelled the same way.
 */
const PATH_SEPARATORS = [win32.sep, posix.sep] as const;

/** `value` in the POSIX spelling this package prints, without leaving the floor. */
function posixSpelling(value: string): string {
	return PATH_SEPARATORS.reduce((out, separator) => out.split(separator).join(posix.sep), value);
}

/**
 * A working directory as the bar prints it: `~` under home, `..` outside it.
 *
 * The prefix is an anchor, not a walk: `~` says the tail is below the home this session shortens
 * against, and `..` says it is somewhere else and the whole path follows. Nothing counts levels, so a
 * path above home never prints a chain of `..` a reader has to add up, and a tail that loses a leading
 * segment loses exactly that segment — the prefix keeps meaning the same thing at every width.
 *
 * `shortenPath` owns the home match (boundary-correct, separators normalized) and the spelling is the
 * one `base/path.ts` prints, so both platforms answer the same string. `home` is a parameter rather than the process's
 * own: a renderer is handed the home it draws against.
 */
export function placePath(cwd: string, home: string | undefined): string {
	if (cwd === "") return "";
	const path = home === undefined ? posixSpelling(cwd) : posixSpelling(shortenPath(cwd, home));
	if (path === "~" || path.startsWith("~/")) return path;
	const tail = path.replace(/^\/+/, "");
	return tail === "" ? ".." : `../${tail}`;
}

/**
 * The same place as forms, widest first: one leading segment dropped per step, tail kept.
 *
 * A path's informative end is its tail — the directory the session is actually in — so a bar that runs
 * out of columns spends the head, and these forms are exactly the ladder `Segment.forms` already
 * understands. The prefix never changes between forms, which is what makes a narrow bar still read as
 * one place rather than a clipped string.
 *
 * `[]` is "nothing to draw": an empty cwd has no cell.
 */
export function placeForms(cwd: string, home: string | undefined): string[] {
	const place = placePath(cwd, home);
	if (place === "") return [];
	if (place === "~" || place === "..") return [place];
	const underHome = place.startsWith("~/");
	const head = underHome ? "~" : "..";
	const segments = (underHome ? place.slice(2) : place.slice(3)).split(posix.sep).filter(Boolean);
	if (segments.length === 0) return [head];
	return segments.map((_, at) => `${head}/${segments.slice(at).join("/")}`);
}

/**
 * {@link shortenPath} as the page's bundle receives it.
 *
 * The page hands its own `home` down from the snapshot ({@link BoardView}), so the default
 * above never runs where `homedir` is not defined.
 */
export const SHORTEN_PATH_JS = pageSource(shortenPath);

/**
 * How a path is drawn on a call line: the short spelling a reader can hold, never a different path.
 *
 * A call line renders the argument the model wrote, so every row pays the checkout's whole prefix and
 * buys nothing — the reader is already in that repository. Three spellings, in the order that makes one
 * shortest: under `root` (the session's effective cwd, so a worktree row names the worktree's own file)
 * relative; under `home` `~`-shortened, which is {@link shortenPath}'s rule and `file-read`'s before this
 * became one body; anything else as given, because a path outside both has no shorter true spelling and
 * a `../..` chain would read worse than the path itself.
 *
 * Nothing resolves: the caller's cwd is already the session's effective one, and a display rule that
 * asked the filesystem would answer differently from the tool that ran with it.
 */
export function displayPath(path: string, root: string, home?: string): string {
	if (path === "" || !isAbsolute(path)) return path;
	if (root !== "") {
		const rel = relative(root, path);
		if (rel === "") return ".";
		if (!rel.startsWith("..") && !isAbsolute(rel)) return rel.split(win32.sep).join(posix.sep);
	}
	return shortenPath(path, home);
}

/** A compact byte size for a listing or a report: `68 B`, `12.4 kB`, `1.5 MB`. */
export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["kB", "MB", "GB", "TB"];
	let value = bytes;
	let index = -1;
	do {
		value /= 1024;
		index++;
	} while (value >= 1024 && index < units.length - 1);
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[index]}`;
}

/**
 * A line as a terminal prints it: a command's markdown span loses its backticks, and every other
 * span is left exactly as it was written.
 *
 * The backtick is the model channel's mark, so a string keeps its mark at the source and a
 * terminal edge is where it goes. Only a span that opens with `/` is unmarked: `--why`, `all:true`
 * and a glob keep their punctuation, because to a person reading a terminal they are prose, not markup.
 */
export function plainDoor(line: string): string {
	return line.replace(/`(\/[^`]*)`/g, "$1");
}
