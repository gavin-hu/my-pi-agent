/**
 * How long a plan store keeps what it holds (one job).
 *
 * A plan is a card's artifact and also a file that outlives its card, so the bound is two
 * deletion triggers rather than one expiry: a plan is removed when it is **outside the newest
 * `keep` of its repository, or older than `maxAgeDays`** — either alone. `keep` is the protection
 * a normal store lives inside; `maxAgeDays` is the second trigger that catches a store which is
 * small and stale, where the count bound would never fire.
 *
 * Reachability comes first, as an input: a plan a card still waits on is not a candidate for either
 * trigger, so `keep` and the age bound decide over the plans nobody is waiting on. The caller
 * supplies that set ({@link RetentionInput.spare}) because only the board can answer it — the store
 * keeps no board fact, and the decision stays pure.
 *
 * The decision is pure — the caller lists the directory and hands the entries with their
 * mtimes — so a suite pins every rule with three names and a clock instead of 38,000 files.
 * The two I/O doors beside it are the store's: read one directory, and remove what the decision
 * named.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { PlanConfig } from "./config.ts";
import { revisionBaseOf } from "./plan-files.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** One entry of a plan store, as the listing and the stat reported it. */
export interface PlanFile {
	name: string;
	mtimeMs: number;
	/** What it takes on disk, from the same `stat` the mtime came from. */
	size: number;
}

/** What a pass is decided from. */
export interface RetentionInput {
	/** Every entry in one plan store. */
	entries: readonly PlanFile[];
	config: PlanConfig;
	/** The clock the age bound is measured against. */
	nowMs: number;
	/** Most file names one pass answers; absent means the whole store. */
	batch?: number;
	/**
	 * Store names a card still waits on: never a candidate, and neither is a revision of one.
	 *
	 * Absent is a pass nobody could ask the board for (`undefined`), which is the whole store's own
	 * bound — the same answer a store with no round beside it gets.
	 */
	spare?: ReadonlySet<string>;
}

/** What one pass decided. */
export interface RetentionAnswer {
	/** The file names to remove, each plan followed by its revisions, oldest plan first. */
	remove: string[];
	/** Plans this pass removes. */
	removedPlans: number;
	/** Plans a card still waits on, which no trigger could reach. */
	spared: number;
	/** Plans left in the store when this pass is done. */
	kept: number;
}

/** One kind of file in a store that a sweep can never remove. */
export interface StoreArtefact {
	/** The extension, lowercased, or `none` for a file without one. */
	kind: string;
	count: number;
	bytes: number;
}

/** What one store holds, as the listing a sweep already read reported it. */
export interface StoreSummary {
	/** Plans a sweep can see: the only files it may remove. */
	plans: number;
	planBytes: number;
	/** Every file a sweep cannot see, grouped by kind, largest first. */
	artefacts: StoreArtefact[];
	/** Everything the store holds, plans and artefacts alike. */
	bytes: number;
}

/**
 * What a store holds, from the entries a pass already read.
 *
 * The filter is the *opposite* of {@link isPlan}'s: a dotfile is a revision of a plan, not an
 * artefact, so counting one would report a plan's history as something nobody can bound. Nothing
 * here decides anything — `planRemovals` owns that — so a store's size can never change what a
 * sweep removes.
 */
export function storeSummary(entries: readonly PlanFile[]): StoreSummary {
	let plans = 0;
	let planBytes = 0;
	const kinds = new Map<string, StoreArtefact>();
	let bytes = 0;
	for (const entry of entries) {
		bytes += entry.size;
		if (isPlan(entry.name)) {
			plans += 1;
			planBytes += entry.size;
			continue;
		}
		if (entry.name.startsWith(".")) continue;
		const kind = kindOf(entry.name);
		const found = kinds.get(kind);
		if (found === undefined) kinds.set(kind, { kind, count: 1, bytes: entry.size });
		else {
			found.count += 1;
			found.bytes += entry.size;
		}
	}
	// Largest first: the kind that made the store big is the one a reader needs to see.
	const artefacts = [...kinds.values()].sort((a, b) => b.bytes - a.bytes || a.kind.localeCompare(b.kind));
	return { plans, planBytes, artefacts, bytes };
}

/** The extension a file is known by, or `none`: the unit a report groups by. */
function kindOf(name: string): string {
	const dot = name.lastIndexOf(".");
	return dot <= 0 || dot === name.length - 1 ? "none" : name.slice(dot + 1).toLowerCase();
}

/** A plan is markdown and not a dotfile; the dotfiles are revisions and the legacy ignore file. */
function isPlan(name: string): boolean {
	return name.toLowerCase().endsWith(".md") && !name.startsWith(".");
}

/**
 * Decide what a pass removes.
 *
 * Reachability, then rank, then age: a plan a card still waits on is not a candidate, so `keep` is a
 * rank over the plans nobody is waiting on and the age bound is measured against those alone. A
 * revision follows its plan, because a chain whose base is gone belongs to nothing: a revision is
 * removed only in the same pass as its base, and then only as part of the same batch, so a capped
 * pass never leaves a plan's history behind alone — and a base a card waits on takes its history
 * with it, because a revision of a spared plan is a revision of a plan that is still in use.
 */
