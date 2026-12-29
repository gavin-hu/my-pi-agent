/**
 * Closing a plan from its landing: the ledger stamp an announced or caught-up merge writes, and
 * the start passes that sweep the store and repair landings this build never heard.
 */

import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ArtifactLandedEvent } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { declaredFiles, filesDeviation, LANDING_FILES_ARGV, markedFiles } from "./doc/files.ts";
import { unprovenClaimTexts, unprovenClaims, unprovenSummary } from "./doc/projections.ts";
import type { PlanRuntime } from "./runtime.ts";

/**
 * What a landing's close wrote: the file it stamped, and the checks it left open, in words.
 *
 * The sentence that reports a close is the caller's, because the two callers report differently: an
 * announced landing names one plan, and a catch-up that repairs a store's backlog says how many.
 */
export interface LandedClose {
	/** How the plan reads to a person — `~`-shortened, outside the project. */
	relativePath: string;
	/** `every check proven`, or the unproven claims in the plan's own words. */
	left: string;
}

/**
 * The deviation a landing's own file list earns against the plan's declared one.
 *
 * The declared paths come from the file the person signed; the landed ones from the merge's own
 * diff, read through the host's exec because a landing is the only moment both exist. The plan's
 * own marks travel with them, so a file the plan never landed is named with the surface that
 * promised it — or as one no surface claimed. Every path in between is silent: no `pi`, no merge
 * this build can read, or a git that answers nothing is not evidence that the plan was wrong — and
 * a fabricated deviation is worse than a missing one.
 */
export async function filesDeviationAt(
	pi: ExtensionAPI | undefined,
	cwd: string,
	content: string,
	sha: string,
): Promise<{ section: string; did: string; because: string } | undefined> {
	const declared = declaredFiles(content);
	if (pi === undefined || declared.length === 0) return undefined;
	try {
		const { createExecRunner, runGitOrThrow } = await import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts");
		const runGit = createExecRunner(pi);
		const out = await runGitOrThrow(runGit, LANDING_FILES_ARGV(sha), { cwd });
		const landed = out
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
		return filesDeviation(declared, landed, sha, markedFiles(content));
	} catch {
		return undefined;
	}
}

/**
 * Stamp the close a landing answered, into the ledger of the plan it names.
 *
 * The answer is derived from the body, not asked again: a claim the person ticked is proven, and
 * every claim still unticked is what the close names — by digest, so the record survives the list
 * being reordered. A plan that is not there, or that a write refuses, is one warning; a plan this
 * close has nothing to say to is silence, and undefined.
 *
 * A plan that already carries a close is left exactly as it is, which is what makes the catch-up
 * below idempotent: a close is one landing's answer, and a second pass over the same landing — or an
 * event for a plan a catch-up already stamped — owes the file no write.
 *
 * A caught-up close also asks for `approved`, because that is the state a missing seam produces. An
 * unsigned plan is another story — a plan closed by instruction, or a plan written by a build before
 * approval existed — and stamping one closed would change what `/plans` says about a plan nobody
 * signed.
 */
