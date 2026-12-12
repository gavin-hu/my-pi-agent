/**
 * The merge subject a card earns, and the words a release reads back out of it.
 *
 * Derived rather than supplied, because a landed sha cannot be repaired: a title is already the
 * sentence about what moved, and the paths already name the surface a reader looks for. The subject
 * states that once — `merge(<scope>): <title> (#<id>)` — and its trailing id is the board's
 * declaration grammar, which `landing.ts` reads to name a landing no merge can carry (#440, #1070).
 *
 * The landing writes no changelog: a release derives that section from the cards it landed, and
 * reads the same two facts here — {@link landScope} and {@link landTitle} — so one sentence is
 * spelled in one place whichever surface asks for it.
 *
 * Pure: paths in, words out, no git and no filesystem, so the landing keeps its commands and this
 * keeps the reading. It moved out of `land.ts` when the bullet arrived and took the verb past its
 * 600-line bar; the bullet has gone, and the words stayed because the subject still earns them.
 */

import { lastSegment, posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";

/**
 * A card's title often opens with its scope — `board:`, or the `docs(board):` a typed title uses.
 *
 * It is read twice and must mean one thing both times: `landSubject` strips it so the subject
 * states the scope once, and `landScope` takes it as the scope when the paths name no extension.
 */
const TITLE_SCOPE = /^([\w-]+\([^)]*\)|[\w-]+):\s*/;

/** The one area that is a module: `lib/` is every shared helper's address, not a surface a reader opens. */
const MODULE_AREA = "lib";

/** The extension a path names: `extensions/<name>/<file>`, or the bare directory `extensions/<name>`. */
const EXTENSION_PATH = /^extensions\/([^/]+)(?:\/|$)/;

/** The extension a path names, if it names one. */
function extensionOf(path: string): string | undefined {
	return EXTENSION_PATH.exec(path)?.[1];
}

/**
 * A working directory, never a surface: a card is edited *inside* `.pi/worktrees/<name>`, so that
 * hint rides its `paths` for the write boundary and not for a reader.
 */
function isWorkingDir(path: string): boolean {
	return path === ".pi" || path.startsWith(".pi/");
}

/**
 * Whether a hint names a directory: it stands for every file under it, where a hint naming one file
 * is a single vote. A card's directory hints carry no extension, which is what this reads.
 */
function isDirHint(path: string): boolean {
	return !lastSegment(path).includes(".");
}

/** A path's top-level directory, or `undefined` for a file at the repository root. */
function topOf(path: string): string | undefined {
	const [top, ...rest] = path.split("/");
	return rest.length === 0 ? undefined : top;
}

/** The documentation a reader keeps beside the code: a card whose subject is one of these is `docs` work. */
const DOCS_ROOT = new Set(["CONTRIBUTING.md", "README.md", "README.zh-CN.md"]);

/**
 * The area a path names: its top-level directory, unless that is `extensions` — a container, not an
 * area — or, for a file at the repository root, `docs` when that file is documentation.
 *
 * `package.json` and `CHANGELOG.md` name no area on purpose. Both ride another card's work: the
 * manifest is bumped beside the code it describes, and the changelog bullet rides every card, so
 * either one answering would let a rider outvote the work it accompanies. #932 is what the table is
 * for — `CONTRIBUTING.md`'s roster, with `test/gates/rules/drift.ts` holding its word ceiling, landed
 * `merge(test)` because the one test file was the only path with a directory to name.
 */
function areaOf(path: string): string | undefined {
	const top = topOf(path);
	if (top !== undefined) return top === "extensions" ? undefined : top;
	return DOCS_ROOT.has(path) ? "docs" : undefined;
}

/**
 * The surface a path names when it is not `name`'s: another extension, or a top-level area other
 * than `lib`. The shared tree, the extension's own page, and a root file are part of the card's
 * work, so they are not something else.
 */
function namedElsewhere(path: string, name: string): string | undefined {
	const other = extensionOf(path);
	if (other !== undefined) return other === name ? undefined : other;
	const top = topOf(path);
	if (top === undefined || top === "lib" || path === `docs/extensions/${name}.md`) return undefined;
	return top;
}

