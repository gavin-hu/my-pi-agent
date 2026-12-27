/**
 * The request router for the browse extension.
 *
 * A request is matched to a route, every path goes through `paths.ts`, and the
 * filesystem reads are capped by config. The function returns a plain
 * `ServeResponse` (or a file descriptor the server streams), so it can be
 * tested without a socket.
 */

import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";
import {
	cssResponse,
	eventHeaders,
	htmlResponse,
	isLocalHostHeader,
	jsonError,
	jsonHeaders,
	jsonResponse,
	parseRequestUrl,
	scriptResponse,
	type ServeResponse,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { THEME_JS, THEME_JS_PATH, THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { CLIENT_JS } from "../../view/browse/client.ts";
import { BROWSE_CSS, BROWSE_NOJS_CSS, BROWSE_NOJS_CSS_PATH } from "../../view/browse/styles.ts";
import type { LivePage } from "../../shell/chrome.ts";
import { BROWSE, THEME_TOGGLE_PATH } from "../../shell/views.ts";
import type { ServeConfig } from "../../config/browse.ts";
import type { DiffList, GitDiffProvider, GitStatus, GitStatusProvider } from "../../diff/repo.ts";
import { changeIndexOf, type LiveStatusSource } from "./live.ts";
import {
	buildFileIndex,
	buildTree,
	contentTypeFor,
	directoryView,
	isImageName,
	listDirectory,
	readFileView,
	type DirEntry,
	type FileIndexProvider,
	type TreeNode,
} from "../../tree/files.ts";
import { FOLDER_ICON, iconHref, languageOf } from "../../view/browse/icons.ts";
import { fuzzySearch } from "../../tree/fuzzy.ts";
import { renderDirectoryPage, renderErrorPage, renderFilePage, hrefFor } from "../../view/browse/html.ts";
import type { ChangeSummary } from "../../view/browse/html.ts";
import { HttpError, relativePath, resolveDecodedPath, resolveRequestPath } from "../../tree/paths.ts";
import { pathRevision } from "./rev.ts";

export interface ServeContext {
	root: string;
	/** The prefix this page answers under, `/code`; `""` for the origin's root. */
	base: string;
	config: ServeConfig;
	/** Read-only git context for the page header; omitted when unavailable. */
	git?: GitStatusProvider;
	/** Read-only change list for the chip and the markers; omitted when unavailable. */
	diff?: GitDiffProvider;
	/** Cached quick-open file index; built on demand when omitted. */
	index?: FileIndexProvider;
	/** Snapshot source for the live status channel; omitted when live status is off. */
	live?: LiveStatusSource;
}

/** Most palette rows the client will render for one query. */
const RESULT_LIMIT = 50;

/**
 * A downloaded or inlined file: no script, no network, and sandboxed, so a served
 * SVG or HTML file cannot execute. Only `/raw` uses it, because it is the only
 * route whose body is someone else's file rather than a page this extension built.
 */
const RAW_SECURITY: Record<string, string> = {
	"Content-Security-Policy": "default-src 'none'; script-src 'none'; sandbox",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cache-Control": "no-store",
};

async function treeFor(ctx: ServeContext, currentRel: string): Promise<TreeNode> {
	return buildTree(ctx.root, currentRel, ctx.config.maxDirEntries);
}

/** Resolve the header's git context, never failing the request. */
async function gitFor(ctx: ServeContext): Promise<GitStatus | undefined> {
	if (!ctx.git) return undefined;
	try {
		return await ctx.git();
	} catch {
		return undefined;
	}
}

/** The uncommitted change list, or `undefined` outside a repository or with the tag off. */
async function diffFor(ctx: ServeContext) {
	if (!ctx.config.gitDiff || !ctx.diff) return undefined;
	try {
		return await ctx.diff.list("head");
	} catch {
		return undefined;
	}
}

/** The marker/totals index derived from a change list. */
function summaryOf(list: DiffList): ChangeSummary {
	const index = changeIndexOf(list);
	return {
		count: index.count,
		insertions: index.insertions,
		deletions: index.deletions,
		files: index.files,
		dirs: index.dirs,
	};
}

/**
 * The live chrome a page renders, or `undefined` when live status is off. A page also passes
 * the identity of the path it drew, which its reload control compares against the disk.
 */
function liveOf(ctx: ServeContext, page?: { path: string; rev: string }): LivePage | undefined {
	return ctx.config.live && ctx.live ? { intervalMs: ctx.config.liveIntervalMs, ...page } : undefined;
}

/** The `head` change summary: the header chip's numbers and the tree's markers. */
async function changed(ctx: ServeContext): Promise<ChangeSummary | undefined> {
	const list = await diffFor(ctx);
	return list ? summaryOf(list) : undefined;
}

/** The error page: the browse shell with the status, the reason, and a usable tree. */
async function errorPage(
	ctx: ServeContext,
	status: number,
	message: string,
	extra?: Record<string, string>,
): Promise<ServeResponse> {
	let tree: TreeNode = {
		name: ctx.root,
		rel: "",
		isDir: true,
		isImage: false,
		broken: false,
		kind: "directory",
		children: [],
	};
	try {
		tree = await treeFor(ctx, "");
	} catch {
		// Keep the minimal tree.
	}
	const body = renderErrorPage({
		base: ctx.base,
		rootLabel: ctx.root,
		status,
		message,
		tree,
		git: await gitFor(ctx),
		live: liveOf(ctx),
	});
	return htmlResponse(status, body, extra);
}

/**
 * The answer a refused request gets: JSON under `/api/`, where the caller parses a body, and the
 * error page everywhere else, where a reader was navigating. One helper, used by the guards before
 * routing and the catch after it, so a new guard cannot answer in the other shape.
 *
 * `extra` reaches both shapes because a 405 owes `Allow` either way, built as the kit's own 405
 * builds it (`lib/surface/http/guard.ts`): two surfaces whose 405s differ are two shapes to keep true.
 */
async function failure(
	ctx: ServeContext,
	api: boolean,
	status: number,
	message: string,
	extra?: Record<string, string>,
): Promise<ServeResponse> {
	if (!api) return errorPage(ctx, status, message, extra);
	const answer = jsonError(status, message);
	return extra === undefined ? answer : { ...answer, headers: { ...jsonHeaders(), ...extra } };
}

/**
 * The path an unparsable target names, for choosing a failure's shape before the URL is parsed.
 * Only the leading run matters: no query can change which namespace was asked for.
 */
function rawPath(rawUrl: string): string {
	const end = rawUrl.search(/[?#]/);
	return end < 0 ? rawUrl : rawUrl.slice(0, end);
}

/** Resolve a request path once and render the directory or file page it names. */
async function renderPath(ctx: ServeContext, rawRel: string, raw: boolean): Promise<ServeResponse> {
	const abs = await resolveRequestPath(ctx.root, rawRel);
	const rel = relativePath(ctx.root, abs);
	const info: Stats | undefined = await stat(abs).catch(() => undefined);
	if (info?.isDirectory()) return directoryResponse(ctx, rel, info);
	if (!info) throw new HttpError(404, "That path does not exist.");
	return fileResponse(ctx, rel, raw);
}

async function browse(ctx: ServeContext, rawRel: string): Promise<ServeResponse> {
	return renderPath(ctx, rawRel, false);
}

async function view(ctx: ServeContext, rawRel: string, raw: boolean): Promise<ServeResponse> {
	return renderPath(ctx, rawRel, raw);
}

async function directoryResponse(ctx: ServeContext, rel: string, info: Stats): Promise<ServeResponse> {
	const { listing, tree } = await directoryView(ctx.root, rel, ctx.config.maxDirEntries);
	const git = await gitFor(ctx);
	const changes = await changed(ctx);
	return htmlResponse(
		200,
		renderDirectoryPage({
			base: ctx.base,
			rootLabel: ctx.root,
			rel,
			listing,
			tree,
			thumbnails: ctx.config.thumbnails,
			maxThumbBytes: ctx.config.maxThumbBytes,
			git,
			summary: changes,
			// The folder's own mtime is the listing's identity: it moves when a name appears,
			// leaves or is renamed over, and a truncated listing is as comparable as a full one.
			live: liveOf(ctx, { path: rel, rev: pathRevision({ isDir: true, size: info.size, mtimeMs: info.mtimeMs }) }),
		}),
	);
}

async function fileResponse(ctx: ServeContext, rel: string, raw: boolean): Promise<ServeResponse> {
	const file = await readFileView(ctx.root, rel, ctx.config.maxFileBytes, ctx.config.maxTextLines, ctx.config.markdown);
	const tree = await treeFor(ctx, rel);
	const git = await gitFor(ctx);
	const changes = await changed(ctx);
	return htmlResponse(
		200,
		renderFilePage({
			base: ctx.base,
			rootLabel: ctx.root,
			rel,
			file,
			tree,
			maxFileBytes: ctx.config.maxFileBytes,
			git,
			markdownRaw: raw,
			markdownHtml: ctx.config.markdownHtml,
			summary: changes,
			// A file page has an identity too: the bytes it rendered are `size` and an mtime apart
			// from the next rewrite, which is the case this page could not see at all.
			live: liveOf(ctx, {
				path: rel,
				rev: pathRevision({ isDir: false, size: file.size, mtimeMs: file.mtimeMs }),
			}),
		}),
	);
}

function disposition(rel: string, inline: boolean): string {
	const name = rel.slice(rel.lastIndexOf("/") + 1).replace(/["\\\r\n]/g, "_");
	const encoded = encodeURIComponent(rel.slice(rel.lastIndexOf("/") + 1));
	return `${inline ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encoded}`;
}

async function serveRaw(ctx: ServeContext, rawRel: string): Promise<ServeResponse> {
	const abs = await resolveRequestPath(ctx.root, rawRel);
	const rel = relativePath(ctx.root, abs);
	const info = await stat(abs).catch(() => undefined);
	if (!info || info.isDirectory()) throw new HttpError(404, "That file does not exist.");
	if (info.size > ctx.config.maxFileBytes) {
		throw new HttpError(
			413,
			`That file is ${info.size} bytes, larger than the ${ctx.config.maxFileBytes}-byte download limit.`,
		);
	}
	const inline = isImageName(rel) && !/\.svg$/i.test(rel);
	return {
		status: 200,
		headers: {
			...RAW_SECURITY,
			"Content-Type": contentTypeFor(rel),
			"Content-Length": String(info.size),
			"Content-Disposition": disposition(rel, inline),
		},
		filePath: abs,
		fileBytes: info.size,
	};
}

function treeApiEntry(entry: DirEntry, base: string): Record<string, unknown> {
	const spec = entry.isDir ? FOLDER_ICON : languageOf(entry.name);
	return {
		name: entry.name,
		path: entry.rel,
		href: hrefFor(entry, base),
		isDir: entry.isDir,
		broken: entry.broken,
		iconHref: iconHref(spec.icon),
		colorClass: spec.colorClass,
		label: spec.label,
	};
}

async function treeApi(ctx: ServeContext, decodedPath: string): Promise<ServeResponse> {
	const abs = await resolveDecodedPath(ctx.root, decodedPath);
	const rel = relativePath(ctx.root, abs);
	const info = await stat(abs).catch(() => undefined);
	if (info && !info.isDirectory()) throw new HttpError(400, "That path is not a folder.");
	const listing = await listDirectory(ctx.root, rel, ctx.config.maxDirEntries);
	return jsonResponse(200, { path: rel, entries: listing.entries.map((entry) => treeApiEntry(entry, ctx.base)) });
}

/** The identity of one path, as a page's reload control compares it: one `stat`, any kind. */
async function pathRevApi(ctx: ServeContext, decodedPath: string): Promise<ServeResponse> {
	const abs = await resolveDecodedPath(ctx.root, decodedPath);
	const rel = relativePath(ctx.root, abs);
	const info = await stat(abs).catch(() => undefined);
	const rev = info ? pathRevision({ isDir: info.isDirectory(), size: info.size, mtimeMs: info.mtimeMs }) : null;
	return jsonResponse(200, { path: rel, rev });
}

/** Fuzzy file search for the quick-open palette, over the cached index. */
async function filesApi(ctx: ServeContext, query: string): Promise<ServeResponse> {
	const index = ctx.index ? await ctx.index() : await buildFileIndex(ctx.root, ctx.config.maxIndexEntries);
	const results = fuzzySearch(query, index.files, RESULT_LIMIT);
	const skipped = index.skipped;
	return jsonResponse(200, { query, total: index.files.length, truncated: index.truncated, skipped, results });
}

/**
 * The live status stream: a marker response the server in `server.ts` keeps open
 * and feeds from the same source.
 */
function liveEvents(ctx: ServeContext): ServeResponse {
	if (!ctx.config.live || !ctx.live) throw new HttpError(404, "Live status is not available.");
	return { status: 200, headers: eventHeaders(), stream: true };
}

/**
 * Handle one request. `method` and `headers` are the raw HTTP values; `rawUrl`
 * is the request target (path plus optional query).
 */
export async function handleRequest(
	ctx: ServeContext,
	method: string,
	rawUrl: string,
	headers: Record<string, string | string[] | undefined> = {},
): Promise<ServeResponse> {
	// Parsed first to know which shape a refusal takes. The guards keep their order — a refused
	// method still answers 405 before the target is judged — and an unparsable one falls to the
	// path it would have carried. A target this server cannot read therefore keeps the page shape:
	// its path is what tells the two shapes apart, and there is none to read, so answering JSON
	// would be a guess where the request itself is the thing that is wrong.
	const parsed = parseRequestUrl(rawUrl);
	const api = (parsed === undefined ? rawPath(rawUrl) : parsed.pathname).startsWith("/api/");
	const upper = method.toUpperCase();
	if (upper !== "GET" && upper !== "HEAD") {
		return failure(ctx, api, 405, "Only GET and HEAD are served.", { Allow: "GET, HEAD" });
	}
	if (!isLocalHostHeader(headers, { required: false })) {
		return failure(ctx, api, 403, "Unexpected Host header.");
	}
	if (parsed === undefined) return failure(ctx, api, 400, "Malformed request URL.");

	const { pathname, search } = parsed;

	try {
		if (pathname === BROWSE.client) return scriptResponse(CLIENT_JS);
		if (pathname === THEME_JS_PATH) return scriptResponse(THEME_JS);
		if (pathname === THEME_TOGGLE_PATH) return scriptResponse(THEME_TOGGLE_JS);
		if (pathname === PAGE_CSS_PATH) return cssResponse(BROWSE_CSS);
		if (pathname === BROWSE_NOJS_CSS_PATH) return cssResponse(BROWSE_NOJS_CSS);
		if (pathname === "/api/tree") return await treeApi(ctx, search.get("path") ?? "");
		if (pathname === "/api/path-rev") return await pathRevApi(ctx, search.get("path") ?? "");
		if (pathname === "/api/files") return await filesApi(ctx, search.get("q") ?? "");
		if (pathname === "/events") return liveEvents(ctx);
		if (pathname === "/" || pathname === "/browse" || pathname === "/browse/") return await browse(ctx, "");
		if (pathname.startsWith("/browse/")) return await browse(ctx, pathname.slice("/browse/".length));
		if (pathname.startsWith("/view/"))
			return await view(ctx, pathname.slice("/view/".length), search.get("raw") === "1");
		if (pathname.startsWith("/raw/")) return await serveRaw(ctx, pathname.slice("/raw/".length));
		return failure(ctx, api, 404, "That page does not exist.");
	} catch (error) {
		const status = error instanceof HttpError ? error.status : 500;
		const message = error instanceof HttpError ? error.message : "Something went wrong reading that path.";
		return failure(ctx, api, status, message);
	}
}
