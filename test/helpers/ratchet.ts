/**
 * The one ratchet: a table whose entries may only fall, and the three questions every budget asks.
 *
 * The repository held four of these — the module line bar, the directory fan-out bar, the suite
 * ledger and the per-entry registration budget — as four implementations, each with its own scan and
 * its own comparison. The scan stays with its consumer, because it reads that consumer's tree; the
 * comparison lives here, so a consumer states a bar and a table and nothing else.
 *
 * Two modes, because the tree holds two kinds of row. `exact` is a named height: a line gained and a
 * line lost are both drift, which is what makes a row an exact promise rather than headroom.
 * `atMost` is a budget: a shrink is legal and only a rise fails. Neither is a shelf — a key exactly
 * on the bar passes — so no trim has a reason to stop one line short of a bar to stay clear of it.
 */

/** One named height: what it is, how tall it may stand, and the reason it is named at all. */
export interface Row {
	/** The key its consumer's scan answers: a module, a directory, a suite or an entry name. */
	readonly key: string;
	/** The height the row stands at — exact under `exact`, a ceiling under `atMost`. */
	readonly height: number;
	/** The sentence a reviewer reads when the row is argued; absent where the bar is its own reason. */
	readonly why?: string;
}

/** How a row's height is read: a named height in both directions, or a budget only a rise fails. */
export type Mode = "exact" | "atMost";

/** What a scan found, by key. A key the tree no longer holds is absent, which makes its row stale. */
export type Heights = ReadonlyMap<string, number>;

/** Rows from a table of counts, which is what a table with no reason per row is. */
export function rowsFrom(named: Readonly<Record<string, number>>): Row[] {
	return Object.entries(named).map(([key, height]) => ({ key, height }));
}

/** Keys over `bar` that no row names: the table is the exemption, so silence means the key must fit. */
export function over(rows: readonly Row[], heights: Heights, bar: number): string[] {
	const named = new Set(rows.map((row) => row.key));
	return [...heights].filter(([key, height]) => height > bar && !named.has(key)).map(([key]) => key);
}

/**
 * Rows that disagree with the tree: either direction under `exact`, a rise alone under `atMost`.
 *
 * A key the scan no longer holds disagrees in both modes, so a row whose module, directory or suite
 * is gone is reported here as well as by `stale` — the two are one failure written twice, not two.
 */
export function drifted(rows: readonly Row[], heights: Heights, mode: Mode): string[] {
	return rows
		.filter((row) => {
			const height = heights.get(row.key);
			if (height === undefined) return true;
			return mode === "exact" ? height !== row.height : height > row.height;
		})
		.map((row) => row.key);
}

/** Rows outliving their reason: a key the tree no longer holds, or one back at or under the bar. */
export function stale(rows: readonly Row[], heights: Heights, bar: number): string[] {
	return rows
		.filter((row) => {
			const height = heights.get(row.key);
			return height === undefined || height <= bar;
		})
		.map((row) => row.key);
}

/** The rows' total, for the table that states a ceiling above it. */
export function total(rows: readonly Row[]): number {
	return rows.reduce((sum, row) => sum + row.height, 0);
}
