/**
 * Host wiring for resource discovery: the settings-store adapter, the
 * trusted/untrusted view pair, the self-exclusion and the never-install
 * resolver seam.
 */

import { describe, expect, test } from "bun:test";
import type { SettingsManager } from "@earendil-works/pi-coding-agent";
import { createResolver, discoverResources, type DiscoveryFactory } from "./discovery.ts";
import { createSettingsStore } from "../settings/store.ts";
import type { ResourceItem } from "./types.ts";
import type { Settings, SettingsFailure, SettingsStore } from "../settings/store.ts";

function resource(path: string, scope: "user" | "project" = "user"): ResourceItem {
	return { path, enabled: true, metadata: { source: "auto", scope, origin: "top-level" } };
}

function fakeStore(settings: Settings = {}): SettingsStore {
	return {
		globalSettings: () => settings,
		projectSettings: () => ({}),
		setExtensionPaths: () => {},
		setSkillPaths: () => {},
		setPackages: () => {},
		setProjectExtensionPaths: () => {},
		setProjectSkillPaths: () => {},
		setProjectPackages: () => {},
		setQuietStartup: () => {},
		setTheme: () => {},
		isProjectTrusted: () => true,
		flush: async () => {},
		reload: async () => [],
		drainErrors: () => [],
	};
}

function factory(globalExtensions: ResourceItem[], effectiveExtensions: ResourceItem[]): DiscoveryFactory {
	const global = fakeStore();
	const project = fakeStore();
	return {
		global: () => ({ store: global, resolve: async () => ({ extensions: globalExtensions, skills: [] }) }),
		project: () => ({ store: project, resolve: async () => ({ extensions: effectiveExtensions, skills: [] }) }),
	};
}

describe("createSettingsStore", () => {
	test("adapts each manager call and drains what a reload reported", async () => {
		const calls: string[] = [];
		const failure: SettingsFailure = { error: new Error("bad file") };
		const manager = {
			getGlobalSettings: () => ({ quietStartup: true }),
			getProjectSettings: () => ({}),
			setExtensionPaths: (paths: string[]) => calls.push(`ext:${paths.join(",")}`),
			setSkillPaths: (paths: string[]) => calls.push(`skill:${paths.join(",")}`),
			setPackages: () => calls.push("packages"),
			setProjectExtensionPaths: (paths: string[]) => calls.push(`pExt:${paths.join(",")}`),
			setProjectSkillPaths: () => calls.push("pSkill"),
			setProjectPackages: () => calls.push("pPackages"),
			setQuietStartup: (quiet: string) => calls.push(`quiet:${quiet}`),
			setTheme: (theme: string) => calls.push(`theme:${theme}`),
			isProjectTrusted: () => true,
			flush: async () => {
				calls.push("flush");
			},
			reload: async () => {
				calls.push("reload");
			},
			drainErrors: () => {
				calls.push("drain");
				return [failure];
			},
		} as unknown as SettingsManager;
		const store = createSettingsStore(manager);
		expect(store.globalSettings()).toEqual({ quietStartup: true });
		store.setExtensionPaths(["a"]);
		store.setSkillPaths(["b"]);
		store.setPackages([]);
		store.setProjectExtensionPaths(["c"]);
		store.setProjectSkillPaths([]);
		store.setProjectPackages([]);
		store.setQuietStartup(true as never);
		store.setTheme("dark");
		expect(store.isProjectTrusted()).toBe(true);
		await store.flush();
		await store.reload();
		expect(store.drainErrors()).toEqual([failure]);
		expect(calls).toContain("ext:a");
		expect(calls).toContain("theme:dark");
		expect(calls.at(-1)).toBe("drain");
	});
});

describe("discoverResources", () => {
	test("untrusted collapses both views to the personal one and still drops the picker itself", async () => {
		const self: ResourceItem = resource("/agent/extensions/bytefly/index.ts");
		const kept: ResourceItem = resource("/agent/extensions/plan/index.ts");
		const discovery = await discoverResources({
			cwd: "/repo",
			agentDir: "/agent",
			trusted: false,
			factory: factory([self, kept], [resource("/unused.ts")]),
		});
		expect(discovery.trusted).toBe(false);
		expect(discovery.extensions.global).toEqual([kept]);
		expect(discovery.extensions.effective).toEqual([kept]);
		expect(discovery.stores.project).toBe(discovery.stores.global);
	});

	test("trusted keeps the project view for the effective list", async () => {
		const personal: ResourceItem = resource("/agent/extensions/plan/index.ts");
		const effective: ResourceItem = resource("/repo/.pi/extensions/x.ts", "project");
		const discovery = await discoverResources({
			cwd: "/repo",
			agentDir: "/agent",
			trusted: true,
			factory: factory([personal], [effective]),
		});
		expect(discovery.trusted).toBe(true);
		expect(discovery.extensions.global).toEqual([personal]);
		expect(discovery.extensions.effective).toEqual([effective]);
		expect(discovery.stores.project).not.toBe(discovery.stores.global);
	});
});

describe("createResolver", () => {
	test("resolves through the manager seam and answers the missing-source action it was handed", async () => {
		let asked: string | undefined;
		let action: string | undefined;
		const resolver = createResolver({} as SettingsManager, "/repo", "/agent", {
			resolve: async (onMissing) => {
				asked = "source";
				if (onMissing) action = await onMissing("source");
				return { extensions: [resource("/x.ts")], skills: [] };
			},
		});
		const resources = await resolver.resolve();
		expect(resources.extensions).toHaveLength(1);
		expect(asked).toBe("source");
		expect(action).toBe("skip");
	});
});
