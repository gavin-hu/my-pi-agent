/**
 * The managed-worktree registry and derived checkout status.
 *
 * Git is authoritative for whether a checkout exists; this registry only records
 * provenance (`createdByUs`, base, PR, timestamps) and usage (`lastUsedAt`). It
 * is a disposable cache: a missing or corrupt file loads as empty, writes are
 * best-effort, and reads reconcile against `git worktree list`.
 *
 * `statusOf` is the single derived view the status listing reads, so the text and the
 * screen do not each re-derive dirty/ahead/behind/merged state; exit reads the one fact it
 * needs (`commitsAheadOf`) without it.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { writeJsonFile } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { commitsAhead, commitsBehind, isStaleLock, type ManagedWorktree, statusEntries } from "./git.ts";

const REGISTRY_VERSION = 1;

export interface WorktreeRecord {
	/** Canonical path; the record key. */
	path: string;
	name?: string;
	branch?: string;
	repoRoot: string;
	base: { ref: string; commit?: string; mode: "fresh" | "head" };
	/** Epoch ms. Zero means "unknown", for records synthesized from git. */
	createdAt: number;
	/** Epoch ms. Zero means "unknown". */
	lastUsedAt: number;
	pr?: { number: number; host: string };
	createdByUs: boolean;
}

export interface WorktreeRegistry {
	version: number;
	worktrees: WorktreeRecord[];
}

export interface CheckoutStatus {
	path: string;
	branch?: string;
	head?: string;
	state: "clean" | "dirty" | "missing" | "unknown";
	/** Number of changed files (porcelain entries); absent when the status could not be read. */
	changed?: number;
	/**
	 * Commits the branch has made since the commit it was created at.
	 *
	 * Absent when that commit was never recorded — a worktree the user pointed us at —
	 * because git keeps no fork point of its own to ask.
	 */
	commits?: number;
	ahead: number;
	behind: number;
	/** Whether the work landed: every commit is in the base, and there were commits. */
	merged: boolean;
	locked: boolean;
	staleLock: boolean;
	lastUsedAt?: number;
}

function emptyRegistry(): WorktreeRegistry {
	return { version: REGISTRY_VERSION, worktrees: [] };
}

function isRecord(value: unknown): value is WorktreeRecord {
	if (!value || typeof value !== "object") return false;
	const record = value as Partial<WorktreeRecord>;
	return typeof record.path === "string" && typeof record.repoRoot === "string";
}

/** The file a repository's worktree registry lives in, inside its own directory. */
export const REGISTRY_FILE_NAME = "worktrees.json";

/**
 * Resolve this repository's registry file, taking an older one across on the first look.
 *
 * The registry is *state*: `WorktreeRecord.path` is a canonical absolute path per record, so the
 * document is portable as a file and moves through the same mover as every other store. The
 * checkouts are not moved — relocating a live `git worktree` is `git worktree move`, with its own
 * failure cases — so `worktree.dir` keeps its meaning and its default.
 */
export async function registryFileFor(
	pi: ExtensionAPI,
	cwd: string,
	options: { repo?: StoreRepo } = {},
): Promise<string> {
	const agentDir = getAgentDir();
	const { repoStoreDirFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts");
	const { dir } = await repoStoreDirFor(
		pi,
		resolveEffectiveCwd(cwd),
		agentDir,
		REGISTRY_FILE_NAME,
		(repo) => join(repo.root, ".pi", "worktrees", "index.json"),
		options.repo === undefined ? {} : { repo: options.repo },
	);
	return dir;
}

/** Read the registry. Missing, unreadable, or malformed files load as empty. */
export function loadRegistry(registryFile: string): WorktreeRegistry {
	try {
		const parsed = JSON.parse(readFileSync(registryFile, "utf-8")) as Partial<WorktreeRegistry>;
		if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.worktrees)) return emptyRegistry();
		return { version: REGISTRY_VERSION, worktrees: parsed.worktrees.filter(isRecord) };
	} catch {
		return emptyRegistry();
	}
}

/** Atomically persist the registry. Failures are swallowed: it is a cache. */
function saveRegistry(registryFile: string, registry: WorktreeRegistry): void {
	try {
		writeJsonFile(registryFile, registry);
	} catch {
		// Losing the registry only loses provenance, never a worktree.
	}
}

/** Insert or replace a record, preserving an existing `createdAt`. */
export function upsertRecord(registryFile: string, record: WorktreeRecord): void {
	const registry = loadRegistry(registryFile);
	const path = realPathOfNearest(record.path);
	const existing = registry.worktrees.find((candidate) => candidate.path === path);
	const next: WorktreeRecord = existing
		? { ...record, path, createdAt: existing.createdAt || record.createdAt }
		: { ...record, path };
	registry.worktrees = registry.worktrees.filter((candidate) => candidate.path !== path);
	registry.worktrees.push(next);
	registry.worktrees.sort((a, b) => a.path.localeCompare(b.path));
	saveRegistry(registryFile, registry);
}

