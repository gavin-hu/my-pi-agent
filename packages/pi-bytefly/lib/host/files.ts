/**
 * The JSON boundary shared by extensions, on disk: a document read leniently and written
 * atomically.
 *
 * On the way in `readJson` ignores what is missing or malformed, and `readJsonResult` is the
 * reporting twin that names the file and the parse error a user would otherwise never see. A
 * document's identity is `fileStamp`, so a caller that kept what it read can ask whether the file
 * moved without reading it again.
 * On the way out `writeTextAtomic` publishes a file by a rename, and `writeJsonFile` is its
 * JSON face, so a reader sees the old document or the new one. A markdown store uses the text
 * half directly. The guarantee is atomic replacement, not crash durability: neither the temp nor
 * the parent directory is fsynced, so a power loss can still lose an acknowledged write.
 *
 * No narrowing helper is imported here: a store that only reads or only writes pays this
 * module alone, and what a document means is its owner's parser.
 */

import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { link, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileModesEnforced } from "./platform.ts";

/** The mode a directory a store owns is created with: owner only. */
export const DIR_MODE = 0o700;

/** The mode a file a store owns is created with: owner read and write. */
export const FILE_MODE = 0o600;

/** Largest JSON document {@link readJsonResult} reads: past this a store is corrupt, not merely big. */
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

export function readJson(path: string): Record<string, unknown> | undefined {
	const result = readJsonResult(path);
	return result.state === "ok" ? result.value : undefined;
}

/** How the written file is shaped: the mode a caller keeps private, and nothing else. */
export interface AtomicWriteOptions {
	/** File mode for the published file, applied to the temp file the rename publishes. */
	mode?: number;
	/**
	 * Directory mode for the parent this write may have to create, and for one already there.
	 *
	 * Absent is the ordinary case, and it leaves the parent exactly as this writer has always
	 * made it: a config document's project `.pi`, a registry beside a checkout. A *store* passes
	 * its own policy, because a board, a mailbox or a plan store is state and
	 * the shared writer is not the place to decide that.
	 */
	dirMode?: number;
	/** Put the dot on the temp name, for a directory a person lists. */
	hidden?: boolean;
}

/**
 * Create a directory a store owns, and narrow one that is already there.
 *
 * `mkdir` applies the mode to what it creates and a umask can only narrow it, so a fresh store is
 * owner-only either way where the platform enforces modes (POSIX). An install from before this
 * policy has a 0755 directory, and the `chmod` is what makes the mode true of it: the mode is
 * re-stated on every write rather than swept once, because a store nobody writes stays where it is
 * and a store somebody writes is the moment the mode matters. Windows has no mode bits; a store
 * there inherits the profile directory's ACLs and this call leaves them alone.
 */
export function ensurePrivateDir(dir: string, platform: NodeJS.Platform = process.platform): void {
	mkdirSync(dir, { recursive: true, mode: DIR_MODE });
	tightenMode(dir, DIR_MODE, platform);
}

/**
 * Narrow an existing path to `mode` where the platform enforces modes, when it is not there yet.
 *
 * The other half of {@link ensurePrivateDir}, and the whole answer for a file: an append keeps the
 * mode the file was created with, so a note store written by hand and a log a child's shell opened
 * are where a wider mode survives a policy that only states itself at creation. A chmod the
 * filesystem refuses (a mounted drive without mode support) is best-effort: the write that just
 * happened stands.
 */
export function tightenMode(
	path: string,
	mode: number = FILE_MODE,
	platform: NodeJS.Platform = process.platform,
): void {
	if (!fileModesEnforced(platform)) return;
	try {
		if ((statSync(path).mode & 0o777) !== mode) chmodSync(path, mode);
	} catch {
		// Missing is the ordinary answer: a caller tightens after a write it just made, and a path
		// that is not there has no mode to narrow.
	}
}

/**
 * Publish a temp file over its target with one retry.
 *
 * On Windows a peer holding the target open turns the first rename into a sharing violation while
 * the temp is untouched and still ours; the second attempt or the original refusal is the answer.
 */
function publishSync(temp: string, path: string): void {
	try {
		renameSync(temp, path);
	} catch (refused) {
		try {
			renameSync(temp, path);
		} catch {
			throw refused;
		}
	}
}

/** The asynchronous half of {@link publishSync}, the same rule for the writers that await. */
async function publishAsync(temp: string, path: string): Promise<void> {
	try {
		await rename(temp, path);
	} catch (refused) {
		try {
			await rename(temp, path);
		} catch {
			throw refused;
		}
	}
}

/** How a temp name is spelled, for the one caller that writes into a directory a person lists. */
export interface TempNameOptions {
	/**
	 * Put the dot on the target's own name, so a mid-write temp is hidden from a plain `ls`.
	 *
	 * Nothing reads by this: a plan reader takes a name for a plan only when it ends `.md` and is
	 * not a dotfile (`isPlanFileName`), and a temp ends `.tmp`, so both spellings are invisible to
	 * it — the dot is the courtesy, and the extension is the rule. Do not treat it as load-bearing.
	 */
	hidden?: boolean;
}

