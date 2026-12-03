/**
 * The one seeded generator the property tier shares.
 *
 * Deterministic by construction: `rng(seed)` is a mulberry32 sequence, so a failing case that prints
 * its seed can be re-run exactly. A property resting on `Math.random` could not be reported from CI
 * at all — its failure would be a story rather than an input, and the next run would not repeat it.
 *
 * Value-only: no module state, and the sequence depends on the seed alone.
 */

/**
 * The seeds every property case walks.
 *
 * A fixed list rather than a random one: the point of the tier is that a red is reproducible, and a
 * case that named a seed nobody had run before would be reproducible only in theory.
 */
export const SEEDS: readonly number[] = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597];

/** A deterministic float in `[0, 1)` for `seed`: the same seed gives the same sequence everywhere. */
export function rng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = state;
		mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
}

/** One member of `from`, chosen by `next`. */
export function pick<T>(next: () => number, from: readonly T[]): T {
	// `next()` is in [0, 1), so the index is in [0, from.length) and the member exists.
	return from[Math.floor(next() * from.length)] as T;
}

/** A string of at most `max` members of `alphabet`, chosen by `next`. */
export function text(next: () => number, alphabet: readonly string[], max = 8): string {
	const length = Math.floor(next() * (max + 1));
	let out = "";
	for (let index = 0; index < length; index++) out += pick(next, alphabet);
	return out;
}
