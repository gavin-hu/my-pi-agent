/**
 * Structure guards for the `preview` skill, as a law: text in, violations out.
 *
 * `skill-docs` owns the page and its index row, and `skill-bank` the cross-skill invariants; what is left,
 * and what this holds, is the part a preview round is worth: three measured caps, the pass's order (the shot
 * cannot come before the frame), the interface it promises a person (a pick or a markup, one question, at
 * most four sheets), the capture contract's own words, and the rule that keeps it runnable in a project this
 * repository knows nothing about.
 *
 * The caps are measured against the text the tree holds, never quoted: a file one line past its ceiling is
 * the defect, and a ceiling raised to fit the file is the drift this law exists to refuse.
 */

import { drifted, type Row } from "../../helpers/ratchet.ts";
import { skillDir } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The skill this law is about. */
const NAME = "preview";

/** The skill's own directory, in whichever package ships it. */
function dirOf(tree: Tree): string {
	return skillDir(tree, NAME) ?? `skills/${NAME}`;
}

/** Measured ceilings, which may only fall. */
const CAPS: readonly Row[] = [
	{ key: "SKILL.md", height: 100, why: "the pass only; the matrix and the sheet live below it" },
	{ key: "references/capture.md", height: 85, why: "the cell, the caps and seven rules, read once a round" },
	{ key: "references/sheet.md", height: 60, why: "one image, one table and the ids, read while editing" },
];

/** What a round reads before its first shot: both references and the pass, together. */
const DRAFTING_BUDGET = 245;

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/**
 * Spellings only this repository has. A packaged skill runs where they do not exist, so a path, a command
 * or a config file here would be a fact about one checkout. Skill names are not on the list: naming a
 * neighbour is how a reader finds it.
 */
const THIS_REPOSITORY = ["extensions/", "lib/", "AGENTS.md", ".pi/", "bytefly", "bun run check"];

/** The pass, in the order a round runs it: the shot cannot come before the frame. */
const STEPS = [
	"## 0. Look for an option that already exists",
	"## 1. Frame the choice",
	"## 2. Render from the product's assets",
	"## 3. Shoot the cells",
	"## 4. Sheet it, four images at most",
	"## 5. Ask once",
	"## 6. Prove the pick on the route that ships",
	"## 7. Clean, and hand the decision on",
];

/** The interface the reply promises, and the neighbours that keep it from claiming their work. */
const INTERFACE = ["writes", "pick", "markup", "question", "four"];
const NEIGHBOURS = ["`plan`", "`refactor`", "`next`", "`board-triage`"];

/** Every rule a shooter owes, by the word that makes the rule checkable. */
const CONTRACT = ["ready", "fonts", "resize", "rAF", "scale", "reduced motion", "manifest"];

/** What makes a sheet a comparison rather than a gallery. */
const SHEET = ["opt-", "met", "shot id", "four"];

/** Every reference the skill carries, by name. */
function references(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith(`${dirOf(tree)}/references/`) && path.endsWith(".md"))
		.map((path) => path.slice(`${dirOf(tree)}/references/`.length))
		.sort();
}

