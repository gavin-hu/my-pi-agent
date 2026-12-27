/**
 * The kit's examples name a shape, never an address.
 *
 * `DocHeadOptions.base` and `pageBase()` explain "a base under a mount", and for years they explained
 * it with `/files` — a prefix no server mounts since the file browser took `/code`. Swapping that for
 * a live one would have been the same rot with a newer date: the next rename kills it and no reader
 * of a comment ever sees the red. So the rule is not "a correct address" but "no address", and this
 * suite is what holds it: a backticked path in a comment under the page kit is a failure naming the
 * file and the path. The server's mount list is checked in the root `scripts/mounts.test.ts`, because
 * it spans every pack.
 *
 * The rule is about comments because that is where an example lives. A path in code is executed by
 * something and fails loudly when it is wrong; an example in prose is executed by nobody.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** This pack's root, from this suite's own foot in `lib/surface/page/`. */
const PACK_ROOT = join(import.meta.dir, "..", "..", "..");

/** A backticked absolute path, with the placeholder a route may carry: `` `/plan/<id>` ``. */
const BACKTICKED_PATH = /`(\/[a-z][\w./-]*(?:<[^>`]*>)?)`/g;

/** Every TypeScript file under `dir`, pack-relative, sorted. */
function sources(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
				found.push(relative(PACK_ROOT, child).split(sep).join("/"));
			}
		}
	};
	walk(dir);
	return found;
}

/** The comment lines of one file: a one-line block comment, the star of a block, and a line comment. */
function comments(file: string): { at: number; text: string }[] {
	return readFileSync(join(PACK_ROOT, file), "utf8")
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
		const problems = sources(import.meta.dir).flatMap((file) =>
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
