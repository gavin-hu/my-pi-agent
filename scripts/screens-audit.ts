/**
 * Which picture is behind the renderer: `bun run verify:screens` (dev tooling).
 *
 * Reads `frames.json`, draws each pinned frame through the same frozen clock a capture uses, and
 * prints the report `screens/audit.ts` builds: a row per screen, the two fingerprints when they
 * disagree, and one `bun run capture:screens <name>` per picture that needs shooting. Read-only —
 * the only module that writes a fingerprint is the capture, and a record written without a window
 * would be a green claim over a stale picture.
 *
 * Exit 1 when a picture is behind, missing, or a record names no screen; 0 otherwise, which
 * includes a platform that cannot draw these frames (`option+enter` on macOS, `alt+enter`
 * elsewhere) — an audit that cannot see is not an audit that failed.
 */

import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { auditFrames, auditOutput, derivativeWarning, isFailure } from "./screens/audit.ts";
import { frameFingerprint, frameLines, readFrames } from "./screens/frames.ts";
import { SCREENS, type Screen } from "./screens/index.ts";

/** Where the pictures and the record beside them live, resolved from this file rather than the cwd. */
const FRAMES = join(dirname(import.meta.dir), "assets", "screens");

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

function main(): void {
	const compare = process.platform === CAPTURE_PLATFORM;
	const recorded = readFrames();
	const rows = auditFrames({
		screens: SCREENS,
		recorded,
		existing: (asset) => existsSync(join(FRAMES, `${asset}.png`)),
		// A screen without a pinned size has no frame to draw, and `judge` has already said so.
		render: (screen: Screen) => frameLines(screen, screen.size?.width ?? 100, screen.size?.rows ?? 30),
		fingerprint: frameFingerprint,
		compare,
	});

	const lines = auditOutput(rows, { compare });
	const derivative = derivativeWarning(mtime(join(FRAMES, HERO_PNG)), mtime(join(FRAMES, HERO_WEBP)));
	if (derivative !== undefined) lines.push(derivative);
	process.stdout.write(`${lines.join("\n")}\n`);
	process.exit(rows.some((row) => isFailure(row.verdict)) ? 1 : 0);
}

if (import.meta.main) main();
