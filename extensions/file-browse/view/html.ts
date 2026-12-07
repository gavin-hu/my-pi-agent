/**
 * HTML rendering for the browse pages.
 *
 * Pure string building: the router reads the filesystem and hands these
 * renderers plain view models. Everything user-controlled is escaped, links are
 * percent-encoded per segment, and the only script is the same-origin
 * `/app.js`. The shared Bytefly shell and components come from `lib/web`, and
 * the page-only `browse-*` rules from `styles.ts`.
 */

import { type KeyHint, keysSheet, tabStrip, tabTitle } from "../../../lib/surface/page/atoms.ts";
import { pageFrame } from "../../../lib/surface/page/frame.ts";
import { SIDEBAR_COLLAPSE_MAX } from "../../../lib/surface/web/shell.ts";
import { escapeHtml } from "../../../lib/kernel/core/escape.ts";
import { renderChanges, renderGit, renderLiveChrome, type LivePage } from "./chrome.ts";
import { type DirEntry, type FileView, type Listing, type TreeNode } from "../files/files.ts";
import { formatSize } from "../../../lib/kernel/core/text.ts";
import { lastSegment } from "../../../lib/kernel/core/path.ts";
import type { GitStatus } from "../git/git.ts";
import type { ChangeIndex } from "../live/live.ts";
import { detectLanguage, highlightLines, type HighlightLanguage } from "../../../lib/kernel/core/highlight.ts";
import { createBudget, HIGHLIGHT_PLAIN_NOTE } from "../../../lib/kernel/core/highlight-scan.ts";
import { FOLDER_ICON, iconHref, languageOf, SPRITE, type IconSpec } from "./icons.ts";
import { type MarkdownHeading, renderMarkdownDocument } from "./markdown.ts";
import { type RailFacts, renderFileFacts, renderFileOutline } from "./rail.ts";
import { encodePath } from "../files/paths.ts";
import { BROWSE_CSS } from "./styles.ts";
import { raw } from "../../../lib/kernel/core/html.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A short local date like `Oct 8 20:31`. */
export function formatDate(ms: number): string {
	const date = new Date(ms);
	if (Number.isNaN(date.getTime())) return "—";
	const hh = String(date.getHours()).padStart(2, "0");
	const mm = String(date.getMinutes()).padStart(2, "0");
	return `${MONTHS[date.getMonth()]} ${date.getDate()} ${hh}:${mm}`;
}

function iconMarkup(spec: IconSpec, hidden = false): string {
	return `<svg class="browse-cat ${spec.colorClass}"${hidden ? " hidden" : ""} aria-hidden="true" title="${escapeHtml(spec.label)}"><use href="${iconHref(spec.icon)}"/></svg>`;
}

/**
 * The changed-path index for markers, plus the totals shown in the chip. It is
 * the same index the live status feed sends, so the page and its updates agree
 * on what "changed" means.
 */
export type ChangeSummary = ChangeIndex;

/** Whether a path carries a change marker: a changed file, or a directory above one. */
function isChanged(summary: ChangeSummary | undefined, rel: string, isDir: boolean): boolean {
	if (!summary || !rel) return false;
	return isDir ? summary.dirs.has(rel) : summary.files.has(rel);
}

/** A small dot marking a changed file or a directory that contains one. */
function changeMark(summary: ChangeSummary | undefined, rel: string, isDir: boolean): string {
	return isChanged(summary, rel, isDir)
		? `<span class="browse-change" title="uncommitted changes" aria-label="uncommitted changes">●</span>`
		: "";
}

/**
 * The URL one tree or table entry links to, written under the page's `base`.
 *
 * Exported because the JSON `/api/tree` route answers with the same hrefs, so the rendered
 * tree and the client's refresh cannot disagree about where an entry lives.
 */
export function hrefFor(entry: { rel: string; isDir: boolean }, base: string): string {
	return entry.isDir ? `${base}/browse/${encodePath(entry.rel)}` : `${base}/view/${encodePath(entry.rel)}`;
}

