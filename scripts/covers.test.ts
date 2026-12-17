/**
 * The covers: the pages in `assets/covers/`, the one stylesheet beside them, and the
 * PNG each page was captured as.
 *
 * A cover is the header a reader shows above an article, so it has two ways to be
 * wrong that no capture reports: a class worn with no rule renders as whatever it
 * inherits, and a PNG at the wrong size is a header a slot crops rather than fills.
 * Both are asserted here, and the palette is held to the cards' own block rather than
 * to a second copy of the kit's values.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { COVERS, VIEWPORT_WIDTH, fitsExpression } from "./shots/covers.ts";
import { repo } from "./theme.ts";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A picture's pixel size, read from its header rather than by decoding it. */
function imageSize(file: string): { width: number; height: number } | undefined {
	const bytes = readFileSync(file);
	if (bytes.subarray(0, 8).equals(PNG_MAGIC)) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
	if (bytes.subarray(0, 4).toString("ascii") !== "RIFF") return undefined;
	const chunk = bytes.subarray(12, 16).toString("ascii");
	if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
	if (chunk === "VP8L") {
		const bits = bytes.readUInt32LE(21);
		return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
	}
	return undefined;
}

/** The covers' directory, where the pages, their stylesheet and the PNGs live. */
const coversDir = join(repo, "assets", "covers");

/** One sheet, comments stripped: a file name in the prose must not pass for a class. */
function stylesheet(file: string): string {
	return readFileSync(join(coversDir, file), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
}

/** One page's text, by the file name `COVERS` records. */
function pageText(page: string): string {
	return readFileSync(join(coversDir, page), "utf-8");
}

/** Every selector the stylesheet declares, one entry per part of a `a, b { … }` prelude. */
function selectors(css: string): string[] {
	return [...css.matchAll(/([^{}]+)\{/g)]
		.flatMap((match) => (match[1] ?? "").split(","))
		.map((selector) => selector.trim().replace(/\s+/g, " "))
		.filter(Boolean);
}

/** The classes a selector list styles. */
function styledClasses(list: readonly string[]): Set<string> {
	return new Set(
		list.flatMap((selector) => [...selector.matchAll(/\.([A-Za-z][\w-]*)/g)].map((match) => match[1] ?? "")),
	);
}

/** The classes the pages wear, as the tokens of every `class` attribute they carry. */
function wornClasses(pages: readonly string[]): Set<string> {
	return new Set(
		pages
			.flatMap((html) => [...html.matchAll(/class="([^"]*)"/g)])
			.flatMap((match) => (match[1] ?? "").split(/\s+/))
			.filter(Boolean),
	);
}

/** Every selector the stylesheet declares more than once, sorted. */
function declaredTwice(list: readonly string[]): string[] {
	const counts = new Map<string, number>();
	for (const selector of list) counts.set(selector, (counts.get(selector) ?? 0) + 1);
	return [...counts]
		.filter(([, count]) => count > 1)
		.map(([selector]) => selector)
		.sort();
}

/** The one box `covers.css` states, and the window the capture opens at, which must reach it. */
describe("the cover box", () => {
	const css = stylesheet("covers.css");
	const block = /\.cover \{([^}]*)\}/.exec(css)?.[1] ?? "";

	test("is stated once, in the stylesheet the capture reads", () => {
		expect({
			width: /\bwidth: (\d+)px/.exec(block)?.[1],
			height: /\bheight: (\d+)px/.exec(block)?.[1],
		}).toEqual({ width: "1600", height: "900" });
		expect(VIEWPORT_WIDTH).toBeGreaterThanOrEqual(Number(/\bwidth: (\d+)px/.exec(block)?.[1]));
	});

	test("is measured by the overflow gate rather than by a number of its own", () => {
		expect(fitsExpression()).toContain("getBoundingClientRect");
		expect(fitsExpression()).not.toMatch(/1600|900/);
	});
});

describe("the cover pages", () => {
	test("every cover is a page that links the one stylesheet", () => {
		for (const [name, cover] of Object.entries(COVERS)) {
			expect(existsSync(join(coversDir, cover.page)), name).toBe(true);
			const html = pageText(cover.page);
			expect(html, `${name} must link ./covers.css`).toContain('<link rel="stylesheet" href="./covers.css" />');
			expect(html, `${name} must open with the cover element`).toContain('class="cover"');
		}
	});

	test("every class a page wears has a rule, and every rule is worn", () => {
		const styled = styledClasses(selectors(stylesheet("covers.css")));
		const worn = wornClasses(Object.values(COVERS).map((cover) => pageText(cover.page)));
		expect([...worn].filter((name) => !styled.has(name)).sort()).toEqual([]);
		expect([...styled].filter((name) => !worn.has(name)).sort()).toEqual([]);
	});

	test("no selector is declared twice", () => {
		expect(declaredTwice(selectors(stylesheet("covers.css")))).toEqual([]);
	});

	test("is dark by construction, because it is the cards' block and no second palette", () => {
		// A cover is the cards' poster in another box: `file://`, one appearance, the kit's dark tokens.
		// `scripts/palette.test.ts` holds both sheets' values and `bun run sync:palette` writes them, so
		// a light palette can only arrive here as a media query or a theme attribute — a palette that
		// suite and this one would both miss.
		const css = stylesheet("covers.css");
		expect(css).not.toContain("prefers-color-scheme");
		expect(css).not.toContain("[data-theme");
	});
});

describe("the cover PNGs", () => {
	/** What X accepts of a posted image: 5 MB, and 4096 pixels on the longest side. */
	const PHOTO_BYTES = 5 * 1024 * 1024;
	const PHOTO_SIDE = 4096;

	/** The scale every cover is captured at, because the PNG is what a reader scales. */
	const SCALE = 2;

	test("is twice the box, and a picture a reader can take", () => {
		const css = stylesheet("covers.css");
		const block = /\.cover \{([^}]*)\}/.exec(css)?.[1] ?? "";
		const box = {
			width: Number(/\bwidth: (\d+)px/.exec(block)?.[1]),
			height: Number(/\bheight: (\d+)px/.exec(block)?.[1]),
		};
		const problems = Object.entries(COVERS).flatMap(([name, cover]) => {
			const file = join(coversDir, cover.png);
			if (!existsSync(file)) return [`${name}: ${cover.png} is not in assets/covers/`];
			const size = imageSize(file);
			if (size === undefined) return [`${name}: ${cover.png} has no readable size`];
			const found: string[] = [];
			const bytes = statSync(file).size;
			if (bytes > PHOTO_BYTES) found.push(`${name}: ${Math.round(bytes / 1024)} KB is past X's 5 MB`);
			if (size.width > PHOTO_SIDE || size.height > PHOTO_SIDE) {
				found.push(`${name}: ${size.width}×${size.height} is past X's ${PHOTO_SIDE} px side`);
			}
			if (size.width !== box.width * SCALE || size.height !== box.height * SCALE) {
				found.push(`${name}: ${size.width}×${size.height} is not ${SCALE}× the ${box.width}×${box.height} cover`);
			}
			return found;
		});
		expect(problems).toEqual([]);
	});
});
