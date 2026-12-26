/**
 * The pure settings-array transforms behind a toggle: the top-level list, the
 * global and project package filters, and the clear that removes a project
 * override a toggle wrote.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import {
	clearProjectPackages,
	clearProjectTopLevelList,
	nextGlobalPackages,
	nextProjectPackages,
	nextProjectTopLevelList,
	nextTopLevelList,
} from "./toggle.ts";
import type { ResourceItem } from "./types.ts";

const CWD = "/repo";
const AGENT_DIR = "/agent";

const projectItem = (): ResourceItem => ({
	path: join(CWD, CONFIG_DIR_NAME, "extensions", "x.ts"),
	enabled: true,
	metadata: { source: "auto", scope: "project", origin: "top-level" },
});

const inheritedItem = (): ResourceItem => ({
	path: `${AGENT_DIR}/extensions/y.ts`,
	enabled: true,
	metadata: { source: "auto", scope: "user", origin: "top-level" },
});

const packageItem = (): ResourceItem => ({
	path: "/packages/pack/extensions/foo/index.ts",
	enabled: true,
	metadata: { source: "npm:pack", scope: "user", origin: "package", baseDir: "/packages/pack" },
});

describe("nextTopLevelList", () => {
	test("replaces any prior pattern for the target and appends the signed one", () => {
		expect(nextTopLevelList([], "extensions/a", true)).toEqual(["+extensions/a"]);
		expect(nextTopLevelList(["!extensions/a", "+extensions/a"], "extensions/a", false)).toEqual(["-extensions/a"]);
		expect(nextTopLevelList(["extensions/b"], "extensions/a", true)).toEqual(["extensions/b", "+extensions/a"]);
	});
});

describe("nextGlobalPackages", () => {
	test("converts a string source to object form and records the filter", () => {
		expect(nextGlobalPackages(["npm:pack"], "npm:pack", "extensions/foo/index.ts", true, "extensions")).toEqual([
			{ source: "npm:pack", extensions: ["+extensions/foo/index.ts"] },
		]);
	});

	test("keeps unrelated entries and leaves a missing source alone", () => {
		const current = ["npm:other"];
		const updated = nextGlobalPackages(current, "npm:pack", "extensions/foo/index.ts", true, "extensions");
		expect(updated).toEqual(current);
		expect(updated).not.toBe(current);
	});
});

describe("project top-level overrides", () => {
	test("writes the project-relative pattern for a project resource", () => {
		const item = projectItem();
		const next = nextProjectTopLevelList([], item, true, CWD, AGENT_DIR);
		expect(next).toEqual(["+extensions/x.ts"]);
	});

	test("names an inherited resource before overriding it, and the clear drops both", () => {
		const item = inheritedItem();
		const next = nextProjectTopLevelList([], item, true, CWD, AGENT_DIR);
		expect(next).toEqual([item.path, `+${item.path}`]);
		expect(clearProjectTopLevelList(next, item, CWD, AGENT_DIR)).toEqual([]);
		// With no override entry present there is nothing to clear, and the list is returned as it came.
		const bare = [item.path];
		expect(clearProjectTopLevelList(bare, item, CWD, AGENT_DIR)).toBe(bare);
	});

	test("the clear leaves an override it did not write identical", () => {
		const item = projectItem();
		const current = ["extensions/other.ts", "extensions/x.ts"];
		const cleared = clearProjectTopLevelList(current, item, CWD, AGENT_DIR);
		expect(cleared).toBe(current);
		expect(clearProjectTopLevelList(["+extensions/x.ts", "-extensions/x.ts"], item, CWD, AGENT_DIR)).toEqual([]);
	});
});

describe("project package filters", () => {
	test("creates an autoload-false entry that filters the personal package, and the clear drops it", () => {
		const item = packageItem();
		const next = nextProjectPackages([], item, true, CWD, AGENT_DIR, "extensions");
		expect(next).toEqual([
			{ source: "npm:pack", autoload: false, extensions: ["+extensions/foo/index.ts"] },
		]);
		expect(clearProjectPackages(next, item, CWD, AGENT_DIR, "extensions")).toEqual([]);
	});

	test("an entry that predates the toggle collapses back to its plain source", () => {
		const item = packageItem();
		const current = [{ source: "npm:pack", extensions: ["+extensions/foo/index.ts"] }];
		expect(clearProjectPackages(current, item, CWD, AGENT_DIR, "extensions")).toEqual(["npm:pack"]);
	});

	test("leaves a package with no such filter identical", () => {
		const item = packageItem();
		const current = [{ source: "npm:pack", extensions: ["+extensions/other/index.ts"] }];
		expect(clearProjectPackages(current, item, CWD, AGENT_DIR, "extensions")).toBe(current);
		const strings = ["npm:pack"];
		expect(clearProjectPackages(strings, item, CWD, AGENT_DIR, "extensions")).toBe(strings);
	});
});
