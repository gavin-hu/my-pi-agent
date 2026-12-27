/**
 * Characterisation of the Settings runtime: the views read from both documents,
 * the writes each row makes, the pending list, and the refusal and failure
 * messages the screen shows.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { writeFileLabel } from "./pending.ts";
import type { SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import type { Settings, SettingsFailure, SettingsStore } from "./store.ts";
import { BASE_SETTING_ROWS, settingRows } from "./catalogue.ts";
import { configPath, createSettingsRuntime, type SettingsRuntime } from "./runtime.ts";
import type { WriteScope } from "./store.ts";

const UNTRUSTED = "Project is not trusted; settings can only be changed in Global scope.";

/** The team pack's contributed rows, mirrored here to exercise a contributed group generically. */
const TEAM_FIXTURE: SettingsContribution = {
	rows: [
		{
			id: "team.wip.plan",
			group: "Team",
			label: "Plan limit",
			description: "How many cards the board lets a repository plan at once, 1 to 20; `bytefly.json` `team.wip.plan`.",
			source: "bytefly",
			kind: "text",
			fallback: "3",
			json: "number",
			options: [],
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "team", path: ["wip", "plan"] },
		},
		{
			id: "team.wip.execute",
			group: "Team",
			label: "Execute limit",
			description:
				"How many cards the board lets a repository execute at once, 1 to 20; `bytefly.json` `team.wip.execute`.",
			source: "bytefly",
			kind: "text",
			fallback: "5",
			json: "number",
			options: [],
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "team", path: ["wip", "execute"] },
		},
		{
			id: "team.wip.perOwner",
			group: "Team",
			label: "Cards per session",
			description:
				"How many cards one session may hold in flight at once, 1 to 20; `bytefly.json` `team.wip.perOwner`.",
			source: "bytefly",
			kind: "text",
			fallback: "1",
			json: "number",
			options: [],
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "team", path: ["wip", "perOwner"] },
		},
		{
			id: "team.pen.authority",
			group: "Team",
			label: "Who signs",
			description: "Whether a person answers the board's pen or the lead does.",
			source: "bytefly",
			kind: "enum",
			fallback: "person",
			options: [
				{ value: "person", label: "A person signs" },
				{ value: "lead", label: "The lead signs for itself" },
			],
			config: { section: "team", path: ["pen", "authority"] },
		},
		{
			id: "team.names",
			group: "Team",
			label: "Names",
			description: "Who is on the team, comma separated.",
			source: "bytefly",
			kind: "text",
			fallback: "gavin,tom,jack,mike,sam",
			json: "list",
			options: [],
			maxLength: 840,
			validation: { kind: "list", maxItems: 20, maxItemLength: 40, unique: true },
			emptyLabel: "(no one)",
			config: { section: "team", path: ["names"] },
		},
	],
};

const roots: string[] = [];

afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A fresh directory removed when the suite finishes. */
function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-settings-${label}-`));
	roots.push(dir);
	return dir;
}

/** Write one JSON document, creating its directory. */
function seed(path: string, document: Record<string, unknown>): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, JSON.stringify(document));
}

/** Read one JSON document back. */
function read(path: string): unknown {
	return JSON.parse(readFileSync(path, "utf8"));
}

/** In-memory app-settings store with failure seams. */
class AppStore implements SettingsStore {
	settings: Settings = {};
	reloadFailure: SettingsFailure | undefined;
	recordedFailure: SettingsFailure | undefined;
	throwOnSet: Error | undefined;
	reloads = 0;
	flushes = 0;

	globalSettings(): Settings {
		return this.settings;
	}
	setQuietStartup(quiet: Parameters<SettingsStore["setQuietStartup"]>[0]): void {
		if (this.throwOnSet) throw this.throwOnSet;
		this.settings = { ...this.settings, quietStartup: quiet };
	}
	setTheme(theme: string): void {
		if (this.throwOnSet) throw this.throwOnSet;
		this.settings = { ...this.settings, theme };
	}
	async flush(): Promise<void> {
		this.flushes += 1;
	}
	async reload(): Promise<SettingsFailure[]> {
		this.reloads += 1;
		return this.reloadFailure ? [this.reloadFailure] : [];
	}
	drainErrors(): SettingsFailure[] {
		return this.recordedFailure ? [this.recordedFailure] : [];
	}
}

interface Harness {
	runtime: SettingsRuntime;
	store: AppStore;
	agentDir: string;
	cwd: string;
	errors: string[];
	changes: () => number;
	remembered: () => WriteScope[];
}

interface HarnessOptions {
	trusted?: boolean;
	remembered?: WriteScope;
	themes?: string[];
	settingsRoot?: string;
	app?: Settings;
	global?: Record<string, unknown>;
	project?: Record<string, unknown>;
	contributions?: readonly SettingsContribution[];
}

/** One runtime over fresh directories, with its settings files seeded as asked. */
function harness(options: HarnessOptions = {}): Harness {
	const agentDir = tempDir("agent");
	const cwd = tempDir("cwd");
	if (options.global !== undefined) seed(join(agentDir, "bytefly.json"), options.global);
	if (options.project !== undefined) seed(join(cwd, ".pi", "bytefly.json"), options.project);
	const store = new AppStore();
	store.settings = options.app ?? {};
	const errors: string[] = [];
	const rememberedWrites: WriteScope[] = [];
	let changes = 0;
	const runtime = createSettingsRuntime({
		store,
		cwd,
		agentDir,
		settingsRoot: options.settingsRoot,
		trusted: options.trusted ?? true,
		remembered: options.remembered,
		remember: (scope) => rememberedWrites.push(scope),
		onError: (message) => errors.push(message),
		themes: options.themes ?? [],
		contributions: options.contributions ?? [TEAM_FIXTURE],
	});
	runtime.onChange(() => {
		changes += 1;
	});
	return { runtime, store, agentDir, cwd, errors, changes: () => changes, remembered: () => rememberedWrites };
}

const view = (runtime: SettingsRuntime, scope: "global" | "project", id: string) =>
	runtime.views(scope).find((entry) => entry.id === id);

describe("the rows a scope shows", () => {
	test("lists every catalogue row in catalogue order with its default label and origin", () => {
		const h = harness({ themes: ["bytefly-warm", "bytefly-cool", "system"] });
		const views = h.runtime.views("global");

		expect(views.map((entry) => entry.id)).toEqual(settingRows([TEAM_FIXTURE]).map((row) => row.id));
		expect(view(h.runtime, "global", "notify.enabled")).toMatchObject({
			value: "false",
			valueLabel: "Off",
			origin: "default",
			readOnly: false,
			shadow: false,
		});
		expect(view(h.runtime, "global", "team.wip.plan")?.value).toBe("3");
		expect(view(h.runtime, "global", "team.names")?.valueLabel).toBe("gavin, tom, jack, mike, sam");
		expect(view(h.runtime, "global", "theme")?.options.map((option) => option.value)).toEqual([
			"system",
			"bytefly-warm",
			"bytefly-cool",
		]);
	});

	test("base alone lists only the base rows and no contributed group", () => {
		const h = harness({ contributions: [] });
		const views = h.runtime.views("global");
		expect(views.map((entry) => entry.id)).toEqual(BASE_SETTING_ROWS.map((row) => row.id));
		expect(views.some((entry) => entry.id === "team.wip.plan")).toBe(false);
	});

	test("draws the three personal-file rows read-only in Project scope", () => {
		const h = harness();

		expect(view(h.runtime, "project", "byteflyUi")?.readOnly).toBe(true);
		expect(view(h.runtime, "project", "theme")?.readOnly).toBe(true);
		expect(view(h.runtime, "project", "price.currency.code")?.readOnly).toBe(true);
		expect(view(h.runtime, "project", "notify.enabled")?.readOnly).toBe(false);
	});

	test("names the origin of a value read from global, project, or inherited", () => {
		const global = harness({ global: { notify: { enabled: true } } });
		expect(view(global.runtime, "global", "notify.enabled")).toMatchObject({
			value: "true",
			valueLabel: "On",
			origin: "global",
			shadow: false,
		});
		expect(view(global.runtime, "project", "notify.enabled")).toMatchObject({
			value: "true",
			valueLabel: "On",
			origin: "inherited",
			shadow: false,
		});

		const project = harness({
			global: { notify: { enabled: true } },
			project: { notify: { enabled: false } },
		});
		expect(view(project.runtime, "project", "notify.enabled")).toMatchObject({
			value: "false",
			valueLabel: "Off",
			origin: "project",
			shadow: true,
		});
	});

	test("ignores the project document when the project is untrusted", () => {
		const h = harness({ trusted: false, project: { notify: { enabled: true } } });

		expect(view(h.runtime, "project", "notify.enabled")).toMatchObject({
			value: "false",
			origin: "default",
		});
	});

	test("normalizes the sections bytefly owns before showing them", () => {
		const h = harness({ project: { team: { wip: { plan: 7 } } } });

		expect(view(h.runtime, "project", "team.wip.plan")).toMatchObject({
			value: "7",
			valueLabel: "7",
			origin: "project",
		});
	});
});

describe("cycling a setting with change", () => {
	test("writes the new value, records the pending change and notifies; applying clears it", async () => {
		const h = harness();

		await h.runtime.change("global", "notify.enabled");

		expect(h.errors).toEqual([]);
		expect(read(join(h.agentDir, "bytefly.json"))).toEqual({ notify: { enabled: true } });
		expect(h.runtime.pending()).toHaveLength(1);
		expect(h.runtime.pending()[0]).toMatchObject({
			key: "notify.enabled",
			label: "Desktop notifications",
			scope: "global",
			from: "Off",
			to: "On",
		});
		expect(h.runtime.pending()[0]?.file).toBe(writeFileLabel("global", join(h.agentDir, "bytefly.json"), h.cwd));
		expect(h.changes()).toBe(1);
		expect(h.runtime.isDirty()).toBe(true);

		h.runtime.markApplied();

		expect(h.runtime.pending()).toEqual([]);
		expect(h.runtime.isDirty()).toBe(false);
		expect(h.changes()).toBe(2);
	});

	test("cycling the row back cancels its pending change", async () => {
		const h = harness();

		await h.runtime.change("global", "notify.enabled");
		await h.runtime.change("global", "notify.enabled");

		expect(read(join(h.agentDir, "bytefly.json"))).toEqual({ notify: { enabled: false } });
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(2);
	});

	test("cycles the Theme row through the host's list and writes through the app store", async () => {
		const h = harness({ themes: ["bytefly-warm"] });

		await h.runtime.change("global", "theme");

		expect(h.store.settings.theme).toBe("bytefly-warm");
		expect(view(h.runtime, "global", "theme")?.value).toBe("bytefly-warm");
		expect(h.runtime.pending()[0]).toMatchObject({
			key: "theme",
			label: "Theme",
			from: "system",
			to: "bytefly-warm",
		});
	});

	test("writes the startup-screen row through Pi's quiet-startup setter", async () => {
		const h = harness();

		await h.runtime.change("global", "byteflyUi");

		expect(h.store.settings.quietStartup).toBe(true);
		expect(view(h.runtime, "global", "byteflyUi")?.valueLabel).toBe("On");
	});

	test("writes the companion leaves an enum row declares", async () => {
		const h = harness();

		await h.runtime.change("global", "price.currency.code");

		expect(h.errors).toEqual([]);
		expect(read(join(h.agentDir, "bytefly.json"))).toEqual({
			price: { currency: { code: "CNY", decimals: 2 } },
		});
		expect(view(h.runtime, "global", "price.currency.code")).toMatchObject({
			value: "CNY",
			valueLabel: "CNY (¥)",
		});
		expect(h.runtime.pending()[0]).toMatchObject({ from: "USD ($)", to: "CNY (¥)" });
	});

	test("refuses to cycle a text row and says why", async () => {
		const h = harness();

		await h.runtime.change("global", "team.wip.plan");

		expect(h.errors).toEqual(["Plan limit is edited as text, not cycled."]);
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(0);
	});

	test("an unknown id is silent", async () => {
		const h = harness();

		await h.runtime.change("global", "ghost");

		expect(h.errors).toEqual([]);
		expect(h.changes()).toBe(0);
	});

	test("a Global-only row is refused in Project scope", async () => {
		const h = harness();

		await h.runtime.change("project", "theme");

		expect(h.errors).toEqual(["Theme is a Global setting."]);
		expect(h.runtime.pending()).toEqual([]);
	});

	test("an untrusted project refuses every write", async () => {
		const h = harness({ trusted: false });

		await h.runtime.change("project", "notify.enabled");

		expect(h.errors).toEqual([UNTRUSTED]);
		expect(h.runtime.pending()).toEqual([]);
	});
});

describe("an app-row write the store refuses", () => {
	test("reports an unreadable store and leaves the snapshot untouched", async () => {
		const h = harness();
		h.store.reloadFailure = { error: new Error("bad json") };

		await h.runtime.change("global", "byteflyUi");

		expect(h.errors).toEqual(["Could not save Startup screen: bad json"]);
		expect(h.store.reloads).toBe(1);
		expect(view(h.runtime, "global", "byteflyUi")?.valueLabel).toBe("Off");
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(0);
	});

	test("reports a write the store recorded, after re-reading it", async () => {
		const h = harness();
		h.store.recordedFailure = { error: new Error("disk full") };

		await h.runtime.change("global", "byteflyUi");

		expect(h.errors).toEqual(["Could not save Startup screen: disk full"]);
		expect(h.store.reloads).toBe(2);
		expect(view(h.runtime, "global", "byteflyUi")?.valueLabel).toBe("Off");
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(0);
	});

	test("reports a setter that throws and leaves the snapshot untouched", async () => {
		const h = harness();
		h.store.throwOnSet = new Error("setter boom");

		await h.runtime.change("global", "byteflyUi");

		expect(h.errors).toEqual(["Could not save Startup screen: setter boom"]);
		expect(view(h.runtime, "global", "byteflyUi")?.valueLabel).toBe("Off");
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(0);
	});
});

describe("storing a typed value with setValue", () => {
	test("stores a numeric text row, records the pending change and returns true", async () => {
		const h = harness();

		const saved = await h.runtime.setValue("global", "team.wip.plan", "7");

		expect(saved).toBe(true);
		expect(h.errors).toEqual([]);
		expect(read(join(h.agentDir, "bytefly.json"))).toEqual({ team: { wip: { plan: 7 } } });
		expect(view(h.runtime, "global", "team.wip.plan")).toMatchObject({
			value: "7",
			origin: "global",
		});
		expect(h.runtime.pending()[0]).toMatchObject({
			key: "team.wip.plan",
			label: "Plan limit",
			from: "3",
			to: "7",
		});
		expect(h.changes()).toBe(1);
	});

	test("refuses a value on a row that is not text, including an enum row", async () => {
		const h = harness();

		expect(await h.runtime.setValue("global", "notify.enabled", "true")).toBe(false);
		expect(h.errors).toEqual(["Desktop notifications is not a text setting."]);

		expect(await h.runtime.setValue("global", "price.currency.code", "USD")).toBe(false);
		expect(h.errors[1]).toBe("Currency is not a text setting.");
		expect(existsSync(join(h.agentDir, "bytefly.json"))).toBe(false);
	});

	test("refuses a value outside the row's rule and writes nothing", async () => {
		const h = harness();

		const saved = await h.runtime.setValue("global", "team.wip.plan", "99");

		expect(saved).toBe(false);
		expect(h.errors).toEqual(["Out of range: 1 to 20."]);
		expect(existsSync(join(h.agentDir, "bytefly.json"))).toBe(false);
		expect(h.runtime.pending()).toEqual([]);
		expect(h.changes()).toBe(0);
	});

	test("refuses an unknown id, an untrusted project and a Global-only row", async () => {
		const h = harness();
		expect(await h.runtime.setValue("global", "ghost", "x")).toBe(false);
		expect(h.errors).toEqual(["ghost is not a setting."]);

		const untrusted = harness({ trusted: false });
		expect(await untrusted.runtime.setValue("project", "notify.enabled", "true")).toBe(false);
		expect(untrusted.errors).toEqual([UNTRUSTED]);

		const project = harness();
		expect(await project.runtime.setValue("project", "price.currency.code", "USD")).toBe(false);
		expect(project.errors).toEqual(["Currency is a Global setting."]);
	});
});

describe("removing a leaf with reset", () => {
	test("deletes the project leaf, records the pending change and falls back to the default", async () => {
		const h = harness({ project: { notify: { enabled: true } } });

		expect(view(h.runtime, "project", "notify.enabled")).toMatchObject({
			value: "true",
			origin: "project",
		});
		const reset = await h.runtime.reset("project", "notify.enabled");

		expect(reset).toBe(true);
		expect(h.errors).toEqual([]);
		expect(h.runtime.sectionDocument("project", "notify")).toBeUndefined();
		expect(h.runtime.pending()[0]).toMatchObject({
			key: "notify.enabled",
			scope: "project",
			from: "On",
			to: "Off",
		});
		expect(view(h.runtime, "project", "notify.enabled")).toMatchObject({
			value: "false",
			origin: "default",
		});
		expect(h.changes()).toBe(1);
	});

	test("says when the row is already at its default", async () => {
		const h = harness();

		const reset = await h.runtime.reset("project", "notify.enabled");

		expect(reset).toBe(false);
		expect(h.errors).toEqual(["Desktop notifications is already at its default."]);
		expect(h.runtime.pending()).toEqual([]);
	});

	test("points at Global when the project only inherits the value", async () => {
		const h = harness({ global: { notify: { enabled: true } } });

		const reset = await h.runtime.reset("project", "notify.enabled");

		expect(reset).toBe(false);
		const globalFile = writeFileLabel("global", join(h.agentDir, "bytefly.json"), h.cwd);
		expect(h.errors).toEqual([
			`Desktop notifications is set in Global (${globalFile}); press s to change or reset it there.`,
		]);
	});

	test("refuses an app row, an unknown id and an untrusted project", async () => {
		const h = harness();
		expect(await h.runtime.reset("global", "theme")).toBe(false);
		expect(h.errors).toEqual(["Theme is a Pi setting; Pi has no unset, so set the value instead."]);

		expect(await h.runtime.reset("global", "ghost")).toBe(false);
		expect(h.errors[1]).toBe("ghost is not a setting.");

		const untrusted = harness({ trusted: false, project: { notify: { enabled: true } } });
		expect(await untrusted.runtime.reset("project", "notify.enabled")).toBe(false);
		expect(untrusted.errors).toEqual([UNTRUSTED]);

		const untrustedApp = harness({ trusted: false });
		expect(await untrustedApp.runtime.reset("project", "theme")).toBe(false);
		expect(untrustedApp.errors).toEqual(["Theme is a Pi setting; Pi has no unset, so set the value instead."]);
	});
});

describe("the raw document, the project root and listeners", () => {
	test("answers a scope's document section, and nothing for an absent one", () => {
		const h = harness({
			global: { notify: { enabled: true }, other: 1 },
			project: { team: { wip: { plan: 4 } } },
		});

		expect(h.runtime.sectionDocument("global", "notify")).toEqual({ enabled: true });
		expect(h.runtime.sectionDocument("global", "team")).toBeUndefined();
		expect(h.runtime.sectionDocument("project", "team")).toEqual({ wip: { plan: 4 } });
	});

	test("reads and writes the project document at settingsRoot, not the cwd", async () => {
		const settingsRoot = tempDir("root");
		const cwd = tempDir("worktree");
		seed(join(settingsRoot, ".pi", "bytefly.json"), { notify: { enabled: true } });
		const agentDir = tempDir("agent");
		const store = new AppStore();
		const errors: string[] = [];
		const runtime = createSettingsRuntime({
			store,
			cwd,
			agentDir,
			settingsRoot,
			trusted: true,
			onError: (message) => errors.push(message),
		});

		expect(view(runtime, "project", "notify.enabled")).toMatchObject({
			value: "true",
			origin: "project",
		});

		await runtime.change("project", "notify.enabled");

		expect(errors).toEqual([]);
		expect(read(join(settingsRoot, ".pi", "bytefly.json"))).toEqual({ notify: { enabled: false } });
		expect(existsSync(join(cwd, ".pi", "bytefly.json"))).toBe(false);
		expect(runtime.pending()[0]).toMatchObject({ file: ".pi/bytefly.json", scope: "project" });
	});

	test("unsubscribing a listener stops its repaint", () => {
		const h = harness();
		let seen = 0;
		const stop = h.runtime.onChange(() => {
			seen += 1;
		});

		h.runtime.markApplied();
		stop();
		h.runtime.markApplied();

		expect(seen).toBe(1);
	});

	test("configPath names the personal document and the project document", () => {
		expect(configPath("global", "/repo", "/agent")).toBe(join("/agent", "bytefly.json"));
		expect(configPath("project", "/repo", "/agent")).toBe(join("/repo", ".pi", "bytefly.json"));
		expect(configPath("project", "/repo", "/agent", "/checkout")).toBe(join("/checkout", ".pi", "bytefly.json"));
	});
});

describe("the active write scope", () => {
	test("opens on Project in a trusted project, honours a remembered scope, and forces Global untrusted", () => {
		expect(harness().runtime.scope()).toBe("project");
		expect(harness({ remembered: "global" }).runtime.scope()).toBe("global");
		const untrusted = harness({ trusted: false, remembered: "project" });
		expect(untrusted.runtime.scope()).toBe("global");
		expect(untrusted.runtime.projectAvailable()).toBe(false);
	});

	test("setScope flips, remembers once, notifies, and ignores setting the current scope", () => {
		const h = harness();
		h.runtime.setScope("project");
		expect(h.runtime.scope()).toBe("project");
		expect(h.remembered()).toEqual([]);
		expect(h.changes()).toBe(0);

		h.runtime.setScope("global");
		expect(h.runtime.scope()).toBe("global");
		expect(h.remembered()).toEqual(["global"]);
		expect(h.changes()).toBe(1);
	});

	test("refuses Project while untrusted with the untrusted note", () => {
		const h = harness({ trusted: false });
		h.runtime.setScope("project");
		expect(h.runtime.scope()).toBe("global");
		expect(h.errors).toEqual([UNTRUSTED]);
		expect(h.remembered()).toEqual([]);
		expect(h.changes()).toBe(0);
	});
});
