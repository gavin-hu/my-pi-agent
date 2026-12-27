/**
 * The publish stager: five names assembled from one tree, with each tarball
 * carrying what its own manifest declares and the all-in-one a view rather
 * than a second copy of the library.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { manifestOf, shippedPictures, stageAll, type Manifest } from "../../../../.github/stage-packages.ts";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));

const BASE = "@gavin-hu/pi-bytefly";
const CODE = "@gavin-hu/pi-bytefly-code";
const TEAM = "@gavin-hu/pi-bytefly-team";
const WECHAT = "@gavin-hu/pi-bytefly-wechat";
const ALL_IN_ONE = "@gavin-hu/my-pi-agent";
const PUBLISHED = [BASE, CODE, TEAM, WECHAT, ALL_IN_ONE] as const;

function readManifest(dir: string): Manifest {
	return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
}

function walk(dir: string, base = dir): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...walk(full, base));
		else if (statSync(full).isFile()) files.push(relative(base, full).split(sep).join("/"));
	}
	return files;
}

let root = "";
let staged: readonly string[] = [];

function dirOf(name: string): string {
	const dir = staged.find((candidate) => readManifest(candidate).name === name);
	if (dir === undefined) throw new Error(`${name}: was not staged`);
	return dir;
}

function stagedManifest(name: string): Manifest {
	return readManifest(dirOf(name));
}

function baseVersion(): string {
	const version = manifestOf("packages/pi-bytefly").version;
	if (version === undefined) throw new Error("packages/pi-bytefly: the base manifest names no version");
	return version;
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "pi-stage-test-"));
	staged = stageAll(root);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("stageAll", () => {
	test("writes one directory per published name, in the published order", () => {
		expect(staged.map((dir) => readManifest(dir).name)).toEqual([...PUBLISHED]);
		for (const dir of staged) expect(existsSync(join(dir, "package.json"))).toBe(true);
	});

	test("gives every staged name the base version and no workspace range", () => {
		const version = baseVersion();
		for (const name of PUBLISHED) {
			const manifest = stagedManifest(name);
			expect(manifest.version, name).toBe(version);
			expect(JSON.stringify(manifest), name).not.toContain("workspace:");
		}
	});

	test("rewrites each facet's workspace dependency to the exact released version", () => {
		const version = baseVersion();
		for (const name of [CODE, TEAM, WECHAT]) {
			expect(stagedManifest(name).dependencies?.[BASE], name).toBe(version);
		}
		for (const name of PUBLISHED) {
			for (const [dependency, range] of Object.entries(stagedManifest(name).dependencies ?? {})) {
				if (dependency === BASE || dependency.startsWith("@gavin-hu/")) expect(range, name).toBe(version);
			}
		}
	});

	test("keeps the all-in-one a view, with no library copy and every pack's surface", () => {
		const dir = dirOf(ALL_IN_ONE);
		const manifest = stagedManifest(ALL_IN_ONE);
		const version = baseVersion();
		expect(existsSync(join(dir, "lib"))).toBe(false);
		expect(manifest.dependencies).toEqual({
			[BASE]: version,
			[CODE]: version,
			[TEAM]: version,
			[WECHAT]: version,
		});
		const rootManifest = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as Manifest;
		const surfaces = (rootManifest.pi?.extensions ?? []).map(
			(entry) => entry.split("/extensions/")[1]?.split("/")[0] ?? "",
		);
		expect(manifest.pi?.extensions).toHaveLength(surfaces.length);
		for (const surface of surfaces) {
			expect(surface, surfaces.join(", ")).not.toBe("");
			const entry = `./extensions/${surface}/index.ts`;
			expect(manifest.pi?.extensions, surface).toContain(entry);
			expect(existsSync(join(dir, entry)), entry).toBe(true);
		}
		expect(manifest.pi?.skills).toEqual(["./skills"]);
		expect(manifest.pi?.themes).toEqual(manifestOf("packages/pi-bytefly").pi?.themes);
	});

	test("merges the packs' skills and themes into the all-in-one", () => {
		const dir = dirOf(ALL_IN_ONE);
		expect(existsSync(join(dir, "skills/board-triage/SKILL.md"))).toBe(true);
		expect(existsSync(join(dir, "skills/doctor/SKILL.md"))).toBe(true);
		expect(existsSync(join(dir, "skills/delegate/SKILL.md"))).toBe(true);
		expect(existsSync(join(dir, "skills/review/SKILL.md"))).toBe(true);
		expect(existsSync(join(dir, "skills/refactor/SKILL.md"))).toBe(false);
		expect(existsSync(join(dir, "themes/bytefly-warm.json"))).toBe(true);
	});

	test("ships the all-in-one's READMEs, pictures and LICENSE", () => {
		const dir = dirOf(ALL_IN_ONE);
		const manifest = stagedManifest(ALL_IN_ONE);
		expect("private" in manifest).toBe(false);
		for (const file of ["LICENSE", "README.md", "README.zh-CN.md", "assets/screens/hero.png"]) {
			expect(manifest.files, file).toContain(file);
			expect(existsSync(join(dir, file)), file).toBe(true);
		}
		expect(readFileSync(join(dir, "README.md"), "utf8")).toBe(readFileSync(join(REPO, "README.md"), "utf8"));
	});
});

describe("stagePack", () => {
	test("ships each pack's own skills in its own tarball", () => {
		const base = dirOf(BASE);
		const code = dirOf(CODE);
		const team = dirOf(TEAM);
		expect(existsSync(join(base, "skills/delegate/SKILL.md"))).toBe(true);
		expect(existsSync(join(base, "skills/refactor/SKILL.md"))).toBe(false);
		expect(existsSync(join(code, "skills/review/SKILL.md"))).toBe(true);
		expect(existsSync(join(team, "skills/board-triage/SKILL.md"))).toBe(true);
		expect(stagedManifest(CODE).pi?.skills).toEqual(["./skills"]);
		expect(stagedManifest(CODE).files).toContain("skills/**");
	});

	test("gives every pack its manifest, README and LICENSE", () => {
		for (const name of [BASE, CODE, TEAM, WECHAT]) {
			const dir = dirOf(name);
			const manifest = stagedManifest(name);
			expect(manifest.name, name).toBe(name);
			expect(manifest.files?.slice(0, 2), name).toEqual(["LICENSE", "README.md"]);
			expect(existsSync(join(dir, "LICENSE")), name).toBe(true);
			expect(existsSync(join(dir, "README.md")), name).toBe(true);
		}
	});

	test("reroots a pack README's relative pictures to the staged package root", () => {
		const dir = dirOf(BASE);
		const readme = readFileSync(join(dir, "README.md"), "utf8");
		expect(readme).not.toContain("../../site/");
		expect(readme).toContain("](site/assets/screens/bytefly-warm.webp)");
		const manifest = stagedManifest(BASE);
		for (const picture of ["site/assets/screens/bytefly-warm.webp", "site/assets/screens/base-plan-warm.webp"]) {
			expect(manifest.files, picture).toContain(picture);
			expect(existsSync(join(dir, picture)), picture).toBe(true);
		}
	});

	test("keeps the pack's own files exclusions after prepending the pages", () => {
		expect(stagedManifest(BASE).files).toContain("!**/*.test.ts");
		expect(stagedManifest(CODE).files).toContain("!fixtures/**");
	});

	test("excludes test suites from every staged tree", () => {
		for (const dir of staged) {
			const files = walk(dir);
			const name = readManifest(dir).name;
			expect(
				files.filter((file) => file.endsWith(".test.ts")),
				name,
			).toEqual([]);
			expect(
				files.filter((file) => file.split("/").includes("node_modules")),
				name,
			).toEqual([]);
		}
		expect(existsSync(join(dirOf(BASE), "extensions/plan/todos.test.ts"))).toBe(false);
		expect(existsSync(join(dirOf(ALL_IN_ONE), "extensions/plan/todos.test.ts"))).toBe(false);
	});
});

describe("shippedPictures", () => {
	test("finds the local pictures the entry READMEs load and ignores remote badges", () => {
		const pictures = shippedPictures(["README.md", "README.zh-CN.md"]);
		expect(pictures).toContain("assets/screens/hero.png");
		expect(pictures.every((picture) => !/^[a-z][a-z0-9+.-]*:/iu.test(picture))).toBe(true);
		expect([...pictures].sort()).toEqual([...pictures]);
		for (const picture of pictures) expect(existsSync(join(REPO, picture)), picture).toBe(true);
	});

	test("finds a pack README's pictures from the pack directory and returns them sorted", () => {
		const pictures = shippedPictures(["packages/pi-bytefly/README.md"]);
		expect(pictures).toContain("site/assets/screens/bytefly-warm.webp");
		expect(pictures).toContain("site/assets/screens/base-plan-warm.webp");
		expect([...pictures].sort()).toEqual([...pictures]);
		for (const picture of pictures) expect(existsSync(join(REPO, picture)), picture).toBe(true);
	});
});
