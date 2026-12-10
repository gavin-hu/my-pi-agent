/**
 * The page's views, as one table.
 *
 * Each row is what a view is: the id its tab title and its route prefix carry, the word a
 * switch would print, the key a reader types to reach it, and the script the page serves for
 * it. Today the two routers take their prefix from here and the two page titles take their id;
 * the shell that draws one frame for both (and a third row, for the graph) reads the rest.
 *
 * Literals only — no imports — so a router can reach this without pulling a drawing in with it.
 */

/** One view of the codebase page. */
export interface View {
	/** The id a tab title and a route prefix are built from. */
	id: "browse" | "review";
	/** The word a view switch prints. */
	label: string;
	/** The prefix the view mounts on the session's one port. */
	prefix: string;
	/** The key a reader types to reach this view. */
	key: string;
	/** The script the page serves for this view. */
	client: string;
}

export const BROWSE: View = {
	id: "browse",
	label: "Browse",
	prefix: "/files",
	key: "browse",
	client: "/app.js",
};

export const REVIEW: View = {
	id: "review",
	label: "Review",
	prefix: "/review",
	key: "review",
	client: "/client.js",
};

/** Every view, in the order a switch would draw them. */
export const VIEWS: readonly View[] = [BROWSE, REVIEW];
