/**
 * The verb's own files: which they are, and what this process holds.
 *
 * A landing runs the code its process imported, which is the checkout's, on `main` — so two copies of
 * one judgement exist at land time: the process's and the checkout's disk. {@link staleVerb} compares
 * them and its remedy is a restart.
 *
 * The comparison cannot be fooled by a module that a change adds, and it needs no parsing to know:
 * {@link VERB_SOURCES} is read by the paths this list names, hashed in the same order — and this
 * file, which spells the list, is itself one of the files compared, so changing the list is changing
 * a file the comparison already reads.
 *
 * It read a third copy once — the tree a spot-check signed, through `signedVerb` — because a landing
 * wrote a changelog line with the rules of the verb it held. The landing writes no changelog now, so
 * a tree carrying a different verb is simply a tree that merges: the comparison has two sides again.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The files whose text *is* the landing's judgement.
 *
 * `land.ts` decides the merge, `suite-declarations.ts` what the merge may delete, and `land-subject.ts`
 * the words the merge is given — so a guard holding fewer of them would pass a stale rule. A module
 * joining them belongs in this list.
 */
export const VERB_SOURCES: readonly string[] = [
	fileURLToPath(new URL("./land.ts", import.meta.url)),
	fileURLToPath(new URL("./suite-declarations.ts", import.meta.url)),
	fileURLToPath(new URL("./land-subject.ts", import.meta.url)),
	// Last, and here at all because this file spells the list: a tree that changed only this one —
	// weakening the guard itself — would otherwise be invisible to the comparison it runs.
	fileURLToPath(import.meta.url),
];

/** The sha256 of every source in order, or `undefined` when one could not be read. */
export function verbFingerprint(sources: readonly string[] = VERB_SOURCES): string | undefined {
	const hash = createHash("sha256");
	for (const path of sources) {
		try {
			hash.update(readFileSync(path));
		} catch {
			return undefined;
		}
	}
	return hash.digest("hex");
}

/**
 * The digest this process imported, exported so a suite can answer "unchanged" with the real value.
 *
 * `undefined` is a source that could not be read at import, and it refuses rather than throwing: a
 * module that threw here would take the landing door down instead of refusing one call.
 */
export const IMPORTED_LAND_FINGERPRINT = verbFingerprint();

/**
 * Why the verb this process holds is not the one a landing would run, or `undefined` when it is.
 *
 * Both sentences name every source, because one digest cannot say which of them moved or which could
 * not be read, and a refusal that guessed would be a fact nobody checked. Neither says `/reload`
 * fixes it: `/reload` keeps a `lib/` module another extension already loaded, so a restart is the
 * door that does.
 */
export function staleVerb(seam?: () => string | undefined): string | undefined {
	const current = seam === undefined ? verbFingerprint() : seam();
	const sources = VERB_SOURCES.map((path) => `\`${path}\``).join(" and ");
	if (IMPORTED_LAND_FINGERPRINT === undefined || current === undefined) {
		return `could not read the landing verb's own files (${sources}): this process cannot prove it holds the rule on disk, so restart Pi before landing — \`/reload\` keeps a \`lib/\` module another extension already loaded.`;
	}
	if (current !== IMPORTED_LAND_FINGERPRINT) {
		return `${sources} changed since this process imported them: a landing would run the verb from before the edit, so restart Pi before landing — \`/reload\` keeps a \`lib/\` module another extension already loaded.`;
	}
	return undefined;
}
