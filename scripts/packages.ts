/**
 * The names this workspace publishes, and what each one is built from.
 *
 * Five npm names over one source. `packages/pi-bytefly` owns what a reader would otherwise keep twice:
 * the version, the eight runtime dependencies, the five peer ranges, the themes, five of the six skills
 * and sixteen of the all-in-one's nineteen entries. The sixth skill is `pi-bytefly-team`'s, and the
 * all-in-one merges both packs' `skills/` into the one directory its manifest declares. This table is the one place a *name* is spelled, so
 * `scripts/stage.ts` can assemble a publishable tree from it and `scripts/packages-smoke.ts` can judge
 * what npm would ship — neither of them re-reading a manifest to learn which names exist.
 *
 * The all-in-one is a view of the packs rather than a manifest of its own: its entries are the root
 * manifest's `pi.extensions` in that order, which is the list a `pi install git:…` already reads, so
 * there is one list and not two — `packaging` in the gate holds it to the packs' union with the chrome
 * last, because that is the order the sixteen and three register in.
 */

/** Where the base pack sits: the one package that owns the version, the deps and the library. */
export const BASE = "packages/pi-bytefly";

/** The all-in-one: what it carries, and the words its package card carries for it. */
export interface AllInOne {
	/** The package directories whose extensions this name ships, beside the base's own. */
	readonly carries: readonly string[];
	/** What the package card says, since the all-in-one owns no directory to carry a description. */
	readonly description: string;
}

/** One publishable name: the directory it is assembled from, and the name npm sees. */
export interface Publishable {
	/** The package directory, repository-relative — the source of the version and the shared fields. */
	readonly root: string;
	/** Its npm name, as `package.json` spells it. */
	readonly name: string;
	/** Present for the all-in-one alone: the packs it views, and the order it lists them in. */
	readonly allInOne?: AllInOne;
}

/**
 * The all-in-one is a view of the packs rather than a manifest of its own: the entries it declares are
 * the root manifest's `pi.extensions` — the same list a `pi install git:…` reads — and its sources are
 * copied out of the four packs those entries name.
 */

/** The all-in-one name, the view over the four packs: nineteen entries, one install. */
export const ALL_IN_ONE: Publishable = {
	root: BASE,
	name: "@gavin-hu/my-pi-agent",
	allInOne: {
		carries: ["packages/pi-bytefly-code", "packages/pi-bytefly-team", "packages/pi-bytefly-wechat"],
		description:
			"The all-in-one: the base pack and its three facets — nineteen extensions, six skills and two themes in one install.",
	},
};

/** The five names one tag publishes: the four packs, then the all-in-one that views them. */
export const PUBLISHED: readonly Publishable[] = [
	{ root: BASE, name: "@gavin-hu/pi-bytefly" },
	{ root: "packages/pi-bytefly-code", name: "@gavin-hu/pi-bytefly-code" },
	{ root: "packages/pi-bytefly-team", name: "@gavin-hu/pi-bytefly-team" },
	{ root: "packages/pi-bytefly-wechat", name: "@gavin-hu/pi-bytefly-wechat" },
	ALL_IN_ONE,
];

/** Where one name is staged: a directory named after it, so a scratch tree holds five tellable parts. */
export function stageDir(into: string, name: string): string {
	return `${into}/${name.replace(/[@/]/gu, "_")}`;
}
