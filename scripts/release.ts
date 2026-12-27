/**
 * The five names one tag publishes, and the pack directories they are assembled from.
 *
 * The repository root is the all-in-one package and owns the release table; a pack's
 * own code knows only its own package and repository identity, so the base pack
 * ships and tests without naming the packs beside it. `scripts/release.test.ts`
 * holds this table to the five manifests and to the one version they share.
 */

/** One pack in the tree: its npm name and its directory. */
export interface Pack {
	/** The npm name a facet install is configured with. */
	readonly name: string;
	/** The pack's directory in this tree, as a row's path spells it. */
	readonly dir: string;
}

/** The base pack: the one that owns the version, the dependencies and the shared library. */
export const BASE_PACK: Pack = { name: "@gavin-hu/pi-bytefly", dir: "packages/pi-bytefly" };

/** The three facet packs, in the order the tree lists them. */
export const FACET_PACKS: readonly Pack[] = [
	{ name: "@gavin-hu/pi-bytefly-code", dir: "packages/pi-bytefly-code" },
	{ name: "@gavin-hu/pi-bytefly-team", dir: "packages/pi-bytefly-team" },
	{ name: "@gavin-hu/pi-bytefly-wechat", dir: "packages/pi-bytefly-wechat" },
];

/** The four packs, base first: the order a release stages them in. */
export const PACKS: readonly Pack[] = [BASE_PACK, ...FACET_PACKS];

/** The fifth npm name: the whole tree as one package. */
export const ALL_IN_ONE = "@gavin-hu/my-pi-agent";

/** The five npm names one tag publishes, in the staged order. */
export const NAMES: readonly string[] = [...PACKS.map((pack) => pack.name), ALL_IN_ONE];
