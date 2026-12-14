/**
 * The packaging sweep: each published name's tarball against its own `pi` manifest.
 *
 * `packages-smoke.ts` holds the reading; these are the cases that keep the reading honest, and the one
 * that runs it over the five real tarballs — the card's acceptance criterion, which no suite that imports
 * the checkout can answer.
 *
 * That case is also the tree's slowest and the only one that pays five real `bun pm pack` calls, so it
 * declares `PACK_BUDGET_MS` rather than inherit `CASE_BUDGET_MS`: a box carrying a full sweep starved it
 * past a minute while its manifests were right (#1727). The file's other cases keep the tree's one budget,
 * because nothing else here packs anything.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_IN_ONE, BASE, PUBLISHED } from "./packages.ts";
import { CASE_BUDGET_MS } from "../test/helpers/budget.ts";
import {
	carriedLibraryProblems,
	entryProblems,
	installProblems,
	installedProblems,
	type Manifest,
	manifestProblems,
	overrideProblems,
	pathsOf,
	resolutionProblems,
	smoke,
	smokeProblems,
} from "./packages-smoke.ts";
import { stage } from "./stage.ts";

/**
 * The slowest time the five packs have been measured at with nothing else on the box: 27 s on the machine
 * that filed #1727, against 10.5 s on a quiet one. The worst of them is the one the budget is derived
 * from, so a quiet box buys margin rather than lending it.
 */
const PACK_ALONE_MS = 27_000;

/**
 * What the pack case declares: three times its slowest measured time, and above the tree's one budget.
 * A box with four copies of this file alive at once ran the case at 43.7–43.8 s, so this leaves it room
 * to be contended and still report — the shape #1727 reded at exactly 60000 ms with nothing wrong.
 */
const PACK_BUDGET_MS = 3 * PACK_ALONE_MS;

/**
 * The slowest the install has been measured at with nothing else on the box: 16 s — the five packs' eleven
 * seconds of packing and five of install and load. It names the pack case's own 27 s because this case packs
 * the same five tarballs and starves the same way; the install is not a reason to give it less room than the
 * half it contains.
 */
const INSTALL_ALONE_MS = 27_000;

/** What the install case declares: the same factor and the same shape as `PACK_BUDGET_MS`, and above 60 s. */
const INSTALL_BUDGET_MS = 3 * INSTALL_ALONE_MS;

const MANIFEST: Manifest = {
	name: "@gavin-hu/pi-bytefly-code",
	pi: { extensions: ["./extensions/codebase/index.ts"] },
};

describe("a tarball's file list", () => {
	test("keeps the paths, without the directory the packer wraps them in", () => {
		const listing = ["package/package.json", "package/extensions/codebase/index.ts", "", "Total files: 2"].join("\n");
		expect(pathsOf(listing)).toEqual(["extensions/codebase/index.ts", "package.json"]);
	});
});

