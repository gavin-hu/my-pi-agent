/**
 * Machine-local repo stores that no project on this disk claims.
 *
 * A store is `<agent-dir>/repos/<id>/`, and an id is `local-<12 hex>` only when the repository
 * has no shared remote/root-commit identity: that directory is this machine's alone, keyed by a
 * path on this disk. A local directory whose path no longer answers — an old checkout, a deleted
 * temporary project, a test directory — is an orphan and is what the machine-wide sweep reclaims.
 *
 * The decision is conservative because a wrong answer deletes memory, plans and cards together:
 * a directory is live when its key is claimed by the current checkout, `trust.json`, a session
 * header under `<agent-dir>/sessions/`, the pre-git keys of any of those paths, a worktree
 * registry whose path still exists, or a live job daemon. Shared ids and symlinks are never
 * candidates, and an unmeasured directory (the bounded walk refuses it) is left where it is.
 */

import type { Dirent } from "node:fs";
import { lstat, open, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { readJsonResult } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { isPidAlive } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import {
	preGitPathKeys,
	REPO_KEY_LENGTH,
	repoKeyFor,
	repoKeyOf,
	reposRoot,
} from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";

/** How many entries one store's size walk may visit before the store is refused. */
const MAX_STORE_ENTRIES = 20_000;

/** How much of a session file's first line is read to find its `cwd`. */
const SESSION_HEADER_BYTES = 16 * 1024;

/** A machine-local store id: `storeIdOf`'s `local-` spelling with the fixed key length. */
const LOCAL_STORE_ID = new RegExp(`^local-[0-9a-f]{${REPO_KEY_LENGTH}}$`);

/** Whether a repo directory's name is one `storeIdOf` can file a machine-local store under. */
export function isLocalStoreId(name: string): boolean {
	return LOCAL_STORE_ID.test(name);
}

/** One orphan store the pass may remove. */
export interface OrphanStore {
	/** Directory name under `repos/`, e.g. `local-001bd68af979`. */
	id: string;
	/** Absolute directory. */
	dir: string;
	/** Bytes the directory's files hold, from the bounded walk. */
	bytes: number;
}

/** What one machine-wide scan found. */
export interface OrphanStoresReport {
	/** The `<agent-dir>/repos` root that was scanned. */
	root: string;
	/** Machine-local directories no known project claims. */
	orphans: OrphanStore[];
	/** Orphans whose contents could not be measured and were therefore left in place. */
	refused: string[];
}

/** The cwd of a session file's header, when its first line is the session document. */
async function sessionCwdOf(file: string): Promise<string | undefined> {
	let handle: Awaited<ReturnType<typeof open>>;
	try {
		handle = await open(file, "r");
	} catch {
		return undefined;
	}
	try {
		const buffer = Buffer.allocUnsafe(SESSION_HEADER_BYTES);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		const text = buffer.subarray(0, bytesRead).toString("utf-8");
		const end = text.indexOf("\n");
		const line = end === -1 ? text : text.slice(0, end);
		const parsed: unknown = JSON.parse(line);
		if (!parsed || typeof parsed !== "object") return undefined;
		const { type, cwd } = parsed as { type?: unknown; cwd?: unknown };
		return type === "session" && typeof cwd === "string" && cwd !== "" ? cwd : undefined;
	} catch {
		return undefined;
	} finally {
		await handle.close().catch(() => undefined);
	}
}

/**
 * Every project path this machine can name: the current checkout, the trusted paths, and one
 * `cwd` header from each session directory. Nothing here spawns git or trusts a folder name.
 */
async function knownProjectPaths(cwd: string, agentDir: string): Promise<string[]> {
	const paths = new Set<string>([cwd, resolveEffectiveCwd(cwd)]);
	const trust = readJsonResult(join(agentDir, "trust.json"));
	if (trust.state === "ok") {
		for (const key of Object.keys(trust.value)) if (key !== "") paths.add(key);
	}
	const sessions = join(agentDir, "sessions");
	const entries = await readdir(sessions, { withFileTypes: true }).catch(() => []);
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const dir = join(sessions, entry.name);
		const files = await readdir(dir, { withFileTypes: true }).catch(() => []);
		const name = files
			.filter((file) => file.isFile() && file.name.endsWith(".jsonl"))
			.map((file) => file.name)
			.sort()[0];
		if (name === undefined) continue;
		const found = await sessionCwdOf(join(dir, name));
		if (found !== undefined) paths.add(found);
	}
	return [...paths];
}

/** The local ids a set of project paths claims, including the pre-git keys they may still hold. */
async function liveLocalIds(pi: Pick<ExtensionAPI, "exec">, paths: readonly string[]): Promise<ReadonlySet<string>> {
	const live = new Set<string>();
	const add = (key: string): void => {
		live.add(`local-${key}`);
	};
	for (const path of paths) {
		const repo = await repoKeyFor(pi, path);
		add(repo.key);
		add(repoKeyOf(path));
		for (const key of preGitPathKeys(path, repo)) add(key);
	}
	return live;
}

