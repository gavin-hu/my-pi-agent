/**
 * What each tarball actually carries.
 *
 * A workspace can be green and still publish a package that names an entry it does not ship: `files` and
 * `pi.extensions` are two lists a reader maintains, and neither is read by `tsc` or by a suite that imports
 * the checkout. This stages every publishable name — `scripts/stage.ts` writes what npm would pack, since
 * npm never packs above a package root — packs the staged tree into a temporary directory, and reads the
 * tarball itself: the entry list, the sources under it, and the suites that must not be in it.
 *
 * The tarball is half the question: a consumer gets what an *install* of it puts on disk, which is the one
 * thing a pack cannot answer for itself (#1659). So the same five staged tarballs are then installed into a
 * throwaway tree and loaded: each one a real directory rather than a link, holding exactly the paths its
 * tarball carries, every entry its installed manifest declares imported through the fake runtime, and the
 * library its entries name by a bare specifier resolving into the install rather than into this checkout.
 *
 * The install runs `bun install --prefer-offline` against those tarballs: the five arrive as `file:` ranges, the
 * host peers are symlinked in from this checkout (a consumer's Pi is what supplies them), and every
 * third-party name is pinned by `overrides` to the version this checkout installed — a fresh resolution asks
 * the registry for the newest of each range, and this machine's mirror does not carry several of them, while
 * the cache holds every version the tree runs. `--prefer-offline` rather than `--offline`: a fresh runner has
 * the tarballs in its cache and none of the manifests a resolution reads, so a hard offline reds there naming
 * packages the checkout itself installed. A released version is judged the same way from the
 * registry instead; the tarball comparison is the part that source skips, because there is no tarball here
 * to compare against. `pack` is the package manager's own, so a `files` pattern that npm honours differently
 * from bun is the one thing this cannot see.
 */

