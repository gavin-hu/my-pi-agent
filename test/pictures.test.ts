/**
 * The pictures: every committed image the pack shows is the size the pack says it is, and the
 * site's copies are its own sources.
 *
 * A picture is the one thing in this tree no suite can read the *content* of: nothing here can tell a
 * dark PNG shot on `#0d1117` from one shot on `#0a0a0a`, and `#1653`'s recolour proved it — 124
 * images went stale and every gate stayed green. What a file *can* be held to is its shape and its
 * copies, so that is what this suite holds: the recorded size, the orphan, and the byte equality of a
 * copy. The colour half is #1647's recapture and nobody's test, which is written down rather than
 * implied by a green run.
 *
 * Two sizes are in play and both are honest: `test/helpers/picture-sizes.json` is what was recorded
 * when the pictures were shot, and a page's declared `width`/`height` is the *display* size. The
 * declared case therefore accepts a scale of 1 or 2, the two the capture commands use, and nothing
 * else.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { imageSize } from "./helpers/image.ts";
import sizes from "./helpers/picture-sizes.json" with { type: "json" };
import { repo } from "../scripts/theme.ts";
import { syncDocsAssets } from "../scripts/docs-assets.ts";

/** The groups a picture lives in. */
const GROUPS = ["assets/cards", "assets/covers", "docs/assets/cards"];

/** Every image extension a group may hold. */
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;

/** Every image under `dir`, relative to the repository, sorted so two runs agree. */
function picturesIn(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (IMAGE.test(name)) found.push(posixPath(relative(repo, child)));
		}
	};
	walk(join(repo, dir));
	return found;
}

describe("the recorded pictures", () => {
	test("are the size they were recorded at, and every record names a file that is there", () => {
		// The failing row names both numbers, because "the file moved" is no help to whoever reads it.
		const problems = Object.entries(sizes).flatMap(([path, recorded]) => {
			const file = join(repo, path);
			if (!existsSync(file)) return [`${path}: recorded ${recorded}, and the file is gone`];
			const size = imageSize(file);
			if (size === undefined) return [`${path}: not a format this reader can measure`];
			return `${size.width}x${size.height}` === recorded
				? []
				: [`${path}: recorded ${recorded}, the file is ${size.width}x${size.height}`];
		});
		expect(problems, "a picture and its record disagree — recapture, or re-record if the change is meant").toEqual([]);
	});

	test("leave no image in the groups unrecorded", () => {
		// An orphan is the other half: a picture nobody recorded is one nobody will notice going stale,
		// and `sync:docs` removing a copy no page names is the only reason it can disappear on its own.
		const recorded = new Set(Object.keys(sizes));
		const orphans = GROUPS.flatMap((group) => picturesIn(group).filter((path) => !recorded.has(path)));
		expect(orphans, "an image no record names — shoot it again, or add it to the record").toEqual([]);
	});
});

describe("a page and the picture beside it", () => {
	/** One sized image a page declares: the file it names, and the pair it claims. */
	interface Declared {
		page: string;
		src: string;
		width: number;
		height: number;
	}

	/** Every page that shows a picture: the site's own, and the two entry READMEs. */
	function pages(): string[] {
		const found = ["README.md", "README.zh-CN.md"].filter((path) => existsSync(join(repo, path)));
		const walk = (dir: string): void => {
			for (const name of readdirSync(dir).sort()) {
				const path = join(dir, name);
				if (statSync(path).isDirectory()) {
					if (!name.startsWith("_") && name !== "assets") walk(path);
					continue;
				}
				if (name.endsWith(".md")) found.push(posixPath(relative(repo, path)));
			}
		};
		walk(join(repo, "docs"));
		return found;
	}

	/** The images a page declares with a `width` and a `height`, in any attribute order. */
	function declared(page: string): Declared[] {
		const text = readFileSync(join(repo, page), "utf8");
		const rows: Declared[] = [];
		for (const [tag] of text.matchAll(/<img\b[^>]*>/g)) {
			const src = /src="([^"]+)"/.exec(tag)?.[1];
			const width = /width="(\d+)"/.exec(tag)?.[1];
			const height = /height="(\d+)"/.exec(tag)?.[1];
			if (src === undefined || width === undefined || height === undefined) continue;
			if (/^(?:https?:|data:|\/\/)/.test(src)) continue;
			rows.push({ page, src, width: Number(width), height: Number(height) });
		}
		return rows;
	}

	test("declares the size of the file it names, at the scale the capture shoots", () => {
		// Two scales are in the kit: the poster set shoots 1×, a page may name its double. A pair
		// that is neither is a page describing a picture nobody has.
		const problems = pages().flatMap((page) =>
			declared(page).flatMap((row) => {
				const file = join(dirname(join(repo, page)), row.src);
				if (!existsSync(file)) return [`${page}: ${row.src} is not there`];
				const size = imageSize(file);
				if (size === undefined) return [`${page}: ${row.src} is not a format this reader can measure`];
				const matches = [1, 2].some((scale) => row.width * scale === size.width && row.height * scale === size.height);
				return matches
					? []
					: [`${page}: declares ${row.width}×${row.height} for ${row.src}, which is ${size.width}×${size.height}`];
			}),
		);
		expect(problems, "a page and its picture disagree — the recapture updates the pair").toEqual([]);
	});
});

describe("the site's copies", () => {
	test("are their own sources, byte for byte, by the generator's own dry run", () => {
		// The generator is the one thing that knows what a copy is; a dry run is the same scan without
		// the writes, so a stale or orphaned copy shows up as work it says it would do.
		const report = syncDocsAssets({ dryRun: true });
		expect(
			{ copied: report.copied, removed: report.removed },
			"`bun run sync:docs` would change the site — run it, and commit what it writes",
		).toEqual({ copied: [], removed: [] });
	});
});
