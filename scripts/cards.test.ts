/**
 * The posting cards: the pages in `assets/cards/`, and the one stylesheet beside them.
 *
 * The two are only right together, so both directions are asserted here. A class a page wears
 * with no rule renders in whatever its element inherits, and a selector declared twice leaves one
 * copy dead — often the copy whose comment claims a position in the file it no longer has. Neither
 * fails a capture, and both shipped past `bun run check` while the suite walked one way only.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { CARDS, fitsExpression, parseArgs as parseCardArgs, VIEWPORT_WIDTH } from "./shots/cards.ts";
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

/** The cards' directory, where both the pages and their one stylesheet live. */
const cardsDir = join(repo, "assets", "cards");

/** The stylesheet, comments stripped: a file name in the prose must not pass for a class. */
function stylesheet(): string {
	return readFileSync(join(cardsDir, "cards.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
}

/** One page's text, by the file name `CARDS` records. */
function pageText(page: string): string {
	return readFileSync(join(cardsDir, page), "utf-8");
}

/** Every page's text, in the order `CARDS` records them. */
function pageTexts(): string[] {
	return Object.values(CARDS).map((card) => pageText(card.page));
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

/**
 * The posters are the browser kit's palette in a fixed box: a page opened from `file://`
 * cannot import `lib/surface/web/tokens.ts`, so the values are a copy. `scripts/palette.test.ts`
 * holds every one of them and `bun run sync:palette` writes them; what is left here is the fact the
 * copy has to keep — one palette, dark, with no second one hiding behind a preference.
 */
describe("posting card shot arguments", () => {
	test("captures every card at 2x by default", () => {
		const options = parseCardArgs([]);
		expect(options.cards).toEqual(Object.keys(CARDS));
		expect(options.out).toBe("");
		expect(options.scale).toBe(2);
		expect(options.waitMs).toBe(8000);
	});

	test("naming a card captures only it, and the flags override the defaults", () => {
		const options = parseCardArgs(["graphic", "-o", "shot.png", "--scale", "1", "--wait", "100"]);
		expect(options.cards).toEqual(["graphic"]);
		expect(basename(options.out)).toBe("shot.png");
		expect(options.scale).toBe(1);
		expect(options.waitMs).toBe(100);
	});

	test("several cards may be named at once, in the order given", () => {
		// The board pair is captured together in practice; the default set is no longer
		// the only way to ask for more than one card.
		expect(parseCardArgs(["board", "team"]).cards).toEqual(["board", "team"]);
	});

	test("rejects a fixed width, an unknown card, and one output for two cards", () => {
		const invalid: ReadonlyArray<readonly [argv: string[], message: string]> = [
			[["--width", "900"], "--width is fixed: a card sizes itself in its own stylesheet"],
			[["poster"], 'unknown card "poster"; expected flow, graphic, board'],
			[["-o", "shot.png"], "-o names one file; capture one card at a time"],
			[["board", "team", "-o", "shot.png"], "-o names one file; capture one card at a time"],
			[["--theme", "sepia"], "--theme must be light or dark"],
			[["--nope"], "unknown option --nope"],
		];
		for (const [argv, message] of invalid) {
			expect(() => parseCardArgs(argv), argv.join(" ")).toThrow(message);
		}
	});
});

describe("posting card palette", () => {
	test("is one palette, dark by construction, with none hidden behind a preference", () => {
		// A page opened from `file://` carries the palette its own `:root` states: there is no served
		// stylesheet to switch it, and a card is a fixed box rather than a page that follows a
		// reader's preference. So the values are the kit's *dark* tokens and the only palette this
		// sheet has — a `prefers-color-scheme` block or a `[data-theme]` override would be a second
		// palette no table reads, because every value comes from one block.
		const css = stylesheet();
		expect(css).not.toContain("prefers-color-scheme");
		expect(css).not.toContain("[data-theme");
	});
});

describe("posting card pages", () => {
	test("every card is a page that links the one stylesheet", () => {
		// A page that lost its `<link>` still captures — as an unstyled, overflowing poster —
		// so the pairing the set rests on is asserted here instead of being left to a capture
		// that CI never runs.
		for (const [name, card] of Object.entries(CARDS)) {
			expect(existsSync(join(cardsDir, card.page)), name).toBe(true);
			const html = pageText(card.page);
			expect(html, `${name} must link ./cards.css`).toContain('<link rel="stylesheet" href="./cards.css" />');
			expect(html, `${name} must open with the card element`).toContain('class="card');
		}
	});

	test("every class a page wears has a rule", () => {
		// Written page-first, because that is the direction a reader works in: a class added to a
		// page and not to the stylesheet wears whatever it inherits, which is how a lane label
		// spent a review and a capture in the wrong accent.
		const styled = styledClasses(selectors(stylesheet()));
		expect([...wornClasses(pageTexts())].filter((name) => !styled.has(name)).sort()).toEqual([]);
	});

	test("the stylesheet has no rule no page uses", () => {
		// The other direction: the classes are what this set's renames touch, and a leftover
		// selector is invisible until someone reads all 700 lines.
		const worn = wornClasses(pageTexts());
		expect([...styledClasses(selectors(stylesheet()))].filter((name) => !worn.has(name)).sort()).toEqual([]);
	});

	test("no selector is declared twice", () => {
		// One class does not outrank another, so a class the page already wears is either stated
		// once, after the rule it overrides, or stated twice with the earlier copy dead.
		expect(declaredTwice(selectors(stylesheet()))).toEqual([]);
	});

	test("the reading sees a class with no rule, and a selector declared twice", () => {
		// Both checks above pass on a parse that matched nothing, so the parse is held to a
		// stylesheet whose two defects are known.
		const css = ".a { color: red; }\n.a, .b { color: blue; }\n";
		expect(styledClasses(selectors(css))).toEqual(new Set(["a", "b"]));
		expect(declaredTwice(selectors(css))).toEqual([".a"]);
		expect(wornClasses(['<i class="a c"></i><i class="b  "></i>'])).toEqual(new Set(["a", "c", "b"]));
	});

	test("the stylesheet owns the poster box, and the window opens at least that wide", () => {
		// The capture used to police a size of its own, which is how a box can be stated in
		// two places and drift in one. `cards.css` states it; this holds the number and the
		// window hint to it.
		const block = /\.card \{([^}]*)\}/.exec(stylesheet())?.[1] ?? "";
		expect({ width: /\bwidth: (\d+)px/.exec(block)?.[1], height: /\bheight: (\d+)px/.exec(block)?.[1] }).toEqual({
			width: "1200",
			height: "675",
		});
		expect(VIEWPORT_WIDTH).toBeGreaterThanOrEqual(Number(/\bwidth: (\d+)px/.exec(block)?.[1]));
	});

	/**
	 * What X accepts of a posted photo: 5 MB, and 4096 pixels on the longest side. A card is
	 * posted as a picture, so the set that cannot be posted is a set the capture has outgrown.
	 */
	const PHOTO_BYTES = 5 * 1024 * 1024;
	const PHOTO_SIDE = 4096;

	/** The scale every card is captured at, because the PNG is what X scales down from. */
	const SCALE = 2;

	/** The box one card's page gives it: the `.card` block, overridden by a height modifier. */
	function boxOf(page: string): { width: number; height: number } {
		const css = stylesheet();
		const base = /\.card \{([^}]*)\}/.exec(css)?.[1] ?? "";
		const worn = /class="(card[^"]*)"/.exec(page)?.[1]?.split(/\s+/) ?? [];
		const heights = worn
			.filter((name) => name !== "card")
			.map((name) => new RegExp(`\\.${name} \\{([^}]*)\\}`).exec(css)?.[1] ?? "")
			.map((rule) => Number(/\bheight: (\d+)px/.exec(rule)?.[1]))
			.filter((value) => Number.isFinite(value));
		return {
			width: Number(/\bwidth: (\d+)px/.exec(base)?.[1]),
			height: heights.length > 0 ? Math.max(...heights) : Number(/\bheight: (\d+)px/.exec(base)?.[1]),
		};
	}

	test("every card is a PNG X can post, at twice the box its page gives it", () => {
		// The capture checks that a card's content fits, not that the PNG it wrote can be
		// posted: a `--scale 3` or a modifier with no height beside it is a picture no feed
		// takes, and nothing else reads these numbers.
		const problems = Object.entries(CARDS).flatMap(([name, card]) => {
			const file = join(cardsDir, card.png);
			if (!existsSync(file)) return [`${name}: ${card.png} is not in assets/cards/`];
			const size = imageSize(file);
			if (size === undefined) return [`${name}: ${card.png} has no readable size`];
			const box = boxOf(pageText(card.page));
			const found: string[] = [];
			const bytes = statSync(file).size;
			if (bytes > PHOTO_BYTES) found.push(`${name}: ${Math.round(bytes / 1024)} KB is past X's 5 MB`);
			if (size.width > PHOTO_SIDE || size.height > PHOTO_SIDE) {
				found.push(`${name}: ${size.width}×${size.height} is past X's ${PHOTO_SIDE} px side`);
			}
			if (size.width !== box.width * SCALE || size.height !== box.height * SCALE) {
				found.push(`${name}: ${size.width}×${size.height} is not ${SCALE}× the ${box.width}×${box.height} card`);
			}
			return found;
		});
		expect(problems).toEqual([]);
	});

	test("the box a page gives itself is the one a modifier states, not a second copy", () => {
		// The parse above is held to the three cards whose height is not the default, so a
		// modifier renamed in the stylesheet fails here rather than silently measuring 675.
		expect(boxOf(pageText("black-box-hero.html"))).toEqual({ width: 1200, height: 628 });
		expect(boxOf(pageText("black-box-tail.html"))).toEqual({ width: 1200, height: 400 });
		expect(boxOf(pageText("ends.html"))).toEqual({ width: 1200, height: 1500 });
		expect(boxOf(pageText("board.html"))).toEqual({ width: 1200, height: 675 });
	});

	test("the overflow gate measures the page, not a number of its own", () => {
		expect(fitsExpression()).toContain("getBoundingClientRect");
		expect(fitsExpression()).not.toMatch(/1200|675/);
	});
});
