/**
 * The model's tool list is the build's, and no extension decides it (#1621).
 *
 * Two shapes say the same thing, and both are caught here because either one alone can put a name in
 * or out of a session's list: a registration that starts inactive (`defaultActive: false`), and a
 * write to the host's active set (`setActiveTools`). What a session may *do* with a tool it holds is
 * not this law's business — a precondition belongs in the description, and the call answers for it —
 * but whether the tool exists must not depend on a turn, a mode or a roster, because a list that
 * moves under a model cannot be learned and makes "I cannot" and "I may not" the same observation.
 *
 * Two exceptions, each a fact about the host rather than a decision about the session: `worktree`
 * re-registers a tool Pi already owns, and its `defaultActive: false` is what stops the copy from
 * re-enabling a tool a person had removed; and `extensions/plan/tools/tool-set.ts` is plan mode's
 * narrowing — one mode, whose fact outlives a turn and which the person can see and leave.
 */

import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { EXTENSION_ROOTS, SCANNED_ROOTS, sourcePaths, type Tree, withFiles } from "../tree.ts";

/** The one inactive registration, and why it is not a hide. */
const HOST_OWNED = new Set(["extensions/git/worktree/root-tools.ts"]);

/** The one writer of the active set: a mode that narrows the file tools, and says so. */
const SET_WRITERS = new Set(["extensions/plan/tools/tool-set.ts"]);

/** A registration that starts inactive. */
const INACTIVE = /defaultActive:\s*false/;

/** A write to the host's active set, called rather than named in prose. */
const WRITES = /setActiveTools\s*\(/;

/** What one file says about the set, or nothing when it says nothing. */
function offences(tree: Tree, path: string): string[] {
	const text = tree.text(path);
	if (text === undefined) return [];
	// The lists name a module inside its package, so a moved extension is the same answer to both.
	const row = insideOf(tree, path);
	const found: string[] = [];
	if (INACTIVE.test(text) && !HOST_OWNED.has(row)) {
		found.push(
			`${path}: \`defaultActive: false\` hides a tool from a session — register it active and state the` +
				" precondition in its description, or add it to the law's host-owned list with the reason",
		);
	}
	if (WRITES.test(text) && !SET_WRITERS.has(row)) {
		found.push(
			`${path}: \`setActiveTools\` writes the model's tool list outside plan mode's narrowing — a tool` +
				" exists because the build ships it, and a rule about using one is a sentence, not a hide",
		);
	}
	return found;
}

export const toolActivation: Law = {
	id: "tool-activation",
	why: "no extension decides the model's tool list: a tool is active because the build ships it, and a precondition is stated rather than hidden",
	check(tree: Tree): string[] {
		const extensions = sourcePaths(tree, EXTENSION_ROOTS);
		const library = sourcePaths(tree, SCANNED_ROOTS).filter((path) => !insideOf(tree, path).startsWith("extensions/"));
		// A walk that stops resolving answers nothing on a clean tree, which is the failure this
		// guard exists to catch: the pack has far more extension sources than this.
		if (extensions.length <= 40) return [`${extensions.length} extension sources; the walk stopped resolving`];
		return [...extensions, ...library].flatMap((path) => offences(tree, path));
	},
	broken(tree: Tree): Tree {
		// A registration that starts inactive, beside the modules that do not: the shape the law is
		// about, put back on the surface the law was written for.
		return withFiles(tree, {
			"extensions/team/closed.ts": 'export const hidden = { name: "hidden", defaultActive: false };\n',
		});
	},
};