interface Layout {
	/** The mount prefix this page answers under, e.g. `/files`; `""` for the origin's root. */
	base: string;
	title: string;
	rootLabel: string;
	tree: TreeNode;
	currentRel: string;
	breadcrumbs: string;
	main: string;
	footerNote: string;
	/** Extra classes on `main`, for page-scoped rules. */
	mainClass?: string;
	/** Rows for the `?` keyboard sheet; omitted when the page has no shortcuts. */
	keys?: KeyHint[];
	git?: GitStatus;
	/** Changed-path index for the header chip and the tree markers; omitted when clean. */
	summary?: ChangeSummary;
	/** Live status chrome; omitted when the channel is off. */
	live?: LivePage;
	/** The rail's foot: the document's outline; omitted when the file has too few sections. */
	foot?: string;
	/** The file's facts, on the pane's head row beside the breadcrumbs; omitted for a listing. */
	facts?: string;
}

/** A full page: one rail, one pane, and the page's own lead and tail. */
function renderLayout(layout: Layout): string {
	return String(
		pageFrame({
			doc: { title: layout.title, css: BROWSE_CSS, base: layout.base },
			head: {
				product: "browse",
				subject: { label: layout.rootLabel, title: layout.rootLabel },
				facts: raw(`${renderGit(layout.git)}
    ${renderChanges(layout.summary, layout.live)}
    ${renderLiveChrome(layout.live)}`),
			},
			body: {
				// The icon sprite, the copy status and the no-script rules must precede the shell.
				before: raw(`<p class="sr-only" id="copy-status" role="status" aria-live="polite"></p>
<noscript><style>.bf-field{display:none}.browse-side__filters{display:none}.bf-tree__tw--toggle{visibility:hidden}.bf-btn{display:none}.browse-quick-open{display:none}th .bf-sort{pointer-events:none;cursor:default}</style></noscript>
${SPRITE}`),
				rail: {
					label: "File tree",
					summary: raw("Files"),
					maxWidth: SIDEBAR_COLLAPSE_MAX,
					head: raw(`<button type="button" class="bf-field bf-field--button" id="quick-open" aria-haspopup="dialog"><span>quick open</span><kbd class="bf-kbd">/</kbd></button>
<div class="browse-side__filters">
  <label class="bf-field">⌕ <input class="bf-input" id="filter" type="search" placeholder="filter paths…" aria-label="Filter paths"></label>
  <button type="button" class="bf-btn" id="fold-all" title="Fold or expand every folder">fold all</button>
</div>`),
					list: raw(`<nav class="bf-tree" aria-label="File tree">${renderTree(layout.tree, layout.currentRel, layout.base, layout.summary)}</nav>
<p class="bf-note" id="tree-empty" hidden>No matches.</p>`),
					...(layout.foot === undefined ? {} : { foot: raw(layout.foot) }),
				},
				pane: {
					mainId: "main",
					label: "content",
					...(layout.mainClass === undefined ? {} : { mainClass: layout.mainClass }),
					head: raw(
						`<div class="browse-pane-head"><nav class="bf-crumbs" aria-label="Breadcrumb">${layout.breadcrumbs}</nav>${layout.facts === undefined ? "" : `<span class="bf-note browse-file-facts">${layout.facts}</span>`}</div>`,
					),
					body: raw(layout.main),
				},
			},
			tail: {
				footer: { facts: `served from ${layout.rootLabel} · ${layout.footerNote}` },
				after:
					layout.keys && layout.keys.length > 0
						? raw(`${keysSheet(layout.keys)}
<script src="${escapeHtml(layout.base)}/app.js" defer></script>`)
						: raw(`<script src="${escapeHtml(layout.base)}/app.js" defer></script>`),
			},
		}),
	);
}

/** The breadcrumb trail for a root-relative path, up to (not including) the current page. */
export function renderBreadcrumbs(rel: string, base: string): string {
	const segments = rel.split("/").filter(Boolean);
	if (segments.length === 0) return `<span aria-current="page">home</span>`;
	// The last segment is the current page, which the heading or card title names;
	// the trail stops at its parent so the name is not shown twice.
	const parts = [`<a href="${base}/browse/">home</a>`];
	let accumulated = "";
	for (const segment of segments.slice(0, -1)) {
		accumulated = accumulated ? `${accumulated}/${segment}` : segment;
		parts.push(`<a href="${base}/browse/${encodePath(accumulated)}">${escapeHtml(segment)}</a>`);
	}
	return parts.join(`<span class="bf-crumbs__sep">/</span>`);
}