/**
 * The scope a card earns: the one extension its paths name, else the one its title names, else
 * the area its first path is in, else `board`.
 *
 * Paths win, because a card that moves a module and its extension is the extension's work (#853
 * was `merge(plan)` with `lib/mode-state.ts` among its paths) — but only when that extension is
 * where the card's work is. It holds while the paths in it are not outnumbered by the paths that
 * name something else, an area other than `lib` or a second extension, and a tie stays with the
 * extension. #931 is what the count is for: one corrected docstring in another extension's suite,
 * against three `docs/` paths, landed `merge(wechat)` over a card that changed no wechat
 * behaviour, and a landed sha cannot be repaired. `lib/`, the extension's own page
 * (`docs/extensions/<name>.md`), and a root file never count against it.
 *
 * The title is next, because a card whose work lives in `lib/` names no extension at all and its
 * title already says which surface it belongs to — `#868` would otherwise land `merge(board)`
 * under a `session-bus:` title. The area is the rung after that (`docs`, `test`), and `lib` is the
 * one area it may not settle: a card whose work is all shared helpers names no surface, so
 * `landScopeProblem` refuses its landing rather than let it write `merge(lib)` — #1028's subject
 * and bullet both said `lib`, and neither can be repaired. `board` is left for a card that names
 * nothing, which is the one case where the door's own name is the only one left.
 *
 * A path is data: `posixPath` normalises the spelling before anything reads it, so one card earns
 * one scope whatever machine typed it, and a bare `extensions/<name>` counts as that extension
 * because a card whose paths are directories names it just as clearly as one whose paths are files.
 * That hint is the surface rather than one vote in the count above: it names every file under it,
 * so no list of riders outvotes it — #1183's `extensions/plan` stood for 34 changed files and lost
 * 1-to-4 to four doc and asset paths, landing `merge(docs)` over a plan feature. The directory is the
 * fact, not the exact name: a hint one level down — `extensions/bytefly/panel` — names every file under
 * it just the same, and #1330 landed `merge(test)` because the count rung read it as one vote and four
 * doc paths outvoted it. A hint naming a file under the extension stays one vote.
 *
 * A path under `.pi/` is dropped before any rung reads it, because it is the worktree a card is
 * edited in rather than a surface: the write boundary needs the hint in `paths`, and no reader
 * opens it. #1234 landed `merge(.pi)` because a hint answered the area rung and, counted as an
 * area other than `lib`, outnumbered the extension's own files.
 *
 * One reading serves both halves of the door: {@link readScope} answers the ladder, the surfaces the
 * paths name and the prefix the title carries, so {@link landScopeProblem} refuses from facts the
 * derivation already collected rather than from a string it has to recognise back (`#1277`).
 */
export function landScope(card: Pick<Card, "title" | "paths">): string {
	return readScope(card).scope;
}

/** What a card's record says about its surface: one reading, so the ladder and the door agree. */
interface ScopeReading {
	/** The scope a subject would carry, by the ladder above. */
	scope: string;
	/** The extensions the paths name, once each, in the order the card lists them. */
	surfaces: string[];
	/** The surface the title opens with, when it opens with one. */
	titled: string | undefined;
}

function readScope(card: Pick<Card, "title" | "paths">): ScopeReading {
	const paths = card.paths.map(posixPath).filter((path) => !isWorkingDir(path));
	const names = paths.map(extensionOf).filter((name): name is string => name !== undefined);
	// First-seen order: a refusal names the surfaces in the order the card's own record lists them.
	const surfaces = [...new Set(names)];
	const titled = TITLE_SCOPE.exec(card.title)?.[1];
	const [first] = surfaces;
	if (first !== undefined && surfaces.length === 1) {
		// A `test/` ledger rides a card that changes the extension's OWN code, and is the work of one
		// that does not: no such code plus a root ledger is a sweep, whatever else the card touches.
		const own = paths.some((path) => extensionOf(path) === first && !path.endsWith(".test.ts"));
		const ledger = paths.filter((path) => areaOf(path) === "test").length;
		if (own || ledger === 0) {
			const elsewhere = paths.filter(
				(path) => namedElsewhere(path, first) !== undefined && !(own && areaOf(path) === "test"),
			).length;
			// A hint that names a directory under the extension stands for every file under it, so it is the
			// surface rather than one vote in this count: #1183's `extensions/plan` stood for 34 changed files
			// and lost 1-to-4 to its riders, while #931's `extensions/wechat/boundary.test.ts` was one file.
			// The directory can sit below the root: #1330's `extensions/bytefly/panel`.
			const hint = `extensions/${first}`;
			const whole = paths.some((path) => path === hint || (path.startsWith(`${hint}/`) && isDirHint(path)));
			if (whole || names.length >= elsewhere) return { scope: first, surfaces, titled };
		}
	}

	const area = paths.map(areaOf).find((named) => named !== undefined);
	return { scope: titled ?? area ?? "team", surfaces, titled };
}

