/**
 * The frame each shipped capture was taken of (dev tooling).
 *
 * A capture cannot be re-proved pixel for pixel: Terminal.app's subpixel antialiasing differs
 * between two runs of the same code, so a stored image is never byte-identical to a fresh one.
 * What a capture *can* record is the frame that was on screen, so `captureScreen` writes the
 * fingerprint of the frame it drew beside the asset, and `scripts/screenshots.test.ts` fails
 * when the renderer no longer produces it — which is the drift the picture cannot report about
 * itself.
 *
 * The record holds the grid as well as the text: a frame's *height* is what the picture's spare
 * rows are measured in, and a component that grows a row moves it without changing a word it
 * prints. Since the height is measured from the renderer rather than pinned in the source, the
 * recorded height is the only thing a re-measured frame can be held to.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { now as fixtureNow } from "./fixtures/shared.ts";

/** The record: one entry per captured frame, beside the frames it describes. */
const FRAMES = join(import.meta.dir, "frames.json");

/** What one capture recorded: the frame's text, and the grid it was drawn at. */
export interface FrameRecord {
	/** The hash of the frame's text, with the styling stripped. */
	fingerprint: string;
	/** The frame's columns, when the capture recorded them. */
	width?: number;
	/** The frame's rows, which is what a spare or a clipped row moves. */
	rows?: number;
}

/**
 * Draw one frame with the clock its fixtures were built against.
 *
 * A fixture places a watcher's start at `now - 12m` and the screen prints the age against the
 * wall clock, so a render a second after the picture says `721s` where the picture says `720s`.
 * The capture draws the frame, then re-renders it to record its fingerprint, and the test renders
 * it again: three moments, three texts — which is a frame nobody can reproduce, not a frame that
 * drifted. Freezing the clock for the render makes a frame a pure function of its fixtures, so
 * the picture, the record, and the test are the same frame.
 */
export function frameLines(
	screen: { render(width: number, rows: number): string[] },
	width: number,
	rows: number,
): string[] {
	const wallClock = Date.now;
	Date.now = () => fixtureNow;
	try {
		return screen.render(width, rows);
	} finally {
		Date.now = wallClock;
	}
}

/**
 * The fingerprint of one frame: its text, with the styling stripped.
 *
 * The colors are left out because a frame's escape codes are decided by the terminal that asked
 * for it — Pi's theme layer picks truecolor, 256-color, or none from `TERM` — so a runner can
 * never reproduce the codes of the Mac that captured the picture, and hashing them would fail
 * every job. The text is the part a renderer change moves: it carries Pi's version, every label,
 * the wrapping, and the right-aligned columns. A palette edit is still caught, by the theme's own
 * tests and by eye on the picture it repaints.
 */
export function frameFingerprint(lines: string[]): string {
	const text = lines.map((line) => stripTerminalSequences(line)).join("\n");
	return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** Whether two records claim the same frame, grid and all. */
export function sameFrame(a: FrameRecord | undefined, b: FrameRecord | undefined): boolean {
	if (a === undefined || b === undefined) return false;
	if (a.fingerprint !== b.fingerprint) return false;
	// A record written before the grid was kept says nothing about one, so it claims nothing.
	if (a.rows !== undefined && b.rows !== undefined && a.rows !== b.rows) return false;
	return true;
}

/** Every recorded frame: screen name to what the capture recorded. */
export function readFrames(): Record<string, FrameRecord> {
	const frames: Record<string, FrameRecord> = {};
	if (!existsSync(FRAMES)) return frames;
	const parsed: unknown = JSON.parse(readFileSync(FRAMES, "utf-8"));
	if (typeof parsed !== "object" || parsed === null) return frames;
	for (const [name, value] of Object.entries(parsed)) {
		// A record from before the grid was kept is a bare fingerprint string.
		if (typeof value === "string") frames[name] = { fingerprint: value };
		else if (typeof value === "object" && value !== null && "fingerprint" in value) {
			const entry = value as FrameRecord;
			frames[name] = {
				fingerprint: String(entry.fingerprint),
				...(typeof entry.width === "number" ? { width: entry.width } : {}),
				...(typeof entry.rows === "number" ? { rows: entry.rows } : {}),
			};
		}
	}
	return frames;
}

/** Record what `name` was captured at, keeping every other screen's entry. */
export function recordFrame(name: string, record: FrameRecord): void {
	const merged = { ...readFrames(), [name]: record };
	const sorted = Object.entries(merged).sort(([a], [b]) => a.localeCompare(b));
	writeFileSync(FRAMES, `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`);
}
