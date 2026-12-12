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

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { auditFrames, auditOutput, derivativeWarning, isFailure } from "./screens/audit.ts";
import { coverage, coverageOutput, isCoverageFailure } from "./screens/coverage.ts";
import { frameFingerprint, readFrames } from "./screens/frames.ts";
import { SCREENS } from "./screens/index.ts";
import { CAPTURE_PLATFORM, FRAMES_DIR, draw, readCoverageInput } from "./screens/inventory.ts";

/** Where the pictures and the record beside them live. */
const FRAMES = FRAMES_DIR;

/** The front page's hero: the picture, and the derivative encoded from it by the same capture. */
const HERO_PNG = "chrome.png";
const HERO_WEBP = "chrome.webp";

/** A file's modification time, or `undefined` when it is not there. */
function mtime(path: string): number | undefined {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return undefined;
	}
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
		const capabilityRows = coverage(readCoverageInput());
		lines.push("", ...coverageOutput(capabilityRows, { compare }));
		coverageFailed = args.includes("--strict") && capabilityRows.some((row) => isCoverageFailure(row));
	}
	process.stdout.write(`${lines.join("\n")}\n`);
	process.exit(framesFailed || coverageFailed ? 1 : 0);
}

if (import.meta.main) main();