describe("what a tarball gets wrong", () => {
	test("says nothing when the entry and the manifest agree", () => {
		expect(smokeProblems(MANIFEST, ["extensions/codebase/index.ts", "package.json", "README.md"])).toEqual([]);
	});

	test("refuses a tarball that carries no README.md", () => {
		expect(smokeProblems(MANIFEST, ["extensions/codebase/index.ts", "package.json"])).toEqual([
			"@gavin-hu/pi-bytefly-code: carries no README.md, so its npm page renders no front door",
		]);
	});

	test("names an entry the tarball does not carry", () => {
		expect(smokeProblems(MANIFEST, ["package.json", "README.md"])).toEqual([
			"@gavin-hu/pi-bytefly-code: names ./extensions/codebase/index.ts, which the tarball does not carry",
		]);
	});

	test("refuses a suite shipped inside the package", () => {
		const problems = smokeProblems(MANIFEST, [
			"extensions/codebase/index.ts",
			"extensions/codebase/tools.test.ts",
			"README.md",
		]);
		expect(problems).toEqual([
			"@gavin-hu/pi-bytefly-code: ships extensions/codebase/tools.test.ts, a suite belongs to the workspace",
		]);
	});

	test("refuses a files pattern that matches nothing", () => {
		// The shape the four packs shipped: a manifest declaring a docs page and a screenshot it never held.
		const manifest: Manifest = {
			name: "@gavin-hu/pi-bytefly-team",
			files: ["extensions/**", "docs/extensions/**", "!**/*.test.ts"],
			pi: { extensions: ["./extensions/team/index.ts"] },
		};
		expect(smokeProblems(manifest, ["extensions/team/index.ts", "package.json", "README.md"])).toEqual([
			"@gavin-hu/pi-bytefly-team: files docs/extensions/** matches nothing in the tarball",
		]);
	});

	test("refuses a card image whose file the repository lost", () => {
		// A raw URL of this repository names this tree, so it is read here rather than taken on trust.
		const manifest: Manifest = {
			name: "@gavin-hu/pi-bytefly-team",
			pi: {
				extensions: ["./extensions/team/index.ts"],
				image: "https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/team-board.png",
			},
		};
		const resolves = (path: string): boolean => path === "assets/screens/board.png";
		expect(smokeProblems(manifest, ["extensions/team/index.ts", "README.md"], resolves)).toEqual([
			"@gavin-hu/pi-bytefly-team: names image https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/team-board.png, which is not in the repository",
		]);
	});

	test("accepts a card image the repository holds, and one that is somebody else's URL", () => {
		const mine: Manifest = {
			name: "team",
			pi: {
				extensions: ["./extensions/team/index.ts"],
				image: "https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/board.png",
			},
		};
		const theirs: Manifest = {
			name: "team",
			pi: { extensions: ["./extensions/team/index.ts"], image: "https://example.com/a.png" },
		};
		const resolves = (path: string): boolean => path === "assets/screens/board.png";
		expect(smokeProblems(mine, ["extensions/team/index.ts", "README.md"], resolves)).toEqual([]);
		expect(smokeProblems(theirs, ["extensions/team/index.ts", "README.md"], resolves)).toEqual([]);
	});

	test("names a skills or themes path the tarball does not hold", () => {
		// The case the root's own `./skills` was: the field resolved before the move and named nothing after it.
		const manifest: Manifest = {
			name: "@gavin-hu/my-pi-agent",
			pi: { extensions: ["./extensions/serve.ts"], skills: ["./skills"], themes: ["./themes/*.json"] },
		};
		const problems = smokeProblems(manifest, [
			"extensions/serve.ts",
			"packages/pi-bytefly/skills/doctor/SKILL.md",
			"README.md",
		]);
		expect(problems).toEqual([
			"@gavin-hu/my-pi-agent: declares skills ./skills, which the tarball does not carry",
			"@gavin-hu/my-pi-agent: declares themes ./themes/*.json, which the tarball does not carry",
		]);
	});

	test("accepts a skills directory and a theme glob the tarball does hold", () => {
		const manifest: Manifest = {
			name: "@gavin-hu/my-pi-agent",
			pi: {
				extensions: ["./extensions/serve.ts"],
				skills: ["./packages/pi-bytefly/skills"],
				themes: ["./packages/pi-bytefly/themes/*.json"],
			},
		};
		expect(
			smokeProblems(manifest, [
				"extensions/serve.ts",
				"packages/pi-bytefly/skills/doctor/SKILL.md",
				"packages/pi-bytefly/themes/bytefly.json",
				"README.md",
			]),
		).toEqual([]);
	});
});