/** Mark a worktree as just used. No-op when it is not registered. */
export function touchRecord(registryFile: string, path: string, at = Date.now()): void {
	const registry = loadRegistry(registryFile);
	const wanted = realPathOfNearest(path);
	const record = registry.worktrees.find((candidate) => candidate.path === wanted);
	if (!record) return;
	record.lastUsedAt = at;
	saveRegistry(registryFile, registry);
}

export function removeRecord(registryFile: string, path: string): void {
	const registry = loadRegistry(registryFile);
	const wanted = realPathOfNearest(path);
	const next = registry.worktrees.filter((candidate) => candidate.path !== wanted);
	if (next.length === registry.worktrees.length) return;
	registry.worktrees = next;
	saveRegistry(registryFile, registry);
}

/**
 * Reconcile the registry against the worktrees git currently reports: drop
 * records whose checkout is gone, and synthesize records for managed worktrees
 * that have none. Persists only when something changed, and only when
 * `options.persist` is not `false` (the read-only status path passes `false`).
 */
export function reconcileRegistry(
	registryFile: string,
	repoRoot: string,
	managed: ManagedWorktree[],
	options: { persist?: boolean } = {},
): { registry: WorktreeRegistry; changed: boolean } {
	const registry = loadRegistry(registryFile);
	// Resolve each entry once: the live set and the synthesized records both need it.
	const resolved = managed.map((entry) => ({ entry, path: realPathOfNearest(entry.path) }));
	const live = new Set(resolved.map((row) => row.path));
	const byPath = new Map(registry.worktrees.map((record) => [record.path, record] as const));

	let changed = false;
	const next: WorktreeRecord[] = [];
	for (const record of registry.worktrees) {
		if (live.has(record.path) || existsSync(record.path)) {
			next.push(record);
		} else {
			changed = true;
		}
	}
	for (const { entry, path } of resolved) {
		if (byPath.has(path)) continue;
		next.push({
			path,
			branch: entry.branch,
			repoRoot,
			base: { ref: "HEAD", mode: "head" },
			createdAt: 0,
			lastUsedAt: 0,
			createdByUs: false,
		});
		changed = true;
	}

	registry.worktrees = next.sort((a, b) => a.path.localeCompare(b.path));
	if (changed && options.persist !== false) saveRegistry(registryFile, registry);
	return { registry, changed };
}

export interface StatusOptions {
	/** Ref to compare against (for example `origin/main`). Omit when unknown. */
	baseRef?: string;
	record?: WorktreeRecord;
}

/**
 * Derive one checkout's status from its git listing and registry record.
 *
 * `entry.path` is taken as canonical — the listing and `reconcileRegistry` are the
 * two places a path is resolved — so this does not walk the ancestors again.
 */
export async function statusOf(
	run: RunGit,
	entry: ManagedWorktree,
	options: StatusOptions = {},
): Promise<CheckoutStatus> {
	const path = entry.path;
	const locked = entry.locked !== undefined;
	// No `self`: the display keeps the pid-only answer, so an own-earlier lock still reads as held
	// here. #1026's scope leaves it, and `isStaleLock`'s doc says so rather than a comment per caller.
	const staleLock = entry.locked !== undefined && isStaleLock(entry.locked);
	const base: CheckoutStatus = {
		path,
		branch: entry.branch,
		head: entry.head,
		state: "missing",
		// `changed` is set with the state: absent means nobody read the checkout, which is not zero.
		ahead: 0,
		behind: 0,
		merged: false,
		locked,
		staleLock,
		lastUsedAt: options.record?.lastUsedAt,
	};

	if (!existsSync(path)) return base;

	const dirty = await statusEntries(run, path);
	const baseRef = options.baseRef;
	// A status git refused is not a clean checkout: the row says the changes are unread, because
	// "clean" is a claim about files nobody looked at.
	if (dirty === undefined) {
		base.state = "unknown";
	} else {
		base.state = dirty.length > 0 ? "dirty" : "clean";
		base.changed = dirty.length;
	}
	// The commit the worktree was created at is the only fork point git can be asked about:
	// once a branch is merged, it and a branch that never committed are both ancestors of
	// the base, so `ahead` reports 0 for each and cannot tell them apart. This can.
	const since = options.record?.base.commit;
	if (since) {
		const made = await commitsAhead(run, path, since);
		if (made !== undefined) base.commits = made;
	}
	if (baseRef) {
		// A count git refused is not zero work: leave the numbers at their defaults and make
		// no `merged` claim from a reading that never came back.
		const ahead = await commitsAhead(run, path, baseRef);
		const behind = await commitsBehind(run, path, baseRef);
		if (ahead !== undefined && behind !== undefined) {
			base.ahead = ahead;
			base.behind = behind;
			// `merged` claims the work landed, so it needs commits that could have landed: a
			// branch with none is an empty checkout, not a finished one.
			base.merged = ahead === 0 && base.commits !== 0;
		}
	}
	return base;
}
