/**
 * The release's changelog: `[Unreleased]` filled from the cards a range landed.
 *
 * The landing writes no changelog — it merges and proves, and that is all — so a release derives
 * the section from the record instead: the first-parent commits since the newest tag, joined to the
 * cards that name them. The join is exact in both directions and needs no second copy of anything:
 *
 * - a merge `merge(<scope>): <title> (#<id>)` with a second parent is the card whose
 *   `landing.sha` is that parent — `land` merges exactly the commit the spot-check signed, and
 *   `recordLanding` stored that sha before the merge (#1161);
 * - a squash or hand landing has no second parent, so its subject's trailing `(#<id>)` names it —
 *   the same declaration grammar `landing.ts` reads (#440, #1070).
 *
 * It only ever *adds*: the bullets already in the window stay, in their order, and a bullet this
 * range earns is put at the head of its section unless the section already carries it. That is what
 * makes the first run after a hand-written window safe, and a second run of the same tree a no-op.
 *
 * A commit that names no card is reported, never dropped silently and never a refusal on its own:
 * the window's existing bullets are the fallback, and a merge the record cannot describe is
 * something a person reads before cutting the version.
 *
 * Usage: `bun run sync:changelog` rewrites `[Unreleased]` and prints what it added. Nothing is committed
 * and nothing is tagged: the cut is the person's, the way it always was.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CardType } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import { scanPile } from "@gavin-hu/pi-bytefly/lib/record/board/pile.ts";
import { boardPaths } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import { teamDirFor } from "@gavin-hu/pi-bytefly/lib/record/team/root.ts";
import { repoIdOf, repoKeyOf, rootCommitIdOf, storeIdOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { declaredCard } from "@gavin-hu/pi-bytefly-team/extensions/team/card/landing.ts";
import { landScope, landTitle } from "@gavin-hu/pi-bytefly-team/extensions/team/card/land-subject.ts";

/** The repository root this script runs in, as git spells it. */
const ROOT = join(import.meta.dir, "..");

/** Keep a Changelog's subsections, in the order the file must hold them. */
export const CHANGELOG_SECTIONS = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as const;

/** One subsection name. */
export type ChangelogSection = (typeof CHANGELOG_SECTIONS)[number];

/** The window every change is written into first. */
const UNRELEASED = /^## \[Unreleased\]\s*$/;

