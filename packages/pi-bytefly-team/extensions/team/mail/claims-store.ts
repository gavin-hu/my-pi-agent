/**
 * The bus's claims, as files: one exclusive-create file per path, a batch that is all-or-nothing, and
 * the overlap settle a batch performs once it has published.
 *
 * Split out of `store.ts` when that module reached the line bar, and reached through a deferred import
 * rather than a static one — that entry has exactly the static module budget it is allowed, and one
 * more evaluation breaks it. Nothing here is a module the entry does not
 * already hold: the layout comes from `lib/record/session/layout.ts`, and the record layer arrives as
 * the store's own thunk, so the entry keeps one `import()` per target (#1211).
 *
 * Pure I/O over one directory, as the store is: the machine's own id is what a claim is stamped with
 * and judged by, and it is handed in rather than reached for.
 */

import { rm, stat } from "node:fs/promises";
import { publishNew, readDocument, readDocuments, readJsonResult } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { ClaimSeams } from "./store.ts";
import type { ClaimConflict, ClaimRecord } from "./types.ts";

/** The record layer's one thunk, which `store.ts` owns: this file defers no module of its own. */
export type RecordTypes = () => Promise<typeof import("../session/records.ts")>;

/** The half of the store that owns the claims. */
export interface ClaimsStore {
	/** Every claim on this bus, in path order. */
	claims(): Promise<ClaimRecord[]>;
	/** Claim every path for one owner, or nothing, and name the conflicts that stopped it. */
	claimAll(
		paths: readonly string[],
		owner: string,
		ownerLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }>;
	/** Release one path this owner holds, and answer whether it was its to release. */
	release(path: string, owner: string): Promise<boolean>;
	/** Release every path one owner holds, and answer which those were. */
	releaseAll(owner: string): Promise<string[]>;
}

