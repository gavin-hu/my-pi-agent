/**
 * A page's script as a graph: the fragments that cross the string boundary, what each one
 * binds, and what it reads from another.
 *
 * A page has no import graph — its client is one string — so nothing a page receives is typed,
 * and the failures this module refuses are the ones every static check is green through: a
 * fragment that calls a helper no fragment binds (`ReferenceError` on the first paint), two
 * fragments that bind one name (whichever is concatenated later wins, silently), a fragment
 * spliced at a token its host never spells (the token is served as written and throws where it
 * is read), and a token nothing fills at all (the served script carries the placeholder itself).
 *
 * Two questions, one per field. {@link Fragment.provides} is what a fragment's source binds at
 * the script's own scope, which is what another fragment may call; {@link Fragment.needs} is
 * what it calls that it does not bind. A body that is spliced *inside* another's function —
 * board's runtime inside `renderTemplate`'s IIFE, the inline renderer inside the card dialog's —
 * declares {@link Fragment.into}, so the graph knows its names are visible there and nowhere
 * else, and its host's `needs` are answered by its own scope.
 *
 * The order is the graph's, not the caller's: a fragment is emitted after the fragments that
 * bind what it needs, and fragments with no edge between them keep the order they were declared
 * in, which is the load order a page's top-level statements rely on.
 */

/** The hole pattern is `lib/kernel/core/text.ts`'s: a body is refused for one where it crosses, above. */
import { holeIn } from "../../kernel/core/text.ts";

/** One piece of a page's client script. */
export interface Fragment {
	/** The one name this fragment is known by: its host's `into`, and every refusal below. */
	name: string;
	/** The script-scope names its source binds, for another fragment to read. */
	provides: readonly string[];
	/** The script-scope names its source reads that some fragment in its scope must bind. */
	needs?: readonly string[];
	/** The source, exactly as the page receives it. */
	source: string;
	/**
	 * Where this fragment is spliced into another's source instead of standing beside it.
	 *
	 * `at` is the token the host spells, and `bundle` substitutes the whole source there —
	 * inside the host's function, which is the scope a body spliced among a page's top-level
	 * fragments would not have. A fragment spliced into another fragment is refused: one level
	 * is what a page's own bodies need, and a chain would make a name's scope a walk.
	 */
	into?: { host: string; at: string };
}

/** Refuse a bundle that cannot be served, naming the fragments at fault. */
function refuseBundle(why: string): never {
	throw new Error(`this page's fragments cannot be bundled: ${why}`);
}

/**
 * The fragments as one script: a fragment after everything it needs, and every hole filled.
 *
 * The refusals are the whole point of the type, so each names what collided rather than that
 * something did: two owners of a name, a need no fragment in scope binds, a fragment spliced
 * into a name that is not a fragment, a token the host never spells, two fragments at one token,
 * two fragments that wait on each other, and a hole nothing filled.
 */
export function bundle(fragments: readonly Fragment[]): string {
	const byName = new Map<string, Fragment>();
	for (const fragment of fragments) {
		if (byName.has(fragment.name)) refuseBundle(`two fragments are named \`${fragment.name}\``);
		byName.set(fragment.name, fragment);
	}

	const owner = new Map<string, string>();
	for (const fragment of fragments) {
		for (const name of fragment.provides) {
			const held = owner.get(name);
			if (held !== undefined) refuseBundle(`${held} and ${fragment.name} both bind \`${name}\``);
			owner.set(name, fragment.name);
		}
	}

	/** The fragments spliced into one host, in declaration order. */
	const nested = new Map<string, Fragment[]>();
	const top: Fragment[] = [];
	for (const fragment of fragments) {
		const into = fragment.into;
		if (into === undefined) {
			top.push(fragment);
			continue;
		}
		const host = byName.get(into.host);
		if (host === undefined) refuseBundle(`${fragment.name} is spliced into \`${into.host}\`, which is not a fragment`);
		if (host.into !== undefined) refuseBundle(`${fragment.name} is spliced into ${host.name}, which is itself spliced`);
		const taken = (nested.get(host.name) ?? []).find((inner) => inner.into?.at === into.at);
		if (taken !== undefined) refuseBundle(`${taken.name} and ${fragment.name} are both spliced at \`${into.at}\``);
		nested.set(host.name, [...(nested.get(host.name) ?? []), fragment]);
	}

	/**
	 * The names one fragment may read: its own, the ones spliced into it, its host's and its
	 * host's other bodies (a spliced body sits in the host's scope), and every top-level
	 * fragment's (the scope around the host).
	 */
	const visible = (fragment: Fragment): Set<string> => {
		const names = new Set(fragment.provides);
		for (const inner of nested.get(fragment.name) ?? []) for (const name of inner.provides) names.add(name);
		const host = fragment.into === undefined ? undefined : byName.get(fragment.into.host);
		if (host !== undefined) {
			for (const name of host.provides) names.add(name);
			for (const inner of nested.get(host.name) ?? []) for (const name of inner.provides) names.add(name);
		}
		for (const outer of top) for (const name of outer.provides) names.add(name);
		return names;
	};

	for (const fragment of fragments) {
		for (const need of fragment.needs ?? []) {
			if (!visible(fragment).has(need))
				refuseBundle(`${fragment.name} needs \`${need}\`, and no fragment in its scope binds it`);
		}
	}

	const ordered: Fragment[] = [];
	const state = new Map<string, "visiting" | "done">();
	const visit = (fragment: Fragment, trail: readonly string[]): void => {
		const seen = state.get(fragment.name);
		if (seen === "done") return;
		if (seen === "visiting") refuseBundle(`the fragments wait on each other: ${[...trail, fragment.name].join(" → ")}`);
		state.set(fragment.name, "visiting");
		for (const need of fragment.needs ?? []) {
			const provider = byName.get(owner.get(need) ?? "");
			if (provider === undefined || provider === fragment || provider.into !== undefined) continue;
			visit(provider, [...trail, fragment.name]);
		}
		state.set(fragment.name, "done");
		ordered.push(fragment);
	};
	for (const fragment of top) visit(fragment, []);

	const sources = new Map(fragments.map((fragment) => [fragment.name, fragment.source]));
	for (const [host, inners] of nested) {
		let source = sources.get(host) ?? "";
		for (const inner of inners) {
			const at = inner.into?.at ?? "";
			if (!source.includes(at)) refuseBundle(`${inner.name} is spliced at \`${at}\`, and ${host} does not spell it`);
			// A function replacement, so a body's `$&` is its own text rather than the token again.
			source = source.replace(at, () => inner.source);
		}
		sources.set(host, source);
	}

	return ordered
		.map((fragment) => {
			const source = sources.get(fragment.name) ?? "";
			const hole = holeIn(source);
			if (hole !== undefined) refuseBundle(`${fragment.name} still spells \`${hole}\`, and no fragment fills it`);
			return source;
		})
		.join("\n");
}