/** The sentence every refusal ends with, because no refusal has run a command. */
const NOTHING_MOVED = "then land again: nothing was fetched or merged.";

/**
 * Why a card that names two extensions and no surface of its own cannot be landed.
 *
 * The retitle is the only remedy: the hint that repairs a helper-only card cannot, because a third
 * extension leaves the surfaces disagreeing exactly as two did.
 */
function surfacesRefusal(surfaces: string[]): string {
	const named = surfaces.map((name) => `\`${name}\``).join(", ");
	return `this card names more than one surface — ${named} — and its title names none, so its scope would be whichever path is listed first, and a landed subject cannot be repaired. Retitle it \`<surface>: <what moved>\`, naming the one the work serves, ${NOTHING_MOVED}`;
}

/** Why a card whose work is all shared helpers cannot be landed, with the two remedies that work for it. */
function moduleRefusal(scope: string): string {
	return `this card names no surface: its scope would be \`${scope}\`, and a bullet's scope names the surface a reader looks for, never the module it happens to live in. Retitle it \`<surface>: <what moved>\` — the surface it serves, \`board\`, \`tui\`, \`session-bus\` — or add the \`extensions/<surface>/\` path the work lives under, ${NOTHING_MOVED}`;
}

/**
 * Why a card cannot be landed, or `undefined` when it names a surface.
 *
 * Both refusals come from the one reading above, and both run before a command, because a landed
 * subject cannot be repaired. A card whose work is all shared helpers names no surface: a bullet's
 * scope names the surface a reader looks for, never the module a change happens to live in
 * (`CONTRIBUTING.md`, "Commit format"), and `lib/` is every helper's address — `#1028` landed
 * `merge(lib)` that way, bullet to match. A card whose paths name two extensions and whose title
 * names none is refused for the same reason one rung earlier: the area rung would hand back
 * whichever area came first in its `paths`, so `#1277`'s `lib/session` earned `lib` while the same
 * card with its `docs/extensions/session-bus.md` listed first would have landed `merge(docs)`.
 * The `extensions/<surface>/` hint that repairs a helper-only card cannot repair that one, because
 * a third extension leaves the surfaces disagreeing exactly as two did, so its one remedy is the
 * retitle (`#868`) both refusals already name. `docs` and `test` are left alone — a documented root
 * file and a sweep both name what a reader opens, and `#932`'s fix depends on the second — which is
 * why the refusal stops where one extension does.
 */
export function landScopeProblem(card: Pick<Card, "title" | "paths">): string | undefined {
	const { scope, surfaces, titled } = readScope(card);
	if (surfaces.length > 1 && titled === undefined) return surfacesRefusal(surfaces);
	if (scope !== MODULE_AREA) return undefined;
	return moduleRefusal(scope);
}

/**
 * The merge subject a card earns: `merge(<scope>): <title> (#<id>)`.
 *
 * Derived rather than supplied, because a landed sha cannot be repaired: a title is already the
 * sentence about what moved, and the one `scope:` prefix a title often carries is dropped so the
 * subject states it once.
 */
/**
 * A card's title as a landing states it: the one `scope:` prefix dropped, whitespace collapsed.
 *
 * Exported because the release reads it too: a changelog bullet is this sentence with its first
 * word lowercased, so the two surfaces cannot come to spell a card two ways.
 */
export function landTitle(card: Pick<Card, "title">): string {
	return card.title.replace(TITLE_SCOPE, "").replace(/\s+/g, " ").trim();
}

export function landSubject(card: Pick<Card, "id" | "title" | "paths">): string {
	return `merge(${landScope(card)}): ${landTitle(card)} (#${card.id})`;
}
