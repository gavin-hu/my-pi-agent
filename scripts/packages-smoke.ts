/**
 * What each tarball actually carries.
 *
 * A workspace can be green and still publish a package that names an entry it does not ship: `files` and
 * `pi.extensions` are two lists a reader maintains, and neither is read by `tsc` or by a suite that imports
 * the checkout. This packs every publishable name into a temporary directory and reads the tarball itself —
 * the entry list, the sources under it, and the suites that must not be in it.
 *
 * It reads rather than installs: an install needs a registry for the four `workspace:*` rows, and the fact
 * the acceptance criterion wants is what the tarball holds, which is the half a registry cannot change.
 * `pack` is the package manager's own, so a `files` pattern that npm honours differently from bun is the
 * one thing this cannot see.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { $ } from "bun";

/** One publishable name: the directory that holds it, and the entries its `pi` manifest must ship. */
export interface Publishable {
	/** The package directory, relative to the repository root. Empty for the root package. */
	readonly root: string;
	/** Its npm name, as `package.json` spells it. */
	readonly name: string;
}

/** The five names one workspace publishes: the four packs, then the all-in-one that carries them. */
export const PUBLISHED: readonly Publishable[] = [
	{ root: "packages/pi-bytefly", name: "@gavin-hu/pi-bytefly" },
	{ root: "packages/pi-bytefly-code", name: "@gavin-hu/pi-bytefly-code" },
	{ root: "packages/pi-bytefly-team", name: "@gavin-hu/pi-bytefly-team" },
	{ root: "packages/pi-bytefly-wechat", name: "@gavin-hu/pi-bytefly-wechat" },
	{ root: "", name: "@gavin-hu/my-pi-agent" },
];

/** A manifest's `pi` block, and the fields a tarball is judged on. */
export interface Manifest {
	readonly name: string;
	readonly pi: {
		readonly extensions?: readonly string[];
		readonly skills?: readonly string[];
		readonly themes?: readonly string[];
	};
}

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
 * Three claims, and each is a way a published package can be broken while the checkout is green: an entry
 * `pi` names and the tarball omits (Pi refuses to load the package), a suite shipped inside it (a consumer
 * pays for the tests and a `bun test` there is not ours to answer), and a declared `skills`/`themes` path
 * that the tarball does not hold — which is how the root's `./skills` survived the move into its pack.
 */
export function smokeProblems(manifest: Manifest, paths: readonly string[]): string[] {
	const problems: string[] = [];
	const present = (path: string): boolean => paths.includes(path.replace(/^\.\//, ""));

	for (const entry of manifest.pi.extensions ?? []) {
		if (!present(entry)) problems.push(`${manifest.name}: names ${entry}, which the tarball does not carry`);
	}
	for (const path of paths) {
		if (!path.endsWith(".test.ts")) continue;
		problems.push(`${manifest.name}: ships ${path}, a suite belongs to the workspace`);
	}
	// A theme glob or a skills directory: the reader of `pi` resolves these after install, so a path that
	// is absent is a package that loads no skill and dresses no session.
	for (const field of ["skills", "themes"] as const) {
		for (const declared of manifest.pi[field] ?? []) {
			if (paths.some((path) => names(declared, path))) continue;
			problems.push(`${manifest.name}: declares ${field} ${declared}, which the tarball does not carry`);
		}
	}
	return problems;
}

/** Pack one directory into `into`, and answer the paths the tarball carries. */
async function pack(root: string, into: string): Promise<string[]> {
	const at = root === "" ? "." : root;
	await $`bun pm pack --destination ${into} --quiet`.cwd(at).quiet();
	const tarball = [...new Bun.Glob("*.tgz").scanSync({ cwd: into, absolute: true })].sort().at(-1);
	if (tarball === undefined) throw new Error(`${root || "."}: pack wrote no tarball`);
	const listing = (await $`tar -tzf ${tarball}`.quiet()).text();
	return pathsOf(listing);
}

/** Every published name's problems, each judged against its own tarball. */
export async function smoke(): Promise<string[]> {
	const problems: string[] = [];
	const scratch = mkdtempSync(join(tmpdir(), "pi-pack-"));
	try {
		for (const pkg of PUBLISHED) {
			const into = join(scratch, pkg.name.replace(/[@/]/g, "_"));
			await $`mkdir -p ${into}`.quiet();
			const paths = await pack(pkg.root, into);
			if (paths.length === 0) {
				problems.push(`${pkg.name}: the tarball carries no files at all`);
				continue;
			}
			const text = readFileSync(join(pkg.root, "package.json"), "utf-8");
			problems.push(...smokeProblems(JSON.parse(text) as Manifest, paths));
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
	return problems;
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
