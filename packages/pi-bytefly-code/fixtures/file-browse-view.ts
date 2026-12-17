/**
 * The browse pages' fixtures: the root label, the tree, and the shapes a page case builds from.
 *
 * Five suites read these rendered pages now — the directory, the file page, the prefixed page,
 * the toolbar's chrome, and the plain page — so the tree and the listing shaper live here, where
 * each has one owner instead of a copy per suite that drifts the first time a page gains a field.
 *
 * The builders below came out of the page suite when it split into six capability suites (#1242):
 * `textView`/`markdownView`/`imageView` were copied into three of them, `filePage` into three, and
 * `block` into five; sharing them from here keeps one copy instead of five. A builder one suite
 * needs stays in that suite; one the family shares is here.
 */

import type { DirEntry, Listing, TreeNode } from "@gavin-hu/pi-bytefly-code/extensions/codebase/tree/files.ts";
import type { FileView } from "@gavin-hu/pi-bytefly-code/extensions/codebase/tree/files.ts";
import type { ChangedFile } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/status.ts";
import { changeDirs } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/status.ts";
import {
	type ChangeSummary,
	type DirectoryPage,
	type FilePage,
	renderDirectoryPage,
	renderFilePage,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/browse/html.ts";
import {
	closeHtmlSink,
	createHtmlSink,
	sanitizeHtmlBlock,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/browse/raw-html.ts";
import type { LinkBase } from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/browse/urls.ts";

/** The served root the pages print in their header and footer. */
export const ROOT_LABEL = "/srv/aurora";

/** One fixed stamp: a page prints dates, and a test that read the wall clock would drift. */
export const MTIME_MS = 1_700_000_000_000;

/** The tree every page case draws: a folder, a file inside it, and a name that needs escaping. */
export const TREE: TreeNode = {
	name: "root",
	rel: "",
	isDir: true,
	isImage: false,
	broken: false,
	kind: "directory",
	children: [
		{
			name: "sub",
			rel: "sub",
			isDir: true,
			isImage: false,
			broken: false,
			kind: "directory",
			children: [
				{ name: "b.md", rel: "sub/b.md", isDir: false, isImage: false, broken: false, kind: "text", children: [] },
			],
		},
		{ name: 'a"<b>.txt', rel: 'a"<b>.txt', isDir: false, isImage: false, broken: false, kind: "text", children: [] },
	],
};

/** One entry of a listing, with the fields a page reads defaulted. */
export function dirEntry(overrides: Partial<DirEntry> & Pick<DirEntry, "name" | "rel">): DirEntry {
	return {
		isDir: false,
		isSymlink: false,
		broken: false,
		size: 1,
		mtimeMs: MTIME_MS,
		kind: "text",
		isImage: false,
		...overrides,
	};
}

/** One folder listing, sized like the server sends it. */
export function listing(entries: DirEntry[], total = entries.length, truncated = false): Listing {
	return { entries, total, truncated };
}

/** One folder page, so a case reads as the page it is about. */
export function directoryPage(overrides: Partial<DirectoryPage> = {}): string {
	return renderDirectoryPage({
		base: "",
		rootLabel: ROOT_LABEL,
		rel: "",
		listing: listing([]),
		tree: TREE,
		thumbnails: false,
		maxThumbBytes: 0,
		...overrides,
	});
}

export function textView(lines: string[], overrides: Partial<Extract<FileView, { kind: "text" }>> = {}) {
	return {
		kind: "text" as const,
		lines,
		truncated: false,
		totalLines: lines.length,
		size: 12,
		mtimeMs: MTIME_MS,
		mime: "text/plain",
		...overrides,
	};
}

export function markdownView(lines: string[], overrides: Partial<Extract<FileView, { kind: "markdown" }>> = {}) {
	return {
		kind: "markdown" as const,
		lines,
		truncated: false,
		totalLines: lines.length,
		size: 12,
		mtimeMs: MTIME_MS,
		mime: "application/octet-stream",
		...overrides,
	};
}

export function imageView(overrides: Partial<Extract<FileView, { kind: "image" }>> = {}) {
	return {
		kind: "image" as const,
		lines: [],
		truncated: false,
		totalLines: 0,
		size: 12,
		mtimeMs: MTIME_MS,
		mime: "image/png",
		...overrides,
	};
}

/** One diff overview, so a case reads as the page it is about. */
export function filePage(rel: string, file: FileView, overrides: Partial<FilePage> = {}): string {
	return renderFilePage({
		base: "",
		rootLabel: ROOT_LABEL,
		rel,
		tree: TREE,
		maxFileBytes: 1_000_000,
		file,
		...overrides,
	});
}

export const changedFile = (overrides: Partial<ChangedFile> = {}): ChangedFile => ({
	rel: "a.ts",
	index: " ",
	worktree: "M",
	untracked: false,
	...overrides,
});

export function changeSummary(files: ChangedFile[], insertions = 0, deletions = 0): ChangeSummary {
	return {
		count: files.length,
		insertions,
		deletions,
		files: new Set(files.map((file) => file.rel)),
		dirs: changeDirs(files),
	};
}

/** A page holding the origin's root, and one served under a prefix: the two a renderer sees. */
export const AT_ROOT: LinkBase = { dir: "", base: "" };
export const UNDER_FILES: LinkBase = { dir: "", base: "/files" };

/** Sanitize one block as a complete document, closing whatever it left open. */
export function htmlBlock(source: string, linkBase: LinkBase = AT_ROOT): string {
	const sink = createHtmlSink();
	return sanitizeHtmlBlock(source, linkBase, sink) + closeHtmlSink(sink);
}
