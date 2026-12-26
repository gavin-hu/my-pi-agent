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
 * not have: `release.test.ts` holds `NAMES` to the tree's five `package.json`
 * files, so a rename reds there instead of going quiet. The repository half is
 * derived, so a move cannot leave two spellings apart.
 */

import pkg from "../../package.json";
import type { PackageUpdate } from "./update/types.ts";

/** One pack in the tree: its npm name and its directory. */
export interface Pack {
	/** The npm name a facet install is configured with. */
	readonly name: string;
	/** The pack's directory in this tree, as a row's path spells it. */
	readonly dir: string;
}

/** The four packs, in the order the tree lists them: the facets first, then the base. */
export const PACKS: readonly Pack[] = [
	{ name: "@gavin-hu/pi-bytefly-code", dir: "packages/pi-bytefly-code" },
	{ name: "@gavin-hu/pi-bytefly-team", dir: "packages/pi-bytefly-team" },
	{ name: "@gavin-hu/pi-bytefly-wechat", dir: "packages/pi-bytefly-wechat" },
	{ name: "@gavin-hu/pi-bytefly", dir: "packages/pi-bytefly" },
];

/** The fifth npm name: the whole tree as one package. */
export const ALL_IN_ONE = "@gavin-hu/my-pi-agent";

/** The five npm names one tag publishes, in the table's order. */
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

/**
 * Whether a row is this pack: an npm row among its five names, or the git row for
 * this repository. A row for another package answers no, whichever kind it is.
 */
export function isOwnRelease(update: PackageUpdate): boolean {
	if (update.type === "npm") return NAMES.includes(update.displayName);
	return update.type === "git" && REPOSITORY !== "" && update.displayName === REPOSITORY;
}
