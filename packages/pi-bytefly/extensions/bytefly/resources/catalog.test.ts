/**
 * The pure resource helpers: settings-pattern arithmetic, display names, the
 * self-exclusion and the grouped list the panel draws rows from.
 */

import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import {
	buildEntries,
	getDisplayName,
	getGroupLabel,
	getItemScope,
	getPackageResourcePattern,
	getPatternEntryTarget,
	getResourcePattern,
	getResourcePatternForScope,
	getTopLevelBaseDir,
	getTopLevelOverridePatterns,
	isLocalPath,
	isSelf,
	resourceKey,
	resolveLocalSource,
} from "./catalog.ts";
import type { ResourceItem, ResourceKind } from "./types.ts";

const CWD = "/repo";
const AGENT_DIR = "/agent";

function topLevel(path: string, scope: "user" | "project" = "user", source = "auto"): ResourceItem {
	return { path, enabled: true, metadata: { source, scope, origin: "top-level" } };
}

function packageItem(source: string, path: string, baseDir: string, scope: "user" | "project" = "user"): ResourceItem {
	return { path, enabled: true, metadata: { source, scope, origin: "package", baseDir } };
}

describe("settings-pattern arithmetic", () => {
	test("strips the entry modifier and picks the scope's base directory", () => {
		expect(getPatternEntryTarget("+extensions/a")).toBe("extensions/a");
		expect(getPatternEntryTarget("-skills/b")).toBe("skills/b");
		expect(getPatternEntryTarget("!extensions/c")).toBe("extensions/c");
		expect(getPatternEntryTarget("extensions/d")).toBe("extensions/d");

		expect(getTopLevelBaseDir("user", CWD, AGENT_DIR)).toBe(AGENT_DIR);
		expect(getTopLevelBaseDir("project", CWD, AGENT_DIR)).toBe(join(CWD, CONFIG_DIR_NAME));
	});

	test("names a top-level resource relative to its base, a builtin whole", () => {
		const item = topLevel(`${AGENT_DIR}/extensions/plan/index.ts`);
		expect(getItemScope(item)).toBe("user");
		expect(getResourcePattern(item, CWD, AGENT_DIR)).toBe("extensions/plan/index.ts");
		expect(getResourcePattern(topLevel("/builtin/x.ts", "user", "builtin"), CWD, AGENT_DIR)).toBe("/builtin/x.ts");
		const project = topLevel(`${CWD}/${CONFIG_DIR_NAME}/extensions/y.ts`, "project");
		expect(getItemScope(project)).toBe("project");
		expect(getResourcePattern(project, CWD, AGENT_DIR)).toBe("extensions/y.ts");
	});

	test("names a package resource relative to the package root", () => {
		const item = packageItem("npm:pack", "/packages/pack/extensions/foo/index.ts", "/packages/pack");
		expect(getPackageResourcePattern(item)).toBe("extensions/foo/index.ts");
	});

	test("a cross-scope pattern is the item's own path; a same-scope one is relative", () => {
		const item = topLevel(`${AGENT_DIR}/extensions/plan/index.ts`);
		expect(getResourcePatternForScope(item, "user", CWD, AGENT_DIR)).toBe("extensions/plan/index.ts");
		expect(getResourcePatternForScope(item, "project", CWD, AGENT_DIR)).toBe(item.path);
		const builtin = topLevel("/builtin/x.ts", "user", "builtin");
		expect(getResourcePatternForScope(builtin, "user", CWD, AGENT_DIR)).toBe("/builtin/x.ts");
	});

	test("collects every pattern that could name a project override", () => {
		const inherited = topLevel(`${AGENT_DIR}/extensions/plan/index.ts`);
		const patterns = getTopLevelOverridePatterns(inherited, "project", CWD, AGENT_DIR);
		expect(patterns.has(inherited.path)).toBe(true);
		expect(inherited.path).toBe("/agent/extensions/plan/index.ts");

		const withBase = packageItem("npm:pack", "/packages/pack/extensions/foo/index.ts", "/packages/pack");
		const packPatterns = getTopLevelOverridePatterns(withBase, "project", CWD, AGENT_DIR);
		expect(packPatterns.has("extensions/foo/index.ts")).toBe(true);
	});

	test("recognizes local sources and resolves them against their base", () => {
		for (const local of ["./x", "../x", "/abs", "~/home", "C:\\win", "d:/x"]) {
			expect(isLocalPath(local), local).toBe(true);
		}
		for (const remote of ["npm:pack", "git:github.com/a/b", "pack"]) {
			expect(isLocalPath(remote), remote).toBe(false);
		}
		expect(resolveLocalSource("./pack", "/base")).toBe("/base/pack");
		expect(resolveLocalSource("/abs/pack", "/base")).toBe("/abs/pack");
		expect(resolveLocalSource("~/pack", "/base")).toBe(join(homedir(), "pack"));
	});
});

