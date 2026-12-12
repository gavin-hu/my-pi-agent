/**
 * Every number a document states about the code is derived from the tree, never trusted.
 *
 * A prose count is the first thing to rot: nothing breaks when "21 extensions" becomes 22, so it
 * stays 21 until somebody notices. Each statement is a **pattern plus what it claims** — the pattern
 * captures the numbers in the order the sentence names them, and the law compares them with what the
 * tree holds. A document reworded past its pattern fails loudly, and the fix is to update the pattern
 * beside the prose, never to drop the claim.
 *
 * What it cannot do is tell whether a sentence is well written. That stays a review judgement.
 *
 * Two counts are deliberately **not** claimed here, because something else already owns them: the
 * pack's total number of tools (the entry README's catalog column is held to the registered set by
 * the `naming` contract), and the install pin (the `release` contract holds every pin to
 * `package.json`).
 */

import { DEFAULT_CONFIG as DEFAULT_WORKTREE_CONFIG } from "@gavin-hu/pi-bytefly/extensions/git/worktree/config.ts";
import { skillsRoot } from "../graph.ts";
import type { Law } from "../law.ts";
import { kindDirs, type Tree, withFiles } from "../tree.ts";

/** What the tree holds, counted from its paths. */
interface Counts {
	extensions: number;
	skills: number;
	themes: number;
}

/** The counts one document states, and the numbers it names them with. */
interface Claim {
	/** The file, relative to the package root. */
	file: string;
	/** The sentence's shape: one capture group per number, in the order it names them. */
	pattern: RegExp;
	/** Which derived count each capture group claims. */
	counts: Array<keyof Counts>;
}

/** The three places the catalog's counts are stated: the two entry READMEs and the site's home page. */
const CLAIMS: readonly Claim[] = [
	{
		file: "README.md",
		pattern: /(\d+) extensions, (\d+) packaged skills, and (\d+) themes/,
		counts: ["extensions", "skills", "themes"],
	},
	{
		file: "README.zh-CN.md",
		pattern: /(\d+) 个扩展、(\d+) 个随包技能，以及 (\d+) 个主题/,
		counts: ["extensions", "skills", "themes"],
	},
	{
		file: "docs/index.md",
		pattern: /(\d+) extensions, (\d+) packaged skills, and (\d+) themes/,
		counts: ["extensions", "skills", "themes"],
	},
];

/** The one page that states a loader's own shape, which the catalog cannot describe. */
const GUARD_PAGE = "docs/extensions/git.md";

/** That page's sentence, whose one capture group holds the count. */
const GUARD_PATTERN = /(\w+) `guard\.\*` switches/;

/** The number words a page may state, so "six" reads as 6. */
const NUMBER_WORDS: Readonly<Record<string, number>> = {
	zero: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
};

/** The number a stated word or digit means, or `undefined` for a word this file cannot read. */
function statedCount(word: string): number | undefined {
	return /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word.toLowerCase()];
}

/** The directories directly under `prefix`: a path whose parent is the prefix names one. */
function dirsUnder(tree: Tree, prefix: string): string[] {
	const found = new Set<string>();
	for (const path of tree.paths()) {
		if (!path.startsWith(prefix)) continue;
		const [first, ...rest] = path.slice(prefix.length).split("/");
		if (first !== undefined && first !== "" && rest.length > 0) found.add(first);
	}
	return [...found];
}

/** What the tree holds: the catalog, counted from the paths themselves. */
function countsOf(tree: Tree): Counts {
	const skills = `${skillsRoot(tree)}/`;
	return {
		extensions: kindDirs(tree, "extensions/").flatMap((prefix) => dirsUnder(tree, prefix)).length,
		// A packaged skill is a directory with a `SKILL.md`, which is also the rule Pi's loader is held to.
		skills: dirsUnder(tree, skills).filter((name) => tree.text(`${skills}${name}/SKILL.md`) !== undefined).length,
		themes: tree.paths().filter((path) => /(^|\/)themes\/[^/]+\.json$/.test(path)).length,
	};
}

/** The extensions `package.json`'s `pi` manifest names, so the count has a second, exact owner. */
function manifestEntries(tree: Tree): number | undefined {
	try {
		const document = JSON.parse(tree.text("package.json") ?? "{}") as { pi?: { extensions?: unknown } };
		const listed = document.pi?.extensions;
		return Array.isArray(listed) ? listed.length : undefined;
	} catch {
		return undefined;
	}
}

export const docCounts: Law = {
	id: "doc-counts",
	why: "every count a page states about the code is the count the tree holds",
	check(tree: Tree): string[] {
		const counts = countsOf(tree);
		const problems: string[] = [];
		for (const [name, value] of Object.entries(counts)) {
			if (value === 0) problems.push(`the tree counts no ${name}, so every claim about them is vacuous`);
		}
		const listed = manifestEntries(tree);
		if (listed !== undefined && listed !== counts.extensions) {
			problems.push(`package.json names ${listed} extensions, the tree holds ${counts.extensions}`);
		}
		for (const claim of CLAIMS) {
			const text = tree.text(claim.file) ?? "";
			const matches = [...text.matchAll(new RegExp(claim.pattern.source, "g"))];
			// Twice in one file means one copy can go stale while the other passes.
			if (matches.length !== 1) {
				problems.push(`${claim.file}: the sentence matching ${claim.pattern} appears ${matches.length} times`);
				continue;
			}
			const stated = matches[0]?.slice(1).map(Number) ?? [];
			const expected = claim.counts.map((name) => counts[name]);
			if (stated.some((value, index) => value !== expected[index])) {
				problems.push(`${claim.file}: states ${stated.join(", ")}, the tree holds ${expected.join(", ")}`);
			}
		}
		const page = tree.text(GUARD_PAGE) ?? "";
		const shapes = [...page.matchAll(new RegExp(GUARD_PATTERN.source, "g"))];
		if (shapes.length !== 1) {
			problems.push(`${GUARD_PAGE}: the sentence matching ${GUARD_PATTERN} appears ${shapes.length} times`);
		} else {
			const word = shapes[0]?.[1] ?? "";
			const held = Object.keys(DEFAULT_WORKTREE_CONFIG.guard).length;
			if (statedCount(word) !== held) {
				problems.push(`${GUARD_PAGE}: says "${word}" guard switches, the loader takes ${held}`);
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// The home page one extension past the tree: the claim a release makes stale.
		const page = tree.text("docs/index.md") ?? "";
		const counts = countsOf(tree);
		return withFiles(tree, {
			"docs/index.md": page.replace(/(\d+) extensions/, `${counts.extensions + 1} extensions`),
		});
	},
};
