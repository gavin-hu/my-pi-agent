/**
 * The server's list of mounts: a file that defines a prefix names a page the tree
 * actually mounts, so a renamed or removed mount cannot leave an example behind.
 *
 * The scan covers every pack's extensions because the prefixes they mount are one
 * list on the session's server; the rule's edge is pinned to the base files that
 * declare `prefix: string`.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

/** A backticked absolute path, with the placeholder a route may carry: `` `/plan/<id>` ``. */
const BACKTICKED_PATH = /`(\/[a-z][\w./-]*(?:<[^>`]*>)?)`/g;

/** The four packs whose extensions mount pages on the session's server. */
const PACKS = [
	"packages/pi-bytefly",
	"packages/pi-bytefly-code",
	"packages/pi-bytefly-team",
	"packages/pi-bytefly-wechat",
] as const;

/** Every TypeScript file under `dir`, relative to the repository, sorted. */
function sources(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (name.endsWith(".ts") && !name.endsWith(".test.ts"))
				found.push(relative(REPO, child).split(sep).join("/"));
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

describe("the server's list of mounts", () => {
	/** The first segment of a path: the mount a route is served under, placeholder or not. */
	const segmentOf = (path: string): string => path.split("/").find((part) => part !== "") ?? "";

	/** Every mount segment the tree declares, from a literal prefix, a `*_BASE`, or a named template. */
	function mountedSegments(): Map<string, string> {
		const found = new Map<string, string>();
		for (const file of PACKS.flatMap((pack) => sources(`${pack}/extensions`))) {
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
