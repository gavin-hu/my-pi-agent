/**
 * When a pruning pass runs, over which stores, and the line it answers (one job).
 *
 * One store is `<agent-dir>/repos/<id>/plans`, and nothing beside it is read — except the board
 * that shares its id: a card records the plan it executes by **name**, so a plan a card still
 * waits on is what a pass may not take. That set is read from `repos/<id>/board/cards` (see
 * {@link heldNames}), and only when a pass turns out to have something to take, so a session that
 * writes a plan and sweeps nothing pays no board read at all.
 *
 * Three doors, and the difference between them is who asked:
 *
 * - after a successful `write`, and at `session_start`, one bounded pass over *this*
 *   repository, silent — a session pays a fixed cost and reports nothing;
 * - `s` on the `/plans` screen, this repository's store, reported;
 * - `S` on that screen, every store the machine holds, reported. It walks every repository
 *   directory, which is what reclaims the ids no repository on this disk answers to any more.
 *
 * A person's pass runs even when `plan.enabled` is false: that switch governs the automatic
 * passes, never the person asking.
 */

import { readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatSize, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { isContainedPlan, PLANS_DIR_NAME, resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import type { PlanConfig } from "./config.ts";
import { loadPlanConfig } from "./config.ts";
import type { LandedPlan } from "./board/live-plans.ts";
import { type HeldAnswer, type StoreArtefact, type SweepResult, sweepPlanStore } from "./retention.ts";

/** Removals one automatic pass may make, so a start pays a bound and a person pays the rest. */
const QUIET_BATCH = 200;

/**
 * The names one store's pass may not take: what a card still waits on, and the plan a review is
 * serving.
 *
 * The board is read as the store's sibling (`repos/<id>/board`), which is arithmetic rather than an
 * identity: a machine-wide pass has no working directory to ask git about, and the id is the only
 * thing the two directories are guaranteed to share. A review's plan is the same set, spelled as
 * the path the session holds rather than as a card's record.
 *
 * Both imports are deferred because both are board modules and a start pays every static
 * import of an entry: a machine with no plans to sweep should not evaluate a board at all.
 */
async function heldNames(storeDir: string, reviewPath?: string): Promise<HeldAnswer> {
	const [{ roundDirBesidePlans }, { BOARD_DIR_NAME }] = await Promise.all([
		import("@gavin-hu/pi-bytefly/lib/record/team/root.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/board/path.ts"),
	]);
	const round = roundDirBesidePlans(storeDir);
	// A round that is not where the arithmetic says is not an empty round: a pane of the build that
	// filed it at the old spelling would still be naming plans this pass cannot see, and sparing
	// nothing is every plan in the store. So the old name is looked for, and the pass refuses by name
	// rather than deleting what it cannot read.
	const stale = join(dirname(round), BOARD_DIR_NAME);
	const roundThere = (await stat(round).catch(() => undefined)) !== undefined;
	if (!roundThere && (await stat(join(stale, "cards")).catch(() => undefined)) !== undefined) {
		return { refused: `the round is not at ${round} but its cards are at ${stale}` };
	}
	const { livePlanPaths } = await import("./board/live-plans.ts");
	const names = new Set(await livePlanPaths(round, storeDir));
	if (reviewPath !== undefined) {
		const settled = resolvePlanArg(storeDir, reviewPath);
		if (isContainedPlan(storeDir, settled)) names.add(relative(storeDir, settled));
	}
	return names;
}

/**
 * The plans this repository's landed cards record, and the merge each was landed by.
 *
 * The same pile `heldNames` reads, for the other end of the same story: a card's landing closes a
 * plan through an event, and a pane built before that seam closes its card and leaves the plan
 * open. The card still names both the plan and the merge, so the missed landing is readable here —
 * `plan` stamps the close from it at the next start.
 *
 * It lives in this module because this is the entry's one site that loads the board beside the
 * store, and a second `import()` of it in another module of the same entry is the pair #1193 is
 * about: two modules can be driven in different ticks, and one of them would read a
 * half-initialised namespace.
 */
export async function landedPlans(storeDir: string): Promise<LandedPlan[]> {
	const [{ landedPlanPaths }, { roundDirBesidePlans }] = await Promise.all([
		import("./board/live-plans.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/team/root.ts"),
	]);
	return landedPlanPaths(roundDirBesidePlans(storeDir), storeDir);
}

/** Whether a directory exists and is a directory: the presence check below asks only this. */
async function isDirectory(path: string): Promise<boolean> {
	const info = await stat(path).catch(() => undefined);
	return info?.isDirectory() === true;
}

/**
 * Whether the machine holds any plan store at all.
 *
 * A fresh agent directory has none: neither the legacy `<agent-dir>/plans` tree nor a
 * `<agent-dir>/repos/<id>/plans` store. Nothing is due in that state — a sweep has no plans to
 * bind and a catch-up has no plan a landing could close — so a session start asks this before
 * resolving repository identity, and a repository start performs no git execs when nothing exists.
 * The scan stops at the first store it finds and spawns no git.
 */
export async function planStoresPresent(agentDir: string): Promise<boolean> {
	if (await isDirectory(join(agentDir, PLANS_DIR_NAME))) return true;
	const { reposRoot } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
	const root = reposRoot(agentDir);
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		if (await isDirectory(join(root, entry.name, PLANS_DIR_NAME))) return true;
	}
	return false;
}

/** Which stores a person's pass covers: this repository's, or every one on the machine. */
export type SweepScope = "store" | "machine";

/**
 * One bounded pass over this repository's store, for a trigger nobody asked about.
 *
 * The directory is the caller's, resolved once by `PlanStore.dirFor` — this holds no second
 * resolver, the rule #789 left behind. Nothing is reported and nothing throws: the caller is a
 * write that already succeeded or a session that is starting, so a sweep is not allowed to become
 * the failure they see. It is also the one place `plan.enabled` is read — the person's own passes
 * below override it.
 */
export async function sweepQuietly(dir: string, options: { cwd: string; nowMs?: number }): Promise<void> {
	const config = loadPlanConfig(options.cwd);
	if (!config.enabled) return;
	// The store is read even when the count is small: `maxAgeDays` is a deletion trigger of its
	// own, so skipping a short store would leave a stale one to the person's pass.
	await sweepPlanStore(dir, {
		config,
		nowMs: options.nowMs ?? Date.now(),
		batch: QUIET_BATCH,
		held: () => heldNames(dir),
	});
}

/** What one pass did, or would do, over the stores it read. */
export interface PruneReport {
	/** Stores the pass read. */
	stores: number;
	/** Plans removed (or, under `dryRun`, that it would remove). */
	removed: number;
	/** Plans a card still waits on, which no pass could take. */
	spared: number;
	/** Plans left behind. */
	kept: number;
	/** Bytes freed (or that the removal would free). */
	bytes: number;
	/** What the stores it read hold, plans and everything else. */
	heldBytes: number;
	/** The plan half of that. */
	planBytes: number;
	/** The files a sweep can never remove, grouped by kind across those stores, largest first. */
	artefacts: StoreArtefact[];
	/**
	 * The stores this pass left untouched because it could not find the round that says what a card
	 * still names, each with the reason — the one direction a sweep may not guess.
	 */
	refused?: string[];
}

/** A report with nothing counted yet: what a pass folds into, and what "nothing to remove" reads. */
function emptyReport(): PruneReport {
	return { stores: 0, removed: 0, spared: 0, kept: 0, bytes: 0, heldBytes: 0, planBytes: 0, artefacts: [] };
}

/**
 * Fold one store's sweep into the report, and its artefacts into the tally across stores.
 *
 * One body for both scopes: a one-store pass and a machine-wide one differ in how many times this
 * runs, never in what it counts.
 */
function foldReport(report: PruneReport, kinds: Map<string, StoreArtefact>, result: SweepResult): void {
	report.stores += 1;
	report.removed += result.removedPlans;
	report.spared += result.spared;
	report.kept += result.kept;
	report.bytes += result.bytes;
	report.heldBytes += result.summary.bytes;
	report.planBytes += result.summary.planBytes;
	if (result.refused !== undefined) (report.refused ??= []).push(result.refused);
	for (const artefact of result.summary.artefacts) {
		const found = kinds.get(artefact.kind);
		if (found === undefined) kinds.set(artefact.kind, { ...artefact });
		else {
			found.count += artefact.count;
			found.bytes += artefact.bytes;
		}
	}
}

/** The report as it is answered: the artefact kinds across every store read, largest first. */
function finishReport(report: PruneReport, kinds: Map<string, StoreArtefact>): PruneReport {
	report.artefacts = [...kinds.values()].sort((a, b) => b.bytes - a.bytes || a.kind.localeCompare(b.kind));
	return report;
}

/**
 * Sweep one store, reported: the pass behind the screen's `s`.
 *
 * The directory is the caller's, resolved by the body that owns it (`PlanStore.dirFor`), so this
 * holds no second resolver — the rule #789 left behind. The switch is overridden for the same
 * reason the machine-wide pass does it: `enabled` governs the automatic passes, and this is a
 * person asking.
 */
export async function sweepOne(
	dir: string,
	options: { config: PlanConfig; dryRun?: boolean; nowMs?: number; review?: string },
): Promise<PruneReport> {
	const config = { ...options.config, enabled: true };
	const report = emptyReport();
	const kinds = new Map<string, StoreArtefact>();
	const nowMs = options.nowMs ?? Date.now();
	foldReport(
		report,
		kinds,
		await sweepPlanStore(dir, {
			config,
			nowMs,
			dryRun: options.dryRun,
			held: () => heldNames(dir, options.review),
		}),
	);
	return finishReport(report, kinds);
}

/**
 * Sweep every plan store on this machine, or say what a sweep would take.
 *
 * `dryRun` is the same decision without the unlink, so a person reads the report and then asks
 * for exactly what it named.
 */
export async function pruneAll(
	_pi: ExtensionAPI,
	cwd: string,
	options: { dryRun?: boolean; nowMs?: number; review?: string } = {},
): Promise<PruneReport> {
	const config = { ...loadPlanConfig(cwd), enabled: true };
	const nowMs = options.nowMs ?? Date.now();
	const { reposRoot } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
	const root = reposRoot(getAgentDir());
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	const report = emptyReport();
	const kinds = new Map<string, StoreArtefact>();
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		// One repository's state is one directory, so its store is the `plans/` inside it. A
		// directory that holds none — a board-only id, a `worktrees/` key — is not a store.
		const store = join(root, entry.name, PLANS_DIR_NAME);
		foldReport(
			report,
			kinds,
			await sweepPlanStore(store, {
				config,
				nowMs,
				dryRun: options.dryRun,
				held: () => heldNames(store, options.review),
			}),
		);
	}
	return finishReport(report, kinds);
}

