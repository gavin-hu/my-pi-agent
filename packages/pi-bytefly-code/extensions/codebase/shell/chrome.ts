/**
 * The header chrome for the browse pages.
 *
 * The chips the toolbar carries — the git branch, the change totals, the live
 * connection state — and the footer's live line. Everything here is pure string
 * building over an escaped view model: a branch name, a count, and a status word
 * are all text a repository can choose, so each one crosses `escapeHtml` before
 * it reaches the page. The page shell and the page bodies stay in `html.ts`.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { chip, liveChip, reloadChip } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import type { GitStatus } from "../diff/repo.ts";
import type { ChangeIndex } from "../transport/browse/live.ts";
import { escaped } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

/** The header's git chip: the branch, or the detached head; changes are the changes chip's job. */
export function renderGit(git: GitStatus | undefined): string {
	if (!git) return "";
	const name = git.branch ?? git.head;
	if (!name) return "";
	const glyph = git.branch ? GLYPHS.branch : GLYPHS.detached;
	const aria = git.branch ? `git branch ${git.branch}` : `git detached at ${git.head ?? ""}`;
	return chip({
		label: name,
		icon: escaped(glyph),
		className: "browse-git",
		attrs: { title: aria, "aria-label": aria },
	});
}

/** The live chrome a page renders: how often its stream is sent a frame, and what it drew. */
export interface LivePage {
	intervalMs: number;
	/** Root-relative path the page drew: the file it rendered, or the folder it listed. */
	path?: string;
	/** The identity of that path, which the reload control compares against the disk. */
	rev?: string;
}

/**
 * The header's live chrome: the connection chip, and the reload control the client reveals
 * once the page stops being true — the path it drew changed on disk, or the stream it reads
 * has gone. Both start hidden, so a page with JS off — or with live status disabled — never
 * shows a state or a control it cannot keep true.
 *
 * The chip is not a live region: the header is where a reader looks for the page's state, and
 * its tooltip is where the server's own accounting of the stream (`up 2m 14s · 37 requests`)
 * is read, since the footer carries the page's facts and nothing else.
 */
export function renderLiveChrome(live: LivePage | undefined): string {
	if (!live) return "";
	const identity: Record<string, string> =
		live.rev === undefined ? {} : { "data-path": live.path ?? "", "data-rev": live.rev };
	return (
		liveChip({
			id: "live-state",
			label: "connecting",
			title: "Live status from the browse server",
			hidden: true,
			attrs: { "data-interval": String(live.intervalMs), ...identity },
		}) + reloadChip({ title: "This page changed on disk" })
	);
}

/**
 * The header's changes chip: the uncommitted change count and its totals, and the crossing into the
 * diff that counts them.
 *
 * The chip was a count and not a way anywhere, because the review page had its own address. It is
 * one page now, and the chip is the tree's own crossing to the drawing that reads the same change —
 * drawn only where there is a change to read: a count of zero renders no address, which is the
 * page's rule for every crossing. With live status on, a hidden shell is always rendered so the chip
 * can appear and disappear as the working tree changes without the client inserting elements.
 */
export function renderChanges(summary: ChangeIndex | undefined, live: LivePage | undefined, diff: string): string {
	const count = summary?.count ?? 0;
	if (count <= 0) {
		return live ? `<span class="bf-tag browse-changes" id="browse-changes" hidden></span>` : "";
	}
	const label = plural(count, "change");
	const insertions = summary?.insertions ?? 0;
	const deletions = summary?.deletions ?? 0;
	const totals =
		insertions + deletions > 0
			? ` <span class="browse-changes__totals"><span class="browse-diff-add">+${insertions}</span> <span class="browse-diff-del">−${deletions}</span></span>`
			: "";
	const aria = `${label} against HEAD${insertions + deletions > 0 ? `, ${insertions} insertions and ${deletions} deletions` : ""}`;
	return `<a class="bf-tag browse-changes" id="browse-changes" href="${escapeHtml(diff)}" aria-label="${escapeHtml(aria)}"><span class="browse-changes__dot" aria-hidden="true">●</span>${escapeHtml(label)}${totals}</a>`;
}
