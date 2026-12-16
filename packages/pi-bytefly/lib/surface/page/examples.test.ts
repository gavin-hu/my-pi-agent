/**
 * The kit's examples name a shape, never an address.
 *
 * `DocHeadOptions.base` and `pageBase()` explain "a base under a mount", and for years they explained
 * it with `/files` — a prefix no server mounts since the file browser took `/code`. Swapping that for
 * a live one would have been the same rot with a newer date: the next rename kills it and no reader
 * of a comment ever sees the red. So the rule is not "a correct address" but "no address", and this
 * suite is what holds it: a backticked path in a comment under the page kit is a failure naming the
 * file and the path, and the one file that *does* name prefixes — `extensions/serve/serve.ts`,
 * whose list is the mounts it serves — is held to prefixes the tree actually defines, so that
 * list cannot rot either.
 *
 * The rule is about comments because that is where an example lives. A path in code is executed by
 * something and fails loudly when it is wrong; an example in prose is executed by nobody.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { posixPath } from "../../base/path.ts";

/** The repository, from this suite's own foot in `lib/surface/page/`. */
const REPO = join(import.meta.dir, "..", "..", "..", "..", "..");

/** A backticked absolute path, with the placeholder a route may carry: `` `/plan/<id>` ``. */
const BACKTICKED_PATH = /`(\/[a-z][\w./-]*(?:<[^>`]*>)?)`/g;

/** Every TypeScript file under `dir`, relative to the repository, sorted. */
function sources(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) found.push(posixPath(relative(REPO, child)));
		}
	};
	walk(join(REPO, dir));
	return found;
}

/** The comment lines of one file: a one-line block comment, the star of a block, and a line comment. */
function comments(file: string): { at: number; text: string }[] {
	return readFileSync(join(REPO, file), "utf8")
		.split("\n")
		.flatMap((line, index) => {
			const single = /^\s*\/\*+\s?(.*?)\s*\*\/\s*$/.exec(line)?.[1];
			if (single !== undefined) return [{ at: index + 1, text: single }];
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
		const problems = sources("packages/pi-bytefly/lib/surface/page").flatMap((file) =>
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
		for (const file of [
			...sources("packages/pi-bytefly/extensions"),
			...sources("packages/pi-bytefly-code/extensions"),
			...sources("packages/pi-bytefly-team/extensions"),
			...sources("packages/pi-bytefly-wechat/extensions"),
		]) {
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

	/**
	 * The files whose subject is a prefix: those that declare one.
	 *
	 * The rule's edge, and it is deliberate rather than a list of names: a file that says `prefix:
	 * string` defines what a prefix is, so an example in it is read as the shape of a mount. A file that
	 * quotes a *route* — `compress.ts` naming `/api/tree` and `/theme.js` — illustrates a path under a
	 * mount, which the tree cannot enumerate, so it is out of this case's reach on purpose; the case
	 * below pins that edge so it cannot move unnoticed.
	 */
	function prefixFiles(): string[] {
		return [
			...sources("packages/pi-bytefly/lib/surface/http"),
			...sources("packages/pi-bytefly/extensions/serve"),
		].filter((file) => /prefix:\s*string/.test(readFileSync(join(REPO, file), "utf8")));
	}

	test("names only prefixes the tree defines, wherever a prefix is defined", () => {
		// A quoted path passes when its first segment is a mount somebody declares — `prefix:` on a mount
		// call, a `*_BASE` constant, or the template a named prefix resolves to — so `/plan/<id>` and
		// `/plan/a` are one mount and `/board` is none. The scan covers every file that *declares* a
		// prefix, not only the one that lists them: `mount.ts` is where a prefix is defined, so a corpse
		// there teaches the wrong shape to every reader below it — which is exactly how this card began.
		const declared = mountedSegments();
		expect(declared.size, "the tree declares the mounts this case reads").toBeGreaterThan(0);
		const scanned = prefixFiles();
		expect(scanned.length, "a file in the seam declares a prefix").toBeGreaterThan(0);
		const quoted = scanned.flatMap((file) =>
			comments(file).flatMap(({ at, text }) =>
				[...text.matchAll(BACKTICKED_PATH)].map(([, path]) => ({ file, at, path })),
			),
		);
		expect(quoted.length, "the seam names the mounts it serves, or this case proves nothing").toBeGreaterThan(0);
		const problems = quoted
			.filter(({ path }) => path === undefined || !declared.has(segmentOf(path)))
			.map(
				({ file, at, path }) =>
					`${file}:${at}: names \`${path ?? ""}\`, and no page in the tree mounts \`/${segmentOf(path ?? "")}\``,
			);
		expect(problems, "a file that defines a prefix names one no page mounts any more").toEqual([]);
	});

	test("is defined by the files that declare a prefix, and nowhere else", () => {
		// The rule's edge, stated rather than implied: a file that says `prefix: string` defines what a
		// prefix is, so an example in it is read as the shape of a mount and must name a live one. A file
		// that quotes a *route* — `compress.ts` naming `/api/tree` and `/theme.js` — illustrates a path
		// under a mount, which the tree cannot enumerate and which rots into nothing, so it is out of
		// reach on purpose. This case keeps the edge from moving silently.
		expect(prefixFiles().sort()).toEqual([
			"packages/pi-bytefly/extensions/serve/serve.ts",
			"packages/pi-bytefly/lib/surface/http/mount.ts",
		]);
	});
});
