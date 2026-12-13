/**
 * One async load, run at most once.
 *
 * A surface a command needs but registration does not — a browser page, a
 * review server, a screen — is imported through this: `get()` runs the loader
 * and remembers the value, and `peek()` answers the value already loaded, or
 * `undefined`, so a shutdown path never starts a load the session never used.
 *
 * A rejected load is not remembered. A transient failure can be retried, and a
 * caller that sees the error can ask again; the alternative would make one bad
 * import permanent for the process.
 *
 * State lives in this closure, not at module scope, because `lib/` is loaded
 * with isolated module caches and is value-only.
 *
 * `assertDeferredPresent` reads those deferrals back for the modules a session
 * will load later: a specifier whose file is gone — a module moved under a process
 * that started before the move — is one error at session start naming the file
 * that wrote it, instead of a tool call failing mid-turn.
 *
 * Freshness is the same seam: `digestOfFiles` hashes the files a load depends on, and `keyedSpecifier`
 * turns a module's own specifier into a key this process can import a second copy under. That is
 * what a merge needs, and it is why the key's form is spelled here once rather than at each caller
 * — an absolute key works on node and does nothing on bun, and a suite cannot tell the difference.
 *
 * `deferredLoad` is the same sentence for the load a session makes later: a module the tree no longer
 * has answers the one word that repairs the pane, instead of a path a reader cannot act on.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** A value loaded on first use, with a way to ask whether it is already here. */
export interface Lazy<T> {
	/** Load the value, or return the one already loaded; concurrent calls share one load. */
	get(): Promise<T>;
	/** The loaded value, or `undefined` before a load and after a failed one. */
	peek(): T | undefined;
}

export function lazy<T>(load: () => Promise<T>): Lazy<T> {
	let loaded = false;
	let value: T;
	let pending: Promise<T> | undefined;
	const get = (): Promise<T> => {
		if (loaded) return Promise.resolve(value);
		pending ??= load().then(
			(result) => {
				loaded = true;
				value = result;
				return result;
			},
			(error: unknown) => {
				pending = undefined;
				throw error;
			},
		);
		return pending;
	};
	return { get, peek: () => (loaded ? value : undefined) };
}

/**
 * How one member of a lazily loaded seam is answered, and every member the seam has.
 *
 * `-?` is the point: the spec states a line per member whether or not the seam declares it
 * optional, so a proxy cannot be written by halves. One shared proxy forwarded four of its seam's
 * five members by hand, and the member it dropped was the fact a caller routed on — read with `?.`,
 * a missing proxy becomes the answer "no page is waiting" rather than an error. A member that
 * loads says `get`, one that must answer at once says `peek`, and that choice is the spec's.
 */
export type LazySeam<T> = { readonly [K in keyof T]-?: (load: Lazy<T>) => T[K] };

/**
 * Build the seam a load stands behind: every member answers from `load`, and nothing it does not
 * name is forwarded.
 *
 * A member is built eagerly, so a seam member that is a getter would lose it — the seams this
 * serves carry plain methods, and one that grew a getter would state that here rather than be
 * forwarded by accident.
 */
export function lazySeam<T extends object>(load: Lazy<T>, spec: LazySeam<T>): T {
	const built: Record<string, unknown> = {};
	for (const key of Object.keys(spec) as string[]) {
		const member: (source: Lazy<T>) => unknown = spec[key as keyof T];
		built[key] = member(load);
	}
	return built as unknown as T;
}

/**
 * The sha256 of every file in order, or `undefined` when one cannot be read.
 *
 * A load keyed on this names the code on disk rather than the code this process imported, so a
 * caller that reads again after a merge runs what is there now. `undefined` is not an empty digest:
 * a caller that cannot prove what it is about to run refuses rather than guesses.
 *
 * Named for the list it walks, not "the digest": `extensions/plan/plan-text.ts` has its own
 * `digestOf(text)`, which is a different question — one section's text, not a set of files — and
 * `test/shared-helpers.test.ts` is right to refuse one name for both.
 */
export function digestOfFiles(paths: readonly string[]): string | undefined {
	const hash = createHash("sha256");
	for (const path of paths) {
		try {
			hash.update(readFileSync(path));
		} catch {
			return undefined;
		}
	}
	return hash.digest("hex");
}

/**
 * One module's import key: its own relative specifier with the digest in the query.
 *
 * The digest has to ride in the query, because that is the part of a module URL a cache keys on. The
 * specifier has to stay relative, because a relative specifier is resolved by the module that writes
 * the `import()` — so one helper can name a sibling in any directory — while an absolute `file:` URL
 * carrying a query is deduped by bun (measured on 1.4.3: one instance for two digests), which would
 * buy no second evaluation on the runtime every suite runs on while working on node alone.
 */
