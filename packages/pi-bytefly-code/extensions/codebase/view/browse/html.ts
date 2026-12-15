/**
 * HTML rendering for the browse pages.
 *
 * Pure string building: the router reads the filesystem and hands these
 * renderers plain view models. Everything user-controlled is escaped, links are
 * percent-encoded per segment, and the only script is the same-origin
 * `/app.js`. The shared Bytefly shell and components come from `lib/web`, and
 * the page-only `browse-*` rules from `styles.ts`.
 */

import { type KeyHint, tabTitle } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import { BROWSE, REVIEW, diffHref, viewHref, type View } from "../../shell/views.ts";
import { renderFileBody } from "../../page/file.ts";
import { renderPage, type PageView } from "../../shell/page.ts";
import { railRow as railRowOf } from "../../shell/rail.ts";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { sheetFor } from "../../shell/keys.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { renderChanges, renderGit, renderLiveChrome, type LivePage } from "../../shell/chrome.ts";
import { type DirEntry, type FileView, type Listing, type TreeNode } from "../../tree/files.ts";
import { formatSize } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lastSegment } from "@gavin-hu/pi-bytefly/lib/base/path.ts";

import type { GitStatus } from "../../diff/repo.ts";
import type { ChangeIndex } from "../../transport/browse/live.ts";
import { HIGHLIGHT_PLAIN_NOTE } from "@gavin-hu/pi-bytefly/lib/base/highlight-scan.ts";
import { FOLDER_ICON, iconHref, languageOf, SPRITE, type IconSpec } from "./icons.ts";
import { renderMarkdownDocument } from "./markdown.ts";
import { encodePath } from "../../tree/paths.ts";
import { BROWSE_CSS } from "./styles.ts";
import { wrapButton } from "../wrap.ts";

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

/**
 * The tree's door for a folder: what this page's own end of the switch leads to.
 *
 * The tree is a place a reader stands in, so the way back to it is the folder holding the page — a
 * reader who leaves for the diff and presses Browse again lands on the listing they were reading,
 * not at the root (#1640). `rel` is the folder itself, `""` for the served root.
 */
function browseDoor(base: string, rel: string): string {
	return rel === "" ? `${base}/browse` : `${base}/browse/${encodePath(rel)}`;
}

interface Layout {
	/** The prefix this page answers under, `/code` for the shipped page; `""` for the origin's root. */
	base: string;
	title: string;
	rootLabel: string;
	tree: TreeNode;
	currentRel: string;
	main: string;
	/** The address this page's own end of the switch leads to: the folder the reader is in. */
	switchTo?: Partial<Record<View["id"], string>>;
	/** One row above the document, inside the pane: the file's path and its facts. */
	paneHead?: string;
	footerNote: string;
	/** Extra classes on `main`, for page-scoped rules. */
	mainClass?: string;
	/** Markup at the control row's right end, for a view whose actions ride the row rather than a card. */
	controlsRight?: string;
	/** Rows for the `?` keyboard sheet; omitted when the page has no shortcuts. */
	keys?: KeyHint[];
	git?: GitStatus;
	/** Changed-path index for the header chip and the tree markers; omitted when clean. */
	summary?: ChangeSummary;
	/** Live status chrome; omitted when the channel is off. */
	live?: LivePage;
}

/**
 * The tree's page, as the frame consumes it: what it is about, how it says so, and what it draws.
 *
 * The tree used to assemble its own envelope — its head, its rail, its tail — beside a diff that did
 * the same. It says what it is about now, and `shell/page.ts` says where that goes: one frame, one
 * switch, one keys sheet for both drawings.
 */
