/**
 * When a pruning pass runs, over which stores, and the line it answers (one job).
 *
 * One plan store is `<agent-dir>/repos/<id>/plans`, and the plan sweep reads nothing beside it:
 * a plan another pack records by **name** is held through the neutral artifact protocol, and the
 * collect is asked only when a pass turns out to have something to take, so a session that writes a
 * plan and sweeps nothing pays no provider read at all. With no provider loaded — solo work — the
 * held answer is empty and the store's own bound is the whole rule.
 *
 * Three doors, and the difference between them is who asked:
 *
 * - after a successful `write`, and at `session_start`, one bounded pass over *this*
 *   repository, silent — a session pays a fixed cost and reports nothing;
 * - `s` on the `/plans` screen, this repository's store, reported;
 * - `S` on that screen, every store the machine holds, reported. It sweeps each live store's plans
 *   and reclaims orphan machine-local store directories — `local-<12 hex>` ids no project on this
 *   disk claims (see `orphan-stores.ts`) — behind a dry pass and one confirmation. Shared ids
 *   are never candidates, and an orphan leaves whole rather than being plan-swept twice.
 *
 * A person's pass runs even when `plan.enabled` is false: that switch governs the automatic
 * passes, never the person asking.
 */

import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatSize, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { readArtifactHeldMarks } from "@gavin-hu/pi-bytefly/lib/host/artifact-marks.ts";
import {
	collectArtifactHeld,
	collectArtifactLanded,
	type ArtifactHeld,
	type ArtifactLandedEvent,
} from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { isContainedPlan, PLANS_DIR_NAME, resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import type { PlanConfig } from "./config.ts";
import { loadPlanConfig } from "./config.ts";
import { type StoreArtefact, type SweepResult, sweepPlanStore } from "./retention.ts";

/** Removals one automatic pass may make, so a start pays a bound and a person pays the rest. */
const QUIET_BATCH = 200;

/**
 * The names one store's pass may not take: what a provider reports it still holds, and every plan
 * a review page is serving. The review paths are this extension's own fact, not a provider's.
 */
async function heldNames(
	events: Pick<ExtensionAPI, "events"> | undefined,
	storeDir: string,
	reviewPaths?: ReadonlySet<string>,
): Promise<ArtifactHeld> {
	const answer = await collectArtifactHeld(events, { kind: "plan", dir: storeDir });
	if ("refused" in answer) return answer;
	// A facet's written marks outlive its session: with no provider loaded they are the only record
	// that a card still names a plan, so the store's own bound does not take it blind.
	const names = new Set([...answer, ...(await readArtifactHeldMarks(storeDir, "plan"))]);
	for (const reviewPath of reviewPaths ?? []) {
		const settled = resolvePlanArg(storeDir, reviewPath);
		if (isContainedPlan(storeDir, settled)) names.add(relative(storeDir, settled));
	}
	return names;
}

/**
 * The historical plan landings the loaded artifact providers remember, for the start-up catch-up
 * that repairs landings this build could not hear.
 */
export async function landedPlans(
	storeDir: string,
	events: Pick<ExtensionAPI, "events"> | undefined,
): Promise<readonly ArtifactLandedEvent[]> {
	const answer = await collectArtifactLanded(events, { kind: "plan", dir: storeDir });
	return Array.isArray(answer) ? answer : [];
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
export async function sweepQuietly(
	dir: string,
	options: { cwd: string; nowMs?: number; pi?: Pick<ExtensionAPI, "events"> },
): Promise<void> {
	const config = loadPlanConfig(options.cwd);
	if (!config.enabled) return;
	// The store is read even when the count is small: `maxAgeDays` is a deletion trigger of its
	// own, so skipping a short store would leave a stale one to the person's pass.
	await sweepPlanStore(dir, {
		config,
		nowMs: options.nowMs ?? Date.now(),
		batch: QUIET_BATCH,
		held: () => heldNames(options.pi, dir),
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
	/** Orphan machine-local stores removed (or, under `dryRun`, that the pass would remove). */
	orphanStores: number;
	/** Bytes the orphan store directories hold (or would free). */
	orphanBytes: number;
	/** Orphan stores left where they are because they could not be measured or removed. */
	orphanRefused?: string[];
}

/** A report with nothing counted yet: what a pass folds into, and what "nothing to remove" reads. */
function emptyReport(): PruneReport {
	return {
		stores: 0,
		removed: 0,
		spared: 0,
		kept: 0,
		bytes: 0,
		heldBytes: 0,
		planBytes: 0,
		artefacts: [],
		orphanStores: 0,
		orphanBytes: 0,
	};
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
	options: {
		config: PlanConfig;
		dryRun?: boolean;
		nowMs?: number;
		reviews?: ReadonlySet<string>;
		pi?: Pick<ExtensionAPI, "events">;
	},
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
			held: () => heldNames(options.pi, dir, options.reviews),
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
	pi: ExtensionAPI,
	cwd: string,
	options: { dryRun?: boolean; nowMs?: number; reviews?: ReadonlySet<string>; agentDir?: string } = {},
): Promise<PruneReport> {
	const config = { ...loadPlanConfig(cwd), enabled: true };
	const nowMs = options.nowMs ?? Date.now();
	const { findOrphanStores, removeOrphanStore } = await import("./orphan-stores.ts");
	const orphanScan = await findOrphanStores(pi, cwd, options.agentDir ?? getAgentDir());
	const root = orphanScan.root;
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	const report = emptyReport();
	if (orphanScan.refused.length > 0) report.orphanRefused = [...orphanScan.refused];
	const kinds = new Map<string, StoreArtefact>();
	const orphans = new Map(orphanScan.orphans.map((orphan) => [orphan.id, orphan] as const));
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const orphan = orphans.get(entry.name);
		if (orphan !== undefined) {
			// An orphan leaves whole; its plans are not swept twice, and its bytes are counted once.
			if (options.dryRun === true) {
				report.orphanStores += 1;
				report.orphanBytes += orphan.bytes;
				continue;
			}
			const refusal = await removeOrphanStore(root, orphan);
			if (refusal === undefined) {
				report.orphanStores += 1;
				report.orphanBytes += orphan.bytes;
			} else {
				(report.orphanRefused ??= []).push(refusal);
			}
			continue;
		}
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
				held: () => heldNames(pi, store, options.reviews),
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

/** The orphan directories left behind because they could not be measured or removed. */
function orphanRefusedText(report: PruneReport): string {
	const refused = report.orphanRefused ?? [];
	if (refused.length === 0) return "";
	const first = refused[0] ?? "";
	return refused.length === 1 ? ` · not removed: ${first}` : ` · not removed: ${first} (+${refused.length - 1} more)`;
}

/** The sentence a person's pass prints once it is done, or what one would do. */
export function pruneText(report: PruneReport, dryRun: boolean): string {
	// Nothing to take is its own sentence: a line reading "would remove 0 plans" makes a person
	// look twice for the number they misread.
	if (report.removed === 0 && report.orphanStores === 0)
		return `plan: nothing to remove · ${report.kept} kept in ${plural(report.stores, "store")} · ${heldText(report)}${sparedText(report)}${refusedText(report)}${orphanRefusedText(report)}`;
	const verb = dryRun ? "would remove" : "removed";
	const freed = dryRun ? "" : " freed";
	const orphanPart =
		report.orphanStores > 0 ? `${plural(report.orphanStores, "orphan store")} · ${formatSize(report.orphanBytes)}` : "";
	if (report.removed === 0) return `plan: ${verb} ${orphanPart}${freed}${orphanRefusedText(report)}`;
	const planPart = `${removalCounts(report, true)} · ${formatSize(report.bytes)}`;
	const head = orphanPart === "" ? planPart : `${planPart} and ${orphanPart}`;
	return `plan: ${verb} ${head}${freed} · ${heldText(report)}${sparedText(report)}${refusedText(report)}${orphanRefusedText(report)}`;
}

/**
 * The plans a pass left alone because a provider still holds one, or nothing.
 *
 * The clause is appended rather than woven in, because it answers the question a person asks when
 * fewer plans left than they expected: `1 plan stays: a provider still holds it`.
 */
function sparedText(report: PruneReport): string {
	if (report.spared === 0) return "";
	const planned = plural(report.spared, "plan");
	return ` · ${planned} ${report.spared === 1 ? "stays" : "stay"}: a provider still holds ${report.spared === 1 ? "it" : "them"}`;
}

/**
 * The question a sweep asks before it removes anything, in the words the scope earns.
 *
 * The dry pass answers it, so the counts a person reads are the counts that pass would act on:
 * `--dry-run` was this question as a flag.
 */
export function sweepQuestion(report: PruneReport, scope: SweepScope): string {
	const where = scope === "store" ? "this store" : "every store";
	const orphanPart =
		scope === "machine" && report.orphanStores > 0
			? `${plural(report.orphanStores, "orphan store")} (${formatSize(report.orphanBytes)})`
			: "";
	if (orphanPart !== "") {
		const stores = scope === "machine" ? report.stores : 1;
		const planPart = report.removed > 0 ? `${plural(report.removed, "plan")} from ${plural(stores, "store")}` : "";
		return `Sweep ${where}: remove ${planPart === "" ? orphanPart : `${planPart} and ${orphanPart}`}? y/N`;
	}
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
