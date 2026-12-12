/**
 * The review seam answers a refusal, and a door has to narrow it.
 *
 * `PlanWebReview.start` answers `PlanStart` — the page it bound, or the reason it bound none — so a
 * caller that reads `.session` must first compare `.kind`, and serve's sentence cannot be lost to a
 * `catch` that says nothing. `bun run check:types` sees every caller that *uses* the union; it cannot
 * see one that ignores it, because `await web.start(…)` with the answer dropped compiles. That loss
 * is what this law reads the source for.
 *
 * It reads the narrow rather than a call pattern: a renamed binding or a reordered branch stays
 * green, and a door moved into a file outside the scan is the one change that needs the list grown.
 * The floor below names the two shipped doors, so deleting either one's branch cannot pass.
 */

import ts from "typescript";
import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { withFiles, type Tree } from "../tree.ts";

/** Where a door can live: the plan extension's own sources, and the screenshot script that opens a page. */
const DOOR_DIRS = ["extensions/plan/"] as const;

/** The one file outside the extension that opens a page, named rather than scanned. */
const DOOR_FILES = ["scripts/shots/plan-review.ts"] as const;

/** The two shipped doors, so a dropped branch cannot pass by being renamed or moved. */
const SHIPPED = ["extensions/plan/review.ts", "extensions/plan/store-actions.ts"] as const;

/** What a file does with one `.start(…)` answer. */
type Answer =
	/** Returned unchanged: a proxy, which neither narrows nor renames the refusal. */
	| { kind: "forward" }
	/** Bound to a name the file can narrow. */
	| { kind: "bound"; name: string }
	/** Dropped: nobody can act on the refusal, which is the loss this law exists for. */
	| { kind: "dropped" };

/** One `.start(…)` call, with the offset its answer's uses are read from. */
interface CallSite {
	file: string;
	line: number;
	end: number;
	answer: Answer;
}

/** Every file the law reads: the door directories' sources, and the one script above. */
function doorFiles(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => {
			const row = insideOf(tree, path);
			return DOOR_DIRS.some((dir) => row.startsWith(dir)) || DOOR_FILES.some((file) => file === path);
		})
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
		.sort();
}

/** How the call's answer is kept: forwarded, bound to a name, or dropped. */
function answerOf(call: ts.CallExpression): Answer {
	// `await` is transparent, so `const r = await web.start()` binds the answer to `r`.
	const held = ts.isAwaitExpression(call.parent) ? call.parent : call;
	const parent = held.parent;
	if (ts.isReturnStatement(parent)) return { kind: "forward" };
	if (ts.isArrowFunction(parent) && parent.body === held) return { kind: "forward" };
	if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name))
		return { kind: "bound", name: parent.name.text };
	if (
		ts.isBinaryExpression(parent) &&
		parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
		ts.isIdentifier(parent.left)
	) {
		return { kind: "bound", name: parent.left.text };
	}
	return { kind: "dropped" };
}

/** Every `.start(…)` call in one file, in source order. */
function callsIn(tree: Tree, file: string): CallSite[] {
	const text = tree.text(file) ?? "";
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const calls: CallSite[] = [];
	const visit = (node: ts.Node): void => {
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			node.expression.name.text === "start"
		) {
			calls.push({
				file,
				line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
				end: node.getEnd(),
				answer: answerOf(node),
			});
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return calls;
}

/**
 * Whether a bound answer is narrowed before the session is read off it.
 *
 * A refusal the file only reports — a notification and a return, with no `.session` — is handled by
 * its `kind` comparison alone; a file that reads `.session` at all owes the comparison first.
 */
function narrowsFirst(tree: Tree, call: CallSite, name: string): boolean {
	const after = (tree.text(call.file) ?? "").slice(call.end);
	const narrower = after.indexOf(`${name}.kind`);
	const session = after.indexOf(`${name}.session`);
	if (session === -1) return narrower !== -1;
	return narrower !== -1 && narrower < session;
}

/** What a person is told to add, per kind of loss. */
function complaint(call: CallSite, name?: string): string {
	if (name === undefined) {
		return `${call.file}:${call.line} — the answer is dropped: bind it (\`const started = await …\`) and narrow \`started.kind\`, or return it unchanged as a proxy does.`;
	}
	return `${call.file}:${call.line} — \`${name}.session\` is read before any \`${name}.kind\` comparison: narrow the refusal first (\`if (${name}.kind === "refused") …\`).`;
}

export const planStart: Law = {
	id: "plan-start",
	why: "every door keeps the review's answer and narrows the refusal before reading the session",
	check(tree) {
		const problems: string[] = [];
		for (const file of doorFiles(tree)) {
			for (const call of callsIn(tree, file)) {
				if (call.answer.kind === "forward") continue;
				if (call.answer.kind === "bound") {
					if (narrowsFirst(tree, call, call.answer.name)) continue;
					problems.push(complaint(call, call.answer.name));
					continue;
				}
				problems.push(complaint(call));
			}
		}
		// The floor: both shipped doors must still be read and narrowed here, so a door that drops its
		// branch cannot pass the scan by being moved or renamed.
		const narrowed = doorFiles(tree).filter((file) =>
			callsIn(tree, file).some((call) => call.answer.kind === "bound" && narrowsFirst(tree, call, call.answer.name)),
		);
		for (const file of SHIPPED) {
			if (!narrowed.some((path) => insideOf(tree, path) === file)) {
				problems.push(`${file} — the door no longer narrows the review's refusal`);
			}
		}
		return problems;
	},
	broken(tree) {
		// One door that drops the answer it was handed: the union's refusal has nowhere to go.
		const door = tree.paths().find((path) => insideOf(tree, path) === "extensions/plan/review.ts");
		if (door === undefined) return withFiles(tree, { "extensions/plan/review.ts": "export {};\n" });
		return withFiles(tree, {
			[door]: `${tree.text(door) ?? ""}\nawait web.start({ review: 1 });\n`,
		});
	},
};