/** A release window's heading, or the foot references a cut rewrites — either ends the window above. */
const WINDOW = /^(?:## \[|\[[^\]]+\]:)/;

/** A subsection heading inside the window. */
const SUBSECTION = /^### (.+?)\s*$/;

/** A bullet, which the window's list is made of. */
const BULLET = /^- (.*)$/;

/** A release's own commit, which lands no card and needs none. */
const RELEASE_COMMIT = /^chore\(release\):\s/;

/** The heading a card's type earns. */
export function headingFor(type: CardType | undefined): ChangelogSection {
	switch (type) {
		case "feature":
			return "Added";
		case "bug":
			return "Fixed";
		case "refactor":
		case "docs":
		case "test":
		case "chore":
		case undefined:
			return "Changed";
	}
}

/** An article opens a sentence and is never a name, so its capital always goes. */
const ARTICLE = /^(A|An)(?=\s)/;

/** The first word of a title, when it is one a bullet would open lowercase. */
const PLAIN_WORD = /^([A-Z][a-z]{2,})(?=\s|$)/;

/**
 * `text` with its first word lowercased when that word is an article or a plain one, and untouched
 * otherwise — the rule the landing's bullet used to carry, now the release's alone.
 */
export function lowerFirst(text: string): string {
	const article = ARTICLE.exec(text)?.[1];
	if (article !== undefined) return `${article.toLowerCase()}${text.slice(article.length)}`;
	const word = PLAIN_WORD.exec(text)?.[1];
	if (word === undefined) return text;
	return `${word.toLowerCase()}${text.slice(word.length)}`;
}

/** The card a release reads: the record's own words, and the landing it stored. */
export interface NotesCard {
	id: string;
	type?: CardType;
	title: string;
	paths: string[];
	landing?: { sha: string };
}

/** The one line a release writes for a card: its scope, and its title opening lowercase. */
export function bulletFor(card: Pick<NotesCard, "title" | "paths">): string {
	return `- \`${landScope(card)}\`: ${lowerFirst(landTitle(card))}`;
}

/** One first-parent commit: its sha, and its parents in git's order. */
export interface MergedCommit {
	sha: string;
	parents: readonly string[];
	subject?: string;
}

/** What a range resolved to: the cards it landed, newest first, and the commits that name none. */
export interface Joined {
	notes: NotesCard[];
	gaps: MergedCommit[];
}

/**
 * The cards a range landed, newest first, joined by the two facts that name a landing.
 *
 * `commits` arrives newest first, and the answer keeps that order because a changelog's list does.
 * One card is one bullet even when it landed twice: the newest merge keeps it, and the older one is
 * neither a gap nor a second line. A release's own commit is skipped outright — it lands no card, so
 * it names none by design rather than by omission.
 */
export function joinLandings(commits: readonly MergedCommit[], cards: readonly NotesCard[]): Joined {
	const byLanding = new Map<string, NotesCard>();
	for (const card of cards) if (card.landing !== undefined) byLanding.set(card.landing.sha, card);
	const byId = new Map<string, NotesCard>();
	for (const card of cards) byId.set(String(Number(card.id)), card);
	const notes: NotesCard[] = [];
	const seen = new Set<string>();
	const gaps: MergedCommit[] = [];
	for (const commit of commits) {
		if (commit.subject !== undefined && RELEASE_COMMIT.test(commit.subject)) continue;
		const carried = commit.parents[1];
		const declared = declaredCard(commit.subject);
		const card =
			(carried === undefined ? undefined : byLanding.get(carried)) ??
			(declared === undefined ? undefined : byId.get(declared));
		if (card === undefined) {
			gaps.push(commit);
			continue;
		}
		if (seen.has(card.id)) continue;
		seen.add(card.id);
		notes.push(card);
	}
	return { notes, gaps };
}

/**
 * Consecutive words two bullets must share before they read as one mechanism told twice.
 *
 * Eight is where this repository's own history stops colliding: at six and seven, closers like "no
 * tool parameter or config key changed" fire between bullets that never met. The number lives here,
 * with the writer that applies it, and `test/release.test.ts` reads it back to gate the window.
 */
export const MECHANISM_RUN = 8;

/** A bullet's words, in order: markdown markers and punctuation are not words. */
export function wordsOf(text: string): string[] {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The extension or module a bullet opens on — `` `board`: … `` — if it names one. */
export function scopeOf(text: string): string | undefined {
	return /^`([\w/.@+-]+)`/.exec(text.trim())?.[1];
}

/** Every run of {@link MECHANISM_RUN} words in a bullet. */
function runsOf(text: string): string[] {
	const words = wordsOf(text);
	const runs: string[] = [];
	for (let at = 0; at + MECHANISM_RUN <= words.length; at += 1)
		runs.push(words.slice(at, at + MECHANISM_RUN).join(" "));
	return runs;
}

/** Whether two bullets tell one mechanism: the same scope, and a run of words they share. */
export function sharesMechanism(a: string, b: string): boolean {
	const scope = scopeOf(a);
	if (scope === undefined || scope !== scopeOf(b)) return false;
	const shared = new Set(runsOf(a));
	return runsOf(b).some((run) => shared.has(run));
}

/**
 * Bullets that tell one mechanism's story twice, as the indices of the pair and the run they share.
 *
 * Prose cannot be judged, but a sentence carried from one landing into the next can, and that is the
 * shape a second landing takes. A bullet that names no scope is never compared: this reads a carried
 * sentence, not whether two descriptions mean the same thing.
 */
export function duplicateMechanisms(bullets: readonly string[]): Array<{ first: number; second: number; run: string }> {
	const found: Array<{ first: number; second: number; run: string }> = [];
	for (let later = 0; later < bullets.length; later += 1) {
		const bullet = bullets[later] ?? "";
		const scope = scopeOf(bullet);
		if (scope === undefined) continue;
		const runs = runsOf(bullet);
		for (let earlier = 0; earlier < later; earlier += 1) {
			if (scopeOf(bullets[earlier] ?? "") !== scope) continue;
			const shared = new Set(runsOf(bullets[earlier] ?? ""));
			const run = runs.find((candidate) => shared.has(candidate));
			if (run !== undefined) {
				found.push({ first: earlier, second: later, run });
				break;
			}
		}
	}
	return found;
}

/** The bullets the `[Unreleased]` window already carries, by section, in the file's order. */
export function windowBullets(text: string): Map<ChangelogSection, string[]> | undefined {
	const lines = text.split("\n");
	const open = lines.findIndex((line) => UNRELEASED.test(line));
	if (open === -1) return undefined;
	const next = lines.findIndex((line, index) => index > open && WINDOW.test(line));
	const close = next === -1 ? lines.length : next;
	const found = new Map<ChangelogSection, string[]>();
	let section: ChangelogSection | undefined;
	for (const line of lines.slice(open + 1, close)) {
		const name = SUBSECTION.exec(line)?.[1] as ChangelogSection | undefined;
		if (name !== undefined && CHANGELOG_SECTIONS.includes(name)) {
			section = name;
			if (!found.has(name)) found.set(name, []);
			continue;
		}
		const bullet = BULLET.exec(line)?.[1];
		if (bullet !== undefined && section !== undefined) found.get(section)?.push(bullet);
	}
	return found;
}

/** The window's body for these sections, in Keep a Changelog's order, or `undefined` when empty. */
export function renderBody(sections: ReadonlyMap<ChangelogSection, readonly string[]>): string | undefined {
	const blocks: string[] = [];
	for (const section of CHANGELOG_SECTIONS) {
		const bullets = sections.get(section) ?? [];
		if (bullets.length === 0) continue;
		blocks.push([`### ${section}`, "", bullets.map((bullet) => `- ${bullet}`).join("\n\n")].join("\n"));
	}
	return blocks.length === 0 ? undefined : blocks.join("\n\n");
}

/**
 * `text` with the landed cards' bullets added to its `[Unreleased]` window, or `undefined` when the
 * file carries no window.
 *
 * The existing bullets are kept, in their order, and each new one opens its own section — so a
 * window written by hand survives the first run, and a card already stated is not stated twice.
 */
export function addLandings(text: string, notes: readonly NotesCard[]): { text: string; added: number } | undefined {
	const sections = windowBullets(text);
	if (sections === undefined) return undefined;
	const fresh = new Map<ChangelogSection, string[]>();
	for (const card of notes) {
		const bullet = bulletFor(card).slice(2);
		const kept = [...sections.values()].flatMap((bullets) => bullets).concat(...fresh.values());
		// A line already there is stated; a line that tells an existing bullet's story is the same
		// mechanism landed twice, and the window's own sentence is the one kept.
		if (kept.includes(bullet) || kept.some((other) => sharesMechanism(other, bullet))) continue;
		const queued = fresh.get(headingFor(card.type)) ?? [];
		queued.push(bullet);
		fresh.set(headingFor(card.type), queued);
	}
	const merged = new Map<ChangelogSection, string[]>();
	for (const section of CHANGELOG_SECTIONS) {
		const older = sections.get(section) ?? [];
		const newer = fresh.get(section) ?? [];
		if (older.length + newer.length > 0) merged.set(section, [...newer, ...older]);
	}
	const body = renderBody(merged);
	const lines = text.split("\n");
	const open = lines.findIndex((line) => UNRELEASED.test(line));
	const next = lines.findIndex((line, index) => index > open && WINDOW.test(line));
	const close = next === -1 ? lines.length : next;
	const written = [
		...lines.slice(0, open + 1),
		"",
		...(body === undefined ? [] : [...body.split("\n"), ""]),
		...lines.slice(close),
	];
	const added = [...fresh.values()].reduce((total, bullets) => total + bullets.length, 0);
	return { text: `${written.join("\n").replace(/\n+$/, "")}\n`, added };
}

/** One git answer, or `undefined` when the command failed. */
function git(args: readonly string[]): string | undefined {
	try {
		return execFileSync("git", [...args], { cwd: ROOT, encoding: "utf-8" }).trim();
	} catch {
		return undefined;
	}
}

/** The newest tag, or `undefined` when the repository has none. */
export function newestTag(read: (args: readonly string[]) => string | undefined = git): string | undefined {
	const out = read(["describe", "--tags", "--abbrev=0"]);
	return out === undefined || out === "" ? undefined : out;
}

/**
 * The first-parent commits `<base>..HEAD`, newest first, or `undefined` when git cannot answer.
 *
 * `--format=%H %P%x09%s` keeps each line's parents, so a merge is told from a plain commit without a
 * second call: a landing is a merge, and its carried side is the second parent.
 */
export function firstParentCommits(
	base: string,
	read: (args: readonly string[]) => string | undefined = git,
): MergedCommit[] | undefined {
	const raw = read(["log", "--first-parent", "--format=%H %P%x09%s", `${base}..HEAD`]);
	if (raw === undefined) return undefined;
	if (raw === "") return [];
	return raw.split("\n").flatMap((line) => {
		const [shas = "", subject = ""] = line.split("\t");
		const [sha = "", ...parents] = shas.split(" ").filter((part) => part !== "");
		if (sha === "") return [];
		return [{ sha, parents, subject: subject === "" ? undefined : subject }];
	});
}

/**
 * Where this repository's cards live, discovered the way the board's own store is.
 *
 * The layout is `repoStoreDir`'s and the identity is `repoIdFor`'s — a remote's id, else the root
 * commit's, else the local path's — both read here with git rather than a host. A wrong answer
 * cannot write a wrong section: a store with no matching card adds nothing.
 */
export function cardsDir(root: string = ROOT): string | undefined {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
	const common = (() => {
		try {
			return execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
				cwd: root,
				encoding: "utf-8",
			}).trim();
		} catch {
			return undefined;
		}
	})();
	if (common === undefined || common === "") return undefined;
	const remote = (() => {
		try {
			return execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf-8" }).trim();
		} catch {
			return "";
		}
	})();
	const fromRemote = remote === "" ? undefined : repoIdOf(remote);
	const rootCommit = git(["rev-list", "--max-parents=0", "HEAD"]);
	const id = fromRemote ?? (rootCommit === undefined || rootCommit === "" ? undefined : rootCommitIdOf(rootCommit));
	const round = teamDirFor(agentDir, storeIdOf({ id }, repoKeyOf(common)));
	return boardPaths(round).cards;
}

