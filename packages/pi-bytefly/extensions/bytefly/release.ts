/**
 * The release's identity: the five npm names one tag publishes, the git row
 * that names this repository itself, and the four packs those names belong to.
 *
 * Pi's package manager decides which configured sources are behind and reports
 * each as a row whose `displayName` is the npm name for an npm source and
 * `host/path` for a git one. The pack publishes five names from one tag — the
 * base, its three facets, and the compatibility name — and this repository
 * installs by git, so a row is ours either by name or by being the repository.
 * One registry read answers for all of them because they publish lockstep.
 *
 * The names are spelled here rather than read from the manifests a session may
 * not have: `update-format.test.ts` holds `NAMES` to the tree's five
 * `package.json` files, so a rename reds there instead of going quiet. The
 * repository half is derived, so a move cannot leave two spellings apart.
 *
 * The same table also answers what the control center says: a pack's word heads
 * the rows it owns, whichever door they were installed through — the source
 * names a facet, and the all-in-one's name or this repository's git row is read
 * by the path each row sits under.
 */

import pkg from "../../package.json";
import type { PackageUpdate } from "./update/types.ts";

/** One pack in the tree: its npm name, the word its rows are grouped under, and its directory. */
export interface Pack {
	/** The npm name a facet install is configured with. */
	readonly name: string;
	/** The heading the control center gives this pack's rows. */
	readonly word: string;
	/** The pack's directory in this tree, as a row's path spells it. */
	readonly dir: string;
}

/**
 * The four packs, in the order a control center lists them: the facets first, so
 * the pack someone just installed is not buried under the base's own rows.
 */
export const PACKS: readonly Pack[] = [
	{ name: "@gavin-hu/pi-bytefly-code", word: "Code", dir: "packages/pi-bytefly-code" },
	{ name: "@gavin-hu/pi-bytefly-team", word: "Team", dir: "packages/pi-bytefly-team" },
	{ name: "@gavin-hu/pi-bytefly-wechat", word: "WeChat", dir: "packages/pi-bytefly-wechat" },
	{ name: "@gavin-hu/pi-bytefly", word: "Base", dir: "packages/pi-bytefly" },
];

/**
 * The fifth npm name: the whole tree as one package. It is a view over the four
 * packs rather than a pack, so it never heads a group — its rows answer by path.
 */
export const ALL_IN_ONE = "@gavin-hu/my-pi-agent";

/** The five npm names one dispatch publishes, in the table's order. */
export const NAMES: readonly string[] = [...PACKS.map((pack) => pack.name), ALL_IN_ONE];

/**
 * A repository URL as Pi spells a git row: `host/path`, without a scheme and
 * without the `.git` suffix. `""` when the string names no repository.
 */
function repositoryIdentity(url: string | undefined): string {
	if (!url) return "";
	const identity = url
		.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
		.replace(/^git@([^:]+):/i, "$1/")
		.replace(/\.git$/i, "")
		.replace(/\/+$/, "");
	return identity.includes("/") ? identity : "";
}

/** This repository as Pi's git row names it, or `""` when the manifest names none. */
export const REPOSITORY: string = repositoryIdentity((pkg.repository as { url?: string } | undefined)?.url);

/** An npm source's package name, or `""` for a source that is not one. */
function npmName(source: string): string {
	if (!source.startsWith("npm:")) return "";
	const spec = source.slice("npm:".length).trim();
	const match = spec.match(/^(@?[^@]+(?:\/[^@]+)?)(?:@.+)?$/);
	return match?.[1] ?? spec;
}

/** A git source's repository as `repositoryIdentity` spells it, with the ref it pins stripped. */
function gitSourceIdentity(source: string): string {
	const body = source.startsWith("git:") ? source.slice("git:".length).trim() : source;
	// Pi pins a ref in the last path segment: `repo@v1.0.0`, or `repo#v1.0.0` through a URL.
	return repositoryIdentity(body.replace(/([^/]*?)[@#][^/]*$/, "$1"));
}

/** Whether `path` sits inside `dir`, on a segment boundary — `pi-bytefly` is not `pi-bytefly-code`. */
function inside(path: string, dir: string): boolean {
	return `/${path.replace(/\\/g, "/")}`.includes(`/${dir}/`);
}

/**
 * The pack a row belongs to, or `undefined` for a package outside the family.
 *
 * A source that names a facet answers it. The all-in-one and this repository by
 * git speak for every pack at once, so their rows answer by the directory the
 * path is under — the root manifest's entries are spelled by pack, so a row's
 * path knows which pack it came from.
 */
export function packOf(source: string, path: string): Pack | undefined {
	const name = npmName(source);
	if (name !== "" && name !== ALL_IN_ONE) return PACKS.find((pack) => pack.name === name);
	const identity = gitSourceIdentity(source);
	const wholeTree = name === ALL_IN_ONE || (identity !== "" && identity === REPOSITORY);
	return wholeTree ? PACKS.find((pack) => inside(path, pack.dir)) : undefined;
}

/**
 * Whether a row is this pack: an npm row among its five names, or the git row for
 * this repository. A row for another package answers no, whichever kind it is.
 */
export function isOwnRelease(update: PackageUpdate): boolean {
	if (update.type === "npm") return NAMES.includes(update.displayName);
	return update.type === "git" && REPOSITORY !== "" && update.displayName === REPOSITORY;
}
