/**
 * Which capability has a picture, and which picture has a page (dev tooling).
 *
 * The frame audit answers whether a picture is the frame the code draws. It cannot answer the
 * question a reader has — "is the thing I am reading about shown anywhere?" — because a picture
 * nobody declared is not in the record to be judged. This is that half, and it is where a
 * capability's *absence* becomes a row.
 *
 * Six verdicts, one row each:
 *
 * - `fresh` — a shot proves it, the asset exists, the page shows it, and the frame is the one
 *   the renderer draws;
 * - `stale` — the asset is missing, or the frame has moved past the recorded one;
 * - `no-shot` — no shot proves it, which is a page with no picture;
 * - `unseen` — a shot proves it and no page shows that picture, which is a picture nobody reads;
 * - `orphan` — an asset no shot claims, which is a picture nothing explains;
 * - `redundant` — the same frame shot twice for one capability.
 *
 * Pure: the registry, the record, the trees and the pages' own references arrive as arguments.
 */

import type { FrameRecord } from "./frames.ts";
import { sameFrame } from "./frames.ts";
import type { Screen } from "./index.ts";
import type { DrawnFrame } from "./audit.ts";
import { capabilitiesOf, shotsOf, STORIES, type Owners, type Shot, type Story } from "./stories.ts";

/** What one capability is, relative to the pictures that should prove it. */
export type CoverageVerdict = "fresh" | "stale" | "no-shot" | "unseen" | "orphan" | "redundant";

/** One row: a capability, or an asset nothing claims. */
export interface CoverageRow {
	/** A `docs/extensions/` page stem, or the asset stem for an `orphan` row. */
	capability: string;
	/** The package that owns it, or `—` where the tree answers nothing. */
	pkg: string;
	/** The story that proves it, or `—`. */
	story: string;
	/** The shots that claim it, in reading order. */
	shots: string[];
	verdict: CoverageVerdict;
	/** Why, in the words of the fact that failed. */
	detail?: string;
}

/** Everything the report is built from. */
export interface CoverageInput {
	/** The rendered frames, as `SCREENS` holds them. */
	screens: Record<string, Screen>;
	/** `frames.json`, as `readFrames()` answers it. */
	recorded: Record<string, FrameRecord>;
	/** Capability to the package that owns it, as `extensionOwners` reads it. */
	owners: Owners;
	/** Capability to the asset stems its own page shows. */
	shown: ReadonlyMap<string, readonly string[]>;
	/** Every asset stem any site page shows, copies and derivatives aside. */
	shownAnywhere: ReadonlySet<string>;
	/** Whether a shot's asset is on disk, resolved the way `captureScreen` writes it. */
	exists: (shot: Shot) => boolean;
	/** Every asset stem on disk that a picture could be, for the `orphan` half. */
	assets: readonly string[];
	/** Draw a frame the way the capture would, for a freshness comparison. */
	draw: (screen: Screen) => DrawnFrame;
	/** The fingerprint of those lines. */
	fingerprint: (lines: string[]) => string;
	/** False where the platform draws these frames differently, so freshness is not compared. */
	compare: boolean;
	stories?: readonly Story[];
}

/** A shot's freshness, as the frame half would judge it. */
function freshness(
	shot: Shot,
	input: CoverageInput,
): { verdict: "fresh" } | { verdict: "stale"; detail: string } {
	// A page and a tool block are shot by their own commands and held to their own records;
	// only a frame this tooling draws has a fingerprint here.
	if (shot.kind === "page" || shot.kind === "tool") return { verdict: "fresh" };
	const screen = input.screens[shot.name];
	if (screen === undefined) return { verdict: "stale", detail: "no frame in the registry draws it" };
	if (!input.compare) return { verdict: "fresh" };
	const recorded = input.recorded[shot.name];
	if (recorded === undefined) return { verdict: "stale", detail: "no frame is recorded for this picture" };
	try {
		const drawn = input.draw(screen);
		const rendered: FrameRecord = {
			fingerprint: input.fingerprint(drawn.lines),
			width: drawn.width,
			rows: drawn.rows,
		};
		return sameFrame(recorded, rendered)
			? { verdict: "fresh" }
			: { verdict: "stale", detail: "the frame has moved past the recorded one" };
	} catch (error) {
		return { verdict: "stale", detail: error instanceof Error ? error.message : String(error) };
	}
}

/** Whether two shots of one capability are the same picture twice. */
function duplicates(a: Shot, b: Shot, input: CoverageInput): boolean {
	if (a.kind !== b.kind) return false;
	return sameFrame(input.recorded[a.name], input.recorded[b.name]);
}

