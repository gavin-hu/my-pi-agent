/**
 * The class half of the kit's contract, read across every served page.
 *
 * The kit's own suite holds the inward answer — it names no class it no longer removes or ships. This
 * is the outward one: a page writes kit classes as strings no type checker sees (markup, a template
 * literal, a client bundle spliced into the document), so a kit rename leaves the old word behind and
 * the control draws with no rule at all while every suite stays green. `ef01313c` deleted `.bf-card`
 * and `.bf-chip` and renamed `.bf-segmented` to `.bf-tabs`; file-browse kept writing all three, and the
 * review page kept two more until its own guard caught them. One rule, one table, every page.
 *
 * A name is answered by the kit's blocks or by the page's own sheet, because a page ships both. Names
 * that are not classes are listed per page with the reason — a `localStorage` key, or a family built
 * from a table at runtime — and a family is only excepted while the sheet rules at least one of its
 * members, so deleting the whole family still reddens.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { kitNamesIn, rule, rulesClass, sourcesUnder } from "./helpers/web-classes.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { WEB_SHELL_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { BOARD_CSS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/styles.ts";
import { REVIEW_CSS } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import {
	REVIEW_CSS as CODE_REVIEW_CSS,
	REVIEW_NARROW_PX,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/review/styles.ts";
import { BROWSE_CSS } from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/browse/styles.ts";

const root = join(import.meta.dir, "..");

/** The published library, which is where the shared sheets live now. */
const library = join(root, "packages", "pi-bytefly", "lib");

/** The published extensions, which is where a page that is not a facet lives now. */
const published = join(root, "packages", "pi-bytefly", "extensions");

/** The code pack's extensions, whose two pages are served from here since the split. */
const coded = join(root, "packages", "pi-bytefly-code", "extensions");

/** The team pack's, which the board's page is served from. */
const teamed = join(root, "packages", "pi-bytefly-team", "extensions");

/** One whole `@media (max-width: <px>px){…}` block, brace-matched, or `""` when there is none. */
function mediaBlock(css: string, px: number): string {
	const marker = `@media (max-width:${px}px){`;
	const start = css.indexOf(marker);
	if (start < 0) return "";
	let depth = 0;
	for (let index = start + marker.length - 1; index < css.length; index++) {
		if (css[index] === "{") depth += 1;
		else if (css[index] === "}") {
			depth -= 1;
			if (depth === 0) return css.slice(start, index + 1);
		}
	}
	return "";
}

/** One name a page writes that is not a class of its own, and why. */
interface Exception {
	/** The name as the page writes it; a trailing separator means a family built at runtime. */
	name: string;
	/** Why no rule is owed for it. */
	why: string;
}

/** One served page: where it writes classes, what it ships, and what is not a class. */
interface ServedPage {
	/** The extension's own name, which is also its directory under `extensions/`. */
	page: string;
	/** The directory its markup and scripts live in. */
	dir: string;
	/**
	 * Directories outside the extension that write this page's markup too, so a page whose
	 * renderer moved into `lib/` is still measured as the one writer it is.
	 */
	extraSources?: readonly string[];
	/**
	 * Single modules outside the extension that write this page's markup. The narrowest honest
	 * answer is sometimes one file of a ring, not the ring: `lib/surface/page/file.ts` draws both
	 * file pages' body, while its neighbours draw the frame and the strip door.
	 */
	extraFiles?: readonly string[];
	/** The files in that directory that are not sources: the sheet itself, and any other. */
	skip: readonly string[];
	/** The stylesheet it serves, kit blocks included. */
	css: string;
	/** A source that also carries the sheet, whose CSS is removed before the read. */
	strip?: string;
	/** The names it writes that are not classes, each with the reason. */
	exceptions: readonly Exception[];
}

/**
 * The three pages the kit serves.
 *
 * An exception is a name a page writes that its own sheet does not rule, and a case below proves
 * the name is still written. A family (`bf-tone--`) is the one shape that needs it: a page that
 * builds a modifier at run time writes the head, not the name, so the exception names the family
 * and the case proves the sheet still rules at least one member of it. The board needed one while
 * it built its tags itself; the kit's `chipNode` builds them now, so the page writes no `bf-tone--`
 * and the exception is gone rather than kept for a writer that no longer exists.
 */
