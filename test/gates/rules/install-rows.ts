/**
 * The install block names the five published names, each with the sentence its own manifest states.
 *
 * A name is spelled in `scripts/packages.ts` and described by the manifest that publishes it, so the
 * front door restates neither: a fifth pack, a rename or a reworded card reaches this block as a
 * failure rather than as a paragraph nobody re-read. The version pins are the release's (the `release`
 * contract holds every `@vX.Y.Z` to `package.json`); what is held here is which names the block
 * offers, and whether the sentence beside each one is still the manifest's.
 *
 * The all-in-one owns no directory, so its sentence is the one `scripts/packages.ts` stages into its
 * manifest — the same field the package card reads.
 */

import { ALL_IN_ONE, BASE, PUBLISHED } from "../../../scripts/packages.ts";
import { packagesOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The section the install block lives in. */
const INSTALL = "## Install";

/** One `pi install npm:@scope/name` line, with the comment that follows it. */
const NPM = /^pi install npm:(@[^@\s]+?)(?:\s+#\s*(.+))?$/;

/** One `pi install git:github.com/owner/name@vX.Y.Z` line. */
const GIT = /^pi install git:github\.com\/[^@\s]+@v\d+\.\d+\.\d+$/;

/** The repository a `git:` pin installs: its GitHub path, which drops the npm scope's `@`. */
const PINNED = /^pi install git:github\.com\/([^@\s]+)@v\d+\.\d+\.\d+$/;

/** What the install block says: one npm line per name, and the pins beside them. */
interface Install {
	npm: Array<{ name: string; clause?: string }>;
	pins: string[];
	/** Lines that are neither: a `pi install` this law cannot read, or another command. */
	unknown: string[];
}

/** The lines of the first fenced block under the install heading, without the fence. */
function installBlock(markdown: string): string[] {
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === INSTALL);
	if (start < 0) return [];
	const end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
	const section = lines.slice(start, end < 0 ? undefined : end);
	const opens = section.findIndex((line) => /^\s{0,3}```/.test(line));
	if (opens < 0) return [];
	const closes = section.findIndex((line, index) => index > opens && /^\s{0,3}```/.test(line));
	return section.slice(opens + 1, closes < 0 ? undefined : closes).map((line) => line.trim());
}

/** The install block, read line by line. */
export function installRows(markdown: string): Install {
	const install: Install = { npm: [], pins: [], unknown: [] };
	for (const line of installBlock(markdown)) {
		if (line === "" || line.startsWith("#")) continue;
		const npm = NPM.exec(line);
		if (npm?.[1] !== undefined) {
			install.npm.push({ name: npm[1], ...(npm[2] === undefined ? {} : { clause: npm[2].trim() }) });
			continue;
		}
		if (GIT.test(line)) {
			const pinned = PINNED.exec(line)?.[1];
			if (pinned !== undefined) install.pins.push(pinned);
			continue;
		}
		install.unknown.push(line);
	}
	return install;
}

/** The sentence a name publishes with: its manifest's, or the all-in-one's view of the four packs. */
function descriptionOf(tree: Tree, name: string): string | undefined {
	if (name === ALL_IN_ONE.name) return ALL_IN_ONE.allInOne?.description;
	return packagesOf(tree).find((pkg) => pkg.name === name)?.description;
}

/** The part pack the second pin demonstrates: the base, which every other part builds on. */
function examplePart(): string | undefined {
	return PUBLISHED.find((pkg) => pkg.root === BASE && pkg.allInOne === undefined)?.name;
}

/** The GitHub path a published name is installed from: the npm scope's `@` is not part of it. */
function repoOf(name: string): string {
	return name.replace(/^@/, "");
}

/** The published name a pinned repository installs, or `undefined` when it names none. */
function nameOfRepo(repo: string): string | undefined {
	return PUBLISHED.find((pkg) => repoOf(pkg.name) === repo)?.name;
}

export const installRowsLaw: Law = {
	id: "install-rows",
	why: "the install block names the five published names once each with their own manifest sentences, and pins a whole pack and a part",
	check(tree: Tree): string[] {
		const block = installRows(tree.text("README.md") ?? "");
		const problems: string[] = [];
		for (const line of block.unknown)
			problems.push(`README.md: "${line}" is neither a \`pi install\` line nor a comment`);
		const published = new Set(PUBLISHED.map((pkg) => pkg.name));
		const seen = new Map<string, number>();
		for (const row of block.npm) {
			seen.set(row.name, (seen.get(row.name) ?? 0) + 1);
			if (!published.has(row.name)) {
				problems.push(`${row.name}: the install block names it, and no package publishes it`);
				continue;
			}
			const description = descriptionOf(tree, row.name);
			if (description === undefined || description.trim() === "") {
				problems.push(`${row.name}: no manifest states what it is, so the block has no sentence to carry`);
			} else if (row.clause !== description.trim()) {
				problems.push(`${row.name}: the block says "${row.clause ?? ""}", its manifest says "${description.trim()}"`);
			}
		}
		for (const name of published) {
			const count = seen.get(name) ?? 0;
			if (count === 0) problems.push(`${name}: is published and the install block never names it`);
			if (count > 1) problems.push(`${name}: the install block names it ${count} times`);
		}
		if (block.npm.length === 0) problems.push("README.md: the install block offers no `pi install npm:` line");
		const whole = block.pins.includes(repoOf(ALL_IN_ONE.name));
		const part = examplePart();
		const offersPart = part !== undefined && block.pins.includes(repoOf(part));
		if (!whole) problems.push(`README.md: no pinned release of ${ALL_IN_ONE.name}, the one the front door installs`);
		if (!offersPart && part !== undefined) problems.push(`README.md: no pinned release of a part (${part})`);
		for (const repo of block.pins) {
			if (nameOfRepo(repo) === undefined)
				problems.push(`${repo}: the install block pins it, and no package publishes it`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One name renamed in the block it is offered in: the copy a rename leaves behind.
		const readme = tree.text("README.md") ?? "";
		const lines = readme.split("\n");
		const at = lines.findIndex((line) => NPM.test(line.trim()));
		if (at < 0) return withFiles(tree, { "README.md": "# gone\n" });
		lines[at] = (lines[at] ?? "").replace("npm:@", "npm:@old-");
		return withFiles(tree, { "README.md": lines.join("\n") });
	},
};
