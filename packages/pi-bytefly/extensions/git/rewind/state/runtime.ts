/**
 * Runtime services shared by the command and event wiring.
 *
 * Owns the effective root and config caches and the snapshot/list/plan/restore
 * operations. Snapshot and restore share one per-process temporary index file and
 * therefore run through the serialized queue in `queue.ts`; read-only listings do
 * not use the temporary index and are not queued.
 * The temp-index lifecycle and the status chip live in their own modules.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { probeLocalRepository } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { loadConfig, type RewindConfig } from "../config/config.ts";
import { createRewindRunner, repoRoot, revParse, type RunGit } from "../transport/git.ts";
import { createOperationQueue } from "../transport/queue.ts";
import { applyRestore, planRestore, type PlanResult, type RestoreInput } from "../transport/restore.ts";
import { createSnapshot } from "../transport/snapshot.ts";
import { createStatusChip } from "../status.ts";
import { belongsToRoot, listSnapshots, pruneSnapshots, sweepStaleRefs } from "../transport/store.ts";
import { createTempIndexStore } from "../transport/temp-index.ts";
import { lastUserEntryId } from "./timeline.ts";
import type { Snapshot, SnapshotReason, RestoreSummary } from "../types.ts";

export interface SnapshotOptions {
	reason: SnapshotReason;
	prompt?: string;
	/** Anchor to the last user message; false for a wake run with no prompt. */
	anchor?: boolean;
}

export interface RewindRuntime {
	/** Repository (or worktree) root, or undefined outside a repository. */
	rootFor(ctx: ExtensionContext): Promise<string | undefined>;
	configFor(root: string): RewindConfig;
	/** Create and store a snapshot of the current working tree. */
	snapshot(ctx: ExtensionContext, options: SnapshotOptions): Promise<Snapshot>;
	list(root: string): Promise<Snapshot[]>;
	/** Preview a restore; `paths` narrows it to a subset of the changed paths. */
	plan(root: string, target: Snapshot, paths?: readonly string[]): Promise<PlanResult>;
	/** Tree id of HEAD, or undefined when the repository has no commit. Read-only. */
	headTree(root: string): Promise<string | undefined>;
	restore(
		ctx: ExtensionContext,
		root: string,
		target: Snapshot,
		config: RewindConfig,
		paths?: readonly string[],
	): Promise<RestoreSummary>;
	/** Repaint the `↺ N` chip from the prompt count on the active branch (`/rewind` list size). */
	setStatus(ctx: ExtensionContext): Promise<void>;
	clearStatus(ctx: ExtensionContext): void;
	/** Drop cached roots and config (on session start). */
	invalidate(): void;
	/** Delete this process's temporary index files (on shutdown). */
	releaseIndexes(): void;
	/** Best-effort removal of stale temporary indexes from earlier processes. */
	sweepStaleIndexes(ctx: ExtensionContext): Promise<void>;
}

/** Why a snapshot from another worktree cannot be used here. */
function foreignRootReason(target: Snapshot, root: string): string {
	return `snapshot #${target.id} was taken from ${target.root}, not ${root}.`;
}

