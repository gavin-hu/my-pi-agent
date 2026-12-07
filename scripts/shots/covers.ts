/**
 * Capture an article's cover with headless Chrome (dev tooling).
 *
 * The pages under `assets/covers/` are headers, not app surfaces and not posting
 * cards: a 1600×900 box with no server, no script and no webfont, so they open from
 * `file://`. A reader shows the picture above the article's own title, often in a
 * wider crop, which is why the design keeps its block centred — see `covers.css`.
 *
 *   bun run capture:covers                  # every cover
 *   bun run capture:covers black-box        # one cover
 *   bun run capture:covers black-box -o /tmp/cover.png --scale 3
 *
 * A cover that outgrows its box fails the run with the measured size instead of
 * being captured clipped, the same bargain `capture:cards` makes.
 */

import { fileURLToPath } from "node:url";
import { captureFullPage, readyWhen } from "../capture/chrome.ts";
import { listNames, parseShotArgs, runCli } from "../cli.ts";

/**
 * The window the capture opens at. The box itself is stated in `covers.css`, so this
 * is the width that keeps the first layout from reflowing before the window sizes
 * itself to the document.
 */
export const VIEWPORT_WIDTH = 1600;

/** One cover: the page to open and the PNG it is published as. */
export interface Cover {
	/** File name under `assets/covers/`. */
	page: string;
	/** Default output file name under `assets/covers/`. */
	png: string;
}

/** The covers, keyed by the name the command line takes; the suite reads this map. */
export const COVERS: Record<string, Cover> = {
	"black-box": { page: "black-box-cover.html", png: "black-box-cover.png" },
	team: { page: "team-cover.html", png: "team-cover.png" },
};

/** `assets/covers/`, anchored to this script so a capture does not depend on the cwd. */
const ASSETS = new URL("../../assets/covers/", import.meta.url);

/** The options after parsing; the cover names are already validated. */
export interface ShotOptions {
	/** Covers to capture, in the order given, or every cover. */
	covers: string[];
	/** One output path for one cover, or an empty string for the defaults. */
	out: string;
	/** Device pixel ratio. */
	scale: number;
	/** How long to wait for the page to settle, in milliseconds. */
	waitMs: number;
}

/** Parse the command line; throws a message the caller prints as usage. */
export function parseArgs(argv: string[]): ShotOptions {
	const parsed = parseShotArgs(argv, { out: "", scale: 2, maxPositional: Object.keys(COVERS).length });
	if (argv.includes("--width")) throw new Error("--width is fixed: a cover sizes itself in its own stylesheet");
	const covers = parsed.positional.length > 0 ? parsed.positional : Object.keys(COVERS);
	for (const name of covers) {
		if (!(name in COVERS)) throw new Error(`unknown cover "${name}"; expected ${listNames(Object.keys(COVERS))}`);
	}
	if (covers.length > 1 && parsed.out) throw new Error("-o names one file; capture one cover at a time");
	return { covers, out: parsed.out, scale: parsed.scale, waitMs: parsed.waitMs };
}

/** Resolves once the stylesheet is applied and the cover is in the document. */
function readyExpression(waitMs: number): string {
	return readyWhen('document.fonts.status === "complete" && !!document.querySelector(".cover")', waitMs);
}

/**
 * Fails the capture when the cover's content outgrows it. The box clips, so a
 * child's box is the only honest measurement: the document has no scroll extent to
 * compare, and the PNG would otherwise look complete while its last line was cut.
 */
export function fitsExpression(): string {
	return `(function () {
	var cover = document.querySelector(".cover");
	if (!cover) throw new Error("the cover is missing");
	var box = cover.getBoundingClientRect();
	var widest = 0;
	var lowest = 0;
	var nodes = cover.querySelectorAll("*");
	for (var index = 0; index < nodes.length; index++) {
		var rect = nodes[index].getBoundingClientRect();
		widest = Math.max(widest, rect.right - box.left);
		lowest = Math.max(lowest, rect.bottom - box.top);
	}
	if (widest > box.width + 0.5 || lowest > box.height + 0.5) {
		throw new Error("the cover overflows: content reaches " + Math.round(widest) + "×" +
			Math.round(lowest) + " in a " + Math.round(box.width) + "×" + Math.round(box.height) + " box");
	}
	return Math.round(box.width) + "×" + Math.round(box.height);
})()`;
}

/** Capture one cover and print the path written. */
async function capture(name: string, options: ShotOptions): Promise<void> {
	const cover = COVERS[name];
	const page = fileURLToPath(new URL(cover.page, ASSETS));
	const out = options.out || fileURLToPath(new URL(cover.png, ASSETS));
	await captureFullPage({
		url: `file://${page}`,
		origin: "file://",
		out,
		width: VIEWPORT_WIDTH,
		scale: options.scale,
		before: [{ expression: readyExpression(options.waitMs) }, { expression: fitsExpression() }],
	});
	console.log(out);
}

const USAGE = `usage: bun run capture:covers [${Object.keys(COVERS).join("|")}] [-o out.png] [--scale 2] [--wait 8000]`;

if (import.meta.main) {
	runCli(USAGE, async () => {
		const options = parseArgs(process.argv.slice(2));
		for (const name of options.covers) await capture(name, options);
	});
}