export async function closeFromLanding(
	runtime: PlanRuntime,
	ctx: ExtensionContext,
	landed: ArtifactLandedEvent,
	options: { caughtUp?: boolean; pi?: ExtensionAPI } = {},
): Promise<LandedClose | undefined> {
	const file = await runtime.plans.read(ctx.cwd, landed.name);
	if (!file) {
		// A catch-up walks a history, where most landings name plans the store has swept:
		// news worth a line for one announced landing is noise for a pass over the archive.
		if (options.caughtUp !== true) {
			ctx.ui.notify(`plan: landing ${landed.name} names a plan that is not in the store`, "warning");
		}
		return undefined;
	}
	// The record's own answer, asked before anything is written: a closed plan is a plan this close
	// has nothing to add to, and rewriting one would restate an answer a landing already gave.
	const { state } = file.state;
	if (state === "closed" || (options.caughtUp === true && state !== "approved")) return undefined;
	const unproven = unprovenClaims(file.content);
	const unprovenWords = unprovenClaimTexts(file.content);
	// What the plan declared it would touch, against what the merge's own diff touched: the one
	// comparison that makes "what will be different" checkable after the fact. Silent when git
	// answers nothing — a merge this build cannot read is not evidence of a deviation.
	const deviation = await filesDeviationAt(options.pi, ctx.cwd, file.content, landed.merge);
	try {
		await runtime.ledger.close(
			ctx.cwd,
			landed.name,
			{
				at: new Date(landed.at).toISOString(),
				merge: landed.merge,
				...(landed.by === undefined ? {} : { by: landed.by }),
				unproven,
			},
			deviation,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		ctx.ui.notify(`plan: could not close ${file.relativePath} from landing ${landed.name}: ${message}`, "warning");
		return undefined;
	}
	return {
		relativePath: file.relativePath,
		left: unprovenSummary(unproven, unprovenWords),
	};
}

/**
 * Close the plans whose landing this build never heard.
 *
 * The close is an event, and an event is only heard by a build that has the seam: a pane older than
 * the merge that added it closes its card and leaves the plan `approved` for ever, which is #1303's
 * record and #1362's bug. The landed-artifact provider still names the plan and the merge for a
 * historical landing, so the repair needs no event — it asks the neutral provider for the rows it
 * remembers and stamps what a landing would have.
 *
 * The backlog this repairs is real: on the board this was written against, 87 plans sat approved and
 * never closed under landed cards. So the pass reports once, with the count, rather than a line per
 * plan: a start is not the place to scroll.
 *
 * Two costs, both bounded: the provider's historical read and one plan read per landing whose plan
 * the store still holds. A plan already closed, unsigned, or one this build cannot read, is skipped
 * silently.
 */
async function catchUpCloses(
	runtime: PlanRuntime,
	ctx: ExtensionContext,
	storeDir: string,
	pi?: ExtensionAPI,
): Promise<void> {
	const { landedPlans } = await runtime.deferred.prune.get();
	const closed: LandedClose[] = [];
	for (const landed of await landedPlans(storeDir, pi)) {
		if (landed.kind !== "plan") continue;
		const stamped = await closeFromLanding(runtime, ctx, landed, {
			caughtUp: true,
			...(pi === undefined ? {} : { pi }),
		});
		if (stamped !== undefined) closed.push(stamped);
	}
	if (closed.length === 0) return;
	const first = closed[0];
	if (closed.length === 1 && first !== undefined) {
		ctx.ui.notify(`plan: ${first.relativePath} closed by its landing — ${first.left}; caught up at this start`, "info");
		return;
	}
	ctx.ui.notify(
		`plan: ${closed.length} plans closed by their landings — caught up at this start after landings this build could not hear`,
		"info",
	);
}

/**
 * The two passes a session start runs over this repository's plan store, sharing one directory.
 *
 * A machine with no plan store anywhere has nothing either pass could read, so the check runs
 * before identity is resolved and a fresh agent directory pays no git exec at all. When a store
 * exists, `PlanFiles.dirFor` resolves its directory once and both passes receive that same path,
 * so neither re-resolves repository identity.
 */
export async function runStartPasses(
	runtime: PlanRuntime,
	ctx: ExtensionContext,
	pi?: ExtensionAPI,
): Promise<void> {
	const { planStoresPresent, sweepQuietly } = await runtime.deferred.prune.get();
	if (!(await planStoresPresent(getAgentDir()))) return;
	const storeDir = await runtime.plans.dirFor(ctx.cwd);
	await Promise.all([
		sweepQuietly(storeDir, { cwd: ctx.cwd, ...(pi === undefined ? {} : { pi }) }).catch(() => undefined),
		catchUpCloses(runtime, ctx, storeDir, pi).catch(() => undefined),
	]);
}