const BROWSE_PAGE: PageView<Layout> = {
	id: BROWSE.id,
	// The tree's control row keeps its own gutter: the quick open is one control, and the row it rides
	// is the page's.
	controlsClass: "browse-bar",
	// One heading a page, naming what is on screen: the pane draws it (the folder, or the file), so the
	// frame writes none — a second `h1` above the shell named the root instead (#1640).
	heading: () => raw(""),
	subject: (layout) => ({ label: layout.rootLabel, title: layout.rootLabel }),
	facts: (layout) =>
		raw(`${renderGit(layout.git)}
    ${renderChanges(layout.summary, layout.live, viewHref(REVIEW))}
    ${renderLiveChrome(layout.live)}`),
	controls: (layout) =>
		raw(`<div class="bf-app__group">
    <button type="button" class="bf-field bf-field--button" id="quick-open" aria-haspopup="dialog" aria-expanded="false"><span>quick open</span><kbd class="bf-kbd">/</kbd></button>
  </div>${layout.controlsRight ?? ""}`),
	// The icon sprite, the copy status and the no-script rules must precede the shell.
	before: () =>
		raw(`<p class="sr-only" id="copy-status" role="status" aria-live="polite"></p>
<noscript><style>.bf-field{display:none}.browse-bar{display:none}.bf-tree__tw--toggle{visibility:hidden}.bf-btn{display:none}th .bf-sort{pointer-events:none;cursor:default}</style></noscript>
${SPRITE}`),
	rail: (layout) => ({
		label: "File tree",
		summary: raw("Files"),
		// The fold-all control lives in the rail's foot: the box that does not scroll away is where a
		// control over the whole list belongs, and the row it used to ride is a link now. The frame draws
		// the foot's box; this passes what sits in it.
		foot: raw(foldAllControl()),
		list: raw(
			`<nav class="bf-tree" aria-label="File tree">${renderTree(layout.tree, layout.currentRel, layout.base, layout.summary)}</nav>`,
		),
	}),
	pane: (layout) => ({
		mainId: "main",
		label: "content",
		...(layout.mainClass === undefined ? {} : { mainClass: layout.mainClass }),
		...(layout.paneHead === undefined ? {} : { head: raw(layout.paneHead) }),
		body: raw(layout.main),
	}),
	// The footer is text, not markup: the frame escapes it once, so a view that escaped it too would
	// print `&amp;lt;` where it meant `<`.
	footer: (layout) => raw(`served from ${layout.rootLabel} · ${layout.footerNote}`),
	tail: (layout) => raw(`<script src="${escapeHtml(layout.base)}${BROWSE.client}" defer></script>`),
};

/** A full page: one rail, one pane, and the page's own lead and tail. */
function renderLayout(layout: Layout): string {
	return String(
		renderPage(BROWSE_PAGE, layout, {
			title: layout.title,
			base: layout.base,
			css: BROWSE_CSS,
			keys: layout.keys ?? sheetFor(BROWSE.id),
			...(layout.summary === undefined ? {} : { changed: layout.summary.count }),
			...(layout.switchTo === undefined ? {} : { switchTo: layout.switchTo }),
		}),
	);
}

function renderTree(node: TreeNode, currentRel: string, base: string, summary?: ChangeSummary): string {
	return `<ul>${renderTreeNode(node, currentRel, base, summary)}</ul>`;
}

/**
 * The tree's one control, in the rail's foot.
 *
 * The rail's foot is the box that does not scroll away, which is what a control over the whole list
 * wants. It used to ride the root's row, where it was a button in a row of links and the root's row
 * was the only one that carried it; the foot is the shell's own place for exactly this.
 */
function foldAllControl(): string {
	return `<button type="button" class="bf-btn bf-tree__fold" id="fold-all" title="Fold or expand every folder">fold all</button>`;
}