/** The counts a report and a question both lead with: `4 plans · 12 kept`. */
function removalCounts(report: PruneReport, stores: boolean): string {
	const from = stores ? ` from ${plural(report.stores, "store")}` : "";
	return `${plural(report.removed, "plan")}${from} · ${report.kept} kept`;
}

/**
 * The stores a pass could not sweep, or nothing.
 *
 * Its own clause rather than a count, because the sentence is the fix: a store whose round is not
 * where the arithmetic says is a pane of an older build still writing, and a person who reads the
 * path is the one who can stop it.
 */
function refusedText(report: PruneReport): string {
	const refused = report.refused ?? [];
	if (refused.length === 0) return "";
	const first = refused[0] ?? "";
	return refused.length === 1 ? ` · not swept: ${first}` : ` · not swept: ${first} (+${refused.length - 1} more)`;
}

/** The sentence a person's pass prints once it is done, or what one would do. */
export function pruneText(report: PruneReport, dryRun: boolean): string {
	// Nothing to take is its own sentence: a line reading "would remove 0 plans" makes a person
	// look twice for the number they misread.
	if (report.removed === 0)
		return `plan: nothing to remove · ${report.kept} kept in ${plural(report.stores, "store")} · ${heldText(report)}${sparedText(report)}${refusedText(report)}`;
	const size = formatSize(report.bytes);
	const head = `${removalCounts(report, true)} · ${size}`;
	return `plan: ${dryRun ? "would remove" : "removed"} ${head}${dryRun ? "" : " freed"} · ${heldText(report)}${sparedText(report)}${refusedText(report)}`;
}

