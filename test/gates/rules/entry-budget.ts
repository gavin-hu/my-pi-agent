/**
 * What each entry may statically evaluate at registration.
 *
 * Pi imports every extension with its own module cache, so a shared module is paid once *per entry*
 * that reaches it. This is the budget for that cost: the static modules one entry's registration graph
 * holds, keyed by extension, and it may only fall — a feature that needs more modules defers a surface
 * or justifies the raise, and a deferral that lands lowers it.
 *
 * Read through the one ratchet in `atMost` mode: a row is a ceiling, so a deferral that ships needs no
 * edit here, and only a rise fails. `#720` is the worked example — four deferrals took `plan` from 60 to
 * 52 and the rows fell with them.
 */

import { entryName } from "../../helpers/graph.ts";
import { drifted, type Row } from "../../helpers/ratchet.ts";
import { entriesOf, reach } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** What each entry may statically evaluate, keyed by extension name. May only fall. */
const ENTRY_BUDGET: readonly Row[] = [
	{ key: "bytefly", height: 77, why: "#1388: `block/diff.ts` draws `edit`'s grid, and a tool renderer is synchronous" },
	{
		key: "board",
		height: 62,
		why: "#1182: `team` moved in beside the cards, so one entry paid the union of two graphs; #1553: the round left for `extensions/team/`, so this row falls from 62 to 60 — what stays shared is the rollup (`lib/record/board/round.ts`) and a session's word (`lib/record/team/who.ts`), one static module each; #1517: a note draws with the kit's one Markdown walk (`lib/surface/page/markdown-view.ts`) and the vocabulary it writes (`lib/surface/web/markdown.ts`), both static because a page's bundle is fragments and a fragment cannot import a TypeScript module; #1608 raises 60 → 61 for `lib/record/board/verification.ts`, the record's new floor: the run a sign keeps, which `contract.ts` and `sign.ts` guard each other's fields with, and a guard answers synchronously at read time, so it cannot be deferred; #1621 raises 61 → 62 for `lib/base/round.ts`: the sentence a closed surface prints, which the tool description carries at registration and so cannot defer, and which the floor owns because the bus needs the same sentence and may not import this record",
	},
	{
		key: "team",
		height: 24,
		why: "#1553: the round's own entry — its window, its one command and the deferred reads they load; the cards and the roster it prints are `lib/`'s; #1608 makes it 24: the record's floor (`lib/record/board/verification.ts`) is shared with `board`, and one module in a shared floor is paid twice",
	},
	{
		key: "git",
		height: 62,
		why: "#1144: the tool, its schema, the shared names, the cwd reader and the result type; #1597: the write half reads its verbs at registration — the schema's enum and the description are built from `lib/record/workflow/actions.ts` — and `lib/host/git/read.ts`, which only the two prechecks read, defers to the first write; #1605: the checkout and the undo moved in, so one entry pays the union of three graphs — measured 61 against 8 + 43 + 29, with 19 modules shared — and it replaces the rows that were 45 and 29; 62 when `lib/host/rails.ts` stopped being deferred from two modules of the one entry and became a static node, which is cheaper than parking the pair. It is under `bytefly`'s 77, so no surface defers to the first use",
	},
	{
		key: "plan",
		height: 58,
		why: "#1482: `lib/surface/web/markdown.ts` is the document's one vocabulary and `web-client.ts` reaches it statically, because a served body cannot import a TypeScript module; #719/#720: sixteen modules run at registration, the git cluster defers to the first write; #1421/#1466: `doc/files.ts` and then `doc/shape.ts` split the file list and the shape rules out of a `contract.ts` that crossed the 600-line bar, and neither can load lazily — the always-on description is built from them at registration; #1628 raises 57 → 58 for `doc/done.ts`, the `## Verification` scanner: `SHAPE_RULES` and the description are built from it at registration, it replaces the two parsers that lived in `shape.ts` and `contract.ts`, and the claims it reads are what the review band and the tick name",
	},
	{
		key: "job",
		height: 49,
		why: "#1181: `watch` moved in beside the daemon, so one entry pays the union of two graphs",
	},
	{
		key: "session-bus",
		height: 43,
		why: "the bus is the floor: its stores are synchronous factories over `busPaths`; #1621 raises 42 → 43 for `lib/base/round.ts`, the door its description prints at registration",
	},
	{ key: "subagent", height: 34, why: "the runner, its schema, the child supervisor and the invocation seam" },
	{ key: "web-access", height: 41, why: "two tools and the fetch/search configs they validate" },
	{ key: "goal", height: 36, why: "one row, one fold and the tool that draws both" },
	{ key: "todo", height: 32, why: "one list, one fold and the tool that draws both" },
	{ key: "wechat", height: 31, why: "the bridge, its login and the QR seam" },
	{ key: "file-read", height: 30, why: "the reader, its schema and the optional pdf seam's guidance" },
	{ key: "memory", height: 27, why: "the store, its schema and the recall path" },
	{ key: "question", height: 18, why: "the questionnaire tool and the interaction channel it asks over" },
	{ key: "serve", height: 12, why: "one command and the serve config" },
	{
		key: "capability",
		height: 9,
		why: "the register, the shape reader, the refusal and the repair, with the three host names they share and no surface deferred: every table is static because a gate that loaded its own rule lazily would answer on the second call and not the first",
	},
	{ key: "context", height: 8, why: "the context command and its one notice" },
	{ key: "pending", height: 7, why: "the drain's registration half" },
	{ key: "file-open", height: 9, why: "the launcher and the tool that calls it" },
	{
		key: "codebase",
		height: 20,
		why: "#1594: two entries became one, so one registration graph pays what two paid: the tool, the review store, the page's own contract and the tree's command",
	},
];

