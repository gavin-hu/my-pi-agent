/**
 * The landing verb, read from disk when a landing is called.
 *
 * A landing runs the code its process imported, and a process outlives the tree it started in — a
 * landed card changes a landing file while other sessions are still working through the board. The
 * old guard answered that with a refusal and a restart. This module answers it by loading the verb
 * per call: one digest of the files that decide a landing, then each module imported with that
 * digest as a cache key, so the code that runs is the code the digest names and a pane that merged a
 * rule file lands again without restarting.
 *
 * The walk and the key are the floor's (`lib/core/lazy.ts`), because every seam that wants a second
 * evaluation needs the same two facts — one digest of the sources, one key form — and a key spelled
 * per caller is how an absolute URL survived `#1265`.
 *
 * The digest is a cache key, not a comparison. Nothing here refuses because the disk moved; the
 * board's own write guard (`stale-rule.ts`) keeps the comparison it needs, because a board write
 * still runs the rule engine this process holds.
 *
 * Value-only, like the rest of `lib/`: the loader reads files and imports modules, and keeps nothing.
 */

import { fileURLToPath } from "node:url";
import type { Card } from "../../../lib/board/card.ts";
import { digestOfFiles, keyedSpecifier } from "../../../lib/core/lazy.ts";
import type { LandAnswer, LandOptions } from "./land.ts";
import type { ArenaAnswer, ArenaClose, ArenaOpen } from "./land-arena.ts";
import type { PublishAnswer, PublishOptions } from "./land-publish.ts";
import type { DeclaredSuite, SuiteOwner } from "./suite-declarations.ts";

/**
 * The files whose text *is* the landing's judgement.
 *
 * `land.ts` decides the merge, `suite-declarations.ts` what the merge may delete, and
 * `land-subject.ts` the words the merge is given. `verb.ts` is last because this file spells the
 * list: a loader-only edit then changes the digest the other three are imported under.
 */
export const LANDING_SOURCES: readonly string[] = [
	fileURLToPath(new URL("./land.ts", import.meta.url)),
	fileURLToPath(new URL("./suite-declarations.ts", import.meta.url)),
	fileURLToPath(new URL("./land-subject.ts", import.meta.url)),
	fileURLToPath(new URL("./land-arena.ts", import.meta.url)),
	fileURLToPath(new URL("./land-publish.ts", import.meta.url)),
	fileURLToPath(import.meta.url),
];

/** The sha256 of every source in order, or `undefined` when one could not be read. */
export function verbFingerprint(sources: readonly string[] = LANDING_SOURCES): string | undefined {
	return digestOfFiles(sources);
}

/** One call's verb: the modules the digest names, and the merge that runs them. */
export interface LandingVerb {
	/** The merge and its proof, from `land.ts`. */
	landCard: (options: LandOptions) => Promise<LandAnswer>;
	/** The merge's words, from `land-subject.ts`. */
	landSubject: (card: Pick<Card, "id" | "title" | "paths">) => string;
	/** Why the card names no surface, from `land-subject.ts`. */
	landScopeProblem: (card: Pick<Card, "title" | "paths">) => string | undefined;
	/** The suite groups a manifest declares, from `suite-declarations.ts`. */
	declaredSuites: (text: string) => DeclaredSuite[] | undefined;
	/** The file a declaration names, from `suite-declarations.ts`. */
	suiteFileOf: (owner: SuiteOwner, stem: string) => string;
	/** Open the private arena, from `land-arena.ts`. */
	openArena: (options: ArenaOpen) => Promise<ArenaAnswer>;
	/** Remove it, from `land-arena.ts`. */
	closeArena: (options: ArenaClose) => Promise<void>;
	/** Publish the merge, from `land-publish.ts`. */
	publish: (options: PublishOptions) => Promise<PublishAnswer>;
}

/** What a caller may replace: the sources, the digest, and the import. A suite needs all three. */
export interface LandingVerbSeams {
	/** The files to hash; the real list by default. */
	sources?: readonly string[];
	/** The digest read; `verbFingerprint` over the sources by default. */
	digest?: (sources: readonly string[]) => string | undefined;
	/** One module by specifier; a real `import()` by default. */
	importModule?: (specifier: string) => Promise<unknown>;
}

/** The verb a landing may run, or the sentence saying it cannot start. */
export type LoadedVerb = { verb: LandingVerb } | { error: string };

const defaultImport = (specifier: string): Promise<unknown> => import(specifier);

/**
 * Read the verb on disk and load the modules the digest names.
 *
 * A keyed specifier is how a running process gets a second copy of a module: the key is the module's
 * URL, so a landed change is a new key and a new evaluation. `land.ts` cannot import its own helpers
 * that way — a static specifier carries no digest — so the two are loaded here and handed in through
 * {@link LandingVerb}.
 */
export async function loadLandingVerb(seams: LandingVerbSeams = {}): Promise<LoadedVerb> {
	const sources = seams.sources ?? LANDING_SOURCES;
	const digest = (seams.digest ?? verbFingerprint)(sources);
	const named = sources.map((path) => `\`${path}\``).join(" and ");
	if (digest === undefined) {
		return {
			error: `could not read the landing verb's own files (${named}): a landing runs the verb on disk, so it cannot start until they are readable.`,
		};
	}
	const load = seams.importModule ?? defaultImport;
	const busted = (specifier: string): string => keyedSpecifier(specifier, digest);
	try {
		const [land, subject, suites, arena, publish] = await Promise.all([
			load(busted("./land.ts")),
			load(busted("./land-subject.ts")),
			load(busted("./suite-declarations.ts")),
			load(busted("./land-arena.ts")),
			load(busted("./land-publish.ts")),
		]);
		// The cast states the guarantee the URL carries: each specifier is the file that was hashed,
		// and these are its exports. A module that does not answer with them is a broken build, and
		// the access below is where that surfaces.
		const landModule = land as typeof import("./land.ts");
		const subjectModule = subject as typeof import("./land-subject.ts");
		const suiteModule = suites as typeof import("./suite-declarations.ts");
		const arenaModule = arena as typeof import("./land-arena.ts");
		const publishModule = publish as typeof import("./land-publish.ts");
		return {
			verb: {
				landCard: landModule.landCard,
				landSubject: subjectModule.landSubject,
				landScopeProblem: subjectModule.landScopeProblem,
				declaredSuites: suiteModule.declaredSuites,
				suiteFileOf: suiteModule.suiteFileOf,
				openArena: arenaModule.openArena,
				closeArena: arenaModule.closeArena,
				publish: publishModule.publish,
			},
		};
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		return { error: `could not load the landing verb's own modules (${named}): ${why}.` };
	}
}
