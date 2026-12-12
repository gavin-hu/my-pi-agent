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
 * says `private: true` and carries no `files` and no `publishConfig`.
 *
 * The packaging itself is `scripts/stage.ts`'s: npm never packs above a package root, so every name's
 * tarball is written into a directory of its own first. Nothing here proves that happened; the
 * `packages-smoke` sweep reads the staged tarballs, which is the half only a pack can answer.
 */

import type { PackageManifest } from "../../helpers/packages.ts";
import { packagesOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The surface an entry path names: the directory holding its `index.ts`, whichever package spells it. */
function surfaceOf(entry: string): string {
	return entry.split("/").at(-2) ?? entry;
}

/** A declared path as the package root spells it: `./packages/pi-bytefly/skills` is `./skills`. */
function atPackageRoot(path: string): string {
	const inside = /^\.\/packages\/[^/]+\/(.+)$/u.exec(path);
	return inside?.[1] === undefined ? path : `./${inside[1]}`;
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

/** What the root says about publishing, which is nothing: it is the workspace, not a package. */
function rootProblems(root: PackageManifest): string[] {
	const problems: string[] = [];
	if (!root.private) {
		problems.push(
			`package.json: ${root.name} publishes; each of the five tarballs is staged from its own package, so the root says \`private: true\``,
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
	return root.dependencies
		.filter((dependency) => !names.has(dependency) && !shipped.has(dependency))
		.map(
			(dependency) =>
				`package.json: ${dependency} is a dependency of the root and of no pack — nothing packs the root, so no tarball ships it`,
		);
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

/** The fields one package owns and the all-in-one restates: skills and themes. */
const SHARED: readonly { field: string; of: (pkg: PackageManifest) => readonly string[] }[] = [
	{ field: "pi.skills", of: (pkg) => pkg.skills.map(atPackageRoot) },
	{ field: "pi.themes", of: (pkg) => pkg.themes.map(atPackageRoot) },
];

/** The restated fields, held to the one package that declares them. */
function sharedProblems(root: PackageManifest, pkgs: readonly PackageManifest[]): string[] {
	const problems: string[] = [];
	for (const { field, of } of SHARED) {
		const written = pkgs.map((pkg) => of(pkg).join(",")).filter((value) => value !== "");
		const owners = [...new Set(written)];
		const mine = of(root).join(",");
		if (owners.length === 0) {
			problems.push(
				`package.json: ${field} is declared here and by no pack, so the all-in-one carries a path with no owner`,
			);
		} else if (owners.length > 1) {
			problems.push(`${field}: the packs disagree (${owners.join(" | ")}) — the all-in-one carries one set`);
		} else if (mine !== owners[0]) {
			problems.push(
				`package.json: ${field} is ${mine || "absent"}, and the pack that owns it says ${owners[0] ?? "nothing"}`,
			);
		}
	}
	// The card image is each pack's own — four names, four screens — so the all-in-one is held to a
	// picture one of them ships rather than to a particular one.
	if (root.image !== "" && !pkgs.some((pkg) => pkg.image === root.image)) {
		problems.push(
			`package.json: pi.image is ${root.image}, which no pack ships — the all-in-one's card shows a screen that is not one of theirs`,
		);
	}
	return problems;
}

export const packaging: Law = {
	id: "packaging",
	why: "the root does not publish, every name carries one version and its own provenance, and the all-in-one's surface and shared fields are exactly the packs'",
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
			...sharedProblems(root, packs),
		];
	},
	broken(tree: Tree): Tree {
		// The root publishing again: the shape this change removed, and the one a stray `npm pack` ships.
		const manifest = JSON.parse(tree.text("package.json") ?? "{}") as Record<string, unknown>;
		return withFiles(tree, {
			"package.json": JSON.stringify({
				...manifest,
				private: false,
				files: ["packages/pi-bytefly/**", "!**/*.test.ts"],
				publishConfig: { access: "public", provenance: true },
			}),
		});
	},
};
