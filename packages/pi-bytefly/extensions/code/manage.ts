/**
 * Automatic CodeGraph index management.
 *
 * The model only sees read-only queries; this manager owns the cache lifecycle behind
 * them. A query in a root without an index asks once per root/session (or builds when
 * `code.autoIndex` is `"on"`), and an existing index is synced before a query when the
 * root was marked dirty by a tree/process tool result, when the worktree changed, on
 * the first query, or after the sync interval. Maintenance is skipped in plan mode and
 * read-only delegated children. Work per root is serialized so parallel queries never
 * race CodeGraph's writer lock.
 *
 * Writes stay inside the checkout-local CodeGraph index directory (`init --yes
 * --local-only`), never tracked source; init suppresses the CLI's noninteractive watch
 * fallback so it cannot install git hooks, and every spawn runs through the injected
 * runner, whose environment disables telemetry.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { CodeConfig } from "./config.ts";
import type { CodeMaintenance } from "./schema.ts";
import { failureDetail, type CodeResult, type RunCode } from "./runner.ts";
import { checkoutRootOf, hasIndexAt, indexPath, inspectWorkspace } from "./workspace.ts";
import type { CodeAction } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";

/** Minimum gap between automatic syncs for a root unless a write marks it dirty. */
export const SYNC_INTERVAL_MS = 30_000;

/** Bound on one initial index build; the CLI prints progress but the tool caps its waiting. */
export const INIT_TIMEOUT_MS = 180_000;

/** Bound on one sync; a rebuild in progress may hold the writer lock briefly. */
export const SYNC_TIMEOUT_MS = 60_000;

/** Combined stdout/stderr limit for a maintenance spawn. */
const MAINTENANCE_MAX_BUFFER = 256_000;

/**
 * Init-only environment: CodeGraph's noninteractive watch fallback would install git hooks
 * on watch-disabled hosts (WSL2 /mnt, CODEGRAPH_NO_WATCH=1). Clearing NO_WATCH and asking
 * the CLI to treat watching as enabled suppresses that fallback for this one spawn only.
 */
export const CODE_INIT_ENV: Readonly<Record<string, string>> = {
	CODEGRAPH_NO_WATCH: "0",
	CODEGRAPH_FORCE_WATCH: "1",
};

export interface PrepareRequest {
	/** Session cwd; the manager resolves the effective root from it. */
	cwd: string;
	/** The action being requested; `status` bypasses the manager in the tool. */
	action: CodeAction;
	config: CodeConfig;
	/** Whether the branch is in plan mode. */
	planMode: boolean;
	/** Whether this is a read-only delegated child (`PI_GIT_READ_ONLY=1`). */
	readOnly: boolean;
	/** Whether a UI is available for the one-time init confirmation. */
	hasUI: boolean;
	/** The host confirmation, when available. */
	confirm?: (title: string, body: string) => Promise<boolean>;
	signal?: AbortSignal;
}

export type PrepareOutcome =
	| { ok: true; root: string; maintenance?: CodeMaintenance }
	| { ok: false; error: string; maintenance?: CodeMaintenance };

export interface CodeManager {
	/** Ensure the effective root has an index and is fresh enough, serialized per root. */
	prepare(request: PrepareRequest): Promise<PrepareOutcome>;
	/** Mark a root as changed by a tool call, so its next query syncs before reading. */
	markDirty(root: string): void;
	/** Forget session state: decisions, dirty marks, sync times and queues. */
	reset(): void;
}

export interface CodeManagerDeps {
	run: RunCode;
	now?: () => number;
}

type SafeRun = { ok: true; result: CodeResult } | { ok: false; error: string };

async function runSafely(run: RunCode, argv: string[], options: Parameters<RunCode>[1]): Promise<SafeRun> {
	try {
		return { ok: true, result: await run(argv, options) };
	} catch (error) {
		return { ok: false, error: messageOf(error) };
	}
}

function skipRefusal(request: PrepareRequest, root: string): string {
	if (request.planMode) {
		return (
			`no CodeGraph index in ${root}: plan mode is read-only, so the index was not built — ` +
			`leave plan mode or run \`codegraph init ${root}\` before using the code tool.`
		);
	}
	return (
		`no CodeGraph index in ${root}: this read-only delegation cannot build an index — ` +
		`run \`codegraph init ${root}\` in the main session before using the code tool.`
	);
}

function missingIndexRefusal(root: string, reason: string): string {
	return (
		`no CodeGraph index in ${root}: ${reason} — indexing is the user's decision; ` +
		`run \`codegraph init ${root}\` to enable the code tool.`
	);
}