/** One capability's row. */
function judgeCapability(
	capability: string,
	input: CoverageInput,
	shots: Shot[],
	shotStory: ReadonlyMap<string, string>,
): CoverageRow {
	const pkg = input.owners.byCapability.get(capability) ?? "—";
	const stories = [...new Set(shots.map((shot) => shotStory.get(shot.name) ?? "—"))].filter((id) => id !== "—");
	const story = stories[0] ?? "—";
	const row = (verdict: CoverageVerdict, detail?: string): CoverageRow => ({
		capability,
		pkg,
		story,
		shots: shots.map((shot) => shot.name),
		verdict,
		...(detail === undefined ? {} : { detail }),
	});

	if (shots.length === 0) return row("no-shot", "no story proves it");

	const first = shots[0];
	if (first !== undefined) {
		const pair = shots.find((shot) => shot !== first && duplicates(first, shot, input));
		if (pair !== undefined) return row("redundant", `${first.name} and ${pair.name} are the same frame`);
	}

	const missing = shots.find((shot) => !input.exists(shot));
	if (missing !== undefined) return row("stale", `${missing.name} is not on disk`);

	const seen = shots.filter((shot) => input.shownAnywhere.has(shot.name));
	if (seen.length === 0) return row("unseen", `no page shows ${shots.map((shot) => shot.name).join(" or ")}`);

	for (const shot of shots) {
		const state = freshness(shot, input);
		if (state.verdict === "stale") return row("stale", `${shot.name}: ${state.detail}`);
	}
	return row("fresh");
}

/** Every row the report prints: one per capability, then the assets nothing claims. */
export function coverage(input: CoverageInput): CoverageRow[] {
	const stories = input.stories ?? STORIES;
	const shots = shotsOf(stories);
	const byCapability = new Map<string, Shot[]>();
	for (const shot of shots) {
		for (const capability of shot.proves) {
			const forCapability = byCapability.get(capability) ?? [];
			forCapability.push(shot);
			byCapability.set(capability, forCapability);
		}
	}
	const shotStory = new Map(shots.map((shot) => [shot.name, shot.story]));
	const rows = capabilitiesOf(stories).map((capability) =>
		judgeCapability(capability, input, byCapability.get(capability) ?? [], shotStory),
	);

	const claimed = new Set(shots.map((shot) => shot.name));
	for (const asset of input.assets) {
		if (claimed.has(asset)) continue;
		rows.push({
			capability: asset,
			pkg: "—",
			story: "—",
			shots: [],
			verdict: "orphan",
			detail: input.shownAnywhere.has(asset) ? "a page shows it, and no story claims it" : "nothing shows it",
		});
	}
	return rows;
}

/** Whether a row is a reason for `--strict` to exit non-zero. */
export function isCoverageFailure(row: CoverageRow): boolean {
	return row.verdict !== "fresh";
}

/** The package as a reader says it: the four packs are named for their last segment. */
function shortPackage(pkg: string): string {
	return pkg === "—" ? pkg : pkg.replace("@gavin-hu/", "");
}

/** The report: one table, its counts, and the command that fixes what it names. */
export function coverageOutput(rows: readonly CoverageRow[], options: { compare: boolean }): string[] {
	const capWidth = Math.min(24, Math.max("capability".length, ...rows.map((row) => row.capability.length)));
	const pkgWidth = Math.min(18, Math.max("package".length, ...rows.map((row) => shortPackage(row.pkg).length)));
	const storyWidth = Math.min(24, Math.max("story".length, ...rows.map((row) => row.story.length)));
	const pad = (text: string, width: number): string => text + " ".repeat(Math.max(0, width - text.length));
	const cut = (text: string, width: number): string => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

	const lines = [
		`${pad("capability", capWidth)}  ${pad("package", pkgWidth)}  ${pad("story", storyWidth)}  ${pad("shot", 18)}  verdict`,
		...rows.map((row) => {
			const verdict = row.detail === undefined ? row.verdict : `${row.verdict}: ${row.detail}`;
			return `${pad(cut(row.capability, capWidth), capWidth)}  ${pad(cut(shortPackage(row.pkg), pkgWidth), pkgWidth)}  ${pad(cut(row.story, storyWidth), storyWidth)}  ${pad(cut(row.shots.join(", ") || "—", 18), 18)}  ${verdict}`;
		}),
		"",
	];

	const packages = new Set(rows.map((row) => row.pkg).filter((pkg) => pkg !== "—"));
	const verdicts = rows.filter((row) => row.verdict !== "fresh");
	const count = (verdict: CoverageVerdict): number => rows.filter((row) => row.verdict === verdict).length;
	lines.push(
		`${packages.size} packages · ${rows.filter((row) => row.verdict !== "orphan").length} capabilities · ` +
			`${count("no-shot")} unpictured · ${count("unseen")} unshown · ${count("stale")} behind · ${count("orphan")} claimed by nothing`,
	);

	if (!options.compare) {
		lines.push("", "freshness is not compared on this platform; the other five verdicts are.");
	}
	if (verdicts.length === 0) {
		lines.push("every capability is pictured, shown, and drawn by the code that owns it.");
		return lines;
	}

	const unpictured = rows.filter((row) => row.verdict === "no-shot").map((row) => row.capability);
	if (unpictured.length > 0) lines.push(`  bun run capture:screens ${unpictured.join(" ")}`);
	const shot = rows.filter((row) => row.verdict === "stale");
	if (shot.length > 0) lines.push(`  bun run capture:screens ${shot.flatMap((row) => row.shots).join(" ")}`);
	return lines;
}
