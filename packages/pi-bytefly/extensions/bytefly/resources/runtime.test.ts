/**
 * Characterisation of the picker runtime: what a toggle writes through the
 * settings store, what the pending list records, and what a failed write says.
 */

import { describe, expect, test } from "bun:test";
import type { PackageSource } from "@earendil-works/pi-coding-agent";
import { createPickerRuntime, openingScope } from "./runtime.ts";
import type { Discovery, ResourceItem } from "./types.ts";
import type { Settings, SettingsFailure, SettingsStore } from "../settings/store.ts";

const AGENT_DIR = "/agent";
const CWD = "/repo";

const settings = (overrides: Partial<Settings> = {}): Settings => ({ ...overrides });

/** In-memory settings store that records every write and can fail on demand. */
class Store implements SettingsStore {
	global: Settings = settings();
	project: Settings = settings();
	unreadable: SettingsFailure | undefined;
	recorded: SettingsFailure | undefined;
	throwOnFlush: Error | undefined;
	reloads = 0;
	flushes = 0;

	globalSettings(): Settings {
		return this.global;
	}
	projectSettings(): Settings {
		return this.project;
	}
	setExtensionPaths(paths: string[]): void {
		this.global = { ...this.global, extensions: paths };
	}
	setSkillPaths(paths: string[]): void {
		this.global = { ...this.global, skills: paths };
	}
	setPackages(packages: PackageSource[]): void {
		this.global = { ...this.global, packages };
	}
	setProjectExtensionPaths(paths: string[]): void {
		this.project = { ...this.project, extensions: paths };
	}
	setProjectSkillPaths(paths: string[]): void {
		this.project = { ...this.project, skills: paths };
	}
	setProjectPackages(packages: PackageSource[]): void {
		this.project = { ...this.project, packages };
	}
	setQuietStartup(): void {}
	setTheme(): void {}
	isProjectTrusted(): boolean {
		return true;
	}
	async flush(): Promise<void> {
		this.flushes += 1;
		if (this.throwOnFlush) throw this.throwOnFlush;
	}
	async reload(): Promise<SettingsFailure[]> {
		this.reloads += 1;
		return this.unreadable ? [this.unreadable] : [];
	}
	drainErrors(): SettingsFailure[] {
		return this.recorded ? [this.recorded] : [];
	}
}

const topLevel = (path: string, enabled = true): ResourceItem => ({
	path,
	enabled,
	metadata: { source: "auto", scope: "user", origin: "top-level" },
});

const planItem = (enabled = true): ResourceItem => topLevel(`${AGENT_DIR}/extensions/plan/index.ts`, enabled);

const reviewSkill = (enabled = true): ResourceItem => topLevel(`${AGENT_DIR}/skills/review/SKILL.md`, enabled);

const packageItem = (enabled = true): ResourceItem => ({
	path: "/packages/pack/extensions/foo/index.ts",
	enabled,
	metadata: { source: "npm:pack", scope: "user", origin: "package", baseDir: "/packages/pack" },
});

const discoveryOf = (
	stores: { global: Store; project: Store },
	options: {
		trusted?: boolean;
		globalExtensions?: ResourceItem[];
		effectiveExtensions?: ResourceItem[];
		globalSkills?: ResourceItem[];
		effectiveSkills?: ResourceItem[];
	} = {},
): Discovery => ({
	extensions: {
		global: options.globalExtensions ?? [],
		effective: options.effectiveExtensions ?? [],
	},
	skills: {
		global: options.globalSkills ?? [],
		effective: options.effectiveSkills ?? [],
	},
	stores,
	trusted: options.trusted ?? true,
});

describe("the scope a screen opens on", () => {
	test("trust comes first, then the remembered scope, then project", () => {
		expect(openingScope(undefined, true)).toBe("project");
		expect(openingScope(undefined, false)).toBe("global");
		expect(openingScope("project", false)).toBe("global");
		expect(openingScope("global", true)).toBe("global");
	});
});

