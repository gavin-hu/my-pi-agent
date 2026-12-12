/**
 * The line bans: what a test file may not do, and what shipped source may not do.
 *
 * One engine, two lists. A `*.test.ts` may not reach for `mock.module`, a real timer, the wall clock,
 * a padding assertion, or a theme double of its own — each has a helper. Extension, `lib/` and
 * `scripts/` source may not carry a `TODO`, a suppression comment, an `any`, a commented-out
 * statement, a hand-typed separator, or a vocabulary glyph typed where an import belongs.
 *
 * A line opts out of one ban with an `allow:<name>` comment on that line or in the comment block
 * directly above it, when the matched text is genuine content rather than a shortcut.
 */

import { win32 } from "node:path";
import { GLYPH_SEQUENCES, GLYPH_SPECS, GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { allowsAt } from "../../helpers/comments.ts";
import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/**
 * The two backslashes a separator escape is written with, and the one on either side that would make
 * a longer run — the fixture that *shows* the pattern is one string deeper, so it is not a
 * conversion. The separator comes from `node:path`, so the ban spells none.
 */
const ESCAPE = win32.sep.repeat(4);
const ONE = win32.sep.repeat(2);
const NOT_LONGER = `(?<!${ONE})${ESCAPE}(?!${ONE})`;
const TYPED_PAIR = new RegExp(`replaceAll\\(\\s*["'\`]${NOT_LONGER}["'\`]`);

/** One line ban: what it is called, how a line matches it, and what to do instead. */
interface Ban {
	name: string;
	matches: (line: string) => boolean;
	reason: string;
}

/**
 * A native path converted to the POSIX spelling by hand, where `lib/base/path.ts`'s
 * `posixPath` owns that conversion for the whole package.
 *
 * A character class holding both separators (`[\\/]`) is deliberately not matched: it is the "either
 * separator" idiom, correct on every platform, and folding those is a refactor rather than a red case.
 */
const TYPED_SEPARATOR: Ban = {
	name: "hand-typed separator",
	matches: (line) => TYPED_PAIR.test(line),
	reason: "use posixPath() from lib/base/path.ts, or join() the segments",
};

/**
 * `any` in a suite is a double that stops checking: a fake still answers a member that moved and
 * nothing fails. `test/`'s own helpers are the seams and the doubles, so the scan reaches the suites
 * over shipped code, which is where a host interface moves under a fake.
 */
const ANY_BAN: Ban = {
	name: "any",
	matches: (line) => /\bas\s+any\b|:\s*any\b|<any>/.test(line),
	reason: "name the host type, or `Partial<Iface>`/`Pick<>` on the interface; one helper owns the double",
};

/** The bans a suite may not break. */
const TEST_BANS: readonly Ban[] = [
	{
		name: "mock.module",
		matches: (line) => /\bmock\.(module|restore)\s*\(/.test(line),
		reason: "use createFakePi or add a seam",
	},
	{
		name: "process.env write",
		matches: (line) =>
			/\bprocess\.env\s*(?:\.[A-Za-z_]\w*|\[\s*[^\]]+\s*\])\s*=(?!=)|\bdelete\s+process\.env\s*(?:\.[A-Za-z_]\w*|\[\s*[^\]]+\s*\])/.test(
				line,
			),
		reason: "use test/helpers/env.ts",
	},
	{
		name: "real timer",
		matches: (line) => /\bset(Timeout|Interval)\s*\(/.test(line),
		reason: "use settle() from test/helpers/process.ts",
	},
	{
		name: "wall clock",
		matches: (line) => /\bDate\.now\s*\(|\bnew\s+Date\s*\(/.test(line),
		reason: "inject makeClock() from test/helpers/clock.ts",
	},
	{
		name: "padding assertion",
		matches: (line) => /\b(?:toBe|toEqual|toContain|toMatch)\s*\(\s*[`"'][^`"'\n]* {3,}[`"'\n]*[`"']/.test(line),
		reason: "assert fields/width/order, not column padding",
	},
	{
		name: "local theme double",
		matches: (line) => /\bfg\s*:/.test(line),
		reason: "use fakeTheme from test/helpers/fakes.ts",
	},
	ANY_BAN,
	{
		// A double is the one place a moved interface can hide: `as unknown as` skips every member, so a
		// fake that still answers the old shape typechecks forever. The ban reads what the cast names — a
		// runtime interface — because honest `as unknown as` casts live in test files.
		name: "interface-cast",
		matches: (line) => /\bas\s+unknown\s+as\s+[A-Za-z_$][\w$]*Runtime\b/.test(line),
		reason: "declare the double against the interface (`Partial<Iface>`, or a `Pick<>`), so a moved member fails here",
	},
	TYPED_SEPARATOR,
];

/** The glyphs the vocabulary declares `prose` or `ascii` are left out: no scan can tell them from a sentence. */
const GLYPH_CHARS: readonly string[] = [
	...Object.entries(GLYPH_SPECS)
		.filter(([, facts]) => facts.prose !== true && facts.ascii !== true)
		.map(([name]) => GLYPHS[name as keyof typeof GLYPHS]),
	...GLYPH_SEQUENCES.spinner.frames,
];

/** A comment may illustrate a glyph; it draws nothing. */
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;

/** A vocabulary glyph typed by hand where an import belongs. */
const GLYPH_BAN: Ban = {
	name: "glyph",
	matches: (line) => !COMMENT_LINE.test(line) && GLYPH_CHARS.some((char) => line.includes(char)),
	reason: "import it from lib/surface/tui/glyphs.ts",
};

/**
 * Surfaces that draw a browser page or a CSS rule rather than a terminal cell. A mark inside
 * `content:"\u25b8"` is a font glyph: it spends no column and agrees with no vocabulary.
 */
const WEB_SURFACE: readonly string[] = [
	"lib/surface/web/",
	"lib/surface/page/",
	"extensions/team/view/",
	"extensions/codebase/view/review/",
	"extensions/codebase/view/browse/html",
	"extensions/codebase/view/browse/styles",
	"extensions/plan/web/web-",
];

/**
 * The capability that produced a wider bind: an address handed to the page server, and the
 * vocabulary of the LAN listener that used to lend a review one.
 *
 * A `.listen(` ban cannot be green here: the shipped-source list reaches `extensions/`, `lib/`
 * and `scripts/`, and `extensions/job` binds a unix socket and its daemon on purpose. What this
 * names instead is what #1452 deleted — `serveHttp` carrying a `host`, and the two names a
 * re-added seam has to import — so a page cannot widen its own reach without a red line. The
 * line matcher cannot see a call wrapped across lines; there the type is the brace, because
 * `ServeOptions` has no `host` left to pass.
 */
const NON_LOOPBACK_BIND: Ban = {
	name: "non-loopback bind",
	matches: (line) =>
		/\bserveHttp\s*\(\s*\{[^}]*\bhost\s*:/.test(line) || /\b(?:SharedListener|lanAddresses)\b/.test(line),
	reason: "serveHttp binds 127.0.0.1; a page opens one address on this machine (#1452)",
};

/** The bans shipped source breaks. */
const SOURCE_BANS: readonly Ban[] = [
	{
		name: "todo",
		matches: (line) => /\b(?:TODO|FIXME|HACK|XXX)\b/.test(line),
		reason: "do it, or file a card on the board",
	},
	{
		name: "suppression",
		matches: (line) => /@ts-(?:ignore|expect-error|nocheck)|biome-ignore|eslint-disable/.test(line),
		reason: "fix the type or the rule, or state the exception in a comment",
	},
	{
		name: "any",
		matches: (line) => /\bas\s+any\b|:\s*any\b|<any>|\bany\[\]/.test(line),
		reason: "use unknown at the boundary, or name the host type",
	},
	{
		// Prose comments are not code: these are the shapes a commented-out statement takes, and
		// `// for the duration of a call` is the case they must not match.
		name: "commented-code",
		matches: (line) =>
			/^\s*\/\/\s*(?:const|let|var|return|import|export|function|class|interface|enum|await)\b/.test(line) ||
			/^\s*\/\/\s*(?:if|for|while|switch)\s*\(/.test(line) ||
			/^\s*\/\/\s*\}/.test(line),
		reason: "delete it; git has the version that worked",
	},
	TYPED_SEPARATOR,
	GLYPH_BAN,
	NON_LOOPBACK_BIND,
];

/** One file's bans: the glyph case skips its own owner and the browser surfaces. */
function bansFor(path: string): readonly Ban[] {
	const owns = path === "lib/surface/tui/glyphs.ts" || WEB_SURFACE.some((prefix) => path.startsWith(prefix));
	return owns ? SOURCE_BANS.filter((ban) => ban !== GLYPH_BAN) : SOURCE_BANS;
}

/** Every file one directory set holds, by suffix. A root is package-relative, wherever the package sits. */
function filesUnder(tree: Tree, roots: readonly string[], filters: (path: string) => boolean): string[] {
	return tree
		.paths()
		.filter((path) => roots.some((root) => insideOf(tree, path).startsWith(root)))
		.filter(filters);
}

/** Lines in `path` that match one of `bans`, as `path:line: alert (reason)`. */
function scanBans(tree: Tree, path: string, bans: readonly Ban[]): string[] {
	const lines = (tree.text(path) ?? "").split("\n");
	const violations: string[] = [];
	lines.forEach((line, index) => {
		for (const ban of bans) {
			if (allowsAt(lines, index, `allow:${ban.name}`)) continue;
			if (ban.matches(line)) violations.push(`${path}:${index + 1}: ${ban.name} (${ban.reason})`);
		}
	});
	return violations;
}

export const conventions: Law = {
	id: "conventions",
	why: "a suite uses the doubles and seams instead of the clock, the env or a mock, and shipped source carries no TODO, suppression, `any`, commented-out code, hand-typed separator or re-typed glyph",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		// A ban that matches nothing would make its whole sweep vacuous, which is the failure these
		// two self-cases exist to refuse.
		if (!ANY_BAN.matches("const ctx = fakeCtx() as any;"))
			problems.push("the `any` ban matches nothing: every suite would pass regardless");
		if (!GLYPH_BAN.matches(`text: "${GLYPHS.check} done"`))
			problems.push("the glyph ban matches nothing: every source would pass regardless");
		if (!NON_LOOPBACK_BIND.matches("lan ??= await serveHttp({ host: address, ports: [0] });"))
			problems.push("the bind ban matches no call carrying a host: a second listener would pass");
		if (!NON_LOOPBACK_BIND.matches("import type { SharedListener } from './mount.ts';"))
			problems.push("the bind ban matches no LAN vocabulary: a re-added seam would pass");
		if (NON_LOOPBACK_BIND.matches("const server = await serveHttp({ ports: [0] });"))
			problems.push("the bind ban matches a loopback call: every page server would red");

		const suites = filesUnder(tree, ["extensions/", "lib/"], (path) => path.endsWith(".test.ts"));
		const sources = filesUnder(
			tree,
			["extensions/", "lib/", "scripts/"],
			(path) => path.endsWith(".ts") && !path.endsWith(".test.ts"),
		);
		if (suites.length === 0 || sources.length === 0)
			problems.push("the walk found no suite or no source, so both sweeps prove nothing");
		for (const path of suites) problems.push(...scanBans(tree, path, TEST_BANS));
		for (const path of sources) problems.push(...scanBans(tree, path, bansFor(insideOf(tree, path))));
		return problems;
	},
	broken(tree: Tree): Tree {
		// A placeholder in shipped source: the shortcut the ban exists to refuse.
		return withFiles(tree, {
			"extensions/a/thing.ts": "export const value = 1; // TODO: name it\nexport const other = value;\n",
		});
	},
};