export const previewSkill: Law = {
	id: "preview-skill",
	why: "the `preview` skill stays inside its caps, runs its steps in order, promises a pick or a markup, and names nothing this repository alone has",
	check(tree: Tree): string[] {
		if (skillDir(tree, NAME) === undefined) return [`no ${NAME} skill in the tree; the law it guards is gone`];
		const skill = tree.text(`${dirOf(tree)}/SKILL.md`) ?? "";
		const capture = tree.text(`${dirOf(tree)}/references/capture.md`) ?? "";
		const sheet = tree.text(`${dirOf(tree)}/references/sheet.md`) ?? "";
		const problems: string[] = [];

		// The caps, as a ratchet: one line over is the drift, and a shrink needs no edit.
		const measured = new Map(
			CAPS.map((row) => [row.key, (tree.text(`${dirOf(tree)}/${row.key}`) ?? "").split("\n").length]),
		);
		for (const key of drifted(CAPS, measured, "atMost")) {
			const row = CAPS.find((cap) => cap.key === key);
			problems.push(`${dirOf(tree)}/${key}: ${measured.get(key) ?? 0} > ${row?.height ?? 0} (${row?.why ?? ""})`);
		}
		const drafting = CAPS.reduce((sum, cap) => sum + (measured.get(cap.key) ?? 0), 0);
		if (drafting > DRAFTING_BUDGET) {
			problems.push(
				`${dirOf(tree)}: a round reads ${drafting} lines against ${DRAFTING_BUDGET}; a file that grows owes its lines to one that shrank`,
			);
		}

		const description = /description: "([^"]*)"/.exec(skill)?.[1] ?? "";
		if (description.length === 0) problems.push(`${dirOf(tree)}/SKILL.md: the frontmatter states a description`);
		if (description.length > DESCRIPTION_LIMIT) {
			problems.push(
				`${dirOf(tree)}/SKILL.md: the description is ${description.length} chars, the cap is ${DESCRIPTION_LIMIT}`,
			);
		}

		const carried = references(tree);
		if (carried.length === 0)
			problems.push(`${dirOf(tree)}: the skill carries no reference, so every claim below is vacuous`);
		const linked = [
			...new Set([...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1] ?? "")),
		].sort();
		if (linked.join(",") !== carried.join(",")) {
			problems.push(
				`${dirOf(tree)}/SKILL.md: links ${linked.join(", ") || "no reference"}, the skill carries ${carried.join(", ")}`,
			);
		}
		for (const file of carried) {
			if (tree.text(`${dirOf(tree)}/references/${file}`) === undefined) {
				problems.push(`${dirOf(tree)}/references/${file} is linked and missing`);
			}
		}

		const at = STEPS.map((step) => skill.indexOf(step));
		if (at.includes(-1)) problems.push(`${dirOf(tree)}/SKILL.md: a step is missing, so the pass no longer runs whole`);
		else if (at.some((position, index) => index > 0 && position < (at[index - 1] ?? 0))) {
			problems.push(`${dirOf(tree)}/SKILL.md: the pass is about to be reordered, and the shot would precede the frame`);
		}

		const unspoken = INTERFACE.filter((word) => !skill.includes(word));
		if (unspoken.length > 0) problems.push(`${dirOf(tree)}/SKILL.md: the reply stops promising ${unspoken.join(", ")}`);
		const unmet = NEIGHBOURS.filter((name) => !skill.includes(name));
		if (unmet.length > 0)
			problems.push(`${dirOf(tree)}/SKILL.md: a neighbour this skill never mentions (${unmet.join(", ")})`);

		const unstated = CONTRACT.filter((word) => !capture.includes(word));
		if (unstated.length > 0)
			problems.push(`${dirOf(tree)}/references/capture.md: a rule no round can read (${unstated.join(", ")})`);
		const unread = SHEET.filter((word) => !sheet.includes(word));
		if (unread.length > 0) problems.push(`${dirOf(tree)}/references/sheet.md: a sheet without ${unread.join(", ")}`);

		const offenders = CAPS.map((cap) => cap.key).filter((key) =>
			THIS_REPOSITORY.some((token) => (tree.text(`${dirOf(tree)}/${key}`) ?? "").includes(token)),
		);
		if (offenders.length > 0) {
			problems.push(`${dirOf(tree)}: a packaged skill must run where these do not exist (${offenders.join(", ")})`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One reference unlinked: a fact no round would read, which is the drift a shrink leaves behind.
		const skill = tree.text(`${dirOf(tree)}/SKILL.md`) ?? "";
		return withFiles(tree, { [`${dirOf(tree)}/SKILL.md`]: skill.replace("](./references/sheet.md)", ")") });
	},
};