import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix, relative } from "node:path";
import { $ } from "bun";
import { ALL_EXTENSIONS_ENV, withAgentDir, withEnv } from "../test/helpers/env.ts";
import { createFakePi } from "../test/helpers/fakes.ts";
import { BASE, PUBLISHED } from "./packages.ts";
import { type Manifest, manifestOf, stage } from "./stage.ts";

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
	if (!present("README.md")) {
		problems.push(`${manifest.name}: carries no README.md, so its npm page renders no front door`);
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

/** One packed tarball: where it is, which is what an install names as `file:`, and what it carries. */
export interface Packed {
	readonly tarball: string;
	readonly paths: readonly string[];
}

/** Pack one staged directory into `into`, and answer the tarball and the paths it carries. */
async function pack(dir: string, into: string): Promise<Packed> {
	await $`bun pm pack --destination ${into} --quiet`.cwd(dir).quiet();
	const tarball = [...new Bun.Glob("*.tgz").scanSync({ cwd: into, absolute: true })].sort().at(-1);
	if (tarball === undefined) throw new Error(`${dir}: pack wrote no tarball`);
	const listing = (await $`tar -tzf ${tarball}`.quiet()).text();
	return { tarball, paths: pathsOf(listing) };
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
				const { paths } = await pack(staged, into);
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

/** What one installed name gets wrong: unpacked rather than linked, and holding exactly its tarball's paths. */
export function installedProblems(
	name: string,
	installed: { readonly linked: boolean; readonly paths: readonly string[] },
	carried?: readonly string[],
): string[] {
	const problems: string[] = [];
	// A `file:` range on a directory is a symlink and a range on a tarball is an unpack; the one silent
	// failure is a link to this checkout, which reads as a correct install until the checkout moves.
	if (installed.linked) problems.push(`${name}: installed as a link, so the tarball was never unpacked`);
	if (carried === undefined) return problems;
	for (const path of installed.paths) {
		if (!carried.includes(path)) problems.push(`${name}: the install holds ${path}, which its tarball does not carry`);
	}
	for (const path of carried) {
		if (!installed.paths.includes(path)) problems.push(`${name}: the install lost ${path}, which its tarball carries`);
	}
	return problems;
}

/**
 * What an all-in-one's own paths get wrong: every one of its entries names the library by bare specifier, so
 * a copy of `lib/` inside the tarball is weight nothing loads — the whole reason it declares the dependency.
 */
export function carriedLibraryProblems(name: string, paths: readonly string[], allInOne: boolean): string[] {
	if (!allInOne) return [];
	const copies = paths.filter((path) => path.startsWith("lib/"));
	return copies.length === 0
		? []
		: [`${name}: carries ${copies.length} of the base pack's lib paths, which it loads through its dependency`];
}

/** What a bare `@gavin-hu/pi-bytefly/lib/…` landing outside the install means: the checkout answered instead. */
export function resolutionProblems(name: string, resolved: string, install: string): string[] {
	// Relative rather than a prefix: Windows resolves `\` where the scratch tree was made with the same, and a
	// separator is not a directory it left.
	const inside = relative(install, resolved);
	if (!inside.startsWith("..") && !isAbsolute(inside)) return [];
	return [`${name}: @gavin-hu/pi-bytefly/lib/… resolves to ${resolved}, outside the install at ${install}`];
}

/**
 * What a staged manifest asks for that the scratch tree cannot answer.
 *
 * A facet's staged manifest depends on the base at the exact released version, which is a registry range the
 * install cannot answer from the tarballs it was given, and the red reads as a packaging fault rather than a
 * missing row. So the same five names are named again under the install's `overrides`, and this is the
 * judgement that says which one is missing rather than letting the package manager say it.
 */
export function overrideProblems(
	manifest: Manifest,
	overrides: Readonly<Record<string, string>>,
	names: readonly string[] = PUBLISHED.map((pkg) => pkg.name),
): string[] {
	return Object.entries(manifest.dependencies ?? {})
		.filter(([dependency]) => names.includes(dependency) && overrides[dependency] === undefined)
		.map(
			([dependency, range]) =>
				`${manifest.name}: depends on ${dependency} at ${range}, and the install has no override for it — name ${dependency} under overrides as its tarball`,
		);
}

/** What a name's declared entries and the entries the install carries get wrong about each other. */
export function entryProblems(name: string, declared: readonly string[], shipped: readonly string[]): string[] {
	const problems: string[] = [];
	for (const entry of declared) {
		if (!shipped.includes(entry)) problems.push(`${name}: declares ${entry}, which the install does not carry`);
	}
	for (const entry of shipped) {
		if (!declared.includes(entry)) problems.push(`${name}: carries ${entry}, which its manifest does not declare`);
	}
	return problems;
}

/** Every path an installed directory holds, package-relative and sorted, without a nested `node_modules`. */
function installedPaths(dir: string): string[] {
	const found: string[] = [];
	const walk = (from: string): void => {
		for (const entry of readdirSync(from, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const path = join(from, entry.name);
			if (entry.isDirectory()) walk(path);
			else found.push(relative(dir, path).split("\\").join("/"));
		}
	};
	walk(dir);
	return found.sort();
}

/** Every extension entry a name's installed tree carries, as its manifest spells one: `./extensions/<s>/index.ts`. */
function carriedEntries(paths: readonly string[]): string[] {
	return paths
		.filter((path) => /^extensions\/[^/]+\/index\.ts$/u.test(path))
		.map((path) => `./${path}`)
		.sort();
}

/** How many things a factory registered for the host to hold, as `test/extension-load.test.ts` counts it. */
function registrations(fake: ReturnType<typeof createFakePi>): number {
	return (
		fake.tools.size +
		fake.commands.size +
		fake.flags.size +
		fake.shortcuts.size +
		fake.handlers.size +
		fake.renderers.size +
		fake.messageRenderers.size +
		fake.toolRenderers.length +
		fake.markdownTransformers.length
	);
}

/**
 * Import every entry a name declares, through the fake runtime and a throwaway agent directory, and hold each
 * factory to registering something — the load half of an install, which no tarball listing can answer.
 */
async function loadProblems(dir: string, name: string, entries: readonly string[]): Promise<string[]> {
	const problems: string[] = [];
	for (const entry of entries) {
		const file = join(dir, entry);
		if (!existsSync(file)) {
			problems.push(`${name}: declares ${entry}, which the install does not carry`);
			continue;
		}
		let factory: unknown;
		try {
			factory = ((await import(file)) as { default?: unknown }).default;
		} catch (error) {
			problems.push(`${name}: ${entry} does not import: ${(error as Error).message}`);
			continue;
		}
		if (typeof factory !== "function") {
			problems.push(`${name}: ${entry} exports no default function`);
			continue;
		}
		const registered = await withAgentDir(async () =>
			withEnv(ALL_EXTENSIONS_ENV, () => {
				const fake = createFakePi();
				(factory as (pi: unknown) => void)(fake.pi);
				return registrations(fake);
			}),
		);
		if (registered === 0) problems.push(`${name}: ${entry} registered nothing`);
	}
	return problems;
}

/** The repository, which is where the machine's own `node_modules` sits. */
const REPO = join(import.meta.dir, "..");

/**
 * The five host peers as this checkout supplies them: the install's one exemption, being intentionally linked.
 *
 * They are linked into the tree rather than named as dependencies, because bun resolves a peer it is told
 * about: a `file:` directory becomes a workspace whose devDependencies are installed beside it, and the graph
 * that pulls (`vitest`, `@types/*`) is a consumer's Pi to supply, not a scratch tree's.
 */
function linkHostPeers(nodeModules: string): void {
	for (const name of Object.keys(manifestOf(BASE).peerDependencies ?? {})) {
		const target = join(nodeModules, name);
		if (existsSync(target)) continue;
		mkdirSync(join(nodeModules, scopeOf(name)), { recursive: true });
		symlinkSync(join(REPO, "node_modules", name), target);
	}
}

/** The directory a package name sits in: `@scope/name` holds a scope directory, a bare name does not. */
function scopeOf(name: string): string {
	return name.startsWith("@") ? name.slice(0, name.indexOf("/")) : ".";
}

/**
 * Every package version this checkout has installed, as `<name>` → `<version>`.
 *
 * Both halves of bun's layout are read: the hoisted top level, and the `.bun/<name>@<version>` store that
 * holds every transitive it resolved. The scratch install names these under `overrides`, because a fresh
 * resolution asks this machine's registry for the newest version of each range — and the mirror is behind,
 * so `argparse ^3.0.3` and `@aws-sdk/core ^3.981.4` do not exist there at all, while this tree runs them.
 */
function installedVersions(): Record<string, string> {
	const versions: Record<string, string> = {};
	const hoisted = join(REPO, "node_modules");
	for (const entry of readdirSync(join(hoisted, ".bun"))) {
		const at = entry.lastIndexOf("@");
		if (at <= 0) continue;
		versions[entry.slice(0, at).replace("+", "/")] = entry.slice(at + 1);
	}
	const read = (dir: string, scope?: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name.startsWith(".")) continue;
			const path = join(dir, entry.name);
			if (scope === undefined && entry.name.startsWith("@")) {
				read(path, entry.name);
				continue;
			}
			const file = join(path, "package.json");
			if (!existsSync(file)) continue;
			const manifest = JSON.parse(readFileSync(file, "utf-8")) as Manifest;
			if (manifest.version !== undefined)
				versions[scope === undefined ? entry.name : `${scope}/${entry.name}`] = manifest.version;
		}
	};
	read(hoisted);
	return versions;
}

/** Write the scratch tree's own manifest, and answer its directory. */
function writeInstall(dir: string, dependencies: Record<string, string>, overrides?: Record<string, string>): string {
	mkdirSync(dir, { recursive: true });
	const manifest: Record<string, unknown> = { name: "pi-install", private: true, dependencies };
	if (overrides !== undefined) manifest.overrides = overrides;
	writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	return dir;
}

/**
 * What a failed install says: the names the package manager could not resolve, and the one thing to check. A
 * cold cache or a mirror that lags the ranges reds naming a package, never as a packaging fault.
 */
function installFailure(dir: string, code: number, stderr: string): string {
	const said = stderr
		.split("\n")
		.filter((line) => line.startsWith("error:"))
		.slice(0, 3)
		.join(" ");
	return `the install in ${dir} exited ${code}: ${said} — the registry's answer for a name this checkout installs, not a packaging fault`;
}

/** Where the five come from: the staged tarballs, or the registry a publish wrote. */
export interface InstallOptions {
	/** The scratch tree to write into; a fresh `pi-install-` directory when absent, removed on the way out. */
	readonly into?: string;
	readonly source?: "staged" | "registry";
	/** The released number the registry source installs; the base manifest's when absent. */
	readonly version?: string;
}

/**
 * Every problem an install of the five has, judged on what it put on disk and what loads from there.
 *
 * Staged is the gate's source and registry is the confirmation a publish owes, and the tarball comparison is
 * the one judgement the registry source skips: it has no tarball of ours to compare against, so the install's
 * own manifest, its unpack, the library's resolution and every entry's load are what it still answers.
 */
export async function installProblems(options: InstallOptions = {}): Promise<string[]> {
	const scratch = options.into ?? realpathSync(mkdtempSync(join(tmpdir(), "pi-install-")));
	const registry = options.source === "registry";
	const version = options.version ?? manifestOf(BASE).version ?? "0.0.0";
	try {
		// The five packs run at once, as `smoke()`'s do: in turn they were 22 to 24 seconds of one case.
		const packed = Object.fromEntries(
			registry
				? []
				: await Promise.all(
						PUBLISHED.map(async (pkg) => {
							const into = join(scratch, "tarballs", pkg.name.replace(/[@/]/g, "_"));
							await $`mkdir -p ${into}`.quiet();
							return [pkg.name, await pack(stage(pkg, scratch), into)] as const;
						}),
					),
		);
		const file = (name: string): string => `file:${packed[name]?.tarball}`;
		const dependencies = Object.fromEntries(PUBLISHED.map((pkg) => [pkg.name, registry ? version : file(pkg.name)]));
		const overrides = registry
			? undefined
			: { ...installedVersions(), ...Object.fromEntries(PUBLISHED.map((pkg) => [pkg.name, file(pkg.name)])) };
		const problems = PUBLISHED.flatMap((pkg) =>
			overrides === undefined ? [] : overrideProblems(manifestOf(pkg.root), overrides),
		);
		const dir = writeInstall(join(scratch, "install"), dependencies, overrides);
		// The five host peers are this checkout's copies, present before the install: a peer the tree already
		// satisfies is not one bun fetches, and Pi's own packages are the consumer's to supply.
		linkHostPeers(join(dir, "node_modules"));
		const install = registry ? $`bun install` : $`bun install --prefer-offline --omit=peer`;
		const run = await install.cwd(dir).nothrow().quiet();
		if (run.exitCode !== 0) return [...problems, installFailure(dir, run.exitCode, run.stderr.toString())];

		for (const pkg of PUBLISHED) {
			const installed = join(dir, "node_modules", pkg.name);
			const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf-8")) as Manifest;
			const paths = installedPaths(installed);
			problems.push(
				...installedProblems(
					pkg.name,
					{ linked: lstatSync(installed).isSymbolicLink(), paths },
					packed[pkg.name]?.paths,
				),
				...carriedLibraryProblems(pkg.name, paths, pkg.allInOne !== undefined),
			);
			const declared = manifest.pi?.extensions ?? [];
			problems.push(...entryProblems(pkg.name, declared, carriedEntries(paths)));
			// The entries name the library by bare specifier, so this is the resolution the load below takes.
			const from = join(installed, "extensions");
			try {
				const resolved = Bun.resolveSync("@gavin-hu/pi-bytefly/lib/host/env.ts", from);
				problems.push(...resolutionProblems(pkg.name, resolved, dir));
			} catch (error) {
				problems.push(
					`${pkg.name}: @gavin-hu/pi-bytefly/lib/… does not resolve from ${from}: ${(error as Error).message}`,
				);
			}
			problems.push(...(await loadProblems(installed, pkg.name, declared)));
		}
		return problems;
	} finally {
		if (options.into === undefined) rmSync(scratch, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const at = process.argv.indexOf("--source");
	const source = process.argv[at + 1] === "registry" ? "registry" : "staged";
	const versionAt = process.argv.indexOf("--version");
	const version = versionAt === -1 ? undefined : process.argv[versionAt + 1];
	const problems = source === "registry" ? await installProblems({ source, version }) : await smoke();
	if (problems.length > 0) {
		writeFileSync(join(tmpdir(), "packages-smoke.txt"), problems.join("\n"));
		console.error(problems.join("\n"));
		process.exit(1);
	}
	console.log(`${PUBLISHED.length} tarballs carry exactly what their manifests name`);
}