/** Whether a recorded path is still on disk; only used to keep a store, never to take one. */
async function pathPresent(path: string): Promise<boolean> {
	return (await stat(path).catch(() => undefined)) !== undefined;
}

/** A store that still names an existing checkout in its worktree registry is live. */
async function worktreeClaim(dir: string): Promise<boolean> {
	const read = readJsonResult(join(dir, "worktrees.json"));
	if (read.state !== "ok") return false;
	const { worktrees } = read.value;
	if (!Array.isArray(worktrees)) return false;
	for (const raw of worktrees) {
		if (!raw || typeof raw !== "object") continue;
		const row = raw as { path?: unknown; repoRoot?: unknown };
		for (const value of [row.path, row.repoRoot]) {
			if (typeof value === "string" && value !== "" && (await pathPresent(value))) return true;
		}
	}
	return false;
}

/** A store whose job daemon is still alive is live even if no session header names it. */
async function jobDaemonClaim(dir: string): Promise<boolean> {
	const read = readJsonResult(join(dir, "jobs", "jobd.pid"));
	if (read.state !== "ok") return false;
	const { pid } = read.value;
	return typeof pid === "number" && Number.isInteger(pid) && isPidAlive(pid);
}

type MeasureResult = { ok: true; bytes: number } | { ok: false; reason: string };

/** One store's file bytes, skipping symlinks and stopping at the entry budget. */
async function measureStore(dir: string): Promise<MeasureResult> {
	let bytes = 0;
	let seen = 0;
	const pending = [dir];
	while (pending.length > 0) {
		const current = pending.pop();
		if (current === undefined) break;
		let entries: Dirent[];
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch (error) {
			return { ok: false, reason: `its contents could not be read (${messageOf(error)})` };
		}
		for (const entry of entries) {
			seen += 1;
			if (seen > MAX_STORE_ENTRIES) {
				return { ok: false, reason: `it holds more than ${MAX_STORE_ENTRIES} entries` };
			}
			if (entry.isSymbolicLink()) continue;
			const full = join(current, entry.name);
			if (entry.isDirectory()) {
				pending.push(full);
				continue;
			}
			if (!entry.isFile()) continue;
			const info = await lstat(full).catch(() => undefined);
			if (info?.isFile()) bytes += info.size;
		}
	}
	return { ok: true, bytes };
}

/**
 * Every machine-local store under `<agent-dir>/repos/` that no known project on this disk claims.
 *
 * Shared ids are never candidates: they can arrive by sync and are not this machine's path keys.
 * Each candidate is checked against the live key set and its own worktree/job-daemon claims
 * before it is measured, so an orphan is only reported after the conservative test passes.
 */
export async function findOrphanStores(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	agentDir: string,
): Promise<OrphanStoresReport> {
	const root = reposRoot(agentDir);
	const report: OrphanStoresReport = { root, orphans: [], refused: [] };
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	const live = await liveLocalIds(pi, await knownProjectPaths(cwd, agentDir));
	for (const entry of entries) {
		if (!entry.isDirectory() || !isLocalStoreId(entry.name) || live.has(entry.name)) continue;
		const dir = join(root, entry.name);
		if ((await worktreeClaim(dir)) || (await jobDaemonClaim(dir))) continue;
		const measured = await measureStore(dir);
		if (!measured.ok) {
			report.refused.push(`the orphan store at ${dir} was left where it is: ${measured.reason}`);
			continue;
		}
		report.orphans.push({ id: entry.name, dir, bytes: measured.bytes });
	}
	report.orphans.sort((a, b) => a.id.localeCompare(b.id));
	report.refused.sort();
	return report;
}

/**
 * Remove one orphan directory whole, after re-checking that it is still a real directory inside
 * the swept root. Answers a refusal sentence or `undefined` when the removal landed.
 */
export async function removeOrphanStore(root: string, orphan: OrphanStore): Promise<string | undefined> {
	const dir = join(root, orphan.id);
	if (!isLocalStoreId(orphan.id) || orphan.dir !== dir || !isInside(root, orphan.dir)) {
		return `the store at ${orphan.dir} was left where it is: it is not a local store under ${root}`;
	}
	let info: Awaited<ReturnType<typeof lstat>>;
	try {
		info = await lstat(orphan.dir);
	} catch (error) {
		return `the store at ${orphan.dir} was left where it is: ${messageOf(error)}`;
	}
	if (info.isSymbolicLink() || !info.isDirectory()) {
		return `the store at ${orphan.dir} was left where it is: it is no longer a directory`;
	}
	try {
		await rm(orphan.dir, { recursive: true, force: false });
		return undefined;
	} catch (error) {
		return `the store at ${orphan.dir} was left where it is: ${messageOf(error)}`;
	}
}