/**
 * The temp name an atomic write publishes from: a sibling of the target carrying this
 * process's id and fresh randomness.
 *
 * Two processes never share a name, and two writes in one process never share one either
 * — a session that writes its record twice in one tick is the case the pid alone cannot
 * answer. Exported for {@link writeTextAtomic}, for the case that holds it, and for the
 * plans directory, whose writer keeps its own exclusive create and link publish but not its
 * own naming rule.
 */
export function tempPathFor(path: string, options: TempNameOptions = {}): string {
	const name = basename(path);
	const stem = options.hidden === true ? `.${name}` : name;
	return join(dirname(path), `${stem}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
}

/**
 * Write `text` at `path`, replacing whatever is there in one rename.
 *
 * A plain truncating write leaves the file empty and half-written for as long as the
 * write takes, and a reader that lands there parses nothing — defaults for a config
 * file, "not logged in" for `wechat`'s credentials, no notes for a memory store. The
 * rename is the publish: a reader sees the old document or the new one, never a
 * fragment, and never another writer's temp under this one's name.
 *
 * The mode rides on the temp file and is set again after the create, so a `0600` file is
 * never readable at a wider mode for even a moment, and a umask cannot narrow it to
 * something the owner cannot read back; the published name inherits it through the rename.
 *
 * A write or rename that fails removes its temp, so the next write is not handed the
 * broken one's name and nothing is left beside the target.
 */
export function writeTextAtomic(path: string, text: string, options: AtomicWriteOptions = {}): void {
	mkdirSync(
		dirname(path),
		options.dirMode === undefined ? { recursive: true } : { recursive: true, mode: options.dirMode },
	);
	if (options.dirMode !== undefined) tightenMode(dirname(path), options.dirMode);
	const temp = tempPathFor(path, { hidden: options.hidden });
	try {
		if (options.mode === undefined) writeFileSync(temp, text, "utf-8");
		else {
			writeFileSync(temp, text, { encoding: "utf-8", mode: options.mode });
			tightenMode(temp, options.mode);
		}
		publishSync(temp, path);
	} catch (error) {
		try {
			rmSync(temp, { force: true });
		} catch {
			// The failure that brought us here is the one worth reporting.
		}
		throw error;
	}
}

/**
 * Write `value` as JSON at `path`: one document, published by {@link writeTextAtomic}.
 *
 * A value JSON has no form for is refused: `JSON.stringify` answers `undefined` for it,
 * and written out that is the five letters, which the next reader loads as an empty
 * document.
 */
/** One JSON document's text, refusing a value JSON has no form for. */
function jsonText(value: unknown, label: string): string {
	const body = JSON.stringify(value, null, 2);
	if (body === undefined) throw new TypeError(`${label} has no JSON form`);
	return `${body}\n`;
}

export function writeJsonFile(path: string, value: unknown, options: AtomicWriteOptions = {}): void {
	writeTextAtomic(path, jsonText(value, `writeJsonFile: ${path}`), options);
}

/** What {@link readJsonResult} found: nothing, a usable object, or why not. */
export type JsonReadResult =
	| { state: "absent" }
	| { state: "ok"; value: Record<string, unknown> }
	| { state: "error"; error: string };

/**
 * Parse a JSON object from disk without swallowing the reason it failed.
 *
 * `absent` covers a missing path; `error` distinguishes a file that exists but
 * is unreadable, not JSON, or not a JSON object — the cases {@link readJson}
 * hides from the extension that asked for it.
 */
export function readJsonResult(path: string): JsonReadResult {
	let text: string;
	try {
		const info = statSync(path);
		if (info.size > MAX_DOCUMENT_BYTES) {
			return {
				state: "error",
				error: `the file is ${info.size} bytes, larger than the ${MAX_DOCUMENT_BYTES}-byte document limit`,
			};
		}
		text = readFileSync(path, "utf-8");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") return { state: "absent" };
		return { state: "error", error: error instanceof Error ? error.message : String(error) };
	}
	if (Buffer.byteLength(text, "utf-8") > MAX_DOCUMENT_BYTES) {
		return {
			state: "error",
			error: `the file grew past the ${MAX_DOCUMENT_BYTES}-byte document limit while it was read`,
		};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { state: "error", error: error instanceof Error ? error.message : String(error) };
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return { state: "error", error: "expected a JSON object at the top level" };
	}
	return { state: "ok", value: parsed as Record<string, unknown> };
}

/**
 * Identity of a file as a re-read would find it, for cheap change detection.
 *
 * The stamp is the write time in nanoseconds beside the size, because a size alone misses an edit
 * that keeps a document's length. The precision is the filesystem's, not this module's: a write is
 * recorded under the host clock's tick — nanoseconds on a modern POSIX volume, the clock's ~15.6 ms
 * tick on NTFS — so two writes inside one tick stamp the same, and the size is what separates them
 * when it differs. A caller that cannot tolerate that window must read the document rather than ask
 * this. `size` stays a number so a byte count read off a stamp is the same number everywhere.
 */
export interface FileStamp {
	mtimeNs: bigint;
	size: number;
}

/** The stamp of the file at `path`; `undefined` when it is missing or unstattable. */
export function fileStamp(path: string): FileStamp | undefined {
	try {
		const info = statSync(path, { bigint: true });
		return { mtimeNs: info.mtimeNs, size: Number(info.size) };
	} catch {
		return undefined;
	}
}

/**
 * Whether two stamps describe the same file state.
 *
 * Two absences are the same state: a caller that stamps a document nobody has written yet must not
 * re-read it on every call, which is what "no file" would otherwise turn into.
 */
export function sameStamp(a: FileStamp | undefined, b: FileStamp | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.mtimeNs === b.mtimeNs && a.size === b.size;
}

/**
 * The document half, asynchronously: one document in one directory, parsed on the way in and
 * published whole on the way out.
 *
 * Here rather than in a module of its own because it is the same job as the synchronous write
 * above — a document arrives by a rename, and the only difference is whether the caller can wait.
 * A second module would also be a second module every entry that writes a file has to pay for at
 * registration, and the bus's is a budget that may only fall.
 *
 * Nothing here reads what a document means: the parser is the caller's, and a document it refuses
 * is counted and left alone — an older build must not destroy a newer build's record.
 */

/** What every document these stores write ends with: a reader lists these and nothing else. */
export const JSON_SUFFIX = ".json";

/**
 * The `*.json` files in one directory, as names; a directory that is not there holds none.
 *
 * A directory that exists but cannot be listed is not an empty one: any error other than a missing
 * directory is rethrown, so a caller never mistakes an unreadable store for a store with no records.
 */
export async function listJson(dir: string): Promise<string[]> {
	try {
		return (await readdir(dir)).filter((name) => name.endsWith(JSON_SUFFIX)).sort();
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") return [];
		throw error;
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
export async function present(dir: string): Promise<boolean> {
	try {
		await stat(dir);
		return true;
	} catch {
		return false;
	}
}

/**
 * One JSON document written to a hidden temp beside `path`, ready to publish by link or rename.
 *
 * The three async writers below share this write so their cleanup rule — a failed write removes its
 * temp and the original reason travels — cannot drift between them.
 */
async function writeTempJson(path: string, value: unknown): Promise<string> {
	ensurePrivateDir(dirname(path));
	const temp = tempPathFor(path);
	try {
		await writeFile(temp, jsonText(value, `JSON document at ${path}`), { encoding: "utf-8", mode: FILE_MODE });
		return temp;
	} catch (error) {
		await rm(temp, { force: true }).catch(() => undefined);
		throw error;
	}
}

/**
 * Publish one document at `path`, whole: written to a temp file and renamed over the target, so a
 * reader sees the old document or the new one and never half of either.
 *
 * The failure path is {@link writeJsonFile}, the synchronous half of this same rule: the temp is
 * removed and the original reason travels, because the document already at the path is not this
 * write's to delete. One retry sits before that, because what reaches here is a sharing violation
 * — a peer holding the target open — and not a replace the platform cannot do: node asks for
 * `MOVEFILE_REPLACE_EXISTING`, so replacing works and only the holder's refusal is left.
 */
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
	const temp = await writeTempJson(path, value);
	try {
		await publishAsync(temp, path);
	} finally {
		await rm(temp, { force: true }).catch(() => undefined);
	}
}

/** Codes a filesystem returns when it has no hard links for the publish-by-link path. */
const LINK_UNSUPPORTED = new Set(["EPERM", "EACCES", "ENOTSUP", "ENOSYS", "EOPNOTSUPP", "EXDEV", "EMLINK"]);

/**
 * Create a document at `path` only where nothing is there yet, and say whether this call made it.
 *
 * The link is the exclusive create: a written temp published by `link` either lands whole or fails
 * with `EEXIST`, so no reader can observe a half-written claim and mistake it for a crashed
 * owner's. A filesystem without hard links falls back to an exclusive create (`wx`), which keeps
 * the claim but gives up the whole-document publish only there. The temp is removed whatever happens.
 */
export async function publishNew(path: string, value: unknown): Promise<boolean> {
	const temp = await writeTempJson(path, value);
	try {
		await link(temp, path);
		return true;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EEXIST") return false;
		if (code === undefined || !LINK_UNSUPPORTED.has(code)) throw error;
		try {
			await writeFile(path, jsonText(value, `JSON document at ${path}`), {
				encoding: "utf-8",
				mode: FILE_MODE,
				flag: "wx",
			});
			return true;
		} catch (fallbackError) {
			if ((fallbackError as NodeJS.ErrnoException).code === "EEXIST") return false;
			throw fallbackError;
		}
	} finally {
		await rm(temp, { force: true }).catch(() => undefined);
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
	const temp = await writeTempJson(path, value);
	try {
		await publishAsync(temp, path);
	} finally {
		await rm(temp, { force: true }).catch(() => undefined);
	}
}
