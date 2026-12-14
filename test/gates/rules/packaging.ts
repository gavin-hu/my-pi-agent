/**
 * Which names this tree publishes, and where each one's shape comes from.
 *
 * The workspace publishes five names over one source: four packages, and an all-in-one that is a view
 * of them rather than a package of its own. That shape has three ways to rot while every suite stays
 * green — the root keeps a publish path of its own and the two descriptions of the same tarball drift,
 * one name falls a release behind the others, or the all-in-one's surface stops being the packs' union
 * because a rename moved an entry in one list and not the other.
 *
 * So the rules read the manifests rather than a table: the all-in-one's entries must be exactly the
 * entries the other packages declare, each one once, with the chrome last; its skills, themes and card
 * image must be the ones the package that owns them states; and the root — which npm must not pack —
 * says `private: true`, carries no `files`, no `publishConfig` and no `description`, and depends on the
 * four workspace names and nothing else. A fact the root restates is a copy that can drift away from
 * its owner, so each refusal names the file that does own it.
 *
 * The toolchain is the fourth copy and the newest: `bun@1.4.2` was spelled in three workflow steps and
 * no manifest field owned the number. `packageManager` owns it now, `engines.bun` states the floor it
 * means, and every `bun-version` a workflow pins is held to it — so moving bun is one edit in the
 * manifest plus the workflows it names, never three silent ones.
 *
 * The packaging itself is `scripts/stage.ts`'s: npm never packs above a package root, so every name's
 * tarball is written into a directory of its own first. Nothing here proves that happened; the
 * `packages-smoke` sweep reads the staged tarballs, which is the half only a pack can answer.
 */