export function keyedSpecifier(specifier: string, digest: string): string {
	if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
		throw new Error(
			`a keyed specifier must be relative to the module that imports it, got \`${specifier}\`: an absolute URL is the form bun dedupes, so its digest would buy no second evaluation — spell \`./name.ts\` here and let the importer resolve it.`,
		);
	}
	if (specifier.includes("?") || specifier.includes("#")) {
		throw new Error(
			`a keyed specifier must not already carry a query or a fragment, got \`${specifier}\`: the digest is the one query this key adds.`,
		);
	}
	return `${specifier}?v=${digest}`;
}

/**
 * The deferred specifiers one module's source names, in order and as written.
 *
 * Only a literal `import("…")` is read. A specifier built from a variable cannot
 * be checked before it runs, so it is skipped rather than guessed at: a guard that
 * reported a path the source never wrote would be worse than none.
 */
export function deferredSpecifiers(source: string): string[] {
	const specifiers: string[] = [];
	for (const match of source.matchAll(/\bimport\(\s*["'](\.[^"'\n]*)["']/g)) {
		const specifier = match[1];
		if (specifier !== undefined) specifiers.push(specifier);
	}
	return specifiers;
}

/** One specifier the tree does not have, with the file that wrote it and where it looked. */
interface MissingDeferral {
	file: string;
	specifier: string;
	dir: string;
}

/**
 * Throw once, naming each miss, when a module a session will defer to is not
 * where the source says it is.
 *
 * A read and a stat, never an import: the deferred module is still not evaluated at
 * start, so a session pays one source read and a few stats rather than a module,
 * and no entry's registration budget moves. `files` are relative to `base`, which
 * is the calling entry's `import.meta.url` — an entry names the files of its own
 * that write a `import(`, so the list is one a reader can check by eye.
 */
export function assertDeferredPresent(base: string, files: readonly string[]): void {
	const missing: MissingDeferral[] = [];
	for (const file of files) {
		const source = new URL(file, base);
		const text = readFileSync(fileURLToPath(source), "utf8");
		for (const specifier of deferredSpecifiers(text)) {
			const target = new URL(specifier, source);
			if (existsSync(fileURLToPath(target))) continue;
			missing.push({ file, specifier, dir: fileURLToPath(new URL(".", target)) });
		}
	}
	const first = missing[0];
	if (first === undefined) return;
	throw new Error(
		[
			`deferred module missing: ${first.file} names ${first.specifier}`,
			`  absent from ${first.dir}`,
			...missing.slice(1).map((miss) => `  also ${miss.file} names ${miss.specifier}, absent from ${miss.dir}`),
			"  the tree moved under this process: /reload, or start a new session",
		].join("\n"),
	);
}

/**
 * Whether a failure is the runtime saying the tree no longer has the module it named.
 *
 * The distinction a caller needs: a specifier the process still holds and a file that is gone is a
 * module the tree moved, while a module that failed to *evaluate* has a file and a reason of its
 * own — rewriting that one hides a bug behind a reload nobody needed.
 */
export function moduleGone(error: unknown): boolean {
	if (typeof error === "object" && error !== null) {
		const code = (error as { code?: unknown }).code;
		if (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") return true;
	}
	return error instanceof Error && /^Cannot find (module|package)\b/.test(error.message);
}

/**
 * One deferred load, with a module the tree no longer has answering in the words of its repair.
 *
 * `assertDeferredPresent` is this fact at session start, where the session can still stop cleanly; a
 * load a session makes later — the bus's file layer, a sweep — has no start to fail at, so the
 * failure arrives mid-turn with nothing but the specifier to show. This keeps the specifier and adds
 * the door: `/reload` re-reads what the process holds, and that is the whole repair.
 *
 * Every other failure passes through as it came, because a module's own throw is its own. An
 * `instead` is the caller whose load is maintenance — the value stands in and the door still
 * answers; nothing is stood in for anywhere else.
 */
export function deferredLoad<T>(load: Promise<T>, instead?: T): Promise<T> {
	return load.catch((error: unknown) => {
		if (!moduleGone(error)) throw error;
		if (instead !== undefined) return instead;
		const specifier = error instanceof Error ? error.message : String(error);
		throw new Error(
			`a module this session imports is not in the tree: run /reload, then this call again — ${specifier}`,
		);
	});
}
