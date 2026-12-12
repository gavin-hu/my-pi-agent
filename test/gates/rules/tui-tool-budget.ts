/**
 * The kit's README states the budget the collapsed-block ledger holds.
 *
 * The page a designer reads and the ledger a renderer is measured against are one fact, so the
 * numbers they both quote are held together where the ledger is owned: how many blocks the ceiling
 * covers, and which is the tallest. A block added or trimmed moves one of them, and the README is
 * then red rather than quietly out of date. Two integers and one name, never a sentence, so a
 * rewrite that keeps the facts passes.
 *
 * The rendering half of the ledger is not a law: it draws every fixture through the frame, which
 * needs the runtime, so `tool-rows` stays a root contract and this reads the numbers beside it.
 */

import { COLLAPSED_ROWS } from "../../helpers/tool-block.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The page that quotes the ledger. */
const PAGE = "packages/pi-bytefly/lib/surface/tui/README.md";

/** The tallest entry, and how many entries the ledger holds: the two numbers the page states. */
function ledgerFacts(): { count: number; tallest: readonly [string, number] } {
	const ranked = Object.entries(COLLAPSED_ROWS).sort(([, left], [, right]) => right - left);
	const [tallest] = ranked;
	return { count: ranked.length, tallest: tallest ?? ["", 0] };
}

export const tuiToolBudget: Law = {
	id: "tui-tool-budget",
	why: "the kit README states how many collapsed blocks the ledger covers, and which is the tallest",
	check(tree: Tree): string[] {
		const page = tree.text(PAGE) ?? "";
		const { count, tallest } = ledgerFacts();
		const problems: string[] = [];
		const stated = /(\d+) blocks/.exec(page)?.[1];
		if (stated === undefined) problems.push(`${PAGE}: says how many blocks the collapsed-block ledger covers`);
		else if (Number(stated) !== count) problems.push(`${PAGE}: says ${stated} blocks, the ledger holds ${count}`);
		// A block's name may carry a hyphen (`subagent-many`, `board-gated`), so the pattern does.
		const named = /`([\w-]+)` is the tallest at (\d+)/.exec(page);
		if (named === null) problems.push(`${PAGE}: names the tallest collapsed block and its height`);
		else if (named[1] !== tallest[0] || Number(named[2]) !== tallest[1])
			problems.push(
				`${PAGE}: names \`${named[1]}\` at ${named[2]}, the ledger's tallest is \`${tallest[0]}\` at ${tallest[1]}`,
			);
		return problems;
	},
	broken(tree: Tree): Tree {
		// One block more than the ledger holds: the page and the budget stop describing one fact.
		const page = tree.text(PAGE) ?? "";
		const { count } = ledgerFacts();
		return withFiles(tree, { [PAGE]: page.replace(/(\d+) blocks/, `${count + 1} blocks`) });
	},
};