describe("labels and names", () => {
	test("labels each group the way the config selector does", () => {
		expect(getGroupLabel(packageItem("npm:pack", "/p/x.ts", "/p").metadata, AGENT_DIR)).toBe("npm:pack (user)");
		expect(getGroupLabel(topLevel("/b/x.ts", "user", "builtin").metadata, AGENT_DIR)).toBe("Built-in");
		expect(getGroupLabel(topLevel("/b/x.ts", "project", "builtin").metadata, AGENT_DIR)).toBe(
			"Built-in (project override)",
		);
		expect(getGroupLabel(topLevel(`${AGENT_DIR}/extensions/x.ts`).metadata, AGENT_DIR)).toBe("User (/agent/)");
		expect(getGroupLabel(topLevel(`${CWD}/.pi/extensions/x.ts`, "project").metadata, AGENT_DIR)).toBe("Project (.pi/)");
		expect(getGroupLabel({ source: "settings", scope: "user", origin: "top-level" }, AGENT_DIR)).toBe("User settings");
	});

	test("names resources for the row, skills by their folder and builtins by their file", () => {
		expect(getDisplayName(topLevel(`${AGENT_DIR}/extensions/plan/index.ts`))).toBe("plan/index.ts");
		expect(getDisplayName(topLevel(`${AGENT_DIR}/extensions/one.ts`))).toBe("one.ts");
		expect(getDisplayName(topLevel("/b/builtin.js", "user", "builtin"))).toBe("builtin.js");
		expect(getDisplayName(topLevel(`${AGENT_DIR}/skills/pdf/SKILL.md`), "skills")).toBe("pdf");
		expect(getDisplayName(topLevel(`${AGENT_DIR}/skills/one.md`), "skills")).toBe("one");
	});

	test("keys a resource by its source and path, and names only the picker's own extension as self", () => {
		const item = topLevel(`${AGENT_DIR}/extensions/plan/index.ts`);
		expect(resourceKey(item)).toBe(`auto:${item.path}`);
		expect(isSelf(topLevel(`${AGENT_DIR}/extensions/bytefly/index.ts`))).toBe(true);
		expect(isSelf(topLevel(`${AGENT_DIR}/extensions/plan/index.ts`))).toBe(false);
		expect(isSelf(topLevel(`${AGENT_DIR}/extensions/bytefly/panel/x.ts`))).toBe(false);
	});
});

describe("buildEntries", () => {
	test("groups packages first by pack, then user before project, items sorted by display name", () => {
		const items: ResourceItem[] = [
			topLevel(`${AGENT_DIR}/extensions/zeta/index.ts`),
			topLevel(`${AGENT_DIR}/extensions/alpha/index.ts`),
			packageItem(
				"npm:@gavin-hu/pi-bytefly-team",
				"/x/packages/pi-bytefly-team/extensions/team/index.ts",
				"/x/packages/pi-bytefly-team",
			),
			packageItem("npm:left-pad", "/x/node_modules/left-pad/extensions/a/index.ts", "/x/node_modules/left-pad"),
		];
		const entries = buildEntries(items, AGENT_DIR, "extensions");
		const groups = entries.filter((entry) => entry.kind === "group");
		expect(groups.map((group) => group.label)).toEqual(["Team", "npm:left-pad (user)", "User (/agent/)"]);
		expect(groups[0]).toMatchObject({ count: 1 });
		expect(groups[2]).toMatchObject({ count: 2 });

		const rowLabels = entries.filter((entry) => entry.kind === "item").map((entry) => entry.label);
		expect(rowLabels).toContain("alpha/index.ts");
		expect(rowLabels).toContain("zeta/index.ts");
		expect(rowLabels.indexOf("alpha/index.ts")).toBeLessThan(rowLabels.indexOf("zeta/index.ts"));
	});

	test("a skill group's items are named for the skill kind", () => {
		const entries = buildEntries([topLevel(`${AGENT_DIR}/skills/pdf/SKILL.md`)], AGENT_DIR, "skills" as ResourceKind);
		const row = entries.find((entry) => entry.kind === "item");
		expect(row?.kind === "item" && row.label).toBe("pdf");
	});
});