/** Create one session's index manager; state lives in this closure, never module scope. */
export function createCodeManager(deps: CodeManagerDeps): CodeManager {
	const now = deps.now ?? (() => Date.now());
	const dirty = new Set<string>();
	const lastSync = new Map<string, number>();
	const decisions = new Map<string, "allowed" | "declined">();
	const queues = new Map<string, Promise<unknown>>();

	const serialize = <T>(key: string, work: () => Promise<T>): Promise<T> => {
		const previous = queues.get(key) ?? Promise.resolve();
		const next = previous.catch(() => undefined).then(work);
		queues.set(key, next);
		const clear = (): void => {
			if (queues.get(key) === next) queues.delete(key);
		};
		void next.then(clear, clear);
		return next;
	};

	const runMaintenance = async (
		root: string,
		request: PrepareRequest,
		maintenance: CodeMaintenance,
	): Promise<PrepareOutcome> => {
		const workspace = inspectWorkspace(request.cwd);
		const hasIndex = workspace.indexRoot !== undefined;
		const initRoot = checkoutRootOf(workspace.queryRoot);
		const syncRoot = workspace.indexRoot ?? root;
		if (request.planMode || request.readOnly) {
			if (!hasIndex) return { ok: false, error: skipRefusal(request, initRoot) };
			if (request.config.autoSync && dirty.has(root)) {
				maintenance.warning = request.planMode
					? `CodeGraph index may be stale: plan mode skipped sync in ${syncRoot} — leave plan mode to refresh it.`
					: `CodeGraph index may be stale: read-only delegation skipped sync in ${syncRoot} — refresh it in the main session.`;
			}
			const hasMaintenance = Object.keys(maintenance).length > 0;
			return { ok: true, root, ...(hasMaintenance ? { maintenance } : {}) };
		}

		if (!hasIndex) {
			if (request.config.autoIndex === "off") {
				return { ok: false, error: missingIndexRefusal(initRoot, 'code.autoIndex is "off" in bytefly.json') };
			}
			if (request.config.autoIndex === "ask") {
				const prior = decisions.get(root);
				if (prior === "declined") {
					return { ok: false, error: missingIndexRefusal(initRoot, "the index was declined for this session") };
				}
				if (prior !== "allowed") {
					if (!request.hasUI || request.confirm === undefined) {
						return {
							ok: false,
							error: missingIndexRefusal(initRoot, "no interactive UI is available to confirm an index build"),
						};
					}
					let allowed = false;
					try {
						allowed = await request.confirm(
							"Build a CodeGraph index?",
							`No CodeGraph index exists in ${initRoot}. Build a local CodeGraph index here? ` +
								"It is ignored by git, keeps source on this machine, and is refreshed automatically before later queries.",
						);
					} catch {
						allowed = false;
					}
					decisions.set(root, allowed ? "allowed" : "declined");
					if (!allowed) {
						return { ok: false, error: missingIndexRefusal(initRoot, "the index build was declined") };
					}
				}
			}
			const argv = ["init", "--yes", "--local-only", initRoot];
			const ran = await runSafely(deps.run, argv, {
				cwd: initRoot,
				timeoutMs: INIT_TIMEOUT_MS,
				maxBuffer: MAINTENANCE_MAX_BUFFER,
				env: CODE_INIT_ENV,
				...(request.signal === undefined ? {} : { signal: request.signal }),
			});
			if (!ran.ok || ran.result.code !== 0) {
				const detail = ran.ok ? failureDetail(ran.result) : ran.error;
				return {
					ok: false,
					error: `CodeGraph init failed in ${initRoot}: ${detail}`,
					maintenance: { indexed: false, warning: detail },
				};
			}
			if (!hasIndexAt(initRoot)) {
				return {
					ok: false,
					error: `CodeGraph init exited cleanly but ${indexPath(initRoot)} was not created.`,
					maintenance: { indexed: false },
				};
			}
			dirty.delete(root);
			lastSync.set(root, now());
			return { ok: true, root, maintenance: { indexed: true } };
		}

		if (request.config.autoSync) {
			const current = now();
			const last = lastSync.get(root);
			const stale = dirty.has(root) || last === undefined || current - last >= SYNC_INTERVAL_MS;
			if (stale) {
				const ran = await runSafely(deps.run, ["sync", "-q", syncRoot], {
					cwd: syncRoot,
					timeoutMs: SYNC_TIMEOUT_MS,
					maxBuffer: MAINTENANCE_MAX_BUFFER,
					...(request.signal === undefined ? {} : { signal: request.signal }),
				});
				if (ran.ok && ran.result.code === 0) {
					dirty.delete(root);
					lastSync.set(root, current);
					maintenance.synced = true;
				} else {
					const detail = ran.ok ? failureDetail(ran.result) : ran.error;
					maintenance.warning = `CodeGraph sync warning: ${detail}`;
				}
			}
		}

		const hasMaintenance = Object.keys(maintenance).length > 0;
		return { ok: true, root, ...(hasMaintenance ? { maintenance } : {}) };
	};

	return {
		prepare(request) {
			const key = inspectWorkspace(request.cwd).queryRoot;
			return serialize(key, async () => {
				const maintenance: CodeMaintenance = {};
				return runMaintenance(key, request, maintenance);
			});
		},
		markDirty(root) {
			dirty.add(root);
		},
		reset() {
			dirty.clear();
			lastSync.clear();
			decisions.clear();
			queues.clear();
		},
	};
}