export function createRuntime(pi: ExtensionAPI): RewindRuntime {
	const runGit: RunGit = createRewindRunner(pi);
	const configCache = new Map<string, RewindConfig>();
	const rootCache = new Map<string, string | undefined>();
	const indexStore = createTempIndexStore(runGit);

	// Staging operations share one per-process temporary index file, so two of them must not interleave.
	const queue = createOperationQueue();

	const effectiveCwd = (ctx: ExtensionContext): string => effectiveCwdOf(ctx);

	const rootFor = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const cwd = effectiveCwd(ctx);
		if (rootCache.has(cwd)) return rootCache.get(cwd);
		// Not serialized: this never sets the temporary index. A plain checkout answers from its
		// files, so a session start does not spawn git merely to name the root.
		const local = probeLocalRepository(cwd);
		const root =
			local.kind === "repo" || local.kind === "unborn"
				? local.root
				: local.kind === "none"
					? undefined
					: await repoRoot(runGit, cwd);
		rootCache.set(cwd, root);
		return root;
	};

	const configFor = (root: string): RewindConfig => {
		let config = configCache.get(root);
		if (!config) {
			config = loadConfig(root);
			configCache.set(root, config);
		}
		return config;
	};

	const status = createStatusChip({ rootFor, configFor });

	const snapshot = (ctx: ExtensionContext, options: SnapshotOptions): Promise<Snapshot> =>
		queue.enqueue(async () => {
			const root = await rootFor(ctx);
			if (!root) throw new Error("not inside a git repository.");
			const config = configFor(root);
			const snapshot = await createSnapshot(
				{ runGit },
				{
					root,
					indexFile: await indexStore.pathFor(root),
					namespace: config.refNamespace,
					reason: options.reason,
					prompt: options.prompt,
					includeUntracked: config.includeUntracked,
					sessionId: ctx.sessionManager.getSessionId(),
					entryId: options.anchor === false ? null : lastUserEntryId(ctx.sessionManager.getBranch()),
				},
			);
			// Two passes over one namespace: the sweep drops the refs this build cannot
			// list, then the cap drops the oldest it can. Both ride `autoPrune`, the
			// switch that already documents that refs are deleted without being asked.
			if (config.autoPrune) {
				await sweepStaleRefs(runGit, root, config.refNamespace);
				await pruneSnapshots(runGit, root, config.refNamespace, config.max, root);
			}
			return snapshot;
		});

	const list = (root: string): Promise<Snapshot[]> =>
		listSnapshots(runGit, root, configFor(root).refNamespace, { root });

	const plan = (root: string, target: Snapshot, paths?: readonly string[]): Promise<PlanResult> =>
		queue.enqueue(async () => {
			if (!belongsToRoot(target, root)) return { ok: false, reason: foreignRootReason(target, root) };
			return planRestore({ runGit }, { root, indexFile: await indexStore.pathFor(root), target, paths });
		});

	const headTree = async (root: string): Promise<string | undefined> => {
		try {
			return await revParse(runGit, root, "HEAD^{tree}");
		} catch {
			return undefined;
		}
	};

	/**
	 * Snapshot the current state before a restore, returning its id. The ref is
	 * not pruned here: the next automatic snapshot applies `max`, so the snapshot
	 * being restored from stays available for a follow-up restore.
	 */
	const safetySnapshot = async (
		ctx: ExtensionContext,
		root: string,
		config: RewindConfig,
		indexFile: string,
	): Promise<string> => {
		const before = await createSnapshot(
			{ runGit },
			{
				root,
				indexFile,
				namespace: config.refNamespace,
				reason: "pre-restore",
				includeUntracked: config.includeUntracked,
				sessionId: ctx.sessionManager.getSessionId(),
				entryId: lastUserEntryId(ctx.sessionManager.getBranch()),
			},
		);
		return before.id;
	};

	const restore = (
		ctx: ExtensionContext,
		root: string,
		target: Snapshot,
		config: RewindConfig,
		paths?: readonly string[],
	): Promise<RestoreSummary> =>
		queue.enqueue(async () => {
			if (!belongsToRoot(target, root)) throw new Error(foreignRootReason(target, root));
			const indexFile = await indexStore.pathFor(root);
			const input: RestoreInput = { root, indexFile, target, paths };
			const safety = config.safetySnapshot ? await safetySnapshot(ctx, root, config, indexFile) : undefined;
			const summary = await applyRestore({ runGit }, input);
			if (config.autoPrune) {
				await pruneSnapshots(runGit, root, config.refNamespace, config.max, root);
			}
			return { ...summary, safety };
		});

	const sweepStaleIndexes = async (ctx: ExtensionContext): Promise<void> => {
		try {
			const root = await rootFor(ctx);
			if (root) await indexStore.sweep(root);
		} catch {
			// Best-effort cleanup; never fail a session start.
		}
	};

	return {
		rootFor,
		configFor,
		snapshot,
		list,
		plan,
		headTree,
		restore,
		setStatus: status.set,
		clearStatus: status.clear,
		releaseIndexes: indexStore.release,
		sweepStaleIndexes,
		invalidate: () => {
			configCache.clear();
			rootCache.clear();
		},
	};
}
