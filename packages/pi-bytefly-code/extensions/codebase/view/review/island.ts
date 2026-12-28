/**
 * The review page's island contract, shared by the server renderer and the browser client.
 *
 * One shape for the JSON payload written into `#rv-data`, so a field the page starts sending reaches
 * the client's typed readers instead of drifting between two declarations. The client reads the
 * payload through a partial view because a browser tab may arrive with fewer facts in tests; the
 * server always writes the full object.
 */

import type { ReviewComment } from "../../comment/store.ts";
import type { ReviewPreset, ReviewScope } from "../../diff/scope.ts";

/** One comment as the page carries it: the stored record, with `at` optional for client fixtures. */
export type IslandComment = Omit<ReviewComment, "at"> & { at?: number };

/** The limits the client enforces locally; the server's stored cap rides along as an optional fact. */
export interface ReviewLimits {
	comments?: number;
	body: number;
	quote: number;
}

/** The one payload written into `#rv-data` and read by the review client. */
export interface IslandData {
	/** The view's base inside the page, `/code/review`, as the page's own script reads it. */
	base: string;
	/** The page's write credential. */
	token: string;
	/** The review's id, or `""` before the first write. */
	id: string;
	scope: ReviewScope;
	/** The preset naming that scope, when one does. */
	preset?: ReviewPreset;
	rev: string;
	label: string;
	comments: IslandComment[];
	reviewed: string[];
	/**
	 * How many files the scope holds — not how many this page draws. A focused page renders one
	 * file and still speaks for the whole scope, so the count cannot come from the rail's rows.
	 */
	files: number;
	limits: ReviewLimits;
	/** The width the rail folds at, which is also where the page wraps unless the reader said no. */
	narrow: number;
	/** The footer's first clause, built from whatever commits the snapshot holds. */
	comparison: string;
}