function renderTree(node: TreeNode, currentRel: string, base: string, summary?: ChangeSummary): string {
	return `<ul>${renderTreeNode(node, currentRel, base, summary)}</ul>`;
}

function renderTreeNode(node: TreeNode, currentRel: string, base: string, summary?: ChangeSummary): string {
	const expanded = node.children.length > 0;
	const isDir = node.isDir;
	const spec = isDir ? FOLDER_ICON : languageOf(node.name);
	const href = hrefFor(node, base);
	const current = node.rel === currentRel ? ` aria-current="page"` : "";
	const twisty = isDir
		? `<button type="button" class="bf-tree__tw bf-tree__tw--toggle" tabindex="-1" aria-hidden="true">${expanded ? "▾" : "▸"}</button>`
		: `<span class="bf-tree__tw bf-tree__tw--spacer" aria-hidden="true"></span>`;
	const dataPath = ` data-path="${escapeHtml(node.rel)}"`;
	const name = isDir ? `${escapeHtml(node.name)}/` : escapeHtml(node.name);
	const children = expanded
		? `<ul>${node.children.map((child) => renderTreeNode(child, currentRel, base, summary)).join("")}</ul>`
		: "";
	const label = node.broken
		? `<span class="browse-broken" title="broken symbolic link">${name}</span><span class="browse-link-mark">↩</span>`
		: isDir
			? `<a href="${href}" aria-expanded="${expanded}" title="${escapeHtml(node.rel)}">${name}</a>`
			: `<a href="${href}" title="${escapeHtml(node.rel)}">${name}</a>`;
	return `<li data-open="${expanded}"><div class="bf-tree__row"${current}${dataPath}>${twisty}${iconMarkup(spec)}${label}${changeMark(summary, node.rel, isDir)}</div>${children}</li>`;
}

function renderRow(
	entry: DirEntry,
	maxThumbBytes: number,
	thumbnails: boolean,
	base: string,
	summary?: ChangeSummary,
): string {
	const spec = entry.isDir ? FOLDER_ICON : languageOf(entry.name);
	const showThumb = thumbnails && entry.isImage && !entry.broken && entry.size <= maxThumbBytes;
	const visual = showThumb
		? `<img class="bf-table__thumb" alt="" loading="lazy" decoding="async" src="${base}/raw/${encodePath(entry.rel)}">${iconMarkup(spec, true)}`
		: iconMarkup(spec);
	const name = entry.isDir ? `${escapeHtml(entry.name)}/` : escapeHtml(entry.name);
	const classes = [entry.name.startsWith(".") ? "browse-dotfile" : "", entry.isSymlink ? "browse-symlink" : ""]
		.filter(Boolean)
		.join(" ");
	const link = entry.broken
		? `<span class="browse-broken" title="broken symbolic link">${name}</span>`
		: `<a href="${hrefFor(entry, base)}" title="${escapeHtml(entry.rel)}">${name}</a>`;
	const mark = entry.isSymlink
		? `<span class="browse-link-mark" title="${entry.broken ? "broken symbolic link" : "symbolic link"}">↩</span>`
		: "";
	const attrs = `data-name="${escapeHtml(entry.name)}" data-path="${escapeHtml(entry.rel)}" data-dir="${entry.isDir ? "1" : "0"}" data-size="${entry.size}" data-mtime="${Math.round(entry.mtimeMs)}"`;
	return `<tr${classes ? ` class="${classes}"` : ""} ${attrs}><td><span class="bf-table__name">${visual}${link}${changeMark(summary, entry.rel, entry.isDir)}${mark}</span></td><td class="bf-table__size">${entry.isDir ? "—" : escapeHtml(formatSize(entry.size))}</td><td class="bf-table__when">${entry.isDir ? "—" : escapeHtml(formatDate(entry.mtimeMs))}</td></tr>`;
}