/** The whole release step: the file's new text, what was added, and the commits it could not describe. */
export function releaseNotes(options: {
	text: string;
	commits: readonly MergedCommit[];
	cards: readonly NotesCard[];
}): { text: string; added: number; notes: readonly NotesCard[]; gaps: readonly MergedCommit[] } | { error: string } {
	const { notes, gaps } = joinLandings(options.commits, options.cards);
	const written = addLandings(options.text, notes);
	if (written === undefined) {
		return { error: "CHANGELOG.md has no `## [Unreleased]` window: a release is written there and nowhere else." };
	}
	return { text: written.text, added: written.added, notes, gaps };
}

if (import.meta.main) {
	const tag = newestTag();
	if (tag === undefined) {
		console.error("no tag to start from: this release is the first, so write its section by hand.");
		process.exit(1);
	}
	const commits = firstParentCommits(tag);
	if (commits === undefined) {
		console.error(`could not read the commits since ${tag}.`);
		process.exit(1);
	}
	const dir = cardsDir();
	if (dir === undefined) {
		console.error("could not find this repository's board: run this inside the checkout, with git on PATH.");
		process.exit(1);
	}
	const pile = await scanPile(dir);
	const result = releaseNotes({
		text: readFileSync(join(ROOT, "CHANGELOG.md"), "utf-8"),
		commits,
		cards: pile.cards,
	});
	if ("error" in result) {
		console.error(result.error);
		process.exit(1);
	}
	writeFileSync(join(ROOT, "CHANGELOG.md"), result.text);
	console.log(`[Unreleased]: ${result.added} bullet(s) added from ${result.notes.length} card(s) since ${tag}.`);
	if (result.gaps.length > 0) {
		const named = result.gaps.map((commit) => `  ${commit.sha.slice(0, 8)} ${commit.subject ?? "(no subject)"}`);
		console.error(
			`${result.gaps.length} commit(s) since ${tag} name no card — the window keeps its own bullets, so read these before cutting:\n${named.join("\n")}`,
		);
	}
	if (pile.skipped.length > 0) {
		console.error(`${pile.skipped.length} card file(s) could not be read and were not considered.`);
	}
}
