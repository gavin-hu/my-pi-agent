/**
 * Which captured picture is behind the renderer that draws it (dev tooling).
 *
 * A capture cannot be re-proved pixel for pixel, so `frames.ts` records the fingerprint of the
 * frame each picture was taken of, and `scripts/screenshots.test.ts` fails when the renderer has
 * moved past it. That test is a Mac's, though — it skips off macOS, because the header spells
 * `option+enter` there and `alt+enter` here — and it can say only one thing: "this frame moved".
 *
 * This module is the same comparison as a *report*, which is the thing a person about to open a
 * Terminal window actually needs: every screen named, the two fingerprints when they disagree,
 * and the one `capture:screens` command that fixes each. It also names three facts no test holds —
 * a record with no PNG beside it, a fingerprint for a screen the registry no longer has, and a
 * `chrome.webp` older than the PNG it is encoded from.
 *
 * Pure: the screens, the record, the renderer and the directory's answers all arrive as
 * arguments, so the suite drives every verdict without a theme, a window, or a file.
 */

import type { Screen } from "./index.ts";

/** What one screen is, relative to the picture recorded for it. */
export type Verdict =
	/** The record and the frame the code draws agree. */
	| "fresh"
	/** They disagree: the picture is behind the renderer. */
	| "stale"
	/** A fingerprint with no picture beside it, so no window can be what it claims. */
	| "missing-picture"
	/** A fingerprint for a screen the registry no longer has. */
	| "orphan"
	/** A screen that pins no size, so there is no frame a capture could record. */
	| "unrecorded"
	/** The screen could not be drawn at all: the renderer threw. */
	| "error"
	/** The platform draws this frame differently, so nothing was compared. */
	| "uncompared";

/** One row of the report. */
export interface AuditedScreen {
	name: string;
	verdict: Verdict;
	/** The fingerprint the picture was captured at, when one is recorded. */
	recorded?: string;
	/** The fingerprint the renderer draws now, when one could be drawn. */
	rendered?: string;
	/** The failure's own words, for an `error` row. */
	detail?: string;
}

/** Everything the report is built from. */
export interface AuditInput {
	/** The registry, as `SCREENS` holds it. */
	screens: Record<string, Screen>;
	/** `frames.json`, as `readFrames()` answers it. */
	recorded: Record<string, string>;
	/** Whether the picture for `asset` is on disk. */
	existing: (asset: string) => boolean;
	/** Draw one screen's lines: `frameLines` at its pinned size in the command, a stub in a test. */
	render: (screen: Screen) => string[];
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

/** One screen's row: recorded, on disk, and compared when there is something to compare. */
function judge(name: string, screen: Screen, input: AuditInput): AuditedScreen {
	const recorded = input.recorded[name];
	if (screen.size === undefined || recorded === undefined) return { name, verdict: "unrecorded", recorded };
	if (!input.existing(screen.asset)) return { name, verdict: "missing-picture", recorded };
	if (!input.compare) return { name, verdict: "uncompared", recorded };
	try {
		const rendered = input.fingerprint(input.render(screen));
		return { name, verdict: rendered === recorded ? "fresh" : "stale", recorded, rendered };
	} catch (error) {
		// One screen that cannot be drawn is its own row, and the rest of the report still runs:
		// a registry mid-edit is exactly when a person wants to read the other thirteen.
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

/** How one row reads in the verdict column. */
function verdictText(row: AuditedScreen): string {
	switch (row.verdict) {
		case "unrecorded":
			return "unrecorded (no pinned size)";
		case "error":
			return `error: ${row.detail ?? "the renderer threw"}`;
		default:
			return row.verdict;
	}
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
		...rows.map(
			(row) =>
				`${pad(row.name, nameWidth)}  ${pad(row.recorded ?? "—", 16)}  ${pad(row.rendered ?? "—", 16)}  ${verdictText(row)}`,
		),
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