export interface DirectoryPage {
	base: string;
	rootLabel: string;
	rel: string;
	listing: Listing;
	tree: TreeNode;
	thumbnails: boolean;
	maxThumbBytes: number;
	git?: GitStatus;
	/** Changed-path index for the header chip and markers. */
	summary?: ChangeSummary;
	/** Live status chrome; omitted when the channel is off. */
	live?: LivePage;
}

/** Render a directory listing page. */
export function renderDirectoryPage(page: DirectoryPage): string {
	// At the root there is no folder name to show, so the served folder names it.
	const folderName = page.rel ? lastSegment(page.rel) : lastSegment(page.rootLabel) || "/";
	const heading = `<h1 class="bf-title browse-heading" id="page-title">${escapeHtml(folderName)}</h1>`;
	let body = `<table class="bf-table browse-listing" aria-labelledby="page-title">
<thead><tr><th scope="col" aria-sort="ascending"><button type="button" class="bf-sort" data-sort="name" title="Sort by name">Name</button></th><th scope="col" class="bf-table__size"><button type="button" class="bf-sort" data-sort="size" title="Sort by size">Size</button></th><th scope="col" class="bf-table__when"><button type="button" class="bf-sort" data-sort="mtime" title="Sort by modified time">Modified</button></th></tr></thead>
<tbody>
${page.listing.entries.map((entry) => renderRow(entry, page.maxThumbBytes, page.thumbnails, page.base, page.summary)).join("\n")}
</tbody>
</table>`;
	if (page.listing.entries.length === 0) body = `<div class="bf-empty">This folder is empty.</div>`;
	else if (page.listing.truncated)
		body += `<p class="bf-note">Showing the first ${page.listing.entries.length} of ${page.listing.total} entries.</p>`;

	return renderLayout({
		base: page.base,
		title: tabTitle("browse", page.rel || folderName),
		mainClass: "browse-page",
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: page.rel,
		breadcrumbs: renderBreadcrumbs(page.rel, page.base),
		keys: pageKeys(),
		main: `    ${heading}\n    ${body}`,
		footerNote: `${page.listing.total} entr${page.listing.total === 1 ? "y" : "ies"}`,
		git: page.git,
		summary: page.summary,
		live: page.live,
	});
}

export interface FilePage {
	base: string;
	rootLabel: string;
	rel: string;
	file: FileView;
	tree: TreeNode;
	maxFileBytes: number;
	git?: GitStatus;
	/** Show the Markdown source instead of the rendered HTML. */
	markdownRaw?: boolean;
	/** Re-emit sanitized raw HTML in rendered Markdown; `false` escapes it as text. */
	markdownHtml?: boolean;
	/** Changed-path index for the header chip and the tree markers. */
	summary?: ChangeSummary;
	/** Live status chrome; omitted when the channel is off. */
	live?: LivePage;
	/** Steps the code block's highlight pass may take; absent is the shared default, `1` is a case. */
	highlightSteps?: number;
}

/** The root-relative directory of a file, for resolving its Markdown links. */
function markdownBaseDir(rel: string): string {
	const slash = rel.lastIndexOf("/");
	return slash === -1 ? "" : rel.slice(0, slash);
}

/**
 * A code block's inner HTML, and whether the pass that drew it went plain.
 *
 * `steps` is the pass's step allowance: absent is the shared default, and a case names `1` to drive
 * the fallback a page gets instead of a render that never returns.
 */
function renderCodeLines(
	lines: string[],
	language: HighlightLanguage | undefined,
	steps: number | undefined,
): { html: string; plain: boolean } {
	const budget = createBudget(steps);
	const rendered = language ? highlightLines(lines, language, budget) : lines.map((line) => escapeHtml(line));
	const html = rendered.map((line) => `<span class="bf-code__line">${line.length > 0 ? line : " "}</span>`).join("");
	return { html, plain: budget.spent };
}

/** The shortcuts every page shares, plus whatever the page adds. */
function pageKeys(...extra: KeyHint[]): KeyHint[] {
	return [
		{ keys: "/ ⌘K", label: "Quick open a file" },
		{ keys: "-", label: "Fold or expand every folder" },
		...extra,
		{ keys: "?", label: "This sheet" },
	];
}