/** Create the claim family over one repository's bus directory. */
export function createClaimsStore(dir: string, host: string | undefined, recordTypes: RecordTypes): ClaimsStore {
	const paths = busPaths(dir);
	const claimsDir = paths.claims;
	const claimFile = paths.claimOf;

	async function readClaims(): Promise<ClaimRecord[]> {
		const { parseClaimRecord } = await recordTypes();
		return (await readDocuments(claimsDir, parseClaimRecord)).records.sort((a, b) => a.path.localeCompare(b.path));
	}

	/**
	 * Conflicts as a caller prints them: each owner is named by the label its record holds now, and the
	 * one captured at claim time is the fallback for an owner no record names.
	 */
	async function liveConflicts(conflicts: readonly ClaimConflict[]): Promise<ClaimConflict[]> {
		if (conflicts.length === 0) return [];
		const { claimsWithLiveLabels, parseSessionRecord } = await recordTypes();
		const { records } = await readDocuments(paths.members, parseSessionRecord);
		return claimsWithLiveLabels(conflicts, records);
	}

	async function claimOne(
		path: string,
		owner: string,
		ownerLabel: string,
		at: number,
	): Promise<{ claim: ClaimRecord; conflict?: ClaimRecord; created: boolean }> {
		const file = claimFile(path);
		const claim: ClaimRecord = { path, owner, ownerLabel, at, ...(host === undefined ? {} : { host }) };
		const { parseClaimRecord } = await recordTypes();
		// Publish a written temp file instead of creating the claim and filling it
		// afterwards: the link is the exclusive create, so no reader can observe a
		// half-written claim and mistake it for a crashed owner's.
		for (let attempt = 0; attempt < 2; attempt += 1) {
			if (await publishNew(file, claim)) return { claim, created: true };
			const read = readJsonResult(file);
			if (read.state === "absent") continue;
			if (read.state === "error") {
				throw new Error(`the claim on ${path} cannot be read (${read.error}); the file was left where it is.`);
			}
			const existing = parseClaimRecord(read.value);
			if (existing === undefined) {
				throw new Error(`the claim on ${path} holds a record this build cannot read; the file was left where it is.`);
			}
			return existing.owner === owner
				? { claim: existing, created: false }
				: { claim, conflict: existing, created: false };
		}
		throw new Error(`the claim on ${path} kept being recreated under it`);
	}

	async function releaseOne(path: string, owner: string): Promise<boolean> {
		const file = claimFile(path);
		const { parseClaimRecord } = await recordTypes();
		const existing = readDocument(file, parseClaimRecord);
		if (!existing || existing.owner !== owner) return false;
		await rm(file, { force: true });
		return true;
	}

	/**
	 * Claim every path for one owner, or nothing.
	 *
	 * The pre-check reads the claims once and reports every blocking owner, so a
	 * batch that cannot be satisfied touches no file. One owner blocking one
	 * requested path is one conflict, however many of its claims reach under that
	 * path: the sentence a caller prints is per conflict, and a second copy of it is
	 * not a second blocker. A create that loses a race after the pre-check gives back
	 * only what this batch published: a path the owner already held carries an older
	 * `at` and is not this batch's to release.
	 *
	 * The pre-check cannot decide *overlapping* paths, because those are two different files: `link`
	 * is exclusive per name, so `src` and `src/api` claimed at once both publish. So a batch that
	 * published re-reads once and settles — {@link keepsOverlap} picks the keeper, and the loser gives
	 * back the whole batch and names the winner. A pair may hold overlapping paths for the length of
	 * one batch, and never keep them.
	 */
	async function claimAll(
		paths: readonly string[],
		owner: string,
		ownerLabel: string,
		at: number,
		seams: ClaimSeams = {},
	): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }> {
		const { claimsConflict } = await import("./overlap.ts");
		const existing = await readClaims();
		const conflicts: ClaimConflict[] = [];
		for (const path of paths) {
			for (const held of existing) {
				if (held.owner === owner || !claimsConflict(path, held.path)) continue;
				if (conflicts.some((entry) => entry.path === path && entry.owner === held.owner)) continue;
				conflicts.push({ path, owner: held.owner, ownerLabel: held.ownerLabel });
			}
		}
		if (conflicts.length > 0) return { claimed: [], conflicts: await liveConflicts(conflicts) };
		if (seams.afterCheck) await seams.afterCheck();
		const claimed: string[] = [];
		const created: string[] = [];
		try {
			for (const path of paths) {
				const result = await claimOne(path, owner, ownerLabel, at);
				if (result.conflict) {
					for (const done of created) await releaseOne(done, owner);
					const { owner: holder, ownerLabel: holderLabel } = result.conflict;
					return { claimed: [], conflicts: await liveConflicts([{ path, owner: holder, ownerLabel: holderLabel }]) };
				}
				claimed.push(path);
				if (result.created) created.push(path);
				if (seams.afterClaim) await seams.afterClaim(path);
			}
			const settled = await settleOverlaps(claimed, owner);
			if (settled.length > 0) {
				// What this batch published goes, and nothing else: a claim is all-or-nothing, so half a
				// batch would report a success nobody asked for — but a path the owner already held is not
				// this batch's to give back, which is the rule the create-race rollback above keeps too.
				for (const path of created) await releaseOne(path, owner);
				return { claimed: [], conflicts: settled };
			}
			return { claimed, conflicts: [] };
		} catch (error) {
			// A refused claim is not this batch's to erase, and what this batch already published must
			// not stay behind it: an all-or-nothing claim leaves the bus exactly as it found it.
			for (const path of created) await releaseOne(path, owner).catch(() => undefined);
			throw error;
		}
	}

	/**
	 * Which of this batch's paths a rival published first — the settle step's one question.
	 *
	 * Bounded by the batch: it stats the claim this batch published and each rival claim that
	 * overlaps one of its paths, and nothing else. `readClaims` parses every claim file and is what
	 * the board performs once a second, so it must not start paying a stat per claim in the
	 * repository; that is also why `ClaimRecord` does not grow an mtime field.
	 */
	async function settleOverlaps(mine: readonly string[], owner: string): Promise<ClaimConflict[]> {
		const { claimsConflict, keepsOverlap } = await import("./overlap.ts");
		const conflicts: ClaimConflict[] = [];
		if (mine.length === 0) return conflicts;
		const held = await readClaims();
		const times = new Map<string, number | undefined>();
		const timeOf = async (path: string): Promise<number | undefined> => {
			if (times.has(path)) return times.get(path);
			const info = await stat(claimFile(path)).catch(() => undefined);
			times.set(path, info?.mtimeMs);
			return info?.mtimeMs;
		};
		for (const path of mine) {
			const mineAt = await timeOf(path);
			// The file is gone: something else settled this batch already, and there is nothing to defend.
			if (mineAt === undefined) continue;
			for (const rival of held) {
				if (rival.owner === owner || !claimsConflict(path, rival.path)) continue;
				const rivalAt = await timeOf(rival.path);
				// A rival that is gone released it — it lost to somebody in the same window.
				if (rivalAt === undefined) continue;
				if (keepsOverlap({ mtimeMs: mineAt, owner }, { mtimeMs: rivalAt, owner: rival.owner })) continue;
				if (conflicts.some((entry) => entry.path === path && entry.owner === rival.owner)) continue;
				conflicts.push({ path, owner: rival.owner, ownerLabel: rival.ownerLabel });
			}
		}
		return conflicts;
	}

	return {
		claims: readClaims,

		claimAll,

		release: releaseOne,

		async releaseAll(owner) {
			const released: string[] = [];
			for (const claim of await readClaims()) {
				if (claim.owner !== owner) continue;
				await rm(claimFile(claim.path), { force: true });
				released.push(claim.path);
			}
			return released;
		},
	};
}