/** Every entry's registration graph, as the ratchet reads it: a key and a count. */
function sizesOf(tree: Tree): Map<string, number> {
	return new Map(entriesOf(tree).map((entry) => [entryName(entry), reach(tree, entry, true).size]));
}

export const entryBudget: Law = {
	id: "entry-budget",
	why: "every entry's registration graph stays inside its budget, and every extension has a row that only falls",
	check(tree: Tree): string[] {
		const sizes = sizesOf(tree);
		const problems: string[] = [];
		if (sizes.size <= 19) problems.push(`${sizes.size} entries on disk; the walk stopped resolving`);
		for (const key of drifted(ENTRY_BUDGET, sizes, "atMost")) {
			const row = ENTRY_BUDGET.find((entry) => entry.key === key);
			problems.push(
				`${key}: ${sizes.get(key) ?? 0} static modules, budget ${row?.height ?? 0}; defer a surface or justify the row`,
			);
		}
		const missing = [...sizes.keys()].filter((name) => !ENTRY_BUDGET.some((row) => row.key === name));
		const stale = ENTRY_BUDGET.map((row) => row.key).filter((name) => !sizes.has(name));
		for (const name of missing) problems.push(`${name}: no row in ENTRY_BUDGET; a new extension enters the budget`);
		for (const name of stale) problems.push(`${name}: row names no extension on disk`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// Three static modules added to the smallest budget's entry: the rise a deferral would have paid for.
		const entry = "extensions/codebase/doors/browse.ts";
		const text = tree.text(entry) ?? "";
		return withFiles(tree, {
			[entry]: `${text}\nexport { value1 } from "./budget1.ts";\n`,
			"extensions/codebase/doors/budget1.ts": 'export { value2 } from "./budget2.ts";\nexport const value1 = 1;\n',
			"extensions/codebase/doors/budget2.ts": 'export { value3 } from "./budget3.ts";\nexport const value2 = 2;\n',
			"extensions/codebase/doors/budget3.ts": "export const value3 = 3;\n",
		});
	},
};
