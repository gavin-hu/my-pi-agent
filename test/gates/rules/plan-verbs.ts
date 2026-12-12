/**
 * The plan tool's prose names only verbs the tool has.
 *
 * A verb list is data — `PLAN_ACTIONS` — and the sentences that teach it are not: a rename reaches
 * the schema and leaves the prose behind. That is #1303's residue exactly: `exit` became the ask
 * (`present`) and the sign (`approve`), and the string a model reads after every successful write
 * still said `` Call `plan` action `exit` ``, so the host enum refused its next call and the turn was
 * spent on a door that was not there.
 *
 * It reads the extension's *source* and skips comment lines, because a docblock may name a dead verb
 * while explaining why it is dead — `format.ts` does — and only a string the model receives teaches
 * one. `PLAN_ACTIONS` is imported, never copied, so the law cannot drift from the schema it guards.
 */

import { PLAN_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/plan/runtime.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** Where a model-facing string can live: the plan extension's own sources. */
const DIR = "extensions/plan/";

/** The two shapes a sentence names a verb in: `` `plan` action `x` `` and `action `x``. */
const NAMED = [/`plan` action `([a-z]+)`/g, /\baction `([a-z]+)`/g] as const;

/** One verb name a line teaches, with the line it was read on. */
interface Named {
	file: string;
	line: number;
	verb: string;
}

/** A source file with its comment lines removed, so a docblock cannot teach a verb. */
function codeLines(text: string): Array<{ line: number; text: string }> {
	const kept: Array<{ line: number; text: string }> = [];
	let block = false;
	text.split("\n").forEach((raw, index) => {
		const trimmed = raw.trim();
		if (block) {
			if (trimmed.includes("*/")) block = false;
			return;
		}
		if (trimmed.startsWith("/*")) {
			if (!trimmed.includes("*/")) block = true;
			return;
		}
		if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
		kept.push({ line: index + 1, text: raw });
	});
	return kept;
}

/** Every verb the extension's sources name, in file order. */
function namedVerbs(tree: Tree): Named[] {
	const found: Named[] = [];
	for (const file of tree.paths()) {
		if (!file.startsWith(DIR) || !file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
		for (const { line, text } of codeLines(tree.text(file) ?? "")) {
			for (const pattern of NAMED) {
				for (const match of text.matchAll(pattern)) {
					const verb = match[1];
					if (verb !== undefined) found.push({ file, line, verb });
				}
			}
		}
	}
	return found;
}

export const planVerbs: Law = {
	id: "plan-verbs",
	why: "every plan verb the model is told about is a verb the tool has",
	check(tree) {
		return namedVerbs(tree)
			.filter((named) => !(PLAN_ACTIONS as readonly string[]).includes(named.verb))
			.map(
				(named) =>
					`${named.file}:${named.line} — names \`plan\` action \`${named.verb}\`, which is not one of ${PLAN_ACTIONS.join(", ")}: teach the verb that exists, or add it to the schema first.`,
			);
	},
	broken(tree) {
		// One sentence that teaches a verb the tool does not have: the exact shape #1303 left behind,
		// under the name that card retired — `cancel` — so the fixture cannot go stale by staying true.
		const file = `${DIR}format.ts`;
		return withFiles(tree, {
			[file]: `${tree.text(file) ?? ""}\nexport const stale = "Call \`plan\` action \`cancel\` with file.";\n`,
		});
	},
};
