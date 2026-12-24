/**
 * What npm would publish, written out as a directory per name.
 *
 * npm never packs above the package root, so three of the five tarballs cannot be produced where their
 * sources live: the all-in-one's nineteen entries are spread over four package directories, and every
 * facet's manifest says `"@gavin-hu/pi-bytefly": "workspace:*"` — a range npm refuses outside the
 * repository. Staging is the one place both are answered: it copies the sources each name declares
 * into a tree of its own, writes the manifest npm will read, and rewrites the workspace range to the
 * exact version the tag names.
 *
 * The base pack is the authority for the version, and the all-in-one takes the base's shared fields —
 * license, author, repository, peers, `publishConfig`, keywords, themes, image — because it owns no
 * directory to carry them. Skills are the one field it does not inherit whole: each pack's `skills/`
 * merges into the one `./skills` a session's Pi reads, so the all-in-one carries the union (five from
 * the base, `board-triage` from the team pack) rather than the base's five. Everything else about a
 * pack is the pack's own manifest, copied untouched: a second copy of a fact is what this change
 * removes, not what it adds.
 *
 * The all-in-one ships no `lib/`. Every one of its entries names the library by its bare specifier
 * (`@gavin-hu/pi-bytefly/lib/…`), which resolves through the dependency it declares — so a copy of the
 * library inside the tarball would be weight nothing loads.
 *
 * It does ship the pages a reader opens and the pictures they load: every extension page of the
 * extensions a name carries, the name's own README — the two entry READMEs for the all-in-one, the
 * pack directory's `README.md` for each pack — and every image those pages name — derived from the
 * pages themselves, so a screenshot no page shows cannot ride along and one a page shows cannot be
 * left behind. A pack and the all-in-one read the one derivation (`shippedPages`), so the two cannot
 * disagree about which picture a page loads, and the all-in-one's nineteen pages are the packs' union
 * — the same rule its entries follow. A pack README's relative links are rerooted from its package
 * directory to the staged package root, so `../../docs/…` in the checkout becomes `docs/…` in the
 * tarball.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";

/** The repository root: this module sits in `.github/`. */
const REPO = join(import.meta.dir, "..");

/** Where the base pack sits: the one package that owns the version, the deps and the library. */
const BASE = "packages/pi-bytefly";

/**
 * The all-in-one: what it carries, and the words its package card carries for it.
 */
interface AllInOne {
	/** The package directories whose extensions this name ships, beside the base's own. */
	readonly carries: readonly string[];
	/** What the package card says, since the all-in-one owns no directory to carry a description. */
	readonly description: string;
}

/** One publishable name: the directory it is assembled from, and the name npm sees. */
interface Publishable {
	/** The package directory, repository-relative — the source of the version and the shared fields. */
	readonly root: string;
	/** Its npm name, as `package.json` spells it. */
	readonly name: string;
	/** Present for the all-in-one alone: the packs it views, and the order it lists them in. */
	readonly allInOne?: AllInOne;
}

/** The all-in-one name, the view over the four packs: nineteen entries, one install. */
const ALL_IN_ONE: Publishable = {
	root: BASE,
	name: "@gavin-hu/my-pi-agent",
	allInOne: {
		carries: ["packages/pi-bytefly-code", "packages/pi-bytefly-team", "packages/pi-bytefly-wechat"],
		description:
			"The all-in-one: the base pack and its three facets — nineteen extensions, six skills and three themes in one install.",
	},
};

/** The five names one tag publishes: the four packs, then the all-in-one that views them. */
const PUBLISHED: readonly Publishable[] = [
	{ root: BASE, name: "@gavin-hu/pi-bytefly" },
	{ root: "packages/pi-bytefly-code", name: "@gavin-hu/pi-bytefly-code" },
	{ root: "packages/pi-bytefly-team", name: "@gavin-hu/pi-bytefly-team" },
	{ root: "packages/pi-bytefly-wechat", name: "@gavin-hu/pi-bytefly-wechat" },
	ALL_IN_ONE,
];

/** Where one name is staged: a directory named after it, so a scratch tree holds five tellable parts. */
function stageDir(into: string, name: string): string {
	return `${into}/${name.replace(/[@/]/gu, "_")}`;
}

