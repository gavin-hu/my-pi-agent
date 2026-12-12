/**
 * The skill pages: one per packaged skill, on the end-user template, and short.
 *
 * The site's doc tree mirrors `extensions/` one page per entry, but a skill is not an extension: it
 * registers no tool, and what it promises is a frontmatter description and a body the model reads only
 * when a task matches. So the page exists for a reader who arrives from the site, and this law holds
 * the half a text scan can see — one page per packaged skill, no orphan page, the template the
 * extension pages use, `/skill:<name>` and the invocation rule named on it, the index row, and a page
 * that stays short. Whether the prose is still true is a review judgement.
 */

import { headingsOf, sectionOf, tablesOf } from "../../helpers/docs.ts";
import { skillsRoot } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The sections a page may carry, in the order a reader needs them. */
const USER_SECTIONS = ["What you can do", "Try it", "Reference", "Limits", "Learn more"];

/** A page stays short; the skill's own instructions carry the depth. */
const USER_PAGE_LINES = 120;

/** Every packaged skill: a directory carrying a `SKILL.md`, under whichever package ships it. */
function skillNames(tree: Tree): string[] {
	const root = `${skillsRoot(tree)}/`;
	return tree
		.paths()
		.filter((path) => path.startsWith(root) && path.endsWith("/SKILL.md"))
		.map((path) => path.slice(root.length, -"/SKILL.md".length))
		.filter((name) => name !== "" && !name.includes("/"))
		.sort();
}

/** Every page under `docs/skills/`, by name, the index itself excepted. */
function pageNames(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith("docs/skills/") && path.endsWith(".md"))
		.map((path) => path.slice("docs/skills/".length, -".md".length))
		.filter((name) => name !== "README")
		.sort();
}

/** One page's problems, in the words a person can act on. */
function pageProblems(tree: Tree, name: string): string[] {
	const page = `docs/skills/${name}.md`;
	const text = tree.text(page) ?? "";
	const problems: string[] = [];
	const headings = headingsOf(text);
	if (!text.startsWith(`# ${name} — `)) problems.push(`${page}: the title names the skill`);
	if (headings[0] !== "What you can do") problems.push(`${page}: what the reader can do comes first`);
	if (headings[1] !== "Try it") problems.push(`${page}: then how to try it`);
	if (!headings.includes("Learn more")) problems.push(`${page}: the page sends the reader onward`);
	const stray = headings.filter((heading) => !USER_SECTIONS.includes(heading));
	if (stray.length > 0) problems.push(`${page}: a contributor section crept back in (${stray.join(", ")})`);
	const order = headings.map((heading) => USER_SECTIONS.indexOf(heading));
	if (order.some((index, at) => at > 0 && index < (order[at - 1] ?? 0)))
		problems.push(`${page}: the sections are out of order`);
	const table = tablesOf(sectionOf(text, "What you can do"))[0] ?? [];
	if ((table[0] ?? []).join("|") !== "What you want|What to do")
		problems.push(`${page}: the table says what the reader wants and what to do`);
	if (table.length <= 1) problems.push(`${page}: the table has at least one row`);
	if (!/\]\(\.{1,2}\/[^)\s]+\.md\)/.test(sectionOf(text, "Learn more"))) problems.push(`${page}: a link onward`);
	if (text.split("\n").length > USER_PAGE_LINES) {
		problems.push(`${page}: ${text.split("\n").length} lines; the skill's own instructions carry the depth`);
	}
	if (!text.includes(`/skill:${name}`)) problems.push(`${page}: the page never names the command that starts it`);
	const instructions = tree.text(`${skillsRoot(tree)}/${name}/SKILL.md`) ?? "";
	if (instructions.includes("disable-model-invocation") && !text.includes("disable-model-invocation")) {
		problems.push(`${page}: the page never says the model cannot start it`);
	}
	return problems;
}

export const skillDocs: Law = {
	id: "skill-docs",
	why: "every packaged skill has one short page on the end-user template, and the index lists it",
	check(tree: Tree): string[] {
		const names = skillNames(tree);
		const pages = pageNames(tree);
		const problems: string[] = [];
		if (names.length === 0) problems.push("no packaged skill was found, so every claim below is vacuous");
		const orphans = pages.filter((name) => !names.includes(name));
		const missing = names.filter((name) => !pages.includes(name));
		if (missing.length > 0) problems.push(`no page under docs/skills/ for ${missing.join(", ")}`);
		if (orphans.length > 0) problems.push(`a page names no packaged skill: ${orphans.join(", ")}`);
		const index = tree.text("docs/skills/README.md") ?? "";
		const unlisted = names.filter((name) => !index.includes(`](./${name}.md)`));
		if (unlisted.length > 0) problems.push(`the index does not list ${unlisted.join(", ")}`);
		for (const name of names) problems.push(...pageProblems(tree, name));
		return problems;
	},
	broken(tree: Tree): Tree {
		// The index one row short: the page exists and a reader arriving from the site never finds it.
		const index = tree.text("docs/skills/README.md") ?? "";
		const [first] = skillNames(tree);
		return withFiles(tree, {
			"docs/skills/README.md": index.replace(`](./${first ?? "none"}.md)`, ""),
		});
	},
};