const PAGES: readonly ServedPage[] = [
	{
		page: "team",
		dir: join(teamed, "team/view"),
		skip: ["styles.ts"],
		css: BOARD_CSS,
		exceptions: [],
	},
	{
		page: "plan",
		dir: join(published, "plan/web"),
		skip: ["web-page.ts"],
		// The page's markup and its sheet share a file, so the sheet is read out of the text before the
		// scan: otherwise every class the sheet rules would be "written" by the page.
		css: REVIEW_CSS,
		exceptions: [
			{ name: "bf-review-draft", why: "a localStorage key the composer restores from, not a style" },
			{ name: "bf-review-shortcuts", why: "a localStorage key that remembers the reader's shortcut switch" },
		],
	},
	{
		page: "codebase/review",
		dir: join(coded, "codebase/view/review"),
		// The diff body is `lib/surface/diff`'s markup and the file body is `lib/surface/page/file.ts`'s:
		// the page supplies the diff's rules, so both are read as this page's other writers.
		extraSources: [join(library, "surface/diff")],
		extraFiles: [join(library, "surface/page/file.ts")],
		skip: ["styles.ts"],
		css: CODE_REVIEW_CSS,
		exceptions: [],
	},
	{
		page: "codebase/browse",
		dir: join(coded, "codebase/view/browse"),
		// The file page's body is the same module's markup now, so the guard reads it as this page's
		// second writer too — the file, not the ring, which also draws the frame and the strip's door.
		extraFiles: [join(library, "surface/page/file.ts")],
		skip: ["styles.ts"],
		css: BROWSE_CSS,
		exceptions: [],
	},
];

/** Everything a page answers for: the kit's blocks, then its own sheet. */
function shippedCss(page: ServedPage): string {
	return `${WEB_SHELL_CSS}${WEB_COMPONENTS_CSS}${page.css}`;
}

/** The names one page writes, with its own sheet taken out of the text when the two share a file. */
function namesOf(page: ServedPage): string[] {
	const source = [
		...[page.dir, ...(page.extraSources ?? [])].map((dir) => sourcesUnder(dir, page.skip)),
		...(page.extraFiles ?? []).map((file) => readFileSync(file, "utf-8")),
	]
		.join("\n")
		.split(page.css)
		.join("");
	return kitNamesIn(source);
}

/** Whether an exception names a family: the interface says a trailing separator means one. */
function familyOf(exception: Exception): boolean {
	return exception.name.endsWith("--");
}

/** Whether the name is answered, exactly or as a family with at least one ruled member. */
function answered(css: string, name: string): boolean {
	if (rulesClass(css, name)) return true;
	// A family: `bf-tone--` is written with the separator already in the source, so the sheet owes it
	// one modifier at least.
	return css.includes(`.${name}--`);
}

/** The names a page writes that its sheets do not answer, and that its exceptions do not name. */
function unanswered(page: ServedPage): string[] {
	const css = shippedCss(page);
	const excepted = new Set(page.exceptions.map((entry) => entry.name));
	return namesOf(page).filter((name) => !excepted.has(name) && !answered(css, name));
}

describe("a served page's kit classes", () => {
	for (const page of PAGES) {
		test(`${page.page} writes only names its sheets rule`, () => {
			expect(unanswered(page)).toEqual([]);
		});
	}

	test("names the page and the class when one is unanswered, so a red is readable", () => {
		// The self-test: a removed family fed through the same filter, so the guard cannot pass by being
		// vacuous. `.bf-card` and `.bf-segmented` are the names ef01313c took away.
		const broken: ServedPage = {
			...(PAGES[0] as ServedPage),
			exceptions: [],
		};
		const names = kitNamesIn('<div class="bf-card bf-segmented"></div>');
		expect(names.filter((name) => !answered(shippedCss(broken), name))).toEqual(["bf-card", "bf-segmented"]);
	});

	test("keeps every exception earning its place, so the list cannot rot", () => {
		for (const page of PAGES) {
			const written = new Set(namesOf(page));
			for (const exception of page.exceptions) {
				// A family is written without its separator (`"bf-tone--" + tone` reads `bf-tone`), so the
				// evidence that it is still used is the head.
				const named = familyOf(exception) ? exception.name.slice(0, -2) : exception.name;
				expect(written.has(named), `${page.page} ${exception.name}: ${exception.why}`).toBe(true);
			}
		}
	});

	test("rules at least one member of every family it excepts", () => {
		for (const page of PAGES) {
			const css = shippedCss(page);
			for (const exception of page.exceptions) {
				if (!familyOf(exception)) continue;
				// The family must still have a member: deleting every `.bf-tone--*` rule is the red this
				// case exists for, so it is checked by the same read the guard uses.
				expect(css.includes(`.${exception.name}`), `${page.page} ${exception.name}`).toBe(true);
			}
		}
	});

	/**
	 * The review page's diff line is `white-space:pre` so a tab and a column stay put, and at the
	 * narrow fold that rule must yield to a wrap: a page rule outranks the kit's own narrow media
	 * rule at equal specificity, so a page that states `pre` and no narrow counterpart runs its
	 * code off the right edge with no scrollbar. #814 added the other half — the fold's wrap must
	 * belong to the same state the button flips, or the button reports a state the page is not
	 * in — so the narrow rule names the one class that unwraps, and the shipped page wraps. That
	 * class is the kit's own (`bf-code--nowrap`), because the button is one control for both
	 * drawings now, rather than use the diff's private attribute.
	 */
	test("the review page's line yields to a wrap at the narrow fold, under the button's own state", () => {
		const base = rule(WEB_COMPONENTS_CSS, ".bf-diff-line{");
		expect(base, "the line's own rule states pre").toContain("white-space:pre");
		const narrow = mediaBlock(CODE_REVIEW_CSS, REVIEW_NARROW_PX);
		expect(narrow, `no @media (max-width:${REVIEW_NARROW_PX}px) block`).toBeString();
		// The fold wraps unless the reader pressed wrap off: `:not(.bf-code--nowrap)` is the only
		// selector that unwraps, so no width can hold a state the button does not.
		expect(narrow, "the page states no narrow rule for the diff line").toContain(
			".rv-diff:not(.bf-code--nowrap) .bf-diff-line",
		);
		expect(narrow, "the narrow rule does not wrap").toContain("white-space:pre-wrap");
		expect(narrow, "the narrow rule overrides a reader's unwrap").not.toContain(
			".rv-diff.bf-code--nowrap .bf-diff-line",
		);
		// And the explicit wrap is a class too, so the diff has one mechanism rather than two.
		expect(rule(CODE_REVIEW_CSS, ".rv-diff.bf-code--wrap .bf-diff-line{")).toContain("white-space:pre-wrap");
	});

	test("has a row for every extension that dresses a page in the kit", () => {
		// Discovery, not a list: an extension whose sources import the kit serves a page, so it needs a
		// row here — one per page it dresses, so a fourth page cannot appear without one.
		const manifest: string[] = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")).pi.extensions;
		const usesKit = manifest
			.map((entry: string) => entry.split("/").at(-2) ?? "")
			.filter((name: string) => name !== "")
			.filter((name: string) => {
				// The entry names the directory that holds its `index.ts`, wherever the package roots it.
				const declared = manifest.find((entry) => entry.split("/").at(-2) === name) ?? "";
				const dir = join(root, declared.replace(/\/index\.ts$/, ""));
				return readdirSync(dir, { recursive: true })
					.filter((file) => String(file).endsWith(".ts"))
					.map((file) => readFileSync(join(dir, String(file)), "utf-8"))
					.some((text) => text.includes("lib/surface/web/"));
			});
		const dressed = [...new Set(PAGES.map((page) => page.page.split("/")[0] ?? ""))];
		expect(dressed.sort()).toEqual(usesKit.sort());
	});
});

