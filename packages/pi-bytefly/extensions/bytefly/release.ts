/**
 * The release's identity: this package's own npm name and the git row that names
 * this repository itself.
 *
 * Pi's package manager decides which configured sources are behind and reports
 * each as a row whose `displayName` is the npm name for an npm source and
 * `host/path` for a git one. This package publishes under its own name (its
 * manifest spells it, so the all-in-one staged tree reports the all-in-one's
 * own), and this repository installs by git, so a row is ours either by that
 * name or by being the repository. The repository half is derived from the
 * manifest, so a move cannot leave two spellings apart.
 */

import pkg from "../../package.json";
import type { PackageUpdate } from "./update/types.ts";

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

/** This package's npm name, as its manifest spells it. */
export const OWN_NAME: string = pkg.name;

/** This repository as Pi's git row names it, or `""` when the manifest names none. */
export const REPOSITORY: string = repositoryIdentity((pkg.repository as { url?: string } | undefined)?.url);

/**
 * Whether a row is this package: an npm row under its own name, or the git row
 * for this repository. A row for another package answers no, whichever kind it is.
 */
export function isOwnRelease(update: PackageUpdate): boolean {
	if (update.type === "npm") return update.displayName === OWN_NAME;
	return update.type === "git" && REPOSITORY !== "" && update.displayName === REPOSITORY;
}
