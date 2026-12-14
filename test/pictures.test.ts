/**
 * The pictures: every committed image the pack shows is the size the pack says it is, the site's
 * copies are its own sources, and no screen has fallen behind the renderer it was shot on.
 *
 * A picture is the one thing in this tree no suite can read the *content* of: nothing here can tell a
 * dark PNG shot on `#0d1117` from one shot on `#0a0a0a`, and `#1653`'s recolour proved it — 124
 * images went stale and every gate stayed green. What a file *can* be held to is its shape and its
 * copies, so that is what this suite holds: the recorded size, the orphan, and the byte equality of a
 * copy. The colour half is #1647's recapture and nobody's test, which is written down rather than
 * implied by a green run.
 *
 * Two sizes are in play and both are honest: `test/helpers/picture-sizes.json` is what was recorded
 * when the pictures were shot, and a page's declared `width`/`height` is the *display* size — the
 * codebase drawings are shot at `--scale 2`, so a page states 1280×446 for a 2560×892 file. The
 * declared case therefore accepts a scale of 1 or 2, the two the capture commands use, and nothing
 * else.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { imageSize } from "./helpers/image.ts";
import sizes from "./helpers/picture-sizes.json" with { type: "json" };
import { repo } from "../scripts/theme.ts";
import { auditFrames, isFailure } from "../scripts/screens/audit.ts";
import { frameFingerprint, frameLines, readFrames } from "../scripts/screens/frames.ts";
import { shotSize } from "../scripts/screens/surface.ts";
import { SCREENS, type Screen } from "../scripts/screens/index.ts";
import { syncDocsAssets } from "../scripts/docs-assets.ts";

/** The groups a picture lives in, and the command that shoots each — the manifest's own header. */
const GROUPS = ["assets/tools", "assets/cards", "assets/covers", "assets/screens", "docs/assets/screens"];

/** Every image extension a group may hold. */
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;

/** Every image under `dir`, relative to the repository, sorted so two runs agree. */
function picturesIn(dir: string): string[] {
	const found: string[] = [];
	const walk = (path: string): void => {
		for (const name of readdirSync(path).sort()) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (IMAGE.test(name)) found.push(relative(repo, child));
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

	test("leave no image in the five groups unrecorded", () => {
		// An orphan is the other half: a picture nobody recorded is one nobody will notice going stale,
		// and `sync:docs` removing a copy no page names is the only reason it can disappear on its own.
		const recorded = new Set(Object.keys(sizes));
		const orphans = GROUPS.flatMap((group) => picturesIn(group).filter((path) => !recorded.has(path)));
		expect(orphans, "an image no record names — shoot it again, or add it to the record").toEqual([]);
	});

	/**
	 * One window, one picture: every session frame is shot in `SESSION_WINDOW`, so every session
	 * picture is the same size.
	 *
	 * The renderer half of that rule is `scripts/screens/coverage.test.ts`; this is the picture half,
	 * and it is the only one that can see a shot taken at another window — a `capture:screens <name>`
	 * from an older checkout, say, which leaves one picture in the set a different shape while every
	 * frame in the registry still agrees.
	 */
	/**
	 * One window, one picture: every session frame shot in the same window is the same size.
	 *
	 * The renderer half of that rule is `scripts/screens/coverage.test.ts`; this is the picture half,
	 * and it is the only one that can see a shot taken at another window — a `capture:screens <name>`
	 * from an older checkout, say, which leaves one picture in the set a different shape while every
	 * frame in the registry still agrees. Two windows exist: the set's, and the hero's (`HERO_WINDOW`),
	 * which is the entry README's picture and met alone; frames at one window share one size.
	 */
	test("shoot every session frame at the size its own window gives", () => {
		// One size per window, not one size for the set: the hero is the entry README's picture, met
		// alone, so it is shot at `HERO_WINDOW`; every other frame shares the set's window.
		const byWindow = new Map<string, Set<string>>();
		const where = new Map<string, string[]>();
		for (const [name, screen] of Object.entries(SCREENS)) {
			const path = `assets/screens/${screen.asset}.png`;
			const size = Object.entries(sizes).find(([recorded]) => recorded === path)?.[1] ?? "no record to read";
			const window = `${screen.size.width}x${screen.size.rows}`;
			byWindow.set(window, new Set([...(byWindow.get(window) ?? []), size]));
			where.set(window, [...(where.get(window) ?? []), `${name} ${size}`]);
		}
		const split = [...byWindow]
			.filter(([, found]) => found.size > 1)
			.map(([window]) => `${window}: ${where.get(window)?.join(", ")}`);
		expect(split, "frames at one window are one picture size — recapture the ones that are not").toEqual([]);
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
				if (name.endsWith(".md")) found.push(relative(repo, path));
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
		// Two scales are in the kit: `capture:screens` and the poster set shoot 1×, the codebase page
		// shoots 2×. A pair that is neither is a page describing a picture nobody has.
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

describe("the screens' own record", () => {
	test("names a picture for every frame, and names no frame that is gone", () => {
		// `--pin` off macOS: the comparison needs the window the header is drawn in, but a missing
		// picture and an orphan are facts of the tree, and those are held everywhere.
		const compare = process.platform === "darwin";
		const rows = auditFrames({
			screens: SCREENS,
			recorded: readFrames(),
			existing: (asset) => existsSync(join(repo, "assets", "screens", `${asset}.png`)),
			draw: (screen: Screen) => {
				const size = shotSize(screen);
				const lines = frameLines(screen, size.width, size.rows);
				return { lines, width: size.width, rows: lines.length };
			},
			fingerprint: frameFingerprint,
			compare,
		});
		const failures = rows.filter((row) => isFailure(row.verdict)).map((row) => `${row.name}: ${row.verdict}`);
		expect(failures, "a screen is behind its picture, missing one, or recorded against a screen nobody has").toEqual(
			[],
		);
	});
});
