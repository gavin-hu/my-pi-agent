/**
 * Which picture is behind the renderer, and which capability is behind a picture:
 * `bun run verify:screens` (dev tooling).
 *
 * Two tables, because there are two questions. The frame table is `screens/audit.ts`: every
 * registered screen, the fingerprint `frames.json` recorded for it, the one the renderer draws
 * now, and one `capture:screens` command per picture that needs shooting. The coverage table is
 * `screens/coverage.ts`: every capability, the story that proves it, the shots that claim it, and
 * the six facts that can be wrong about that — no picture, a picture no page shows, a frame behind
 * the record, a missing asset, two shots of one thing, an asset nothing claims.
 *
 * Read-only. The only module that writes a fingerprint is the capture, and a record written
 * without a window would be a green claim over a stale picture.
 *
 * Exit 1 when a picture is behind or missing, or a record names no screen; `--coverage` adds the
 * capability table, and `--strict` lets its rows fail the run too — which is how the gate holds a
 * page with no picture.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { auditFrames, auditOutput, derivativeWarning, isFailure } from "./screens/audit.ts";
import { coverage, coverageOutput, isCoverageFailure, type CoverageInput } from "./screens/coverage.ts";
import { siteImages } from "./docs-assets.ts";
import { frameFingerprint, frameLines, readFrames } from "./screens/frames.ts";
import { SCREENS, type Screen } from "./screens/index.ts";
import { extensionOwners } from "./screens/stories.ts";
import { shotSize } from "./screens/surface.ts";

/** The repository, resolved from this file rather than the cwd. */
const REPO = dirname(import.meta.dir);

/** Where the pictures and the record beside them live. */
const FRAMES = join(REPO, "assets", "screens");

/** The front page's hero: the picture, and the derivative encoded from it by the same capture. */
const HERO_PNG = "chrome.png";
const HERO_WEBP = "chrome.webp";

/** These frames are drawn for macOS alone: the header spells the platform's own option-key word. */
const CAPTURE_PLATFORM = "darwin";

/** A file's modification time, or `undefined` when it is not there. */
function mtime(path: string): number | undefined {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return undefined;
	}
}

/** The asset stems on disk that a picture could be, per group. Derivatives are not pictures. */
function assetsOnDisk(): string[] {
	const stems: string[] = [];
	for (const group of ["screens", "tools"]) {
		const dir = join(REPO, "assets", group);
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir)) {
			if (!name.endsWith(".png")) continue;
			stems.push(name.slice(0, -4));
		}
	}
	return stems;
}

/** The capability a site page belongs to, and the asset stems its own page shows. */
function shownPerPage(): { byCapability: Map<string, string[]>; anywhere: Set<string> } {
	const byCapability = new Map<string, string[]>();
	const anywhere = new Set<string>();
	for (const reference of siteImages(join(REPO, "docs"))) {
		const stem = reference.path.replace(/^assets\/(?:screens|tools)\//, "").replace(/\.png$/, "");
		if (!reference.path.endsWith(".png")) continue;
		anywhere.add(stem);
		const capability = /^extensions\/(.+)\.md$/.exec(reference.page)?.[1];
		if (capability === undefined || capability === "README") continue;
		byCapability.set(capability, [...(byCapability.get(capability) ?? []), stem]);
	}
	return { byCapability, anywhere };
}

/** Draw a frame the way the capture would, so the comparison is the capture's own frame. */
function draw(screen: Screen): { lines: string[]; width: number; rows: number } {
	const size = shotSize(screen);
	const lines = frameLines(screen, size.width, size.rows);
	return { lines, width: size.width, rows: size.rows };
}

/** The coverage half's inputs, read from the tree. */
function coverageInput(): CoverageInput {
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

function main(): void {
	const args = process.argv.slice(2);
	const unknown = args.filter((arg) => arg !== "--coverage" && arg !== "--strict");
	if (unknown.length > 0) {
		console.error(`unknown option ${unknown.join(", ")}; the flags are --coverage and --strict`);
		process.exit(1);
	}
	const compare = process.platform === CAPTURE_PLATFORM;
	const rows = auditFrames({
		screens: SCREENS,
		recorded: readFrames(),
		existing: (asset) => existsSync(join(FRAMES, `${asset}.png`)),
		draw,
		fingerprint: frameFingerprint,
		compare,
	});

	const lines = auditOutput(rows, { compare });
	const derivative = derivativeWarning(mtime(join(FRAMES, HERO_PNG)), mtime(join(FRAMES, HERO_WEBP)));
	if (derivative !== undefined) lines.push(derivative);

	const framesFailed = rows.some((row) => isFailure(row.verdict));
	let coverageFailed = false;
	if (args.includes("--coverage")) {
		const capabilityRows = coverage(coverageInput());
		lines.push("", ...coverageOutput(capabilityRows, { compare }));
		coverageFailed = args.includes("--strict") && capabilityRows.some((row) => isCoverageFailure(row));
	}
	process.stdout.write(`${lines.join("\n")}\n`);
	process.exit(framesFailed || coverageFailed ? 1 : 0);
}

if (import.meta.main) main();
