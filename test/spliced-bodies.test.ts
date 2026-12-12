/**
 * The bodies a served page receives, and the one way they get there.
 *
 * A `*_JS` constant is a page's copy of a function: the fragment holds the *body*, under its
 * own name, because a page has no import graph. The host loads an extension through a
 * transpiler, though, and it rewrites a call to an *imported* binding into a module member —
 * `sameWord(a, b)` becomes `(0, _sessionLabel.sameWord)(a, b)` — so a body spliced as
 * `String(fn)` reached the page calling a module nothing holds: `_sessionLabel is not
 * defined`, on the first paint, while every suite was green because `bun`'s transpiler leaves
 * the call site alone.
 *
 * `lib/base/text.ts`'s `pageSource` strips that, so the rule is not "the body must be
 * self-contained" — a body may call a helper the page also holds — but "the body crosses
 * through `pageSource`", which survives the next refactor that hoists a helper.
 *
 * The strip has a price the second check here holds: it writes `_x.member` back to `member`
 * wherever a body spells it, because that is what the transpiler's own read looks like. So a
 * body names nothing of its own with a leading underscore, and one that writes that form fails
 * here rather than reading the wrong value on a page, which nothing else would report.
 *
 * The forms a body may not spell are `.replace`'s own, and the page's own holes. A fragment
 * substitutes a body as a *value*, so a `${` or a backtick in it is inert — six bodies on the tree
 * spell them and draw — while `$$`, `$&`, `$'` and `` $` `` in the replacement string are expanded
 * where the body was meant to land. The third check holds those four, and they are the whole list.
 * The fourth holds `__NAME__` ([`../packages/pi-bytefly/lib/base/text.ts`](../packages/pi-bytefly/lib/base/text.ts)'s `holeIn`): a host's
 * tokens are filled before a body arrives, so one that comes in with the body is text nothing fills.
 */