/** Whether the page renders lines with a number beside them: plain text, or raw Markdown. */
function numberedLines(page: FilePage): boolean {
	return page.file.kind === "text" || (page.file.kind === "markdown" && page.markdownRaw === true);
}

/** The card-head controls: Markdown mode, line wrapping, and the copy actions,
 * plus the download it keeps in the same group. */
function renderFileActions(page: FilePage, download: string): string {
	const isMarkdown = page.file.kind === "markdown";
	const rawHref = `${page.base}/raw/${encodePath(page.rel)}`;
	const viewHref = `${page.base}/view/${encodePath(page.rel)}`;
	const groups: string[] = [];
	if (isMarkdown) {
		// Two routes over one file: rendered and raw are addresses this page serves, so the strip is a
		// group of links and the one being read says so through aria-current.
		groups.push(
			tabStrip({
				mode: "links",
				id: "browse-view",
				label: "Markdown view",
				selected: page.markdownRaw ? "raw" : "rendered",
				items: [
					{ label: "rendered", value: "rendered", href: viewHref },
					{ label: "raw", value: "raw", href: `${viewHref}?raw=1` },
				],
			}),
		);
	}
	if (numberedLines(page)) {
		groups.push(
			`<button type="button" class="bf-btn" id="wrap-toggle" aria-pressed="false" title="Toggle line wrapping">wrap</button>`,
		);
	}
	if (page.file.kind === "text" || isMarkdown) {
		groups.push(
			`<button type="button" class="bf-btn" data-copy="content" data-href="${escapeHtml(rawHref)}" title="Copy the file contents">copy contents</button>`,
		);
	}
	groups.push(
		`<button type="button" class="bf-btn" data-copy="path" data-value="${escapeHtml(page.rel)}" title="Copy the root-relative path">copy path</button>`,
	);
	if (numberedLines(page)) {
		groups.push(
			`<button type="button" class="bf-btn" id="copy-reference" disabled title="Select lines in the file first">copy reference</button>`,
		);
	}
	return `<span class="browse-head-actions">${groups.join("")}${download}</span>`;
}