describe("toggling a resource", () => {
	test("writes the project pattern, records the pending write, and notifies listeners", async () => {
		const stores = { global: new Store(), project: new Store() };
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		expect(runtime.scope()).toBe("project");
		await runtime.toggle("extensions", item);

		expect(errors).toEqual([]);
		expect(item.enabled).toBe(false);
		expect(stores.project.project.extensions).toEqual([item.path, `-${item.path}`]);
		expect(runtime.pending()).toEqual([
			{
				key: `auto:${item.path}`,
				section: "extensions",
				label: "plan/index.ts",
				scope: "project",
				file: ".pi/settings.json",
				from: "on",
				to: "off",
			},
		]);
		expect(runtime.isDirty()).toBe(true);
		expect(changes).toBe(1);
	});

	test("toggling the row back cancels the pending write and keeps the store list consistent", async () => {
		const stores = { global: new Store(), project: new Store() };
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		await runtime.toggle("extensions", item);
		await runtime.toggle("extensions", item);

		expect(item.enabled).toBe(true);
		expect(stores.project.project.extensions).toEqual([item.path, `+${item.path}`]);
		expect(runtime.pending()).toEqual([]);
		expect(runtime.isDirty()).toBe(false);
		expect(changes).toBe(2);
	});

	test("writes a package resource as a filter inside its package entry", async () => {
		const stores = { global: new Store(), project: new Store() };
		stores.global.global = settings({ packages: ["npm:pack"] });
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { globalExtensions: [packageItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			remembered: "global",
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		await runtime.toggle("extensions", item);

		expect(stores.global.global.packages).toEqual([{ source: "npm:pack", extensions: ["-extensions/foo/index.ts"] }]);
		expect(runtime.pending()).toEqual([
			{
				key: `npm:pack:${item.path}`,
				section: "extensions",
				label: "foo/index.ts",
				scope: "global",
				file: `${AGENT_DIR}/settings.json`,
				from: "on",
				to: "off",
			},
		]);
	});

	test("writes a skill toggle into the kind's own settings list", async () => {
		const stores = { global: new Store(), project: new Store() };
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveSkills: [reviewSkill()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
		});
		const item = runtime.items("skills")[0] as ResourceItem;

		await runtime.toggle("skills", item);

		expect(stores.project.project.skills).toEqual([item.path, `-${item.path}`]);
		expect(runtime.pending()[0]?.label).toBe("review");
		expect(runtime.pending()[0]?.section).toBe("skills");
	});

	test("a store that cannot be read refuses the write and touches nothing", async () => {
		const stores = { global: new Store(), project: new Store() };
		stores.project.unreadable = { error: new Error("bad json") };
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		await runtime.toggle("extensions", item);

		expect(errors).toEqual(["bad json"]);
		expect(item.enabled).toBe(true);
		expect(runtime.pending()).toEqual([]);
		expect(changes).toBe(0);
		expect(stores.project.reloads).toBe(1);
	});

	test("a path-bearing store failure names the file it was about", async () => {
		const stores = { global: new Store(), project: new Store() };
		stores.project.unreadable = {
			error: new Error("bad json"),
			path: "/repo/.pi/settings.json",
		};
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		await runtime.toggle("extensions", runtime.items("extensions")[0] as ResourceItem);

		expect(errors).toEqual(["/repo/.pi/settings.json: bad json"]);
	});

	test("a failure the store records after the write re-reads the store and reports it", async () => {
		const stores = { global: new Store(), project: new Store() };
		stores.project.recorded = {
			error: new Error("disk full"),
			path: "/repo/.pi/settings.json",
		};
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		await runtime.toggle("extensions", item);

		expect(errors).toEqual(["/repo/.pi/settings.json: disk full"]);
		expect(stores.project.reloads).toBe(2);
		expect(item.enabled).toBe(true);
		expect(runtime.pending()).toEqual([]);
	});

	test("a flush that throws is reported and the store is re-read", async () => {
		const stores = { global: new Store(), project: new Store() };
		stores.project.throwOnFlush = new Error("flush boom");
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		const item = runtime.items("extensions")[0] as ResourceItem;

		await runtime.toggle("extensions", item);

		expect(errors).toEqual(["flush boom"]);
		expect(stores.project.reloads).toBe(2);
		expect(item.enabled).toBe(true);
		expect(runtime.pending()).toEqual([]);
	});
});

describe("clearing a project override", () => {
	test("drops the override entry and restores the inherited state", async () => {
		const stores = { global: new Store(), project: new Store() };
		const item = planItem(false);
		stores.project.project = settings({ extensions: [item.path, `-${item.path}`] });
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, {
				globalExtensions: [{ ...item, enabled: true }],
				effectiveExtensions: [item],
			}),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});
		const row = runtime.items("extensions")[0] as ResourceItem;

		await runtime.clearOverride("extensions", row);

		expect(errors).toEqual([]);
		expect(stores.project.project.extensions).toEqual([]);
		expect(row.enabled).toBe(true);
		expect(runtime.pending()).toEqual([
			{
				key: `auto:${item.path}`,
				section: "extensions",
				label: "plan/index.ts",
				scope: "project",
				file: ".pi/settings.json",
				from: "project override",
				to: "inherited",
			},
		]);
	});

	test("says when the row has no project override", async () => {
		const stores = { global: new Store(), project: new Store() };
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			onError: (message) => errors.push(message),
		});

		await runtime.clearOverride("extensions", runtime.items("extensions")[0] as ResourceItem);

		expect(errors).toEqual(["No project override for plan/index.ts."]);
		expect(runtime.pending()).toEqual([]);
	});

	test("refuses to clear an override from Global scope", async () => {
		const stores = { global: new Store(), project: new Store() };
		const errors: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { globalExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			remembered: "global",
			onError: (message) => errors.push(message),
		});

		await runtime.clearOverride("extensions", runtime.items("extensions")[0] as ResourceItem);

		expect(errors).toEqual(["Overrides are cleared in Project scope; switch with s."]);
	});
});

