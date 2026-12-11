/**
 * The codebase page and its views, as one table.
 *
 * There is one page — `/codebase` — and the rows here are the views it draws. Each row is what a
 * view is: the id its tab title and its script's name carry, the word a switch would print, the
 * path it answers under inside the page, the prefix it used to be mounted on (every link of those
 * lands on the page through a `302`), the key a reader types to reach it, and the script the page
 * serves for it. Today the two routers take their paths from here and the two page titles take
 * their id; the shell that draws one frame for both (and a third row, for the graph) reads the rest.
 *
 * Literals only — no imports — so a router can reach this without pulling a drawing in with it.
 */

/** The one page both views are drawn on. */
export const CODEBASE = {
	/** The id the page's tab title and its stream carry. */
	id: "codebase",
	/** The word the page prints when it names itself. */
	label: "Codebase",
	/** The prefix the page mounts on the session's one port. */
	prefix: "/codebase",
} as const;

/**
 * The one script the frame loads before paint: the landing decision.
 *
 * A path rather than a drawing, so it lives here with the page's other literals — the frame writes
 * the tag and the router serves the file, and neither has to know the other's module.
 */
export const LANDING_PATH = "/landing.js";

/** One view of the codebase page. */
export interface View {
	/** The id a tab title and a script's name are built from. */
	id: "browse" | "review";
	/** The word a view switch prints. */
	label: string;
	/** The path this view answers under, inside the page's prefix: `""` for the tree. */
	path: string;
	/** The prefix this view was mounted on before the page had one address; it answers `302` now. */
	legacy: string;
	/** The key a reader types to reach this view. */
	key: string;
	/** The script the page serves for this view, inside the page's prefix. */
	client: string;
}

/** The tree: the page's root, and the view every other one sits beside. */
export const BROWSE: View = {
	id: "browse",
	label: "Browse",
	path: "",
	legacy: "/files",
	key: "browse",
	client: "/browse.js",
};

/** The diff: the page's `review` namespace, id and token in the path. */
export const REVIEW: View = {
	id: "review",
	label: "Review",
	path: "review",
	legacy: "/review",
	key: "review",
	client: "/review.js",
};

/** Every view, in the order a switch would draw them. */
export const VIEWS: readonly View[] = [BROWSE, REVIEW];

/**
 * The width below which the page folds its rail above the pane.
 *
 * One number for both views, and the wider of the two the drawings had: a diff is read across, so
 * the review's 900 wins over the tree's 860. It is the page's, not a view's — the rail folds once.
 */
export const CODEBASE_NARROW_PX = 900;

/**
 * Where a view answers, and one path under it: `/codebase` for the tree, `/codebase/review/<id>`
 * for a review. `rest` is a path already built for the view — this only names the front of it, so
 * a caller never joins a prefix by hand and the aliases translate against the same rule.
 */
export function viewHref(view: View, rest = ""): string {
	const base = view.path === "" ? CODEBASE.prefix : `${CODEBASE.prefix}/${view.path}`;
	const tail = rest.replace(/^\/+/, "");
	return tail === "" ? base : `${base}/${tail}`;
}

/**
 * The address of a file's diff: the crossing from the tree to the drawing that reads it.
 *
 * It names the file in the query rather than in the path, because a review's page is one page for
 * the comparison and `file=` is how that page narrows to one file without minting a second review.
 * A `line` rides along too, so the crossing lands where the reader was looking.
 */
export function diffHref(rel: string, line?: number): string {
	const query = new URLSearchParams({ file: rel });
	if (line !== undefined && line > 0) query.set("line", String(line));
	return `${viewHref(REVIEW, "new")}?${query.toString()}`;
}

/**
 * The address of a view's script: the page's prefix and the row's `client`, because a script belongs
 * to the page that serves it rather than to the view's namespace — the diff's page and its file
 * view are one drawing, and `/review.js` sits beside `/codebase/review` rather than inside it.
 */
export function clientHref(view: View): string {
	return `${CODEBASE.prefix}${view.client}`;
}
