/**
 * The changelog a landing will leave behind, and why it will not land.
 *
 * Read from the two trees rather than from the checkout, because the branch's own copy is what a
 * merge would carry — and read against where the branch **forked**, because main's tip also carries
 * whatever peers landed since: a branch that is merely behind is not an editor, and a baseline taken
 * from the tip reads it as one. Two shapes follow from the verb the tree holds: while it is this one,
 * the branch must not have touched the file and the landing writes the line itself; while it is not,
 * this process cannot apply that tree's rules, so the tree carries the line and the landing only holds
 * it to the line this verb would have written. A version cut is the one edit that rides either way —
 * its foot references, and only those, may differ.
 *
 * Split out of `land.ts` when the verb and this policy together reached the bar: nothing here merges,
 * proves, undoes, or pushes. `changelog.ts` still owns the file's format; this owns which of those
 * formats a landing applies, and the reads that decide it.
 */

import type { Card } from "../board/card.ts";
import { resolveDocLink, rewrittenTarget, withoutTargets } from "../core/markdown.ts";
import { headingFor, insertBullet, type LinkMove, linkMoves, referencesOf, withoutReferences } from "./changelog.ts";
import { firstLine, type GitCall, short } from "./git-call.ts";
import { landBullet } from "./land-subject.ts";
import type { SignedVerb } from "./land-verb.ts";

/** What a landing is about to write: the bullet, and the file with it in place. */
export interface ChangelogPlan {
	/** The generated line, named in a refusal and in the proof. */
	bullet: string;
	/** The whole file the merge must leave, one final newline included. */
	text: string;
	/** Whether this verb writes that file, or the tree already carries it. */
	write: boolean;
	/** Whether the base already carried this card's line, so nothing was inserted. */
	stated: boolean;
}

/**
 * The changelog this landing will leave behind, or why it will not land.
 *
 * `branch` is the name the landing writes, quoted in the one refusal about the verb's own copy; the
 * plan reads it rather than spelling its own, because the branch is the verb's fact.
 */