import type { PackageManifest } from "../../helpers/packages.ts";
import { join, packagesOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The surface an entry path names: the directory holding its `index.ts`, whichever package spells it. */
function surfaceOf(entry: string): string {
	return entry.split("/").at(-2) ?? entry;
}

/**
 * A declared path as the tree spells it: the root's `./packages/pi-bytefly/skills` and that pack's
 * `./skills` name one directory, so a manifest is read against the tree it points into and not the shape
 * its own root prefers.
 */
function asTreePath(pkg: PackageManifest, path: string): string {
	return join(pkg.root, path);
}

/** The version a tree's names share, or the drift between them. */
function versionProblems(pkgs: readonly PackageManifest[]): string[] {
	const byVersion = new Map<string, string[]>();
	for (const pkg of pkgs) {
		if (pkg.version === "") continue;
		byVersion.set(pkg.version, [...(byVersion.get(pkg.version) ?? []), pkg.name]);
	}
	if (byVersion.size <= 1) return [];
	const listed = [...byVersion.entries()].map(([version, names]) => `${version}: ${names.join(", ")}`);
	return [`version: ${listed.join(" | ")} — one tag releases every name, so all five carry one number`];
}

/** The bin `packageManager` names, as the number it pins: `bun@1.4.2` is `bun` and `1.4.2`. */
const PACKAGE_MANAGER = /^([a-z]+)@(\d+\.\d+\.\d+)$/u;

/** A workflow's `bun-version:` line, as the number it pins. */
const BUN_VERSION = /^\s*bun-version:\s*"?([0-9.]+)"?\s*$/gmu;

/** What the root says about publishing, which is nothing: it is the workspace, not a package. */
function rootProblems(root: PackageManifest): string[] {
	const problems: string[] = [];
	if (!root.private) {
		problems.push(
			`package.json: ${root.name} publishes; each of the five tarballs is staged from its own package, so the root says \`private: true\``,
		);
	}
	if (root.description !== "") {
		problems.push(
			"package.json: the root describes itself — the all-in-one's card sentence is `scripts/packages.ts`'s `view.description`, and the nineteen entries are `pi.extensions`', so a sentence here is a copy of both",
		);
	}
	if (root.files.length > 0) {
		problems.push(
			`package.json: files ${root.files.join(", ")} names what the root would pack — nothing packs it, and a stray \`npm pack\` would ship the repository`,
		);
	}
	if (root.publishConfig !== undefined) {
		problems.push(
			"package.json: publishConfig publishes the root; provenance and access belong to the four packs, which are the directories a tarball is staged from",
		);
	}
	return problems;
}

/** The root's runtime dependencies, held to the packages that ship them. */
function dependencyProblems(root: PackageManifest, pkgs: readonly PackageManifest[]): string[] {
	const names = new Set(pkgs.map((pkg) => pkg.name));
	const shipped = new Set(pkgs.flatMap((pkg) => pkg.dependencies));
	/** The runtime dependencies a pack declares: the workspace names the packs depend on are not one. */
	const runtime = new Set([...shipped].filter((dependency) => !names.has(dependency)));
	const problems = root.dependencies
		.filter((dependency) => !names.has(dependency) && !shipped.has(dependency))
		.map(
			(dependency) =>
				`package.json: ${dependency} is a dependency of the root and of no pack — nothing packs the root, so no tarball ships it`,
		);
	// The mirror: a runtime dependency a pack already declares is the pack's, since the pack is what a
	// tarball is staged from. The four workspace names stay, because the root is where they are linked.
	problems.push(
		...root.dependencies
			.filter((dependency) => runtime.has(dependency))
			.map(
				(dependency) =>
					`package.json: ${dependency} is declared here and by a pack — the pack is what npm stages, so the root keeps the four workspace names and no runtime dependency`,
			),
	);
	return problems;
}

/**
 * The toolchain, pinned once.
 *
 * `packageManager` is the home for the number and `engines.bun` states the floor it means; a workflow
 * that pins bun is held to both, so a bump is the manifest plus the files it names rather than a search
 * for every spelling. Two names are not this check's: a row that pins nothing is the manifest's to
 * state, and a workflow that pins some other tool says nothing here.
 */
function toolchainProblems(root: PackageManifest, tree: Tree): string[] {
	const problems: string[] = [];
	const pinned = PACKAGE_MANAGER.exec(root.packageManager);
	if (root.packageManager === "") {
		problems.push(
			"package.json: the root names no packageManager — bun is the toolchain this workspace installs and gates with, so `packageManager: bun@X.Y.Z` is where its number lives",
		);
	} else if (pinned === null || pinned[1] !== "bun") {
		problems.push(
			`package.json: packageManager is ${root.packageManager}, not a \`bun@X.Y.Z\` pin — bun is the toolchain this workspace installs and gates with`,
		);
	}
	const version = pinned?.[1] === "bun" ? pinned[2] : undefined;
	if (version !== undefined) {
		const floor = root.engines.bun;
		if (floor !== `>=${version}`) {
			problems.push(
				`package.json: engines.bun is ${floor ?? "absent"}, and packageManager pins ${version} — the floor is \`>=${version}\`, the one number the toolchain is proved at`,
			);
		}
	}
	for (const path of tree.paths()) {
		if (!path.startsWith(".github/workflows/") || !path.endsWith(".yml")) continue;
		for (const match of (tree.text(path) ?? "").matchAll(BUN_VERSION)) {
			const spelled = match[1];
			if (version === undefined || spelled === version) continue;
			problems.push(`${path}: pins bun ${spelled}, and package.json's packageManager pins ${version}`);
		}
	}
	return problems;
}

/** Every published manifest's own claim about how it is published. */
function provenanceProblems(pkgs: readonly PackageManifest[]): string[] {
	const problems: string[] = [];
	for (const pkg of pkgs) {
		if (pkg.private) continue;
		if (pkg.publishConfig?.provenance !== true) {
			problems.push(`${pkg.name}: no publishConfig.provenance, so a local publish would ship an unsigned tarball`);
		}
		if (pkg.publishConfig?.access !== "public") {
			problems.push(`${pkg.name}: no publishConfig.access public, so npm refuses the scoped publish`);
		}
	}
	return problems;
}

/** The all-in-one's surface, which must be the packs' entries and nothing else. */
function surfaceProblems(root: PackageManifest, pkgs: readonly PackageManifest[]): string[] {
	const problems: string[] = [];
	const declared = pkgs.flatMap((pkg) => pkg.entries.map(surfaceOf));
	const own = root.entries.map(surfaceOf);
	const missing = [...new Set(declared)].filter((surface) => !own.includes(surface));
	const extra = own.filter((surface) => !declared.includes(surface));
	const doubled = own.filter((surface, at) => own.indexOf(surface) !== at);
	if (missing.length > 0) {
		problems.push(
			`package.json: pi.extensions omits ${missing.join(", ")}, which ${declared.length} declared entries name — the all-in-one is the packs' union`,
		);
	}
	if (extra.length > 0) {
		problems.push(
			`package.json: pi.extensions names ${extra.join(", ")}, which no pack declares — an entry the all-in-one loads and ships nothing for`,
		);
	}
	if (doubled.length > 0) {
		problems.push(`package.json: pi.extensions names ${doubled.join(", ")} twice — one entry, one registration`);
	}
	const last = own[own.length - 1];
	if (last !== "bytefly") {
		problems.push(
			`package.json: the last entry is ${last ?? "nothing"}, not bytefly — the chrome draws over what the other entries register, so it loads last`,
		);
	}
	if (own.length === 0) problems.push("package.json: pi.extensions names no entry, so the check above is vacuous");
	return problems;
}

/** The fields one package owns and the all-in-one restates: themes whole, skills merged. */
const SHARED: readonly { field: string; of: (pkg: PackageManifest) => readonly string[]; merged: boolean }[] = [
	// Skills are the one merged field: every pack's `skills/` lands in the all-in-one's one directory, so
	// the all-in-one declares a directory per pack and not the single owner themes have. Each path is read
	// as the tree spells it, because both packs say `./skills` — a spelling they share however the root's
	// list points, which is how a checkout came to load five of the six skills the packs ship.
	{ field: "pi.skills", of: (pkg) => pkg.skills.map((path) => asTreePath(pkg, path)), merged: true },
	{ field: "pi.themes", of: (pkg) => pkg.themes.map((path) => asTreePath(pkg, path)), merged: false },
];

/** Two lists of paths as the one set they claim, so order and repetition are not the claim. */
function sameSet(left: readonly string[], right: readonly string[]): boolean {
	const a = new Set(left);
	const b = new Set(right);
	return a.size === b.size && [...a].every((value) => b.has(value));
}

/** The restated fields, held to the packages that declare them. */
function sharedProblems(root: PackageManifest, pkgs: readonly PackageManifest[], tree: Tree): string[] {
	const problems: string[] = [];
	for (const { field, of, merged } of SHARED) {
		const written = pkgs.map((pkg) => of(pkg)).filter((value) => value.length > 0);
		const mine = of(root);
		if (written.length === 0) {
			problems.push(
				`package.json: ${field} is declared here and by no pack, so the all-in-one carries a path with no owner`,
			);
			continue;
		}
		if (merged) {
			// The all-in-one's one directory holds every pack's skills, so its list is the packs' paths and
			// nothing else — a path nobody declares would ship a directory the stager never fills.
			const union = [...new Set(written.flat())];
			if (!sameSet(mine, union)) {
				problems.push(
					`package.json: ${field} reaches ${mine.join(", ") || "nothing"}, and the packs fill ${union.join(", ")} — the all-in-one names each pack's directory, path for path`,
				);
			}
			continue;
		}
		const owners = [...new Set(written.map((value) => value.join(",")))];
		if (owners.length > 1) {
			problems.push(`${field}: the packs disagree (${owners.join(" | ")}) — the all-in-one carries one set`);
		} else if (mine.join(",") !== owners[0]) {
			problems.push(
				`package.json: ${field} is ${mine.join(",") || "absent"}, and the pack that owns it says ${owners[0] ?? "nothing"}`,
			);
		}
	}
	// The card image is each pack's own — four names, four screens — so the all-in-one's is a picture of
	// a file this repository holds and not one of theirs: it shows the whole pack, which no single pack
	// ships. `hero-alt` holds that picture to the one the front door leads with.
	if (root.image !== "") {
		const raw = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(.+)$/u.exec(root.image)?.[1];
		if (raw === undefined) {
			problems.push(`package.json: pi.image is ${root.image}, not the absolute raw URL the package card needs`);
		} else if (tree.text(raw) === undefined) {
			problems.push(`package.json: pi.image is ${root.image}, and this tree holds no ${raw}`);
		}
	}
	return problems;
}

export const packaging: Law = {
	id: "packaging",
	why: "the root does not publish, every name carries one version and its own provenance, the all-in-one's surface is exactly the packs' with its skills their union, the root restates no fact a pack or the toolchain already owns, and bun is pinned once",
	check(tree: Tree): string[] {
		const all = packagesOf(tree);
		const root = all.find((pkg) => pkg.root === "");
		if (root === undefined) return ["package.json: the root manifest is missing, so every claim below is vacuous"];
		const packs = all.filter((pkg) => pkg.root !== "");
		if (packs.length === 0)
			return [...rootProblems(root), "packages/: no package was found, so the surface checks are vacuous"];
		return [
			...rootProblems(root),
			...versionProblems(all),
			...provenanceProblems(packs),
			...dependencyProblems(root, packs),
			...surfaceProblems(root, packs),
			...sharedProblems(root, packs, tree),
			...toolchainProblems(root, tree),
		];
	},
	broken(tree: Tree): Tree {
		// The root publishing again, restating a sentence and a dependency a pack owns, a skills path no pack
		// fills where the union belongs, with the toolchain pinned nowhere: the shapes this change removed,
		// and the one a stray `npm pack` ships.
		const manifest = JSON.parse(tree.text("package.json") ?? "{}") as Record<string, unknown>;
		const rest: Record<string, unknown> = { ...manifest };
		delete rest.packageManager;
		const shipped = packagesOf(tree)
			.filter((pkg) => pkg.root !== "")
			.flatMap((pkg) => pkg.dependencies)
			.filter((name) => !name.startsWith("@gavin-hu/"));
		const restated = shipped[0];
		const pi = manifest.pi as Record<string, unknown> | undefined;
		return withFiles(tree, {
			"package.json": JSON.stringify({
				...rest,
				private: false,
				description: "A Pi package of extensions, skills, and themes.",
				files: ["packages/pi-bytefly/**", "!**/*.test.ts"],
				publishConfig: { access: "public", provenance: true },
				...(pi === undefined ? {} : { pi: { ...pi, skills: ["./skills", "./skills-of-nobody"] } }),
				...(restated === undefined
					? {}
					: { dependencies: { "@gavin-hu/pi-bytefly": "workspace:*", [restated]: "^1.0.0" } }),
			}),
		});
	},
};
