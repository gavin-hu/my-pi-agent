/**
 * Which captured picture is behind the renderer that draws it (dev tooling).
 *
 * A capture cannot be re-proved pixel for pixel, so `frames.ts` records the frame each picture
 * was taken of, and `scripts/screenshots.test.ts` fails when the renderer has moved past it.
 * That test is a Mac's, though — it skips off macOS, because the header spells `option+enter`
 * there and `alt+enter` here — and it can say only one thing: "this frame moved".
 *
 * This module is the same comparison as a *report*, which is the thing a person about to open a
 * Terminal window actually needs: every screen named, the two fingerprints when they disagree,
 * and the one `capture:screens` command that fixes each. It also names the facts no test holds —
 * a record with no PNG beside it, a fingerprint for a screen the registry no longer has, a frame
 * whose height moved without moving a word, and a `chrome.webp` older than the PNG it is encoded
 * from.
 *
 * Pure: the screens, the record, the renderer and the directory's answers all arrive as
 * arguments, so the suite drives every verdict without a theme, a window, or a file.
 */

import type { FrameRecord } from "./frames.ts";
import type { Screen } from "./index.ts";

/** What one screen is, relative to the picture recorded for it. */
export type Verdict =
	/** The record and the frame the code draws agree, grid and text. */
	| "fresh"
	/** They disagree — the picture is behind the renderer, or nothing was recorded for it. */
	| "stale"
	/** A record with no picture beside it, so no window can be what it claims. */
	| "missing-picture"
	/** A record for a screen the registry no longer has. */
	| "orphan"
	/** The screen could not be drawn at all: the renderer threw. */
	| "error"
	/** The platform draws this frame differently, so nothing was compared. */
	| "uncompared";

/** One frame as the renderer draws it now: its lines, and the grid it was drawn at. */
export interface DrawnFrame {
	lines: string[];
	width: number;
	rows: number;
}

/** One row of the report. */
export interface AuditedScreen {
	name: string;
	verdict: Verdict;
	/** What the picture was captured of, when a record names it. */
	recorded?: FrameRecord;
	/** What the renderer draws now, when it could be drawn. */
	rendered?: FrameRecord;
	/** The failure's own words: why it is stale, or what threw. */
	detail?: string;
}

/** Everything the report is built from. */
export interface AuditInput {
	/** The registry, as `SCREENS` holds it. */
	screens: Record<string, Screen>;
	/** `frames.json`, as `readFrames()` answers it. */
	recorded: Record<string, FrameRecord>;
	/** Whether the picture for `asset` is on disk. */
	existing: (asset: string) => boolean;
	/** Draw one screen: its lines and the grid it was drawn at. */
	draw: (screen: Screen) => DrawnFrame;
	/** The fingerprint of those lines: `frameFingerprint`. */
	fingerprint: (lines: string[]) => string;
	/** False where the platform draws these frames differently, which is everywhere but macOS. */
	compare: boolean;
}

/** The verdicts that mean a person has to shoot something, in the order a report reads them. */
const BEHIND: readonly Verdict[] = ["stale", "missing-picture"];

/** Whether `verdict` names a picture that needs capturing. */
export function needsCapture(verdict: Verdict): boolean {
	return BEHIND.includes(verdict);
}

/** Whether `verdict` is a reason for the command to exit non-zero. */
export function isFailure(verdict: Verdict): boolean {
	return needsCapture(verdict) || verdict === "orphan" || verdict === "error";
}

/** Why two records of one frame disagree, in the words of the thing that moved. */
function drift(recorded: FrameRecord, rendered: FrameRecord): string | undefined {
	if (recorded.fingerprint !== rendered.fingerprint) return "the frame's text moved";
	if (recorded.rows !== undefined && rendered.rows !== undefined && recorded.rows !== rendered.rows) {
		return `the frame is ${rendered.rows} rows where the picture recorded ${recorded.rows}`;
	}
	if (recorded.width !== undefined && rendered.width !== undefined && recorded.width !== rendered.width) {
		return `the frame is ${rendered.width} columns where the picture recorded ${recorded.width}`;
	}
	return undefined;
}

