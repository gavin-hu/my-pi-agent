/**
 * What each tarball actually carries.
 *
 * A workspace can be green and still publish a package that names an entry it does not ship: `files` and
 * `pi.extensions` are two lists a reader maintains, and neither is read by `tsc` or by a suite that imports
 * the checkout. This stages every publishable name — `scripts/stage.ts` writes what npm would pack, since
 * npm never packs above a package root — packs the staged tree into a temporary directory, and reads the
 * tarball itself: the entry list, the sources under it, and the suites that must not be in it.
 *
 * It reads rather than installs: an install needs a registry for the `workspace:` ranges, and the fact the
 * acceptance criterion wants is what the tarball holds, which is the half a registry cannot change. `pack`
 * is the package manager's own, so a `files` pattern that npm honours differently from bun is the one thing
 * this cannot see.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { $ } from "bun";
import { PUBLISHED } from "./packages.ts";
import { type Manifest, stage } from "./stage.ts";

export type { Manifest };

/** Every path a tarball carries, without the `package/` prefix npm and bun both add. */
export function pathsOf(listing: string): string[] {
	return listing
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("package/"))
		.map((line) => posix.normalize(line.slice("package/".length)))
		.sort();
}

/** A glob-ish `files` entry as a prefix test: `./skills`, `assets/screens/*.png`, `skills/**`. */
function names(prefix: string, path: string): boolean {
	const clean = prefix.replace(/^\.\//, "");
	if (clean.includes("*")) {
		const [head] = clean.split("*");
		return path.startsWith(head ?? clean);
	}
	return path === clean || path.startsWith(`${clean}/`);
}

/**
 * What one tarball gets wrong.
 *
 * Five claims, and each is a way a published package can be broken while the checkout is green: an entry
 * `pi` names and the tarball omits (Pi refuses to load the package), a suite shipped inside it (a consumer
 * pays for the tests and a `bun test` there is not ours to answer), a declared `skills`/`themes` path the
 * tarball does not hold — which is how the root's `./skills` survived the move into its pack — a `files`
 * pattern that matches nothing (a manifest that reads as if it ships a docs page and ships none), and a
 * `pi.image` that points into the repository at a file no longer there.
 */
export function smokeProblems(
	manifest: Manifest,
	paths: readonly string[],
	resolves: (path: string) => boolean = () => true,
): string[] {
	const problems: string[] = [];
	const present = (path: string): boolean => paths.includes(path.replace(/^\.\//, ""));

	for (const entry of manifest.pi?.extensions ?? []) {
		if (!present(entry)) problems.push(`${manifest.name}: names ${entry}, which the tarball does not carry`);
	}
	for (const path of paths) {
		if (!path.endsWith(".test.ts")) continue;
		problems.push(`${manifest.name}: ships ${path}, a suite belongs to the workspace`);
	}
	// A theme glob or a skills directory: the reader of `pi` resolves these after install, so a path that
	// is absent is a package that loads no skill and dresses no session.
	for (const field of ["skills", "themes"] as const) {
		for (const declared of manifest.pi?.[field] ?? []) {
			if (paths.some((path) => names(declared, path))) continue;
			problems.push(`${manifest.name}: declares ${field} ${declared}, which the tarball does not carry`);
		}
	}
	// A `files` row is a claim about the tarball the way `pi` is: `docs/extensions/**` in a package with no
	// `docs/` reads as a shipped page and ships nothing, and nothing else compares the two.
	for (const pattern of manifest.files ?? []) {
		if (pattern.startsWith("!")) continue;
		if (paths.some((path) => names(pattern, path))) continue;
		problems.push(`${manifest.name}: files ${pattern} matches nothing in the tarball`);
	}
	const image = manifest.pi?.image;
	if (image !== undefined) {
		// A card image is either a path into this repository or a raw URL *of* this repository; both name a
		// file that has to be there, and `raw.githubusercontent.com/…/main/assets/screens/team-board.png`
		// outlived the file it named by two moves.
		const raw = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(.+)$/u.exec(image)?.[1];
		const local = /^https?:/u.test(image) && raw === undefined ? undefined : (raw ?? image);
		if (local !== undefined && !resolves(local)) {
			problems.push(`${manifest.name}: names image ${image}, which is not in the repository`);
		}
	}
	return problems;
}

/**
 * What a staged manifest gets wrong before its tarball is even packed.
 *
 * Two facts a publish depends on and a checkout cannot show, because both are written by the stager: the
 * provenance npm records, and a dependency range that exists outside this repository. `workspace:*` is the
 * one that shipped — five manifests declared it and only the root ever published, so nothing had asked.
 */
export function manifestProblems(manifest: Manifest): string[] {
	const problems: string[] = [];
	if (manifest.publishConfig?.provenance !== true) {
		problems.push(`${manifest.name}: staged without publishConfig.provenance, so a publish would be unsigned`);
	}
	if (manifest.publishConfig?.access !== "public") {
		problems.push(`${manifest.name}: staged without publishConfig.access public, so the publish would be refused`);
	}
	for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
		if (!range.startsWith("workspace:")) continue;
		problems.push(`${manifest.name}: depends on ${dependency} at ${range}, a range no registry knows`);
	}
	return problems;
}

/** Pack one staged directory into `into`, and answer the paths the tarball carries. */
async function pack(dir: string, into: string): Promise<string[]> {
	await $`bun pm pack --destination ${into} --quiet`.cwd(dir).quiet();
	const tarball = [...new Bun.Glob("*.tgz").scanSync({ cwd: into, absolute: true })].sort().at(-1);
	if (tarball === undefined) throw new Error(`${dir}: pack wrote no tarball`);
	const listing = (await $`tar -tzf ${tarball}`.quiet()).text();
	return pathsOf(listing);
}

/**
 * Every published name's problems, each judged against its own staged tree and tarball.
 *
 * The five names are packed at once rather than in turn. Every one of them stages from the repository
 * and writes into its own tarball directory, so nothing here depends on another name's pack; in turn,
 * the five packs were 22 to 24 seconds of one case, and a full sweep on a busy box starved it past the
 * 60 s case budget — a red that said nothing about packaging (#1726).
 */
export async function smoke(): Promise<string[]> {
	const scratch = mkdtempSync(join(tmpdir(), "pi-pack-"));
	try {
		const judged = await Promise.all(
			PUBLISHED.map(async (pkg) => {
				const staged = stage(pkg, scratch);
				const into = join(scratch, "tarballs", pkg.name.replace(/[@/]/g, "_"));
				await $`mkdir -p ${into}`.quiet();
				const paths = await pack(staged, into);
				if (paths.length === 0) return [`${pkg.name}: the tarball carries no files at all`];
				const manifest = JSON.parse(readFileSync(join(staged, "package.json"), "utf-8")) as Manifest;
				// A card image is repo-relative whichever form it takes: a raw URL of this repository names the same
				// tree, so one resolver answers both. The script runs from the repository root.
				const resolves = (path: string): boolean => existsSync(path.replace(/^\.\//, ""));
				return [...manifestProblems(manifest), ...smokeProblems(manifest, paths, resolves)];
			}),
		);
		return judged.flat();
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const problems = await smoke();
	if (problems.length > 0) {
		writeFileSync(join(tmpdir(), "packages-smoke.txt"), problems.join("\n"));
		console.error(problems.join("\n"));
		process.exit(1);
	}
	console.log(`${PUBLISHED.length} tarballs carry exactly what their manifests name`);
}
