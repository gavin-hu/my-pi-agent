/**
 * The release's identity: the five npm names one tag publishes, and the git row
 * that names this repository itself.
 *
 * Pi's package manager decides which configured sources are behind and reports
 * each as a row whose `displayName` is the npm name for an npm source and
 * `host/path` for a git one. The pack publishes five names from one tag — the
 * base, its three facets, and the compatibility name — and this repository
 * installs by git, so a row is ours either by name or by being the repository.
 * One registry read answers for all of them because they publish lockstep.
 *
 * The names are spelled here rather than read from the manifests a session may
 * not have: `update-format.test.ts` holds this table to the tree's five
 * `package.json` files, so a rename reds there instead of going quiet. The
 * repository half is derived, so a move cannot leave two spellings apart.
 */

import pkg from "../../package.json";
import type { PackageUpdate } from "./update/types.ts";

/** The five npm names one dispatch publishes: the four packs, then the all-in-one. */
export const PACKS: readonly string[] = [
	"@gavin-hu/pi-bytefly",
	"@gavin-hu/pi-bytefly-code",
	"@gavin-hu/pi-bytefly-team",
	"@gavin-hu/pi-bytefly-wechat",
	"@gavin-hu/my-pi-agent",
];

/**
 * A repository URL as Pi spells a git row: `host/path`, without a scheme and
 * without the `.git` suffix. `undefined` when this checkout names no repository.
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
	if (update.type === "npm") return PACKS.includes(update.displayName);
	return update.type === "git" && REPOSITORY !== "" && update.displayName === REPOSITORY;
}