import { describe, expect, test } from "bun:test";
import { bodyAfter } from "./helpers/bundle.ts";
import { formatAge, holeIn, moduleSource, pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { BASE_MODULE_JS, CLIENT_BASE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client/base.ts";
import { CLIENT_RUNTIME_JS, RUNTIME_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";
import { extensionsDir, libDir, relative, repo, sourceFiles, textOf } from "./helpers/scan.ts";

/** A declaration of a page-bound constant: its file, its first line's number, and its text. */
interface Splice {
	file: string;
	line: number;
	text: string;
}

/** Every name a module exports as a function, so a coercion on a variable is not read as a splice. */
function exportedFunctions(): Set<string> {
	const names = new Set<string>();
	for (const root of [libDir, extensionsDir]) {
		for (const file of sourceFiles(root)) {
			const text = textOf(file);
			for (const match of text.matchAll(/export (?:async )?function ([A-Za-z_$][\w$]*)\s*[<(]/g))
				names.add(match[1] ?? "");
			for (const match of text.matchAll(/export const ([A-Za-z_$][\w$]*)\s*=\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g)) {
				names.add(match[1] ?? "");
			}
		}
	}
	return names;
}

/**
 * One `*_JS` declaration's lines: from `export const … _JS =` to the line that closes it.
 *
 * The close is the first line ending in `;` once the backticks it has opened are closed, since
 * a bundle is one template literal and a declaration inside it is one statement.
 */
function spliceAt(file: string, lines: string[], start: number): Splice {
	let backticks = 0;
	let text = "";
	for (let index = start; index < lines.length; index++) {
		const line = lines[index] ?? "";
		text += line;
		backticks += (line.match(/(?<!\\)`/g) ?? []).length;
		if (line.trimEnd().endsWith(";") && backticks % 2 === 0) break;
		text += "\n";
	}
	return { file, line: start + 1, text };
}

/** The `_x.member` form `pageSource` writes back to `member`, wherever a body spells it. */
const UNDERSCORE_FIELD = /(?<![\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/;

/** The four forms `String.prototype.replace` reads in a replacement string. */
const REPLACEMENT_PATTERNS = ["$$", "$&", "$'", "$`"];

/** The names one declaration hands to `pageSource`, in the called form and the mapped one. */
function splicedNames(text: string): string[] {
	const names = new Set<string>();
	for (const match of text.matchAll(/pageSource\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) names.add(match[1] ?? "");
	for (const match of text.matchAll(/\[([^\]]*)\]\.map\(pageSource\)/g)) {
		for (const name of (match[1] ?? "").split(",")) {
			const trimmed = name.trim();
			if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) names.add(trimmed);
		}
	}
	return [...names].sort();
}

/**
 * Every function body in the tree, by name.
 *
 * By name rather than by module because a spliced helper need not live where it is spliced: the
 * board's `skippedText` is imported from another module. A name declared twice is checked twice,
 * which fails loudly rather than passing the wrong body.
 */
function bodies(): Map<string, Resolved[]> {
	return bodiesIn(sources());
}

/**
 * Every source module a bundle can come from, as path → text.
 *
 * The shape `pageSource` works on, and the one the checks below are written against: a synthetic
 * case is a record of two strings, and the real tree is the same record filled from disk.
 */
function sources(): Record<string, string> {
	const found: Record<string, string> = {};
	// A row names a module inside its package, so a moved extension keeps the key it had.
	for (const root of [libDir, extensionsDir, `${repo}/packages/pi-bytefly/extensions`]) {
		for (const file of sourceFiles(root)) found[relative(file).replace(/^packages\/pi-bytefly\//, "")] = textOf(file);
	}
	return found;
}

/**
 * The index of a function's opening brace, past a return type that opens with one.
 *
 * `draftTextarea(planEl): { value: string; focus(): void } | null { … }` has two braces before its
 * body, and the first one is a type: the check below sent that 24-character type to every rule in
 * this file as if it were the body. A brace a return type opens is preceded by `:`, `|`, `&` or
 * `<`; a body's is preceded by the parameter list or the type's last word.
 */
function bodyStart(text: string, from: number): number {
	for (let at = text.indexOf("{", from); at >= 0; at = text.indexOf("{", at + 1)) {
		let back = at - 1;
		while (back >= from && /\s/.test(text[back] ?? "")) back--;
		const before = text[back] ?? "";
		if (before === ":" || before === "|" || before === "&" || before === "<") continue;
		return at;
	}
	return from;
}

/** Every function body in a record of sources, by name; the disk's `bodies()` is this over the tree. */
function bodiesIn(input: Readonly<Record<string, string>>): Map<string, Resolved[]> {
	const found = new Map<string, Resolved[]>();
	for (const file of Object.keys(input).sort()) {
		const text = input[file] ?? "";
		for (const match of text.matchAll(/(?:export )?(?:async )?function ([A-Za-z_$][\w$]*)\s*\(/g)) {
			const name = match[1] ?? "";
			const from = (match.index ?? 0) + match[0].length;
			const opens = bodyStart(text, from);
			const body = bodyAfter(text, opens);
			found.set(name, [...(found.get(name) ?? []), { file, text: body, head: text.slice(match.index ?? 0, opens) }]);
		}
	}
	return found;
}

/**
 * The spliced bodies that spell a page's hole, as `file: name spells token`.
 *
 * A body arrives in a host as text, and a host's own tokens are filled before then: nothing fills
 * a token that comes in with the body. The board's page refused to bundle over exactly this —
 * `reasonFor` spelled `__AGE_WORDS__` in a comment — and no `bun` suite could see it, because
 * `bun` strips a body's comments out of `String(fn)` and the host keeps them. This reads the
 * source, so a comment counts.
 */
function holes(found: readonly Splice[], index: ReadonlyMap<string, readonly Resolved[]>): string[] {
	const offenders: string[] = [];
	for (const splice of found) {
		for (const name of splicedNames(splice.text)) {
			for (const body of index.get(name) ?? []) {
				const hole = holeIn(body.text);
				if (hole !== undefined) offenders.push(`${body.file}: ${name} spells \`${hole}\``);
			}
		}
	}
	return offenders.sort();
}

/** The spliced bodies that spell a form the rewrite eats, as `file: name writes form`. */
function underscoreFields(found: readonly Splice[], index: ReadonlyMap<string, readonly Resolved[]>): string[] {
	const offenders: string[] = [];
	for (const splice of found) {
		for (const name of splicedNames(splice.text)) {
			for (const body of index.get(name) ?? []) {
				const hit = UNDERSCORE_FIELD.exec(body.text)?.[0];
				if (hit !== undefined) offenders.push(`${body.file}: ${name} writes \`${hit}\``);
			}
		}
	}
	return offenders.sort();
}

/** The spliced bodies that spell a form `.replace` reads in its replacement, as `file: name spells form`. */
function replacementForms(found: readonly Splice[], index: ReadonlyMap<string, readonly Resolved[]>): string[] {
	const offenders: string[] = [];
	for (const splice of found) {
		for (const name of splicedNames(splice.text)) {
			for (const body of index.get(name) ?? []) {
				const hit = REPLACEMENT_PATTERNS.find((form) => body.text.includes(form));
				if (hit !== undefined) offenders.push(`${body.file}: ${name} spells \`${hit}\``);
			}
		}
	}
	return offenders.sort();
}

/**
 * One function as the checks read it: the body, and the signature that precedes it.
 *
 * The signature is what says which names the body takes for itself — `render(deps, helper)` binds
 * `helper` — so a name the body shadows is never mistaken for a helper it calls.
 */
interface Resolved {
	file: string;
	text: string;
	/** From the declaration's name to the body's opening brace, so its parameters are read. */
	head?: string;
}

/** Every page-bound constant in the tree, in file order. */
function splices(): Splice[] {
	const found: Splice[] = [];
	for (const root of [libDir, extensionsDir]) {
		for (const file of sourceFiles(root)) {
			const lines = textOf(file).split("\n");
			lines.forEach((line, index) => {
				if (/^export const \w+_JS\s*=/.test(line)) found.push(spliceAt(relative(file), lines, index));
			});
		}
	}
	return found;
}

/**
 * The tokens a fragment declares it is spliced at, so `bundle()` fills them rather than a
 * `.replace` beside the template.
 *
 * The declaration is the whole statement of the hole: a page whose body is one closure hands its
 * kit pieces to `bundle()`, and `at` is the token they land at. Reading it here keeps the scan
 * and the assembler one answer — a token in neither a `.replace` nor an `at` is a hole.
 */
function splicePoints(): Set<string> {
	const tokens = new Set<string>();
	for (const root of [libDir, extensionsDir]) {
		for (const file of sourceFiles(root)) {
			for (const match of textOf(file).matchAll(/at:\s*"(__[A-Z][A-Z0-9_]*__)"/g)) tokens.add(match[1] ?? "");
		}
	}
	return tokens;
}

/**
 * A `__TOKEN__` a module's template spells and nothing fills.
 *
 * A fragment is one `String.raw` template with the bodies at tokens in it, so a token left alone is
 * a name the page resolves at runtime and nothing else reports: the bundle parses, every suite that
 * does not open a browser is green, and the first draw throws. `bundle()` refuses a hole in what it
 * emits, so this case is the whole tree's answer: a template nothing builds yet is caught here
 * rather than at the page's first paint.
 */
function unfilled(): { file: string; token: string }[] {
	const holes: { file: string; token: string }[] = [];
	const points = splicePoints();
	for (const root of [libDir, extensionsDir]) {
		for (const file of sourceFiles(root)) {
			const text = textOf(file);
			// Only a module that splices at all is a fragment's builder: `__proto__` is not a token.
			if (!text.includes(".replace(") && !text.includes('at: "__')) continue;
			for (const match of text.matchAll(/__(?!PROTO__)[A-Z][A-Z0-9_]*__/g)) {
				const token = match[0];
				const replaced = text.includes(`.replace("${token}",`) || text.includes(`.replace('${token}',`);
				if (!replaced && !points.has(token)) holes.push({ file: relative(file), token });
			}
		}
	}
	return holes.sort((a, b) => `${a.file}:${a.token}`.localeCompare(`${b.file}:${b.token}`));
}

/** The sites that stringify a function by a route other than `pageSource`, as `file:line: why`. */
function unrouted(found: readonly Splice[], functions: ReadonlySet<string>): string[] {
	const offenders: string[] = [];
	for (const splice of found) {
		if (splice.text.includes(".map(String)")) {
			offenders.push(`${splice.file}:${splice.line}: \`.map(String)\`; a body crosses as \`.map(pageSource)\``);
		}
		for (const match of splice.text.matchAll(/(?<![.\w$])String\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
			if (match[1] !== undefined && functions.has(match[1])) {
				offenders.push(
					`${splice.file}:${splice.line}: \`String(${match[1]})\`; a body crosses as \`pageSource(${match[1]})\``,
				);
			}
		}
	}
	return offenders.sort();
}

/** One page-bound declaration, and the names it hands the page. */
interface Carried {
	file: string;
	line: number;
	names: string[];
}

/** Every `*_JS` declaration in a record of sources, with the names it splices, in path order. */
function spliceDeclarations(input: Readonly<Record<string, string>>): Carried[] {
	const found: Carried[] = [];
	for (const file of Object.keys(input).sort()) {
		const lines = (input[file] ?? "").split("\n");
		lines.forEach((line, index) => {
			if (!/^export const \w+_JS\s*=/.test(line)) return;
			const splice = spliceAt(file, lines, index);
			found.push({ file, line: splice.line, names: splicedNames(splice.text) });
		});
	}
	return found;
}

/** A module's top-level function or value, and whether the same line exports it. */
const TOP_LEVEL_DECLARATION = /^((?:export )?)(?:async )?(?:function|const|let|class) ([A-Za-z_$][\w$]*)\s*[<(:=]/;

/** Every top-level binding a module keeps to itself: names a page has no way to resolve. */
function privateNames(text: string): Set<string> {
	const names = new Set<string>();
	for (const line of text.split("\n")) {
		const match = TOP_LEVEL_DECLARATION.exec(line);
		if (match?.[1] === "" && match[2] !== undefined) names.add(match[2]);
	}
	return names;
}

/**
 * A body's code alone: string and template literals and line comments removed.
 *
 * A name inside a string is a word, not a call: the refusal this check makes is about a name the
 * page resolves, and `"scopeOf"` resolves nothing.
 */
function code(text: string): string {
	let out = "";
	for (let at = 0; at < text.length; at++) {
		const char = text[at];
		if (char === "/" && text[at + 1] === "/") {
			const newline = text.indexOf("\n", at);
			if (newline < 0) break;
			at = newline - 1;
			out += "\n";
			continue;
		}
		if (char === '"' || char === "'" || char === "`") {
			at += 1;
			while (at < text.length && text[at] !== char) {
				if (text[at] === "\\") at += 1;
				at += 1;
			}
			out += " ";
			continue;
		}
		out += char;
	}
	return out;
}

/** Whether a body names `name` as a binding it resolves, rather than as a member it reads. */
function names(text: string, name: string): boolean {
	const spelled = name.replace(/\$/g, "\\$");
	return new RegExp(`(?<![\\w$.])${spelled}(?![\\w$])`).test(code(text));
}

/** Whether a body declares or takes a `name` of its own, which shadows the module's binding. */
function takesOwn(text: string, name: string): boolean {
	const spelled = name.replace(/\$/g, "\\$");
	return new RegExp(`(?:function|const|let|var|class)\\s+${spelled}(?![\\w$])|[(,]\\s*${spelled}\\s*[,)=]`).test(
		code(text),
	);
}

/**
 * Every `pageSource(x)` call that is not inside an `*_JS` declaration.
 *
 * The declaration form is the convention, not the whole truth: four sites splice from inside a
 * function (`source: pageSource(next)`), and they carry no list at all — so a helper they name has
 * no way to travel, and the rule for them is simply "the body names nothing private".
 */
function inlineSpliced(input: Readonly<Record<string, string>>): { file: string; name: string }[] {
	const declared = new Map<string, Set<string>>();
	for (const declaration of spliceDeclarations(input)) {
		declared.set(declaration.file, new Set([...(declared.get(declaration.file) ?? []), ...declaration.names]));
	}
	const sites: { file: string; name: string }[] = [];
	for (const file of Object.keys(input).sort()) {
		for (const match of (input[file] ?? "").matchAll(/(?:pageSource|moduleSource)\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
			const name = match[1] ?? "";
			if (declared.get(file)?.has(name)) continue;
			sites.push({ file, name });
		}
	}
	return sites;
}

/**
 * The spliced bodies that resolve a name their page does not hold, as `file: name calls helper`.
 *
 * A body crosses as one function's text (`pageSource` returns `String(fn)`), so a call to a helper
 * beside it reaches a page that carries neither the module nor its private names. #1586 shipped
 * exactly that: a spliced body called a private `scopeOf`, the bundle threw `scopeOf is not defined`
 * at boot, the view switch went silent, and every suite stayed green — no type error, because the
 * source is well-typed, and no red, because the failure is the page's.
 *
 * The repair is the tree's own existing pattern, and the one this rewards: carry the helper in the
 * same declaration (`[bandDocument, paintBandCounts, paintBandView].map(pageSource)`), or export it,
 * or define it inside the body. A spliced body is one body: anything it names has to travel with it.
 */
function uncarried(input: Readonly<Record<string, string>>): string[] {
	const privates = new Map<string, Set<string>>();
	for (const file of Object.keys(input)) privates.set(file, privateNames(input[file] ?? ""));
	const index = bodiesIn(input);
	const offenders: string[] = [];
	const sites: Carried[] = [
		...spliceDeclarations(input),
		...inlineSpliced(input).map((site) => ({ ...site, line: 0, names: [site.name] })),
	];
	for (const splice of sites) {
		const carried = new Set(splice.names);
		for (const name of splice.names) {
			for (const body of index.get(name) ?? []) {
				for (const helper of privates.get(body.file) ?? []) {
					if (carried.has(helper) || takesOwn(body.head ?? "", helper) || takesOwn(body.text, helper)) continue;
					if (!names(body.text, helper)) continue;
					offenders.push(
						splice.line === 0
							? `${body.file}: ${name} calls \`${helper}\`, and \`${splice.file}\` splices it with no list to carry one`
							: `${body.file}: ${name} calls \`${helper}\`, which ${splice.file}:${splice.line} does not carry`,
					);
				}
			}
		}
	}
	return offenders.sort();
}

describe("the bodies a page receives", () => {
	const functions = exportedFunctions();
	const found = splices();
	const index = bodies();

	test("are found, so a scan that matched nothing cannot pass", () => {
		// The board's bundle alone splices eight; a future rename of the convention shows up here
		// rather than as a guard that quietly checks an empty list.
		expect(found.length).toBeGreaterThan(20);
		expect(functions.size).toBeGreaterThan(50);
	});

	test("cross through pageSource, and no other way", () => {
		expect(unrouted(found, functions), "a spliced body must reach the page under its helper's own name").toEqual([]);
	});

	test("resolve a body for every name they splice, so the check below cannot pass vacuously", () => {
		const missing = found.flatMap((splice) =>
			splicedNames(splice.text)
				.filter((name) => !index.has(name))
				.map((name) => `${splice.file}:${splice.line}: ${name} has no body`),
		);
		expect(missing).toEqual([]);
		expect(index.size).toBeGreaterThan(50);
	});

	test("leave no placeholder in the template they fill", () => {
		// A fragment substitutes a body at a `__NAME__` token, so a token with no `.replace` beside it
		// is a `ReferenceError` the first time the page draws — which is what #1100 shipped once, with
		// every suite green: the body was spliced, the placeholder it belonged in was not replaced.
		expect(
			unfilled().map((hole) => `${hole.file}: ${hole.token}`),
			"replace the token, or drop it",
		).toEqual([]);
	});

	test("name nothing of their own with a leading underscore", () => {
		// `pageSource` writes `_x.member` back to `member`, and a page reading the wrong value is
		// quieter than a crash: nothing downstream would say the body was rewritten.
		expect(
			underscoreFields(found, index),
			"a spliced body names nothing of its own with a leading underscore; spell `_x.y` some other way",
		).toEqual([]);
	});

	test("spell none of the forms `.replace` reads in a replacement", () => {
		// A body crosses as a *value*: a fragment substitutes it with `.replace("__X__", body)`, which
		// reads `$$`, `$&`, `$'` and `` $` `` in that value and injects the match or the template's own
		// text where the body was meant to land. A `${` or a backtick is inert at that point, which is
		// why the case below passes a body that spells a template.
		expect(replacementForms(found, index), "a spliced body spells a form `.replace` reads").toEqual([]);
	});

	test("fails the one form the rewrite eats, and passes a body that names its own field", () => {
		const splice = [{ file: "lib/x.ts", line: 6, text: "export const A_JS = pageSource(render);" }];
		const eaten = new Map([["render", [{ file: "lib/x.ts", text: "function render() { return _cache.value; }" }]]]);
		expect(underscoreFields(splice, eaten)).toEqual(["lib/x.ts: render writes `_cache.value`"]);
		const kept = new Map([["render", [{ file: "lib/x.ts", text: "function render() { return cache.value; }" }]]]);
		expect(underscoreFields(splice, kept)).toEqual([]);
		// The mapped form names its bodies too, so a fragment spliced as an array is checked alike.
		const mapped = [{ file: "lib/x.ts", line: 7, text: '[render, paint].map(pageSource).join("\\n\\n");' }];
		expect(splicedNames(mapped[0]?.text ?? "")).toEqual(["paint", "render"]);
	});

	test("fails a body that spells a replacement pattern, and passes one that spells a template", () => {
		const splice = [{ file: "lib/x.ts", line: 6, text: "export const A_JS = pageSource(render);" }];
		// Which of the four bit is named, because `$$` is the broad one and may be legitimate.
		const bitten = new Map([["render", [{ file: "lib/x.ts", text: 'function render() { return "a $& b"; }' }]]]);
		expect(replacementForms(splice, bitten)).toEqual(["lib/x.ts: render spells `$&`"]);
		// The form the old rule banned for the wrong reason: a template literal in a body is inert.
		const words = new Map([["render", [{ file: "lib/x.ts", text: "function render(age) { return `${age} ago`; }" }]]]);
		expect(replacementForms(splice, words)).toEqual([]);
	});

	test("spell no hole a page fills, because a body is text and a host cannot fill text", () => {
		// A token here is served as written, or refused after assembly under a host's name: the board's
		// `render` was blamed for a comment `reasonFor` carried.
		expect(holes(found, index), "a spliced body spells a page's hole; name the helper instead").toEqual([]);
	});

	test("fails a body that spells a page's hole, in a comment as well as a string", () => {
		// The board's page refused to bundle over the comment form, and only the host's loader saw it.
		const splice = [{ file: "lib/x.ts", line: 6, text: "export const A_JS = pageSource(render);" }];
		const commented = new Map([
			["render", [{ file: "lib/x.ts", text: "function render() {\n// filled as __RUNTIME__\nreturn 1;\n}" }]],
		]);
		expect(holes(splice, commented)).toEqual(["lib/x.ts: render spells `__RUNTIME__`"]);
		const clean = new Map([
			["render", [{ file: "lib/x.ts", text: "function render() { return { __proto__: null }; }" }]],
		]);
		expect(holes(splice, clean)).toEqual([]);
	});

	test("fails a body stringified straight from its function, and one mapped by name", () => {
		// The hazard, in three lines each: the shape that broke the board's Agents column, and the
		// array form the plan's fragments use.
		const straight = [{ file: "lib/x.ts", line: 1, text: "export const HISTORY_OWNER_JS = String(isHistoryOwner);" }];
		expect(unrouted(straight, new Set(["isHistoryOwner"]))).toEqual([
			"lib/x.ts:1: `String(isHistoryOwner)`; a body crosses as `pageSource(isHistoryOwner)`",
		]);
		const mapped = [{ file: "lib/x.ts", line: 2, text: '[blockElements, setActive].map(String).join("\\n\\n");' }];
		expect(unrouted(mapped, new Set(["blockElements", "setActive"]))).toEqual([
			"lib/x.ts:2: `.map(String)`; a body crosses as `.map(pageSource)`",
		]);
		expect(
			unrouted([{ file: "lib/x.ts", line: 3, text: "export const A_JS = pageSource(a);" }], new Set(["a"])),
		).toEqual([]);
	});

	test("leaves a value's own coercion alone, and a fragment that splices nothing", () => {
		// A class table's value is text, not a body: only a *function* is a body, so this rule has no
		// business rewriting it even when a same-named function exists elsewhere.
		const coercions = [
			{ file: "lib/x.ts", line: 1, text: "export const B_JS = namesScript({ count: String(PICKER_MQ) });" },
		];
		expect(unrouted(coercions, new Set(["isHistoryOwner", "count"]))).toEqual([]);
	});
	test("are all carried, on the whole tree", () => {
		// The rule in one line: a page holds one function's text, so a helper it calls has to travel in
		// the same declaration. Three sites already do that — `SPEAKS_JS`, `web-keys`, `web-band` — and
		// #1586 was the case that did not: a spliced body called a private `scopeOf`, the bundle threw at
		// boot, and nothing red named it.
		expect(uncarried(sources()), "a spliced body names a helper its page does not hold").toEqual([]);
	});

	test("are read at every call site, not only at the ones this check likes", () => {
		// A guard over the sites it happens to know is a spot check. Every call is counted: the names
		// a declaration splices plus the sites spliced from inside a function must equal the tree's
		// own `pageSource(`/`moduleSource(` occurrences, so a call this scan cannot read — a ternary
		// argument, a new convention — reds here instead of passing unchecked.
		const input = sources();
		const declarations = spliceDeclarations(input);
		expect(declarations.length).toBeGreaterThan(20);
		// A call whose argument this scan cannot name is a body nothing here reads: the rule above is
		// written for identifiers, so a computed one has to red rather than pass as zero.
		const computed: string[] = [];
		for (const file of Object.keys(input).sort()) {
			const text = input[file] ?? "";
			for (const match of text.matchAll(/(?:pageSource|moduleSource)\(\s*([^)]*)\)/g)) {
				// The splicer's own declaration is a signature, not a call.
				const before = text.slice(Math.max(0, (match.index ?? 0) - 24), match.index ?? 0);
				if (/function\s+$/.test(before)) continue;
				const argument = (match[1] ?? "").trim();
				if (!/^[A-Za-z_$][\w$]*$/.test(argument)) computed.push(`${file}: splices \`${argument}\``);
			}
		}
		expect(computed, "a spliced body is named, so this scan can read it").toEqual([]);
		// And the sites spliced from inside a function are found: they are the four this rule would
		// otherwise miss, and a tree where that list is empty is a tree whose scan stopped working.
		expect(inlineSpliced(input).length).toBeGreaterThan(0);
		// And the three sites that already carry their helpers are read, so the count above is not
		// satisfied by two empty lists.
		const lists = new Map(declarations.map((declaration) => [declaration.file, declaration.names]));
		expect(lists.get("lib/record/board/sign.ts")).toContain("promiseDigest");
		expect(lists.get("extensions/plan/web/web-keys.ts")).toContain("surfaceOf");
		expect(lists.get("extensions/plan/web/web-band.ts")).toContain("bandDocument");
	});

	test("fails a body that calls a helper beside it, and passes one that carries it", () => {
		// The shape #1586 shipped: a private helper in the same module, one call away, and a page that
		// receives the caller alone.
		const biting = {
			"lib/x.ts": [
				"function scopeOf(planEl) { return planEl.ownerDocument ?? planEl; }",
				"export function transition(deps) { return scopeOf(deps.planEl); }",
				"export const X_JS = pageSource(transition);",
			].join("\n"),
		};
		expect(uncarried(biting)).toEqual(["lib/x.ts: transition calls `scopeOf`, which lib/x.ts:3 does not carry"]);
		const carrying = {
			"lib/x.ts": [
				"function scopeOf(planEl) { return planEl.ownerDocument ?? planEl; }",
				"export function transition(deps) { return scopeOf(deps.planEl); }",
				'export const X_JS = [scopeOf, transition].map(pageSource).join("\\n\\n");',
			].join("\n"),
		};
		expect(uncarried(carrying)).toEqual([]);
	});

	test("leaves a file's other helpers alone, when the spliced body never names them", () => {
		// `lib/surface/page/atoms.ts` is the shape that made a file-wide rule wrong: twelve private
		// helpers, one spliced renderer, and the renderer reaches none of them.
		const scattered = {
			"lib/y.ts": [
				"function one() { return 1; }",
				"function two() { return 2; }",
				"export function tabTitle(product) { return product; }",
				"export const Y_JS = pageSource(tabTitle);",
			].join("\n"),
		};
		expect(uncarried(scattered)).toEqual([]);
	});

	test("is not fooled by a member, a string, or a name the body takes itself", () => {
		// Three ways a name that is not a call would read as one: `deps.helper()` is a member of an
		// argument, `"helper"` is a word, and a parameter of that name shadows nothing on the page.
		const harmless = {
			"lib/z.ts": [
				"function helper() { return 1; }",
				'export function paint(deps, helper) { return deps.helper() === "helper" ? helper : 0; }',
				"export const Z_JS = pageSource(paint);",
			].join("\n"),
		};
		expect(uncarried(harmless)).toEqual([]);
	});
});

describe("the module rendering of a body", () => {
	test("is the spliced rendering with one keyword in front of it", () => {
		// A page that imports its kit and a page that splices it carry the same bodies: the two
		// renderings are made from one list, so a helper fixed in its own module reaches both and
		// nothing has to be remembered twice.
		expect(RUNTIME_MODULE_JS.replace(/^export /gm, "")).toBe(CLIENT_RUNTIME_JS);
		expect(BASE_MODULE_JS).toBe(`export ${CLIENT_BASE_JS}`);
		expect(moduleSource(formatAge)).toBe(`export ${pageSource(formatAge)}`);
	});

	test("refuses a binding a keyword cannot export", () => {
		// An arrow would be served as `export (a) => a`, a syntax error in a file no static check here
		// reads: refused where the text is made, not where a browser finds it.
		const arrow = new Function("return ((a) => a);")() as (...args: never[]) => unknown;
		expect(() => moduleSource(arrow)).toThrow(/function declaration/);
	});
});