export function planRemovals(input: RetentionInput): RetentionAnswer {
	const plans = input.entries.filter((entry) => isPlan(entry.name));
	const spare = input.spare ?? new Set<string>();
	const candidates = plans.filter((entry) => !spare.has(entry.name));
	const spared = plans.length - candidates.length;
	// Newest first, so `keep` is a rank over plans and a revision never takes a slot.
	const newestFirst = [...candidates].sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
	const oldestAllowedMs = input.nowMs - input.config.maxAgeDays * DAY_MS;
	const gone = new Set<string>();
	newestFirst.forEach((entry, rank) => {
		// Either trigger alone is enough: outside the count, or past the age.
		if (rank >= input.config.keep || entry.mtimeMs < oldestAllowedMs) gone.add(entry.name);
	});

	// Oldest first, so a batched pass makes progress from the far end of the store.
	const bases = newestFirst.filter((entry) => gone.has(entry.name)).reverse();
	const groups = bases.map((entry) => [
		entry.name,
		...input.entries
			.filter((other) => revisionBaseOf(other.name) === entry.name && !spare.has(other.name))
			.map((other) => other.name)
			.sort(),
	]);
	const budget = input.batch ?? Number.POSITIVE_INFINITY;
	const remove: string[] = [];
	let removedPlans = 0;
	for (const group of groups) {
		if (remove.length + group.length > budget) break;
		remove.push(...group);
		removedPlans += 1;
	}
	return { remove, removedPlans, spared, kept: plans.length - removedPlans };
}

/** Every file in one plan store, with the mtime the age bound reads. A missing store is empty. */
export async function readPlanStore(dir: string): Promise<PlanFile[]> {
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => undefined);
	if (entries === undefined) return [];
	const files: PlanFile[] = [];
	for (const entry of entries) {
		// A directory or a symlink is not a plan: the store refuses both as targets, so a sweep
		// neither follows one nor counts one.
		if (!entry.isFile()) continue;
		const info = await stat(join(dir, entry.name)).catch(() => undefined);
		if (info !== undefined) files.push({ name: entry.name, mtimeMs: info.mtimeMs, size: info.size });
	}
	return files;
}

/** What a sweep of one store did. */
export interface SweepResult extends RetentionAnswer {
	/** Bytes the removal freed, measured before the unlink. */
	bytes: number;
	/** What the store held when the sweep read it — the same entries the decision was made from. */
	summary: StoreSummary;
	/**
	 * Why this pass took nothing it had decided to take, when the reachability question could not be
	 * answered: the round cannot be found, and an unreadable round spares nothing if it is read as empty.
	 */
	refused?: string;
}

/**
 * What the reachability question answered.
 *
 * A set is the ordinary answer. A refusal is the one a pass must be able to tell apart: an empty set
 * means "no card names a plan", and it would let every plan go — a store whose round cannot be found
 * is a store whose cards cannot be read, which is the opposite of nothing waiting.
 */
export type HeldAnswer = ReadonlySet<string> | { readonly refused: string };

/** Whether an answer is a refusal rather than the names a pass may not take. */
function isHeldRefusal(answer: HeldAnswer): answer is { readonly refused: string } {
	return !(answer instanceof Set);
}

/** What a sweep is asked for: the same decision, plus whether to act on it. */
export interface SweepOptions extends Omit<RetentionInput, "entries" | "spare"> {
	/** Decide and measure, and remove nothing. */
	dryRun?: boolean;
	/**
	 * The names this pass may not take, asked only once it would take something.
	 *
	 * A function rather than a set for one reason: a quiet pass runs on every `session_start` and
	 * after every write, and a store with nothing due must not pay a board read to learn nothing.
	 * So the decision is made first, and the reachability set is asked for only when its answer had
	 * a removal in it — which is also when the second decision can change anything.
	 */
	held?: () => Promise<HeldAnswer>;
}

/**
 * Sweep one plan store: read it, decide, and remove what the decision names.
 *
 * `dryRun` stops before the unlink, so the report a person reads and the removal they then ask
 * for are the same decision rather than two. The reachability set is asked for between the two
 * decisions, never before: a pass with nothing due answers from the listing alone.
 */
export async function sweepPlanStore(dir: string, options: SweepOptions): Promise<SweepResult> {
	const entries = await readPlanStore(dir);
	let answer = planRemovals({ ...options, entries });
	let refused: string | undefined;
	if (answer.remove.length > 0 && options.held !== undefined) {
		const held = await options.held();
		if (isHeldRefusal(held)) {
			// Nothing is taken, and the reason travels back: a round that cannot be read is not a round
			// with nothing in it, and sparing nothing is the one direction a sweep may not guess.
			refused = held.refused;
			answer = { ...answer, remove: [], removedPlans: 0, kept: entries.length };
		} else if (held.size > 0) {
			answer = planRemovals({ ...options, entries, spare: held });
		}
	}
	const summary = storeSummary(entries);
	let bytes = 0;
	for (const name of answer.remove) {
		const info = await stat(join(dir, name)).catch(() => undefined);
		if (info === undefined) continue;
		bytes += info.size;
		if (options.dryRun !== true) await rm(join(dir, name), { force: true }).catch(() => undefined);
	}
	return { ...answer, bytes, summary, ...(refused === undefined ? {} : { refused }) };
}
