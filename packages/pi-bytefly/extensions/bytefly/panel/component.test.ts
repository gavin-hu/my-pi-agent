/**
 * The control-center component: the three places and the Tab ring, the filter
 * editor's key ownership, the scope flip and its refusal, the write keys on a
 * row and a setting, the text editor's commit, and Enter staying inert.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { PackageSource } from "@earendil-works/pi-coding-agent";
import { createPickerRuntime } from "../resources/runtime.ts";
import type { Discovery, ResourceItem } from "../resources/types.ts";
import type { Settings, SettingsFailure, SettingsStore } from "../settings/store.ts";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import type { SettingsSurface } from "../settings/runtime.ts";
import { PanelComponent } from "./tui.ts";
import type { PanelSection, SkillInfo } from "./types.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

class Store implements SettingsStore {
	global: Settings = {};
	project: Settings = {};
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
	globalSettings(): Settings {
		return this.global;
	}
	projectSettings(): Settings {
		return this.project;
	}
	async flush(): Promise<void> {}
	async reload(): Promise<SettingsFailure[]> {
		return [];
	}
	drainErrors(): SettingsFailure[] {
		return [];
	}
}

function item(path: string, enabled = true): ResourceItem {
	return { path, enabled, metadata: { source: "auto", scope: "user", origin: "top-level" } };
}

const AGENT_DIR = "/agent";
const CWD = "/repo";

interface Options {
	trusted?: boolean;
	section?: PanelSection;
	extensions?: ResourceItem[];
	skills?: ResourceItem[];
	skillIndex?: ReadonlyMap<string, SkillInfo>;
	snapshot?: Partial<SettingsSnapshot>;
}

interface Fixture {
	component: PanelComponent;
	runtime: ReturnType<typeof createPickerRuntime>;
	calls: Array<[string, ...unknown[]]>;
	state: { closes: number; renders: number; notices: string[] };
	type(data: string): void;
	text(width?: number): string;
}

function fixture(options: Options = {}): Fixture {
	const trusted = options.trusted ?? true;
	const globalStore = new Store();
	const projectStore = new Store();
	const extensions = options.extensions ?? [
		item(`${AGENT_DIR}/extensions/plan/index.ts`),
		item(`${AGENT_DIR}/extensions/todo/index.ts`),
	];
	const skills = options.skills ?? [];
	const discovery: Discovery = {
		extensions: { global: extensions, effective: extensions },
		skills: { global: skills, effective: skills },
		stores: { global: globalStore, project: projectStore },
		trusted,
	};
	const runtime = createPickerRuntime({ discovery, cwd: CWD, agentDir: AGENT_DIR });
	const snapshot: SettingsSnapshot = {
		app: {},
		global: {},
		project: {},
		themes: [],
		...options.snapshot,
	};
	const calls: Array<[string, ...unknown[]]> = [];
	const settings: SettingsSurface = {
		views: (scope) => settingViews(snapshot, scope),
		change: async (scope, id) => {
			calls.push(["change", scope, id]);
		},
		setValue: async (scope, id, raw) => {
			calls.push(["setValue", scope, id, raw]);
			return true;
		},
		reset: async (scope, id) => {
			calls.push(["reset", scope, id]);
			return true;
		},
		sectionDocument: () => ({}),
		isDirty: () => false,
		pending: () => [],
		markApplied: () => {},
	};
	const state = { closes: 0, renders: 0, notices: [] as string[] };
	const skillIndex = options.skillIndex ?? new Map<string, SkillInfo>();
	const component = new PanelComponent({
		runtime,
		settings,
		installed: new Set(),
		section: options.section,
		theme: plainTheme,
		agentDir: AGENT_DIR,
		cwd: CWD,
		viewportRows: 40,
		requestRender: () => {
			state.renders += 1;
		},
		skills: () => skillIndex,
		onClose: () => {
			state.closes += 1;
		},
	});
	return {
		component,
		runtime,
		calls,
		state,
		type: (data) => component.handleInput(data),
		text: (width = 100) => component.render(width).join("\n"),
	};
}

function flush(): Promise<void> {
	return (async () => {
		for (let index = 0; index < 25; index++) await Promise.resolve();
	})();
}

describe("places", () => {
	test("opens on Extensions and steps the Tab ring through Skills and Settings", () => {
		const f = fixture();
		expect(f.text()).toContain("Bytefly · Extensions");
		expect(f.text()).toContain("plan");

		f.type("\t");
		expect(f.text()).toContain("Bytefly · Skills");
		expect(f.text()).not.toContain("Bytefly · Extensions");

		f.type("\t");
		expect(f.text()).toContain("Bytefly · Settings");
		expect(f.text()).toContain("Startup screen");

		f.type("\t");
		expect(f.text()).toContain("Bytefly · Extensions");
	});

	test("a skill row takes its label from the skill index", () => {
		const path = `${AGENT_DIR}/skills/pdf/SKILL.md`;
		const f = fixture({
			section: "skills",
			skills: [item(path)],
			skillIndex: new Map([[path, { name: "pdf-tools", description: "Read PDFs.", modelHidden: false }]]),
		});
		expect(f.text()).toContain("pdf-tools");
	});
});

describe("the filter", () => {
	test("narrows as it types, Esc cancels it, a commit keeps it and a second Esc clears it before closing", () => {
		const f = fixture();
		f.type("/");
		f.type("pl");
		expect(f.text()).toContain("plan");
		expect(f.text()).not.toContain("todo");

		f.type("\x1b");
		expect(f.text()).toContain("todo");
		expect(f.state.closes).toBe(0);

		f.type("/");
		f.type("pl");
		f.type("\r");
		expect(f.text()).toContain("plan");
		expect(f.text()).not.toContain("todo");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.text()).toContain("todo");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.state.closes).toBe(1);
	});
});

describe("scope", () => {
	test("s flips the scope and the runtime remembers it", () => {
		const f = fixture();
		expect(f.runtime.scope()).toBe("project");
		f.type("s");
		expect(f.runtime.scope()).toBe("global");
		f.type("s");
		expect(f.runtime.scope()).toBe("project");
	});

	test("s refuses the project scope on an untrusted repository", () => {
		const f = fixture({ trusted: false });
		expect(f.runtime.scope()).toBe("global");
		f.type("s");
		expect(f.runtime.scope()).toBe("global");
	});
});

describe("verbs", () => {
	test("Space toggles the focused resource through the runtime and records the pending write", async () => {
		const f = fixture();
		f.text();
		f.type(" ");
		await flush();
		expect(f.runtime.isDirty()).toBe(true);
		expect(f.runtime.pending().length).toBe(1);
		expect(f.runtime.pending()[0]?.section).toBe("extensions");
	});

	test("Space changes a setting in the active scope and u resets it", async () => {
		const f = fixture({ section: "settings" });
		f.text();
		f.type("s");
		// The first selectable entry is the scope row; one step down lands on the first setting.
		f.type("j");
		f.type(" ");
		await flush();
		expect(f.calls).toContainEqual(["change", "global", "byteflyUi"]);
		f.type("u");
		await flush();
		expect(f.calls).toContainEqual(["reset", "global", "byteflyUi"]);
	});

	test("a text setting opens its editor, takes typed text and commits it on Enter", async () => {
		const f = fixture({
			section: "settings",
			snapshot: { project: { team: { wip: { plan: 5 } } } },
		});
		f.text();
		f.type("/");
		f.type("Plan limit");
		f.type("\r");
		f.text();
		f.type("j");
		f.type(" ");
		// Editing owns the keys now: backspace clears the seeded value and "7" replaces it.
		f.type("\x7f");
		f.type("7");
		expect(f.calls).toEqual([]);
		f.type("\r");
		await flush();
		expect(f.calls).toContainEqual(["setValue", "project", "team.wip.plan", "7"]);
	});

	test("Enter is inert on the list", () => {
		const f = fixture();
		const before = f.text();
		f.type("\r");
		expect(f.text()).toBe(before);
		expect(f.state.closes).toBe(0);
	});
});