function renderTreeNode(node: TreeNode, currentRel: string, base: string, summary?: ChangeSummary): string {
	const expanded = node.children.length > 0;
	const isDir = node.isDir;
	const spec = isDir ? FOLDER_ICON : languageOf(node.name);
	const twisty = isDir
		? `<button type="button" class="bf-tree__tw bf-tree__tw--toggle" tabindex="-1" aria-hidden="true">${expanded ? "▾" : "▸"}</button>`
		: `<span class="bf-tree__tw bf-tree__tw--spacer" aria-hidden="true"></span>`;
	const children = expanded
		? `<ul>${node.children.map((child) => renderTreeNode(child, currentRel, base, summary)).join("")}</ul>`
		: "";
	// The row is the shell's: one anchor, four cells, two shapes. What the tree fills is its own — the
	// sprite glyph in the mark, the changed dot as the note, the folder's slash on its name — and the
	// fold button sits beside the anchor rather than inside it, because a row is one link.
	const row = railRowOf({
		path: node.rel,
		kind: isDir ? "dir" : "file",
		mark: "",
		markHtml: raw(iconMarkup(spec)),
		name: isDir ? `${node.name}/` : node.name,
		href: hrefFor(node, base),
		...(isDir ? { open: expanded, expanded } : {}),
		...(node.rel === currentRel ? { current: true } : {}),
		note: node.rel,
		...(node.broken
			? { notes: "broken symbolic link" }
			: changeMark(summary, node.rel, isDir) === ""
				? {}
				: { notesHtml: raw(changeMark(summary, node.rel, isDir)) }),
	});
	return `<li data-open="${expanded}">${twisty}${String(row)}${children}</li>`;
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
		title: tabTitle(BROWSE.id, page.rel || folderName),
		mainClass: "browse-page",
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: page.rel,
		keys: pageKeys(),
		main: `    ${heading}\n    ${body}`,
		footerNote: `${page.listing.total} entr${page.listing.total === 1 ? "y" : "ies"}`,
		git: page.git,
		summary: page.summary,
		live: page.live,
		switchTo: { browse: browseDoor(page.base, page.rel) },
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

/**
 * The card head's one disclosure: the actions a reader asks for once rather than on every visit.
 *
 * A `<details>` opens with no script, so the control is there before the client loads; the client
 * only teaches it to close. The items keep the ids and attributes the client binds to, so folding
 * the row into a menu is a change of position and of nothing else.
 */
function moreActions(items: string[]): string {
	return `<details class="browse-menu" id="file-menu"><summary class="bf-btn bf-btn--icon browse-menu__trigger" id="file-menu-trigger" title="More file actions" aria-label="More file actions">⋯</summary><div class="browse-menu__list">${items.join("")}</div></details>`;
}

/**
 * The card-head controls: the two a reader switches mode with ride the row, and the four an action
 * — the two copies, the reference, the download — sit in one menu, so the row stays the width of
 * a control or two beside the file's name.
 */
function renderFileActions(page: FilePage, download: string, wrap: boolean): string {
	const isMarkdown = page.file.kind === "markdown";
	const rawHref = `${page.base}/raw/${encodePath(page.rel)}`;
	const viewHref = `${page.base}/view/${encodePath(page.rel)}`;
	const row: string[] = [];
	const items: string[] = [];
	if (isMarkdown) {
		// Two routes over one file: rendered and raw are addresses this page serves, so the strip is a
		// group of links and the one being read says so through aria-current.
		row.push(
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
	if (numberedLines(page)) row.push(wrapButton({ id: "wrap-toggle", pressed: wrap }));
	if (page.file.kind === "text" || isMarkdown) {
		items.push(
			`<button type="button" class="bf-btn" data-copy="content" data-href="${escapeHtml(rawHref)}" title="Copy the file contents">copy contents</button>`,
		);
	}
	items.push(
		`<button type="button" class="bf-btn" data-copy="path" data-value="${escapeHtml(page.rel)}" title="Copy the root-relative path">copy path</button>`,
	);
	if (numberedLines(page)) {
		items.push(
			`<button type="button" class="bf-btn" id="copy-reference" disabled title="Select lines in the file first">copy reference</button>`,
		);
	}
	items.push(download);
	// The crossing to the diff, drawn only where the diff holds the file: the page carries the change
	// index the tree is marked from, so a file it does not name has no diff to open. A link is never
	// rendered without a target — the whole point of the index is that it knows.
	if (isChanged(page.summary, page.rel, false)) {
		items.push(
			`<a class="bf-btn" id="view-diff" href="${escapeHtml(diffHref(page.rel))}" title="Open this file in the review">view diff</a>`,
		);
	}
	return `<span class="browse-head-actions">${row.join("")}${moreActions(items)}</span>`;
}

/** Render a file page (text, Markdown, image, binary, or over-size). */
export function renderFilePage(page: FilePage): string {
	const slash = page.rel.lastIndexOf("/");
	const dir = slash === -1 ? "" : page.rel.slice(0, slash + 1);
	const name = page.rel.slice(slash + 1);
	const spec = languageOf(name);
	// Text is always served as octet-stream, so the response type says nothing about the file; the
	// language label, size, and date are the useful metadata.
	const meta = `${spec.label} · ${formatSize(page.file.size)} · ${formatDate(page.file.mtimeMs)}`;
	const download = `<a class="bf-btn" href="${page.base}/raw/${encodePath(page.rel)}" download>download</a>`;
	// The panel's mode, chosen once: the body draws it and the button wears it, so the control and the
	// lines can never disagree. A file reads across the pane, so wrapped is the answer a first visit
	// gets; the reader's stored choice replaces it, in the client.
	const wrap = true;
	// The pane's row states the file once: where it is, then what it is. The card below is the record —
	// its icon, its name and the actions — so the facts are not said again there, and a deep path is a
	// line a reader reads instead of the tree's title attribute. Every folder in the path is a page this
	// server answers, so each level is its own crumb; the name is the leaf, and the leaf is the one part
	// that is not a link. The crumbs wear the link colour and the name wears the ink, so the row says
	// which parts move without a second label.
	let trail = "";
	const crumbs = (dir ? dir.slice(0, -1).split("/") : [])
		.map((part) => {
			trail = trail ? `${trail}/${part}` : part;
			return `<a href="${page.base}/browse/${encodePath(trail)}" title="${escapeHtml(`Browse ${trail}/`)}">${escapeHtml(part)}/</a>`;
		})
		.join("");
	const isMarkdown = page.file.kind === "markdown";
	const rendered = isMarkdown && !page.markdownRaw;
	const pathSpan = `<span class="browse-content-head__path" title="${escapeHtml(page.rel)}"><span class="browse-content-head__dir">${crumbs}</span><span class="browse-content-head__name">${escapeHtml(name)}</span></span>`;
	// A Markdown page owns no card: its path row is the page's one h1 on the pane's head, and the
	// pair of drawings read the same shape. Other files keep the content head as a plain row and the
	// record card's own title as their heading.
	const contentHead = isMarkdown
		? `<div class="browse-content-head"><h1 class="browse-content-head__title">${pathSpan}</h1><span class="bf-record__meta">${escapeHtml(meta)}</span></div>`
		: `<p class="browse-content-head">${pathSpan}<span class="bf-record__meta">${escapeHtml(meta)}</span></p>`;
	const head = isMarkdown
		? ""
		: `<div class="bf-record__head">${iconMarkup(spec)}<h1 class="bf-record__title">${escapeHtml(name)}</h1><span class="bf-spacer"></span>${renderFileActions(page, download, wrap)}</div>`;
	// Markdown's actions ride the control row's right end, the plan review's own arrangement; every
	// other file keeps them in its card head.
	const controlsRight = isMarkdown
		? `<div class="bf-app__actions">${renderFileActions(page, download, wrap)}</div>`
		: undefined;
	const numbered = numberedLines(page);
	const keys = pageKeys(
		...(isMarkdown ? [{ keys: "r", label: "Toggle rendered and raw" }] : []),
		...(numbered ? [{ keys: "u", label: "Toggle line wrapping" }] : []),
		...(numbered ? [{ keys: "y", label: "Copy a reference to the selected lines" }] : []),
	);

	let content: string;
	const notes: string[] = [];
	if (page.file.kind === "text" || page.file.kind === "markdown") {
		if (page.file.kind === "markdown" && !page.markdownRaw) {
			const document = renderMarkdownDocument(page.file.lines.join("\n"), markdownBaseDir(page.rel), {
				html: page.markdownHtml !== false,
				base: page.base,
			});
			content = `<article class="bf-md">${document.html}</article>`;
		} else {
			const code = renderFileBody({ rel: page.rel, lines: page.file.lines }, { steps: page.highlightSteps, wrap });
			content = code.html;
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

	const notesHtml = notes.map((note) => `<p class="bf-note">${escapeHtml(note)}</p>`).join("\n    ");
	// Markdown rests straight on the canvas: no record card, no head row. Other files keep the card.
	const main = isMarkdown
		? `${content}${notesHtml === "" ? "" : `\n    ${notesHtml}`}`
		: `<div class="bf-record">${head}${content}</div>\n    ${notesHtml}`;
	const mainClass = isMarkdown
		? `browse-page ${rendered ? "browse-measure " : ""}browse-file browse-markdown`
		: rendered
			? "browse-page browse-measure browse-file"
			: "browse-page browse-file";
	// The facts the pane's row states, in the page's own words, and nothing twice.
	return renderLayout({
		base: page.base,
		title: tabTitle(BROWSE.id, page.rel),
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: page.rel,
		mainClass,
		...(controlsRight === undefined ? {} : { controlsRight }),
		paneHead: contentHead,
		keys,
		main,
		footerNote: page.rel,
		git: page.git,
		summary: page.summary,
		live: page.live,
		switchTo: { browse: browseDoor(page.base, dir === "" ? "" : dir.slice(0, -1)) },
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
		title: tabTitle(BROWSE.id, String(page.status)),
		rootLabel: page.rootLabel,
		tree: page.tree,
		currentRel: "",
		mainClass: "browse-page",
		main: `    <div class="bf-empty"><div class="bf-empty__code">${page.status}</div><h1 class="bf-empty__title">${escapeHtml(page.message)}</h1><p class="bf-empty__sub"><a href="${page.base}/browse/">back to the served folder</a></p></div>`,
		footerNote: "error",
		git: page.git,
		live: page.live,
	});
}