export async function changelogPlan(
	call: GitCall,
	base: string,
	tip: string,
	card: Card,
	signed: SignedVerb,
	branch: string,
): Promise<ChangelogPlan | { error: string }> {
	// The one baseline the branch's own edit can be read against: main's tip is not it, since the tip
	// carries every peer's landing since the fork.
	const fork = await call(["merge-base", base, tip]);
	if (!fork.ok || fork.out === "") {
		return { error: `could not read where ${short(tip)} forked from ${short(base)} (${firstLine(fork.out)}).` };
	}
	const before = await call(["show", `${base}:CHANGELOG.md`]);
	if (!before.ok) {
		return { error: `could not read the base's CHANGELOG.md (${firstLine(before.out)}).` };
	}
	const forked = await call(["show", `${fork.out}:CHANGELOG.md`]);
	if (!forked.ok) {
		return { error: `could not read the branch's fork of CHANGELOG.md (${firstLine(forked.out)}).` };
	}
	const tree = await call(["show", `${tip}:CHANGELOG.md`]);
	if (!tree.ok) {
		return { error: `could not read the branch's CHANGELOG.md (${firstLine(tree.out)}).` };
	}
	const heading = headingFor(card.type);
	const bullet = landBullet(card);
	const from = referencesOf(forked.out);
	const to = referencesOf(tree.out);
	const cut = from.join("\n") !== to.join("\n");
	if (cut && to.length <= from.length) {
		return {
			error: `the branch rewrites CHANGELOG.md's foot references without the new version's line, which is what a cut adds.`,
		};
	}
	// The links a module move left behind: the branch's own edit may carry one, and the merge must, so
	// they are proven against the branch's tree before anything is written.
	const links = linkMoves(forked.out, tree.out);
	if (links.length > 0) {
		const proven = await provenLinks(call, tip, links);
		if ("error" in proven) return proven;
	}
	// The file the merge must leave — main's, or the branch's where it cut the references, the one edit
	// that rides — and, on the bootstrap path, the one the branch must already carry.
	const carried = insertBullet(forked.out, heading, bullet);
	if (carried === undefined) {
		return {
			error: `CHANGELOG.md has no \`## [Unreleased]\` window: a bullet is written there and nowhere else.`,
		};
	}
	if (signed.kind === "differs") {
		// The tree carries a different verb, so its rules are not the ones this process would apply: the
		// line is the tree's to carry, and the equality below is the only proof it is the right one. The
		// paths are blanked on both sides, so a link a move forced is set aside and a dropped bullet, a
		// restyled sentence or a rewritten anchor is not.
		if (withoutTargets(withoutReferences(carried)) !== withoutTargets(withoutReferences(tree.out))) {
			const changed = signed.paths.map((path) => `\`${path}\``).join(" and ");
			return {
				error: `the signed tree changes the landing verb (${changed}): this process holds the verb from \`${branch}\`, so it cannot write this card's entry with the tree's rules — commit this line under \`### ${heading}\`, have it spot-checked again, then land; the restart is still owed after:\n  ${bullet}`,
			};
		}
		// `call` trims its answer, so the file is rebuilt with the newline every line of it ended on.
		return { bullet, text: `${tree.out}\n`, write: false, stated: false };
	}
	if (withoutTargets(withoutReferences(forked.out)) !== withoutTargets(withoutReferences(tree.out))) {
		return {
			error: `the branch edits CHANGELOG.md: a landing writes the bullet itself, so drop that change — the line it will land, under \`### ${heading}\`, is\n  ${bullet}`,
		};
	}
	// The merge leaves main's file where the branch never changed it, and the branch's own where it cut
	// the references — the one edit that rides — so the branch is authoritative for that block. A link
	// the move forced is carried into main's copy too, or the merged file keeps the dead one.
	const rewritten = links.reduce(
		(text, link) => rewrittenTarget(text, link.from, link.to),
		cut ? tree.out : before.out,
	);
	const written = insertBullet(rewritten, heading, bullet);
	if (written === undefined) {
		return {
			error: `CHANGELOG.md has no \`## [Unreleased]\` window: a bullet is written there and nowhere else.`,
		};
	}
	// A card already stated is a no-op for the line, but a link the move forced still has to be
	// carried into the base, and a version cut still rides the branch's own copy.
	const stated = written === rewritten;
	// `call` trims its answer, so the file is rebuilt with the newline every line of it ended on.
	return { bullet, text: `${written}\n`, write: !stated || links.length > 0 || cut, stated };
}

/**
 * Whether each rewritten link is one a move forced: the old path is gone from the branch's tree, and
 * the new one is there.
 *
 * The tree is the branch's own, read once — and only here, so a changelog the branch never touched
 * costs no call. A rewrite of a path still in the tree is a restyle the branch made for its own
 * reasons; a new path the tree does not carry is a dead end either way.
 */
async function provenLinks(
	call: GitCall,
	tip: string,
	links: readonly LinkMove[],
): Promise<{ ok: true } | { error: string }> {
	const tree = await call(["ls-tree", "-r", "--name-only", tip]);
	if (!tree.ok) return { error: `could not read the branch's files (${firstLine(tree.out)}).` };
	const files = new Set(
		tree.out
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== ""),
	);
	for (const link of links) {
		const gone = resolveDocLink("", link.from);
		const there = resolveDocLink("", link.to);
		if (gone === undefined || there === undefined) {
			return {
				error: `the branch rewrites CHANGELOG.md's link \`${link.from}\` to \`${link.to}\`: a landing tolerates a link a move left behind, and this is no path in this repository.`,
			};
		}
		if (files.has(gone)) {
			return {
				error: `the branch rewrites CHANGELOG.md's link \`${link.from}\` to \`${link.to}\`, and \`${gone}\` is still in this tree: a landing writes the bullet itself, so drop that change.`,
			};
		}
		if (!files.has(there)) {
			return {
				error: `the branch rewrites CHANGELOG.md's link \`${link.from}\` to \`${link.to}\`, and this tree carries no \`${there}\`: fix the link, or drop that change — a landing writes the bullet itself.`,
			};
		}
	}
	return { ok: true };
}