/** A manifest, as the fields this script reads and writes: everything else travels as it was. */
export interface Manifest {
	readonly name: string;
	/** The released number a tag names; absent on a fixture written to be judged for something else. */
	readonly version?: string;
	readonly description?: string;
	/** The npm search terms, held here because this is the manifest npm reads; the all-in-one carries them. */
	readonly keywords?: readonly string[];
	readonly type?: string;
	readonly license?: string;
	readonly author?: string;
	readonly repository?: { readonly type: string; readonly url: string };
	readonly files?: readonly string[];
	readonly dependencies?: Readonly<Record<string, string>>;
	readonly peerDependencies?: Readonly<Record<string, string>>;
	readonly publishConfig?: Readonly<Record<string, unknown>>;
	readonly pi?: {
		readonly extensions?: readonly string[];
		readonly skills?: readonly string[];
		readonly themes?: readonly string[];
		readonly image?: string;
	};
}

/** One package's manifest, as the checkout holds it. */
export function manifestOf(root: string): Manifest {
	return JSON.parse(readFileSync(join(REPO, root, "package.json"), "utf-8")) as Manifest;
}

/** The version every name publishes: the base pack's, since one tag releases all five. */
function baseVersion(): string {
	const version = manifestOf(BASE).version;
	if (version === undefined) throw new Error(`${BASE}: the base manifest names no version`);
	return version;
}

/** A range as npm must see it: a workspace's own is the version the tag publishes. */
function exact(dependencies: Readonly<Record<string, string>>, version: string): Record<string, string> {
	return Object.fromEntries(
		Object.entries(dependencies).map(([name, range]) => [name, range === "workspace:*" ? version : range]),
	);
}

/** Every path to copy from one directory: the subtrees a tarball carries, and never a suite. */
function copyTree(from: string, to: string): void {
	if (!existsSync(from)) return;
	cpSync(from, to, {
		recursive: true,
		filter: (source) => !source.endsWith(".test.ts") && !source.split("/").includes("node_modules"),
	});
}

/** The two entry READMEs the all-in-one ships, when this checkout has them. */
const ENTRY_READMES: readonly string[] = ["README.md", "README.zh-CN.md"];

/** One file a name ships: where it lives in the checkout and where it lands in the staged tree. */
interface ShippedPage {
	readonly from: string;
	readonly to: string;
}

/** The page that documents one extension, named by the surface its entry sits in. */
function pageOf(surface: string): string {
	return `docs/extensions/${surface}.md`;
}

/** The extension pages that exist for these surfaces, in the order the surfaces are listed. */
function pagesOf(surfaces: readonly string[]): ShippedPage[] {
	return surfaces
		.map(pageOf)
		.filter((page) => existsSync(join(REPO, page)))
		.map((page) => ({ from: page, to: page }));
}

/** The surfaces a pack's own manifest declares: `./extensions/team/index.ts` is `team`. */
function surfacesOf(pkg: Publishable): string[] {
	return (manifestOf(pkg.root).pi?.extensions ?? []).map((entry) => entry.split("/").at(-2) ?? entry);
}

/** The all-in-one's two entry READMEs, in the order they ship. */
function entryReadmes(): ShippedPage[] {
	return ENTRY_READMES.filter((page) => existsSync(join(REPO, page))).map((page) => ({ from: page, to: page }));
}

/** One pack's `README.md`, staged at the package root under the same name. */
function packReadme(root: string): ShippedPage {
	const from = `${root}/README.md`;
	if (!existsSync(join(REPO, from))) throw new Error(`${root}: README.md is missing`);
	return { from, to: "README.md" };
}

/** The pages a name ships, its README first and its extensions' pages after. */
function shippedPages(surfaces: readonly string[], readmes: readonly ShippedPage[]): ShippedPage[] {
	return [...readmes, ...pagesOf(surfaces)];
}

/** The markdown link and the raw `<img src>` a page names a local target through. */
const MARKDOWN_LINK = /(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/gu;
const HTML_SOURCE = /(<img\b[^>]*\bsrc=")([^"]+)(")/gu;

/** One relative target, rerooted from `from` to the staged package root; absolute and anchored targets stay. */
function rerootedTarget(target: string, from: string): string {
	if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/iu.test(target)) return target;
	const hash = target.indexOf("#");
	const path = hash === -1 ? target : target.slice(0, hash);
	const anchor = hash === -1 ? "" : target.slice(hash);
	const resolved = posix.normalize(posix.join(from, path));
	if (resolved.startsWith("..")) return target;
	return `${resolved}${anchor}`;
}

/** A page's text with relative links rerooted from its checkout directory to the package root. */
function rerootedLinks(text: string, from: string): string {
	return text
		.replace(
			MARKDOWN_LINK,
			(_all, open: string, target: string, tail: string) => `${open}${rerootedTarget(target, from)}${tail}`,
		)
		.replace(
			HTML_SOURCE,
			(_all, open: string, target: string, tail: string) => `${open}${rerootedTarget(target, from)}${tail}`,
		);
}