describe("what a staged manifest gets wrong", () => {
	const SIGNED: Manifest = {
		name: "@gavin-hu/pi-bytefly-team",
		dependencies: { "@gavin-hu/pi-bytefly": "0.34.0" },
		publishConfig: { access: "public", provenance: true },
	};

	test("says nothing when the manifest is signed and names no workspace range", () => {
		expect(manifestProblems(SIGNED)).toEqual([]);
	});

	test("refuses a tarball that would publish unsigned", () => {
		// The root's own case until this change: a manifest with no `publishConfig` could only publish
		// from a machine that added the flag by hand.
		expect(manifestProblems({ name: "team" })).toEqual([
			"team: staged without publishConfig.provenance, so a publish would be unsigned",
			"team: staged without publishConfig.access public, so the publish would be refused",
		]);
	});

	test("refuses a range no registry knows", () => {
		// What every facet shipped until now: `workspace:*` is a repository range, and npm refuses it.
		const manifest: Manifest = { ...SIGNED, dependencies: { "@gavin-hu/pi-bytefly": "workspace:*" } };
		expect(manifestProblems(manifest)).toEqual([
			"@gavin-hu/pi-bytefly-team: depends on @gavin-hu/pi-bytefly at workspace:*, a range no registry knows",
		]);
	});
});

describe("what an install of one name gets wrong", () => {
	test("refuses a name installed as a link into this checkout", () => {
		expect(installedProblems("code", { linked: true, paths: [] }, [])).toEqual([
			"code: installed as a link, so the tarball was never unpacked",
		]);
	});

	test("holds a real directory to exactly the paths its tarball carries, both ways", () => {
		const installed = { linked: false, paths: ["extensions/a/x.ts", "package.json"] };
		expect(installedProblems("code", installed, ["lib/y.ts", "package.json"])).toEqual([
			"code: the install holds extensions/a/x.ts, which its tarball does not carry",
			"code: the install lost lib/y.ts, which its tarball carries",
		]);
		expect(installedProblems("code", installed, installed.paths)).toEqual([]);
	});
});

describe("what an installed name loads", () => {
	test("refuses an all-in-one carrying a copy of the library it depends on", () => {
		// Every entry names the library by bare specifier, so a copy of it inside the tarball is weight nothing loads.
		expect(carriedLibraryProblems("@gavin-hu/my-pi-agent", ["lib/base/path.ts", "package.json"], true)).toEqual([
			"@gavin-hu/my-pi-agent: carries 1 of the base pack's lib paths, which it loads through its dependency",
		]);
		expect(carriedLibraryProblems("@gavin-hu/pi-bytefly", ["lib/base/path.ts"], false)).toEqual([]);
	});

	test("refuses a library that resolves back into the checkout", () => {
		const inside = "/tmp/x/install/node_modules/@gavin-hu/pi-bytefly/lib/host/env.ts";
		expect(resolutionProblems("team", "/repo/packages/pi-bytefly/lib/host/env.ts", "/tmp/x/install")).toEqual([
			"team: @gavin-hu/pi-bytefly/lib/… resolves to /repo/packages/pi-bytefly/lib/host/env.ts, outside the install at /tmp/x/install",
		]);
		expect(resolutionProblems("team", inside, "/tmp/x/install")).toEqual([]);
		// Each platform's own separator: the install is made with it, so the judgement is a relative path.
		const scratch = join(tmpdir(), "pi-install-case");
		expect(resolutionProblems("team", join(scratch, "node_modules", "a", "lib", "env.ts"), scratch)).toEqual([]);
		expect(resolutionProblems("team", join(scratch, "..", "checkout", "lib", "env.ts"), scratch)).toHaveLength(1);
	});

	test("holds the installed entries to the ones its manifest declares, both ways", () => {
		const declared = ["./extensions/team/index.ts"];
		expect(entryProblems("team", declared, ["./extensions/team/index.ts", "./extensions/stray/index.ts"])).toEqual([
			"team: carries ./extensions/stray/index.ts, which its manifest does not declare",
		]);
		expect(entryProblems("team", declared, [])).toEqual([
			"team: declares ./extensions/team/index.ts, which the install does not carry",
		]);
	});
});