/** Render a file page (text, Markdown, image, binary, or over-size). */
export function renderFilePage(page: FilePage): string {
	const name = page.rel.slice(page.rel.lastIndexOf("/") + 1);
	const spec = languageOf(name);
	const language = page.file.kind === "text" ? detectLanguage(name) : undefined;
	// Text is always served as octet-stream, so the response type says nothing about the file; the
	// language label, size, and date are the useful metadata.
	const meta = `${spec.label} · ${formatSize(page.file.size)} · ${formatDate(page.file.mtimeMs)}`;
	const download = `<a class="bf-btn" href="${page.base}/raw/${encodePath(page.rel)}" download>download</a>`;
	// A document states its facts on the pane's head, so its record says the name and nothing twice;
	// an image or a binary has no facts row, so the meta line is the only place they are said.
	const documented = page.file.kind === "text" || page.file.kind === "markdown";
	const metaLine = documented ? "" : `<span class="bf-record__meta">${escapeHtml(meta)}</span>`;
	const head = `<div class="bf-record__head">${iconMarkup(spec)}<h1 class="bf-record__title">${escapeHtml(name)}</h1>${metaLine}<span class="bf-spacer"></span>${renderFileActions(page, download)}</div>`;

	const isMarkdown = page.file.kind === "markdown";
	const rendered = isMarkdown && !page.markdownRaw;
	const numbered = numberedLines(page);
	const keys = pageKeys(
		...(isMarkdown ? [{ keys: "r", label: "Toggle rendered and raw" }] : []),
		...(numbered ? [{ keys: "u", label: "Toggle line wrapping" }] : []),
		...(numbered ? [{ keys: "y", label: "Copy a reference to the selected lines" }] : []),
	);

	let content: string;
	const notes: string[] = [];
	// The rail's outline comes from the pass that writes the headings' ids, so a link and its target
	// cannot disagree; a source page renders no headings and gets the facts alone.
	let headings: readonly MarkdownHeading[] = [];
	if (page.file.kind === "text" || page.file.kind === "markdown") {
		if (page.file.kind === "markdown" && !page.markdownRaw) {
			const document = renderMarkdownDocument(page.file.lines.join("\n"), markdownBaseDir(page.rel), {
				html: page.markdownHtml !== false,
				base: page.base,
			});
			headings = document.headings;
			content = `<article class="bf-md">${document.html}</article>`;
		} else {
			const code = renderCodeLines(page.file.lines, language, page.highlightSteps);
			content = `<pre class="bf-code bf-code--numbered" data-path="${escapeHtml(page.rel)}"><code>${code.html}</code></pre>`;
			if (code.plain) notes.push(HIGHLIGHT_PLAIN_NOTE);
		}
		if (page.file.truncated)
			notes.push(`Showing the first ${page.file.lines.length} of ${page.file.totalLines} lines.`);
	} else if (page.file.kind === "image") {
		content = `<div class="bf-media"><img src="${page.base}/raw/${encodePath(page.rel)}" alt="${escapeHtml(name)}"></div>`;
	} else if (page.file.kind === "tooLarge") {
		content = `<div class="bf-empty"><p class="bf-empty__title">File is ${escapeHtml(formatSize(page.file.size))}.</p><p class="bf-empty__sub">Larger than the ${escapeHtml(formatSize(page.maxFileBytes))} inline limit.</p>${download}</div>`;
	} else {
		content = `<div class="bf-empty"><p class="bf-empty__title">Looks like a binary file.</p><p class="bf-empty__sub">${escapeHtml(formatSize(page.file.size))} · ${escapeHtml(page.file.mime)}</p>${download}</div>`;
	}

	// The facts the pane's head states, in the page's own words. A file read as lines states how
	// many; an image or a binary has no line count to state.
	const lineCount = page.file.kind === "text" || page.file.kind === "markdown" ? page.file.totalLines : undefined;
	const facts: RailFacts = {
		kind: spec.label,
		size: formatSize(page.file.size),
		...(lineCount === undefined ? {} : { lines: lineCount }),
		when: formatDate(page.file.mtimeMs),
		changed: isChanged(page.summary, page.rel, false),
	};
	// A page with no document to outline — an image, a binary, an oversize file — says its whole story
	// in the empty state, so it states no facts twice and has no foot.
	const foot = documented ? renderFileOutline(headings) : undefined;

	return renderLayout({
		base: page.base,
		title: tabTitle("browse", page.rel),
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: page.rel,
		breadcrumbs: renderBreadcrumbs(page.rel, page.base),
		mainClass: rendered ? "browse-page browse-measure browse-doc" : "browse-page browse-doc browse-doc--code",
		keys,
		...(foot === undefined ? {} : { foot }),
		...(documented ? { facts: renderFileFacts(facts) } : {}),
		main: `<div class="bf-record">${head}${content}</div>\n    ${notes.map((note) => `<p class="bf-note">${escapeHtml(note)}</p>`).join("\n    ")}`,
		footerNote: page.rel,
		git: page.git,
		summary: page.summary,
		live: page.live,
	});
}

export interface ErrorPage {
	base: string;
	rootLabel: string;
	status: number;
	message: string;
	tree: TreeNode;
	git?: GitStatus;
	/** Live status chrome; omitted when the channel is off. */
	live?: LivePage;
}

/** Render a status/error page with the same chrome. */
export function renderErrorPage(page: ErrorPage): string {
	return renderLayout({
		base: page.base,
		title: tabTitle("browse", String(page.status)),
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: "",
		breadcrumbs: renderBreadcrumbs("", page.base),
		mainClass: "browse-page",
		main: `    <div class="bf-empty"><div class="bf-empty__code">${page.status}</div><p class="bf-empty__title">${escapeHtml(page.message)}</p><p class="bf-empty__sub"><a href="${page.base}/browse/">back to the served folder</a></p></div>`,
		footerNote: "error",
		git: page.git,
		live: page.live,
	});
}