/** Copy the pages a name ships, and the pictures they load, into its staged tree. */
function copyShipped(dir: string, pages: readonly ShippedPage[]): string[] {
	const pictures = shippedPictures(pages.map((page) => page.from));
	for (const page of pages) {
		const from = join(REPO, page.from);
		if (!existsSync(from)) continue;
		const to = join(dir, page.to);
		mkdirSync(dirname(to), { recursive: true });
		if (page.from === page.to) cpSync(from, to);
		else writeFileSync(to, rerootedLinks(readFileSync(from, "utf-8"), posix.dirname(page.from)));
	}
	for (const path of pictures) {
		const from = join(REPO, path);
		if (!existsSync(from)) continue;
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		cpSync(from, join(dir, path));
	}
	return pictures;
}

/** One pack, as it stands: its own manifest, its own sources, its own pages, and the base's version. */
function stagePack(pkg: Publishable, into: string): string {
	const dir = stageDir(into, pkg.name);
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	for (const kind of ["extensions", "lib", "skills", "themes"]) copyTree(join(REPO, pkg.root, kind), join(dir, kind));
	const own = manifestOf(pkg.root);
	// Each pack ships its own README.md rather than the all-in-one's two entry READMEs.
	const pages = shippedPages(surfacesOf(pkg), [packReadme(pkg.root)]);
	const pictures = copyShipped(dir, pages);
	const version = baseVersion();
	const manifest: Manifest = {
		...own,
		version,
		// The pages are this name's to ship, so they come first and the pack's own `files` — which end
		// with the suite exclusion — follow, so one negation still covers the whole list.
		files: [...pages.map((page) => page.to), ...pictures, ...(own.files ?? [])],
		dependencies: exact(own.dependencies ?? {}, version),
	};
	writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	return dir;
}

/** The directory a surface's entry sits in, over the base and every pack the all-in-one carries. */
function surfaceOwner(surface: string, carries: readonly string[]): string | undefined {
	for (const root of [BASE, ...carries]) {
		if (existsSync(join(REPO, root, "extensions", surface, "index.ts"))) return root;
	}
	return undefined;
}

/**
 * The surfaces the all-in-one lists, in the order the root manifest declares them.
 *
 * That list is the one a `pi install git:…` reads, so deriving the tarball's from it keeps a single
 * order in the tree: the gate holds the root's list to the packs' union, and `bytefly` last.
 */
function listedSurfaces(): string[] {
	const root = JSON.parse(readFileSync(join(REPO, "package.json"), "utf-8")) as { pi?: { extensions?: string[] } };
	return (root.pi?.extensions ?? []).map((entry) => entry.split("/").at(-2) ?? entry);
}

/** The markdown image and the raw `<img src>` a page loads a picture through. */
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(([^)\s]+)\)/gu;
const HTML_IMAGE = /<img[^>]+src="([^"]+)"/gu;
const PICTURE = /\.(?:png|jpe?g|gif|svg|webp)$/iu;

/** Every picture these pages load, as a path from the package root. */
export function shippedPictures(pages: readonly string[]): string[] {
	const found = new Set<string>();
	for (const page of pages) {
		const text = readFileSync(join(REPO, page), "utf-8");
		for (const pattern of [MARKDOWN_IMAGE, HTML_IMAGE]) {
			for (const match of text.matchAll(pattern)) {
				const target = match[1];
				if (target === undefined || !PICTURE.test(target) || /^(?:https?:|\/\/|\/)/iu.test(target)) continue;
				found.add(posix.normalize(posix.join(posix.dirname(page), target)));
			}
		}
	}
	return [...found].sort();
}

/**
 * The all-in-one's manifest: the base's shared fields, the packs' entries, and no library copy.
 */
