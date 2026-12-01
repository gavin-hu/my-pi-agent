/**
 * One document in one directory: parsed on the way in, published atomically on the way out.
 *
 * This is the mechanical half of every file-backed store in the package — the bus's records, its
 * mail, a machine's identity — and it is deliberately *not* part of `lib/session/`: atomicity is a
 * property of the write, not of what the document means, and two extensions that never talk to the
 * bus write documents too (`memory`, `job`). Keeping the write here is what lets the session floor
 * hold only its layout, its record shapes and its reads.
 *
 * The rule on the way out is one: written to a temp file beside the target and renamed over it, so a
 * reader sees the document before or after and never half of either — and a claim is published by a
 * `link` instead, which is the exclusive create a claim *is*. The temp's name is `./json.ts`'s
 * {@link tempPathFor}, so one process cannot share it with another, and `session-temps.ts`'s sweep
 * clears the one a crashed writer left. That module keeps the synchronous half of the same rule: the
 * two stay separate functions because one blocks and one does not.
 *
 * Nothing here reads what a document means. The parser is the caller's; a document it refuses is
 * counted and left alone — an older build must not destroy a newer build's record.
 */

import { link, mkdir, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DIR_MODE, ensurePrivateDir, FILE_MODE, readJson, tempPathFor } from "./json.ts";

/** What every document these stores write ends with: a reader lists these and nothing else. */
export const JSON_SUFFIX = ".json";

/** The `*.json` files in one directory, as names; a directory that is not there holds none. */
export async function listJson(dir: string): Promise<string[]> {
	try {
		return (await readdir(dir)).filter((name) => name.endsWith(JSON_SUFFIX)).sort();
	} catch {
		return [];
	}
}

/** One document at `path`, parsed by the caller's parser; `undefined` when it is not one. */
export function readDocument<T>(path: string, parse: (value: unknown) => T | undefined): T | undefined {
	const raw = readJson(path);
	return raw === undefined ? undefined : parse(raw);
}

/** A document at `path`, if it parses and its guard accepts what it says. */
export function readJsonAs<T>(path: string, guard: (value: unknown) => value is T): T | undefined {
	const parsed = readJson(path);
	return parsed !== undefined && guard(parsed) ? parsed : undefined;
}

/** One directory, read once: the documents that parsed, and the names that did not. */
export interface ReadDocuments<T> {
	records: T[];
	/**
	 * Files the parser refused, by name.
	 *
	 * Returned rather than discarded: a reader with somewhere to say them (a prune's report) says
	 * them, and one without (a row) stays silent on purpose. A refused document is never deleted
	 * here — an older build must not destroy a newer build's record.
	 */
	refused: string[];
	/**
	 * Whether the directory itself was not there.
	 *
	 * `[]` and "no directory" are different answers to a roster, which tells a machine where the
	 * bus was never used from a bus whose sessions have all gone. Asked only when there is nothing
	 * to list, so a normal read pays nothing for it.
	 */
	missing: boolean;
}

/**
 * Every document in one directory, parsed once by the caller's parser.
 *
 * This is the walk the bus, the roster and the label lookup each used to carry: readdir, keep the
 * `.json`, parse, keep what parses. One body, so the three cannot disagree about which files they
 * looked at — and because the parser normalises too, they cannot disagree about what a record says
 * either.
 */
export async function readDocuments<T>(
	dir: string,
	parse: (value: unknown) => T | undefined,
): Promise<ReadDocuments<T>> {
	const records: T[] = [];
	const refused: string[] = [];
	const names = await listJson(dir);
	const missing = names.length === 0 && !(await present(dir));
	for (const name of names) {
		const document = readDocument(join(dir, name), parse);
		if (document === undefined) refused.push(name);
		else records.push(document);
	}
	return { records, refused, missing };
}

/** Whether a directory is there, for the one reader that tells an absent one from an empty one. */
async function present(dir: string): Promise<boolean> {
	try {
		await stat(dir);
		return true;
	} catch {
		return false;
	}
}

/**
 * Publish one document at `path`, whole: written to a temp file and renamed over the target, so a
 * reader sees the old document or the new one and never half of either.
 *
 * The failure path is `./json.ts`'s `writeJsonFile`, the synchronous half of this same rule: the
 * temp is removed and the original reason travels, because the document already at the path is not
 * this write's to delete. One retry sits before that, because what reaches here is a sharing
 * violation — a peer holding the target open — and not a replace the platform cannot do: node asks
 * for `MOVEFILE_REPLACE_EXISTING`, so replacing works and only the holder's refusal is left.
 */
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: DIR_MODE });
	const temp = tempPathFor(path);
	await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf-8", mode: FILE_MODE });
	try {
		await rename(temp, path);
	} catch (refused) {
		try {
			// The holder refusing it is usually a peer between two reads of its own record, and the
			// temp file is ours and in nobody's way.
			await rename(temp, path);
		} catch {
			await rm(temp, { force: true });
			throw refused;
		}
	}
}

/**
 * Create a document at `path` only where nothing is there yet, and say whether this call made it.
 *
 * The link is the exclusive create: a written temp published by `link` either lands whole or fails
 * with `EEXIST`, so no reader can observe a half-written claim and mistake it for a crashed
 * owner's. The temp is removed whatever happens.
 */
export async function publishNew(path: string, value: unknown): Promise<boolean> {
	await mkdir(dirname(path), { recursive: true, mode: DIR_MODE });
	const temp = tempPathFor(path);
	await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf-8", mode: FILE_MODE });
	try {
		await link(temp, path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		return false;
	} finally {
		await rm(temp, { force: true });
	}
}

/**
 * Replace a document in one step: written beside it, then renamed over it.
 *
 * `publishNew` is the create, and answers "already there"; a record that must change without a
 * moment where it is absent — a claim changing owner (#835) — needs this, because `rename` within
 * one directory is atomic and no reader sees the gap `rm` then create would open.
 */
export async function replaceJson(path: string, value: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: DIR_MODE });
	const temp = tempPathFor(path);
	await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf-8", mode: FILE_MODE });
	await rename(temp, path);
}

/** Create a directory a store writes into, owner-only, narrowing one that is already there. */
export async function ensureDir(dir: string): Promise<void> {
	ensurePrivateDir(dir);
}

/**
 * Drop a recipient's directory once it holds no files, so a bus does not keep one empty directory
 * for every session that ever joined it. An inbox with mail stays, because a session's id survives a
 * resume and its mail is still its own; non-recursive removal also loses the race to a message that
 * lands meanwhile.
 */
export async function dropIfEmpty(dir: string): Promise<void> {
	const entries = await readdir(dir).catch(() => null);
	if (!entries || entries.length > 0) return;
	await rmdir(dir).catch(() => {});
}