/** One screen's row: recorded, on disk, and compared when there is something to compare. */
function judge(name: string, screen: Screen, input: AuditInput): AuditedScreen {
	const recorded = input.recorded[name];
	if (!input.existing(screen.asset)) return { name, verdict: "missing-picture", recorded };
	try {
		const drawn = input.draw(screen);
		const rendered: FrameRecord = {
			fingerprint: input.fingerprint(drawn.lines),
			width: drawn.width,
			rows: drawn.rows,
		};
		// A picture with no record cannot be proved: nothing says which frame it was taken of.
		if (recorded === undefined) {
			return { name, verdict: "stale", rendered, detail: "no frame is recorded for this picture" };
		}
		if (!input.compare) return { name, verdict: "uncompared", recorded };
		const moved = drift(recorded, rendered);
		return moved === undefined
			? { name, verdict: "fresh", recorded, rendered }
			: { name, verdict: "stale", recorded, rendered, detail: moved };
	} catch (error) {
		// One screen that cannot be drawn is its own row, and the rest of the report still runs:
		// a registry mid-edit is exactly when a person wants to read the other fourteen.
		return { name, verdict: "error", recorded, detail: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Judge every screen in the registry, plus every fingerprint that names nothing.
 *
 * Sorted by name so two runs of one tree are one report, and the orphans last within that order
 * because they are the only rows a person cannot fix by capturing.
 */
export function auditFrames(input: AuditInput): AuditedScreen[] {
	const rows = Object.entries(input.screens).map(([name, screen]) => judge(name, screen, input));
	for (const name of Object.keys(input.recorded)) {
		if (name in input.screens) continue;
		rows.push({ name, verdict: "orphan", recorded: input.recorded[name] });
	}
	return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** A record's fingerprint, or `—` where it has none. */
function fingerprintOf(record: FrameRecord | undefined): string {
	return record?.fingerprint ?? "—";
}

/** How one row reads in the verdict column. */
function verdictText(row: AuditedScreen): string {
	return row.verdict === "error" ? `error: ${row.detail ?? "the renderer threw"}` : row.verdict;
}

/** Pad `text` to `width` visible columns. */
function pad(text: string, width: number): string {
	return text + " ".repeat(Math.max(0, width - text.length));
}

/**
 * The report: a table, then the commands that fix it.
 *
 * The recipe is the point of the whole module, so a stale row is never reported without the one
 * command that fixes it, and the site's copies are named once rather than beside every row.
 */
export function auditOutput(rows: readonly AuditedScreen[], options: { compare: boolean }): string[] {
	const nameWidth = Math.max("screens".length, ...rows.map((row) => row.name.length));
	const lines = [
		`${pad("screens", nameWidth)}  ${pad("recorded", 16)}  ${pad("rendered", 16)}  verdict`,
		...rows.map((row) => {
			const verdict = row.verdict === "stale" && row.detail ? `${row.verdict}: ${row.detail}` : verdictText(row);
			return `${pad(row.name, nameWidth)}  ${pad(fingerprintOf(row.recorded), 16)}  ${pad(fingerprintOf(row.rendered), 16)}  ${verdict}`;
		}),
		"",
	];

	if (!options.compare) {
		lines.push(
			"the frames are drawn for macOS — the header spells `option+enter` there and `alt+enter` here —",
			"so nothing is compared on this platform; run this on the Mac that shoots them.",
			"",
		);
	}

	const behind = rows.filter((row) => needsCapture(row.verdict));
	const recorded = rows.filter((row) => row.recorded !== undefined).length;
	lines.push(
		behind.length === 0
			? `every recorded screen is fresh${recorded === 0 ? " (none is recorded yet)" : ""}.`
			: `${behind.length} of ${recorded} recorded screens ${behind.length === 1 ? "is" : "are"} behind the renderer.`,
	);
	if (behind.length > 0) {
		for (const row of behind) lines.push(`  bun run capture:screens ${row.name}`);
		lines.push("  bun run sync:docs      # the site's copies under docs/assets/");
	}
	return lines;
}

/**
 * The front page's hero derivative, when it is older than the PNG it is encoded from.
 *
 * `capture:screens chrome` writes both, so this is a fact about a capture that half-ran, or a
 * webp someone copied back by hand: the site would serve an old hero under a fresh picture.
 */
export function derivativeWarning(pngMtimeMs: number | undefined, webpMtimeMs: number | undefined): string | undefined {
	if (pngMtimeMs === undefined || webpMtimeMs === undefined) return undefined;
	if (webpMtimeMs >= pngMtimeMs) return undefined;
	return "assets/screens/chrome.webp is older than chrome.png, so the site serves an old hero — `bun run capture:screens chrome` writes both.";
}