/**
 * A `bf-tabs` class written as markup: a `class` attribute, or an element builder's class argument.
 *
 * Markup is the one place the kit cannot see — a string no type checker reads — so it is the one
 * place this fence looks. A selector in a page's sheet or a query in its client is not markup and
 * stays legal: the cases above already hold a page's classes to the sheets that rule them, and the
 * sheet can only answer a class that exists.
 */
const STRIP_IN_MARKUP = /(?:class="[^"]*|el\(\s*"[a-z][a-z0-9]*"\s*,\s*"[^"]*)\bbf-tabs/;

/** Every line of one page's sources, with the file it came from, test files aside. */
function sourceLines(page: ServedPage): Array<{ file: string; at: number; line: string }> {
	const files = [
		...[page.dir, ...(page.extraSources ?? [])].flatMap((dir) =>
			readdirSync(dir)
				.filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
				.map((file) => join(dir, file)),
		),
		...(page.extraFiles ?? []),
	];
	return files.flatMap((file) =>
		readFileSync(file, "utf-8")
			.split("\n")
			.map((line, index) => ({ file: file.slice(root.length + 1), at: index + 1, line })),
	);
}

describe("the strip's door", () => {
	test("no page writes a bf-tabs class as markup", () => {
		const written = PAGES.flatMap((page) =>
			sourceLines(page)
				.filter((entry) => STRIP_IN_MARKUP.test(entry.line))
				.map((entry) => `${entry.file}:${entry.at}: ${entry.line.trim()}`),
		);
		// Six strips, three meanings of "active", and one orphan `role="tab"` came of writing this
		// markup per page (#1376): a page that spells the class writes a fourth. The door is
		// `tabStrip` (`lib/surface/page/atoms.ts`); the runtime's twin is `tabItemNode`.
		expect(written).toEqual([]);
	});

	test("the fence reddens on markup and stays quiet on a selector", () => {
		// The self-test, so a green means the scan reads what it claims: a strip drawn in a template,
		// one built by an element helper, a page rule that dresses one, and a query for one.
		expect(STRIP_IN_MARKUP.test('<div class="bf-tabs" role="group"></div>')).toBe(true);
		expect(STRIP_IN_MARKUP.test('var item = el("button", "bf-tabs__item", lane.label);')).toBe(true);
		expect(STRIP_IN_MARKUP.test('.board-picker .bf-tabs__item[aria-pressed="true"]{border-color:var(--accent)}')).toBe(
			false,
		);
		expect(STRIP_IN_MARKUP.test('document.querySelector(".browse-head-actions .bf-tabs");')).toBe(false);
	});
});