describe("what the scratch install asks for", () => {
	test("names a registry range it has no override for", () => {
		// A facet's staged manifest depends on the base at the released number, which the tarballs cannot answer.
		const facet: Manifest = { name: "code", dependencies: { "@gavin-hu/pi-bytefly": "0.35.0" } };
		expect(overrideProblems(facet, {})).toEqual([
			"code: depends on @gavin-hu/pi-bytefly at 0.35.0, and the install has no override for it — name @gavin-hu/pi-bytefly under overrides as its tarball",
		]);
		expect(overrideProblems(facet, { "@gavin-hu/pi-bytefly": "file:/tmp/base.tgz" })).toEqual([]);
	});
});

describe("the five names this workspace publishes", () => {
	test("is four packs and the all-in-one that carries them", () => {
		expect(PUBLISHED.map((pkg) => pkg.name)).toEqual([
			"@gavin-hu/pi-bytefly",
			"@gavin-hu/pi-bytefly-code",
			"@gavin-hu/pi-bytefly-team",
			"@gavin-hu/pi-bytefly-wechat",
			"@gavin-hu/my-pi-agent",
		]);
	});

	test("stages the all-in-one from the four pack directories", () => {
		// Three of the five tarballs cannot be packed where their sources live, so the base's view is the
		// table: one entry per surface, and the packs it reads them from beside it.
		const all = PUBLISHED.find((pkg) => pkg.allInOne !== undefined);
		expect(all?.root).toBe("packages/pi-bytefly");
		expect(all?.allInOne?.carries).toEqual([
			"packages/pi-bytefly-code",
			"packages/pi-bytefly-team",
			"packages/pi-bytefly-wechat",
		]);
	});

	test("stages every pack's skill into the all-in-one's one skills directory", async () => {
		// The base carries five skills and the team pack the sixth, and a session's Pi reads one
		// directory: the all-in-one used to copy the base's `skills/` alone, so `board-triage` shipped
		// in the team tarball and reachable from no other install. Both directions are the claim.
		const owned = [...new Bun.Glob("packages/*/skills/*/SKILL.md").scanSync({ cwd: join(import.meta.dir, "..") })].map(
			(file) => file.split("/").at(-2) ?? file,
		);
		expect(owned.length, "the packs carry the skills this case compares").toBeGreaterThan(1);
		const into = mkdtempSync(join(tmpdir(), "pi-stage-skills-"));
		try {
			const dir = stage(ALL_IN_ONE, into);
			const staged = [...new Bun.Glob("skills/*/SKILL.md").scanSync({ cwd: dir })].map(
				(file) => file.split("/").at(-2) ?? file,
			);
			expect(staged.sort(), "the all-in-one's skills are every pack's skills").toEqual([...new Set(owned)].sort());
		} finally {
			rmSync(into, { recursive: true, force: true });
		}
	});

	test("stages the all-in-one's nineteen surfaces in the order the root declares", async () => {
		// The root's `pi.extensions` is the git install's list, so the tarball reuses it rather than
		// keeping a second order: nineteen entries, the chrome last, each one a directory of its own.
		const into = mkdtempSync(join(tmpdir(), "pi-stage-order-"));
		try {
			const dir = stage(ALL_IN_ONE, into);
			const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as Manifest;
			const entries = (manifest.pi?.extensions ?? []).map((entry) => entry.split("/").at(-2));
			expect(entries).toHaveLength(19);
			expect(entries.at(-1)).toBe("bytefly");
			expect(new Set(entries).size).toBe(19);
			for (const entry of manifest.pi?.extensions ?? []) expect(existsSync(join(dir, entry))).toBe(true);
		} finally {
			rmSync(into, { recursive: true, force: true });
		}
	});

	test("ships every name's own page and README.md", async () => {
		// A pack used to publish bare while the all-in-one published nineteen, and `files` and `pi` are two
		// lists only a staged tree can settle: the page an extension's card needs is the page its pack stages.
		const into = mkdtempSync(join(tmpdir(), "pi-stage-pages-"));
		const repo = join(import.meta.dir, "..");
		const rootReadme = readFileSync(join(repo, "README.md"), "utf-8");
		try {
			for (const pkg of PUBLISHED) {
				const dir = stage(pkg, into);
				const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as Manifest;
				const surfaces = (manifest.pi?.extensions ?? []).map((entry) => entry.split("/").at(-2) ?? entry);
				for (const surface of surfaces) {
					const page = `docs/extensions/${surface}.md`;
					expect(existsSync(join(dir, page)), `${pkg.name}: ${page} is staged`).toBe(true);
					expect(manifest.files, `${pkg.name}: files names ${page}`).toContain(page);
				}
				const readmes = ["README.md", "README.zh-CN.md"].filter((page) => manifest.files?.includes(page));
				expect(readmes, `${pkg.name}: shipped READMEs`).toEqual(
					pkg.allInOne === undefined ? ["README.md"] : ["README.md", "README.zh-CN.md"],
				);
				const stagedReadme = readFileSync(join(dir, "README.md"), "utf-8");
				if (pkg.allInOne !== undefined) {
					expect(stagedReadme, `${pkg.name}: carries the root entry README`).toBe(rootReadme);
					continue;
				}
				// Each pack owns its front door: the base's is its own README, not the root's read as a base page.
				expect(existsSync(join(repo, pkg.root, "README.md")), `${pkg.name}: source README.md`).toBe(true);
				expect(stagedReadme, `${pkg.name}: starts as its own README`).toContain(`# ${pkg.name}`);
				expect(stagedReadme, `${pkg.name}: offers its install`).toContain(`pi install npm:${pkg.name}`);
				expect(stagedReadme, `${pkg.name}: is not the all-in-one README`).not.toBe(rootReadme);
				expect(stagedReadme, `${pkg.name}: links rerooted to the package root`).not.toContain("](../../");
			}
		} finally {
			rmSync(into, { recursive: true, force: true });
		}
	});

	test(
		"carries exactly what each manifest names",
		async () => {
			// The real tarballs: a `files` entry and a `pi` entry are two lists, and only the packed tree says
			// whether they agree. The five packs run at once — in turn they were 22 to 24 seconds — and the I/O is
			// `bun`'s, so a full sweep on a busy box starved it past the inherited budget while nothing was wrong
			// with packaging. Hence `PACK_BUDGET_MS`, which is this case's own and nobody else's (#1727).
			expect(await smoke()).toEqual([]);
		},
		PACK_BUDGET_MS,
	);

	test(
		"installs into a scratch tree, and loads exactly the entries it declares",
		async () => {
			// The half a tarball listing cannot answer (#1659): what an install puts on disk, and what loads
			// from there — five real tarballs, one `bun install --prefer-offline`, and every installed entry.
			expect(await installProblems()).toEqual([]);
		},
		INSTALL_BUDGET_MS,
	);
});

describe("the budget the pack case gets", () => {
	test("is three times the slowest alone-time measured, and above the tree's one budget", () => {
		// The guard on the exception: a trim to the tree's number, or a factor cut to two, reds here rather
		// than on a loaded box six months from now, where it reads as a packaging fault.
		expect(PACK_BUDGET_MS).toBeGreaterThanOrEqual(3 * PACK_ALONE_MS);
		expect(PACK_BUDGET_MS).toBeGreaterThan(CASE_BUDGET_MS);
	});
});

describe("the budget the install case gets", () => {
	test("is three times its slowest alone-time, and above the tree's one budget", () => {
		expect(INSTALL_BUDGET_MS).toBeGreaterThanOrEqual(3 * INSTALL_ALONE_MS);
		expect(INSTALL_BUDGET_MS).toBeGreaterThan(CASE_BUDGET_MS);
	});
});
