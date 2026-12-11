/**
 * The kit's examples name a shape, never an address.
 *
 * `DocHeadOptions.base` and `pageBase()` explain "a base under a mount", and for years they explained
 * it with `/files` — a prefix no server mounts since the file browser took `/code`. Swapping that for
 * a live one would have been the same rot with a newer date: the next rename kills it and no reader
 * of a comment ever sees the red. So the rule is not "a correct address" but "no address", and this
 * suite is what holds it: a backticked path in a comment under the page kit is a failure naming the
 * file and the path, and the one file that *does* name prefixes — `serve.ts`, whose list is the
 * mounts it serves — is held to prefixes the tree actually defines, so that list cannot rot either.
 *
 * The rule is about comments because that is where an example lives. A path in code is executed by
 * something and fails loudly when it is wrong; an example in prose is executed by nobody.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** The repository, from this suite's own foot in `lib/surface/page/`. */
const REPO = join(import.meta.dir, "..", "..", "..");

/** A backticked absolute path, with the placeholder a route may carry: `` `/plan/<id>` ``. */
const BACKTICKED_PATH = /`(\/[a-z][\w./-]*(?:<[^>`]*>)?)`/g;

/** Every TypeScript file under `dir`, relative to the repository, sorted. */
function sources(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) found.push(relative(REPO, child));
		}
	};
	walk(join(REPO, dir));
	return found;
}

/** The comment lines of one file: the `*` of a block comment, and the `//` of a line comment. */
function comments(file: string): { at: number; text: string }[] {
	return readFileSync(join(REPO, file), "utf8")
		.split("\n")
		.flatMap((line, index) => {
			const block = /^\s*\*+\s?(.*)$/.exec(line)?.[1];
			if (block !== undefined) return [{ at: index + 1, text: block }];
			const slash = line.indexOf("//");
			return slash === -1 ? [] : [{ at: index + 1, text: line.slice(slash + 2) }];
		});
}

describe("the page kit's examples", () => {
	test("name no address, so a rename cannot leave one behind", () => {
		// A failing row is `file:line: `path`` with the line's own words, because "the kit names an
		// address" is not something a reader can act on.
		const problems = sources("lib/surface/page").flatMap((file) =>
			comments(file).flatMap(({ at, text }) =>
				[...text.matchAll(BACKTICKED_PATH)].map(
					([, path]) =>
						`${file}:${at}: names \`${path}\` — describe the shape in prose, or put the path in code a reader executes`,
				),
			),
		);
		expect(problems, "the kit's example text names an address, which no rename can keep true").toEqual([]);
	});
});

describe("the server's list of mounts", () => {
	/** The first segment of a path: the mount a route is served under, placeholder or not. */
	const segmentOf = (path: string): string => path.split("/").find((part) => part !== "") ?? "";

	/** Every mount segment the tree declares, from a literal prefix, a `*_BASE`, or a named template. */
	function mountedSegments(): Map<string, string> {
		const found = new Map<string, string>();
		for (const file of sources("extensions")) {
			const text = readFileSync(join(REPO, file), "utf8");
			const note = (path: string): void => {
				const segment = segmentOf(path);
				if (segment !== "") found.set(segment, `${file}: ${path}`);
			};
			// `prefix: "/code"` and `const BOARD_BASE = "/team"`.
			for (const [, path] of text.matchAll(/prefix:\s*["`](\/[^"`]*)["`]/g)) if (path) note(path);
			for (const [, path] of text.matchAll(/\w*_BASE\s*=\s*["`](\/[^"`]*)["`]/g)) if (path) note(path);
			// `const base = \`/plan/${id}\`` mounted as `prefix: base` — a template whose head is the prefix.
			const templates = new Map(
				[...text.matchAll(/const\s+(\w+)\s*=\s*`(\/[^`]*)`/g)].flatMap(([, name, path]) =>
					name !== undefined && path !== undefined ? [[name, path] as const] : [],
				),
			);
			for (const [, name] of text.matchAll(/prefix:\s*(\w+)/g)) {
				const path = name === undefined ? undefined : templates.get(name);
				if (path !== undefined) note(path);
			}
		}
		return found;
	}

	test("names only prefixes the tree defines", () => {
		// `serve.ts` dispatches by mount and quotes the pages' prefixes in its header, so that list is
		// the one place a page rename can leave a corpse. A quoted path passes when its first segment
		// is a mount somebody declares — `prefix:` on a mount call, a `*_BASE` constant, or the template
		// a named prefix resolves to — so `/plan/<id>` and `/plan/a` are one mount and `/board` is none.
		const declared = mountedSegments();
		expect(declared.size, "the tree declares the mounts this case reads").toBeGreaterThan(0);
		const quoted = comments("lib/surface/http/serve.ts").flatMap(({ text }) =>
			[...text.matchAll(BACKTICKED_PATH)].map(([, path]) => path),
		);
		expect(quoted.length, "serve.ts names the mounts it serves, or this case proves nothing").toBeGreaterThan(0);
		const problems = quoted
			.filter((path) => path !== undefined && !declared.has(segmentOf(path)))
			.map(
				(path) =>
					`lib/surface/http/serve.ts: names \`${path}\`, and no page in the tree mounts \`/${segmentOf(path ?? "")}\``,
			);
		expect(problems, "the server's list names a prefix no page mounts any more").toEqual([]);
	});
});