/**
 * The plans a pass left alone because a card still waits on one, or nothing.
 *
 * The clause is appended rather than woven in, because it answers the question a person asks when
 * fewer plans left than they expected: `1 plan stays: a card in the round still names it`.
 */
function sparedText(report: PruneReport): string {
	if (report.spared === 0) return "";
	const planned = plural(report.spared, "plan");
	return ` · ${planned} ${report.spared === 1 ? "stays" : "stay"}: a card in the round still names ${report.spared === 1 ? "it" : "them"}`;
}

/**
 * The question a sweep asks before it removes anything, in the words the scope earns.
 *
 * The dry pass answers it, so the counts a person reads are the counts that pass would act on:
 * `--dry-run` was this question as a flag.
 */
export function sweepQuestion(report: PruneReport, scope: SweepScope): string {
	const where = scope === "store" ? "this store" : "every store";
	return `Sweep ${where}: remove ${removalCounts(report, scope === "machine")}? y/N`;
}

/**
 * What the stores the pass read hold, in bytes, and what a sweep cannot touch.
 *
 * The store is bounded in plans, not in bytes, and this is the clause that says so: the numbers are
 * the stores it read being counted, so an artefact a sweep cannot remove is named rather than left
 * out of a total that would then read as the store's own size.
 */
function heldText(report: PruneReport): string {
	const held = formatSize(report.heldBytes);
	const artefacts = report.artefacts.reduce((sum, entry) => sum + entry.bytes, 0);
	const files = report.artefacts.reduce((sum, entry) => sum + entry.count, 0);
	const named =
		files === 0
			? "all of it plans"
			: `${formatSize(artefacts)} of it in ${plural(files, "file")} a sweep cannot remove (${kindsText(report.artefacts)})`;
	return `${held} held, ${named}`;
}

/** The kinds that make up the artefacts, the largest four by name and count. */
function kindsText(artefacts: readonly StoreArtefact[]): string {
	const shown = artefacts.slice(0, 4).map((entry) => `${entry.kind} ${entry.count}`);
	const rest = artefacts.length - shown.length;
	return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
}
