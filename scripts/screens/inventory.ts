/**
 * What the tree answers about the frames and the pages (dev tooling).
 *
 * Two commands ask the same four questions — `verify:screens` to judge, `capture:screens
 * sheet` to draw — so the answers live here: where a capability's package is, which asset
 * stems each page shows, which stems are on disk, and how a frame is drawn. Everything else
 * in `screens/` is pure, and this is the one module that reads the tree for both.
 */

import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { siteImages } from "../docs-assets.ts";
import { frameFingerprint, frameLines } from "./frames.ts";
import type { Screen } from "./index.ts";
import { SCREENS } from "./index.ts";
import { extensionOwners } from "./stories.ts";
import { shotSize } from "./surface.ts";
import type { CoverageInput } from "./coverage.ts";

/** The repository, resolved from this file rather than the cwd. */
export const REPO = dirname(dirname(import.meta.dir));

/** Where the pictures and the record beside them live. */
export const FRAMES_DIR = join(REPO, "assets", "screens");

/** These frames are drawn for macOS alone: the header spells the platform's own option-key word. */
export const CAPTURE_PLATFORM = "darwin";

/**
 * Draw a frame the way the capture would.
 *
 * `rows` is the height the frame *filled*, not the window it was drawn in: the window is the
 * registry's decision (`size`), while the filled height is the half a component moves by
 * gaining a line — the drift a picture cannot report about itself.
 */
export function draw(screen: Screen): { lines: string[]; width: number; rows: number } {
	const size = shotSize(screen);
	const lines = frameLines(screen, size.width, size.rows);
	return { lines, width: size.width, rows: lines.length };
}

/**
 * The asset stems on disk that could be a capability's picture.
 *
 * `assets/screens` only: a block under `assets/tools/` is the tool gallery's, shot by
 * `capture:tool-pngs` and held to its own record, so asking a story to claim one would be a
 * report about the wrong thing. A derivative (`chrome.webp`) is not a picture either.
 */
export function assetsOnDisk(): string[] {
	const dir = FRAMES_DIR;
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".png"))
		.map((name) => name.slice(0, -4));
}

/** The capability each page serves, and the asset stems that page shows. */
export function shownPerPage(): { byCapability: Map<string, string[]>; anywhere: Set<string> } {
	const byCapability = new Map<string, string[]>();
	const anywhere = new Set<string>();
	for (const reference of siteImages(join(REPO, "docs"))) {
		if (!reference.path.endsWith(".png")) continue;
		const stem = reference.path.replace(/^assets\/(?:screens|tools)\//, "").replace(/\.png$/, "");
		anywhere.add(stem);
		const capability = /^extensions\/(.+)\.md$/.exec(reference.page)?.[1];
		if (capability === undefined || capability === "README") continue;
		byCapability.set(capability, [...(byCapability.get(capability) ?? []), stem]);
	}
	return { byCapability, anywhere };
}

/** Everything the coverage report and the sheet are built from, read from the tree. */
export function readCoverageInput(): CoverageInput {
	const pages = shownPerPage();
	return {
		screens: SCREENS,
		recorded: readFrames(),
		owners: extensionOwners(REPO),
		shown: pages.byCapability,
		shownAnywhere: pages.anywhere,
		exists: (shot) => existsSync(join(REPO, "assets", shot.kind === "tool" ? "tools" : "screens", `${shot.name}.png`)),
		assets: assetsOnDisk(),
		draw,
		fingerprint: frameFingerprint,
		compare: process.platform === CAPTURE_PLATFORM,
	};
}

// Imported last so the module's own reads above stay the first thing a reader sees.
import { readFrames } from "./frames.ts";