function allInOneManifest(pages: readonly string[], pictures: readonly string[]): Manifest {
	const base = manifestOf(BASE);
	const version = baseVersion();
	const view = ALL_IN_ONE.allInOne;
	if (view === undefined) throw new Error(`${ALL_IN_ONE.name}: the all-in-one names no view`);
	const carried = [BASE, ...view.carries].map((root) => {
		const pkg = PUBLISHED.find((entry) => entry.root === root);
		if (pkg === undefined) throw new Error(`${root}: carried by ${ALL_IN_ONE.name} and no published name`);
		return [pkg.name, version];
	});
	return {
		name: ALL_IN_ONE.name,
		version,
		description: view.description,
		keywords: base.keywords,
		type: base.type,
		license: base.license,
		author: base.author,
		repository: base.repository,
		files: ["extensions/**", "skills/**", "themes/**", ...pages, ...pictures, "!**/*.test.ts"],
		dependencies: Object.fromEntries(carried),
		peerDependencies: base.peerDependencies,
		publishConfig: base.publishConfig,
		pi: {
			extensions: listedSurfaces().map((surface) => `./extensions/${surface}/index.ts`),
			skills: mergedSkills(),
			themes: base.pi?.themes,
			image: base.pi?.image,
		},
	};
}

/** The packs the all-in-one merges skills from, in the order it carries them. */
function skillOwners(): string[] {
	const view = ALL_IN_ONE.allInOne;
	if (view === undefined) throw new Error(`${ALL_IN_ONE.name}: the all-in-one names no view`);
	return [BASE, ...view.carries];
}

/** The directory one pack declares for a `pi` field, as its own root spells it: `./themes/*.json` is `themes`. */
function declaredDir(root: string, field: "skills" | "themes"): string[] {
	return (manifestOf(root).pi?.[field] ?? []).map((path) => {
		const declared = path.replace(/^\.\//, "");
		const dir = posix.dirname(declared);
		return dir === "." ? declared : dir;
	});
}

/**
 * The skills directory the all-in-one declares: the one its packs' skills merge into.
 *
 * The base carries five skills and the team pack the sixth, and a session's Pi reads one
 * directory, so the stager copies every pack's skills into that one path. A pack that declared a
 * different directory would land its skills where the manifest does not point, so that is refused
 * here rather than shipped half-listed.
 */
function mergedSkills(): string[] | undefined {
	const declared = [...new Set(skillOwners().flatMap((root) => declaredDir(root, "skills")))];
	if (declared.length === 0) return undefined;
	const [only] = declared;
	if (declared.length > 1 || only === undefined) {
		throw new Error(
			`${ALL_IN_ONE.name}: the packs declare ${declared.join(", ")} for pi.skills, and one install reads one directory`,
		);
	}
	return [`./${only}`];
}

/**
 * The all-in-one, assembled: every pack's surfaces under one `extensions/`, their skills in one
 * `skills/`, and the base's themes.
 */
function stageAllInOne(into: string): string {
	const dir = stageDir(into, ALL_IN_ONE.name);
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const view = ALL_IN_ONE.allInOne;
	if (view === undefined) throw new Error(`${ALL_IN_ONE.name}: the all-in-one names no view`);
	for (const surface of listedSurfaces()) {
		const owner = surfaceOwner(surface, view.carries);
		if (owner === undefined) throw new Error(`${ALL_IN_ONE.name}: ${surface} is in no pack this name carries`);
		copyTree(join(REPO, owner, "extensions", surface), join(dir, "extensions", surface));
	}
	copyTree(join(REPO, BASE, "themes"), join(dir, declaredDir(BASE, "themes")[0] ?? "themes"));
	const skills = mergedSkills();
	for (const root of skillOwners()) {
		for (const skill of declaredDir(root, "skills")) copyTree(join(REPO, root, skill), join(dir, skills?.[0] ?? skill));
	}
	const pages = shippedPages(listedSurfaces(), entryReadmes());
	const pictures = copyShipped(dir, pages);
	writeFileSync(
		join(dir, "package.json"),
		`${JSON.stringify(
			allInOneManifest(
				pages.map((page) => page.to),
				pictures,
			),
			null,
			2,
		)}\n`,
	);
	return dir;
}

/** Write one name's publishable tree and answer its directory. */
export function stage(pkg: Publishable, into: string): string {
	mkdirSync(into, { recursive: true });
	return pkg.allInOne === undefined ? stagePack(pkg, into) : stageAllInOne(into);
}

/** Every published name, staged into one directory: what a publish run hands npm, name by name. */
export function stageAll(into: string = mkdtempSync(join(tmpdir(), "pi-stage-"))): readonly string[] {
	return PUBLISHED.map((pkg) => stage(pkg, into));
}

if (import.meta.main) {
	const at = process.argv.indexOf("--into");
	const asked = at === -1 ? undefined : process.argv[at + 1];
	if (asked !== undefined && (!existsSync(asked) || !statSync(asked).isDirectory())) {
		mkdirSync(asked, { recursive: true });
	}
	const staged = stageAll(asked);
	for (const dir of staged) console.log(dir);
}
