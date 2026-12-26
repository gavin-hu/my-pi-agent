/**
 * The settings-center component: the filter editor's key ownership, the scope
 * flip, the write keys on a setting, the text editor's commit, and Enter staying
 * inert on the list.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import { openingScope } from "../settings/scope.ts";
import type { SettingsSurface } from "../settings/runtime.ts";
import type { WriteScope } from "../settings/store.ts";
import { PanelComponent } from "./tui.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const AGENT_DIR = "/agent";
const CWD = "/repo";

interface Options {
	trusted?: boolean;
	snapshot?: Partial<SettingsSnapshot>;
	pending?: SettingsSurface["pending"];
}

interface Fixture {
	component: PanelComponent;
	calls: Array<[string, ...unknown[]]>;
	state: { closes: number; renders: number; notices: string[] };
	scope: () => WriteScope;
	type(data: string): void;
	text(width?: number): string;
}

function fixture(options: Options = {}): Fixture {
	const trusted = options.trusted ?? true;
	const snapshot: SettingsSnapshot = {
		app: {},
		global: {},
		project: {},
		themes: [],
		...options.snapshot,
	};
	let scope: WriteScope = openingScope(undefined, trusted);
	const calls: Array<[string, ...unknown[]]> = [];
	const state = { closes: 0, renders: 0, notices: [] as string[] };
	const settings: SettingsSurface = {
		scope: () => scope,
		setScope: (next) => {
			if (next === "project" && !trusted) return;
			if (next === scope) return;
			scope = next;
		},
		projectAvailable: () => trusted,
		views: (viewScope) => settingViews(snapshot, viewScope),
		change: async (viewScope, id) => {
			calls.push(["change", viewScope, id]);
		},
		setValue: async (viewScope, id, raw) => {
			calls.push(["setValue", viewScope, id, raw]);
			return true;
		},
		reset: async (viewScope, id) => {
			calls.push(["reset", viewScope, id]);
			return true;
		},
		sectionDocument: () => ({}),
		isDirty: () => false,
		pending: options.pending ?? (() => []),
		markApplied: () => {},
	};
	const component = new PanelComponent({
		settings,
		theme: plainTheme,
		agentDir: AGENT_DIR,
		cwd: CWD,
		viewportRows: 40,
		requestRender: () => {
			state.renders += 1;
		},
		onClose: () => {
			state.closes += 1;
		},
	});
	return {
		component,
		calls,
		state,
		scope: () => scope,
		type: (data) => component.handleInput(data),
		text: (width = 100) => component.render(width).join("\n"),
	};
}

function flush(): Promise<void> {
	return (async () => {
		for (let index = 0; index < 25; index++) await Promise.resolve();
	})();
}

describe("the settings screen", () => {
	test("opens on the settings list with General first, no places strip and no Tab ring", () => {
		const f = fixture();
		const before = f.text();
		expect(before).toContain("Bytefly · Settings");
		expect(before).toContain("General");
		expect(before).toContain("Startup screen");
		expect(before).not.toContain("Extensions");
		expect(before).not.toContain("Skills");

		f.type("\t");
		expect(f.text()).toBe(before);
	});

	test("the filter narrows as it types, Esc cancels it, a commit keeps it and a second Esc clears it before closing", () => {
		const f = fixture();
		f.type("/");
		f.type("currency");
		expect(f.text()).toContain("Currency");
		expect(f.text()).not.toContain("Startup screen");

		f.type("\x1b");
		expect(f.text()).toContain("Startup screen");
		expect(f.state.closes).toBe(0);

		f.type("/");
		f.type("currency");
		f.type("\r");
		expect(f.text()).toContain("Currency");
		expect(f.text()).not.toContain("Startup screen");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.text()).toContain("Startup screen");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.state.closes).toBe(1);
	});
});

describe("scope", () => {
	test("s flips the active write scope", () => {
		const f = fixture();
		expect(f.scope()).toBe("project");
		f.type("s");
		expect(f.scope()).toBe("global");
		f.type("s");
		expect(f.scope()).toBe("project");
	});

	test("s refuses the project scope on an untrusted repository", () => {
		const f = fixture({ trusted: false });
		expect(f.scope()).toBe("global");
		f.type("s");
		expect(f.scope()).toBe("global");
	});
});

describe("verbs", () => {
	test("Space changes a setting in the active scope and u resets it", async () => {
		const f = fixture();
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