describe("changing the write scope", () => {
	test("refuses project on an untrusted repository and remembers a real flip once", () => {
		const stores = { global: new Store(), project: new Store() };
		const remembered: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { trusted: false }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			remember: (scope) => remembered.push(scope),
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});

		runtime.setScope("project");
		expect(runtime.scope()).toBe("global");
		expect(remembered).toEqual([]);
		expect(changes).toBe(0);

		runtime.setScope("global");
		expect(remembered).toEqual([]);
		expect(changes).toBe(0);

		runtime.setScope("project");
		expect(runtime.scope()).toBe("global");
		expect(runtime.projectAvailable()).toBe(false);
	});

	test("a trusted flip remembers the scope and notifies once; repeating it does nothing", () => {
		const stores = { global: new Store(), project: new Store() };
		const remembered: string[] = [];
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { trusted: true }),
			cwd: CWD,
			agentDir: AGENT_DIR,
			remember: (scope) => remembered.push(scope),
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});

		runtime.setScope("global");
		expect(remembered).toEqual(["global"]);
		expect(changes).toBe(1);
		runtime.setScope("global");
		expect(remembered).toEqual(["global"]);
		expect(changes).toBe(1);
	});

	test("markApplied empties the list and notifies", async () => {
		const stores = { global: new Store(), project: new Store() };
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, { effectiveExtensions: [planItem()] }),
			cwd: CWD,
			agentDir: AGENT_DIR,
		});
		let changes = 0;
		runtime.onChange(() => {
			changes += 1;
		});
		await runtime.toggle("extensions", runtime.items("extensions")[0] as ResourceItem);
		expect(runtime.isDirty()).toBe(true);

		runtime.markApplied();

		expect(runtime.pending()).toEqual([]);
		expect(runtime.isDirty()).toBe(false);
		expect(changes).toBe(2);
	});

	test("counts the rows switched off in the current view", () => {
		const stores = { global: new Store(), project: new Store() };
		const runtime = createPickerRuntime({
			discovery: discoveryOf(stores, {
				effectiveExtensions: [planItem(), topLevel(`${AGENT_DIR}/extensions/todo/index.ts`, false)],
			}),
			cwd: CWD,
			agentDir: AGENT_DIR,
		});

		expect(runtime.disabledCount("extensions")).toBe(1);
	});
});
