/**
 * The `/bytefly` command: registration, completions, argument refusals, the text
 * listings, the prices report, the update/upgrade verbs, theme narrowing and the
 * single dock mount in a tui session.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { FOOTER_ROWS } from "../footer/render/lines.ts";
import type { Discovery, ResourceItem } from "../resources/types.ts";
import type { SettingsStore } from "../settings/store.ts";
import type { SettingsRuntime, SettingsRuntimeDeps } from "../settings/runtime.ts";
import { settingViews } from "../settings/catalogue.ts";
import { writeScope } from "../settings/scope.ts";
import type { UpdateOutcome } from "../update/state.ts";
import { registerPanel, type PanelCommandDeps } from "./commands.ts";
import type { HostTheme } from "../settings/themes.ts";
import { SHIPPED_THEMES_DIR } from "../settings/themes.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-commands-${label}-`));
	roots.push(dir);
	return dir;
}

const ENV_KEYS = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT", "GIT_DIR", "GIT_WORK_TREE"] as const;

async function withEnv<T>(agentDir: string, fn: () => Promise<T>): Promise<T> {
	const saved = ENV_KEYS.map((name) => [name, process.env[name]] as const);
	for (const name of ["PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT", "GIT_DIR", "GIT_WORK_TREE"]) delete process.env[name];
	process.env.PI_CODING_AGENT_DIR = agentDir;
	try {
		return await fn();
	} finally {
		for (const [name, value] of saved) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function store(): SettingsStore {
	return {
		globalSettings: () => ({}),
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

function item(path: string, enabled = true): ResourceItem {
	return { path, enabled, metadata: { source: "auto", scope: "user", origin: "top-level" } };
}

function discoveryOf(
	options: {
		globalExtensions?: ResourceItem[];
		effectiveExtensions?: ResourceItem[];
		globalSkills?: ResourceItem[];
		effectiveSkills?: ResourceItem[];
		trusted?: boolean;
	} = {},
): Discovery {
	return {
		extensions: {
			global: options.globalExtensions ?? [],
			effective: options.effectiveExtensions ?? options.globalExtensions ?? [],
		},
		skills: {
			global: options.globalSkills ?? [],
			effective: options.effectiveSkills ?? options.globalSkills ?? [],
		},
		stores: { global: store(), project: store() },
		trusted: options.trusted ?? true,
	};
}

function surface(deps: SettingsRuntimeDeps): SettingsRuntime {
	const snapshot = {
		app: deps.stores.global.globalSettings(),
		global: {},
		project: {},
		themes: deps.themes ?? [],
	};
	return {
		views: (scope) => settingViews(snapshot, scope),
		change: async () => {},
		setValue: async () => true,
		reset: async () => true,
		sectionDocument: () => ({}),
		isDirty: () => false,
		pending: () => [],
		markApplied: () => {},
		onChange: () => () => {},
	};
}

interface Command {
	description?: string;
	getArgumentCompletions?: (prefix: string) => Array<{ value: string; label: string }> | null;
	handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
}

interface HarnessOptions {
	mode?: string;
	trusted?: boolean;
	entries?: unknown[];
	themes?: HostTheme[];
	confirmAnswer?: boolean;
	discover?: (deps: unknown) => Promise<Discovery>;
	deps?: Partial<PanelCommandDeps>;
	recheck?: () => Promise<UpdateOutcome>;
	apply?: () => Promise<UpdateOutcome>;
}

interface Harness {
	command: Command;
	notices: Array<{ message: string; kind: string }>;
	confirms: number;
	customs: number;
	reloads: number;
	agentDir: string;
	run(args: string): Promise<void>;
	renderMount(width: number): string[];
}

async function harness(options: HarnessOptions = {}): Promise<Harness> {
	const agentDir = tempDir("agent");
	const cwd = tempDir("project");
	const commands = new Map<string, Command>();
	const notices: Array<{ message: string; kind: string }> = [];
	const state = { confirms: 0, customs: 0, reloads: 0 };
	let mounted: Component | undefined;
	const pi = {
		registerCommand: (name: string, command: Command) => {
			commands.set(name, command);
		},
		events: { on: () => () => {}, emit: () => {} },
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
		getSettings: () => ({}),
	} as unknown as ExtensionAPI;
	const ctx = {
		cwd,
		mode: options.mode ?? "print",
		model: undefined,
		isProjectTrusted: () => options.trusted ?? true,
		sessionManager: { getEntries: () => options.entries ?? [] },
		reload: async () => {
			state.reloads += 1;
		},
		ui: {
			notify: (message: string, kind?: string) => {
				notices.push({ message, kind: kind ?? "info" });
			},
			confirm: async () => {
				state.confirms += 1;
				return options.confirmAnswer ?? false;
			},
			getAllThemes: () => options.themes ?? [],
			custom: async (factory: unknown) => {
				state.customs += 1;
				const build = factory as (
					tui: { requestRender: () => void; terminal: { rows: number } },
					theme: Theme,
					keybindings: Record<string, never>,
					done: () => void,
				) => Component;
				mounted = build({ requestRender: () => {}, terminal: { rows: 40 } }, plainTheme, {}, () => {});
				return undefined;
			},
		},
	} as unknown as ExtensionCommandContext;
	registerPanel(pi, {
		update: {
			recheck: options.recheck ?? (async () => ({ kind: "current" })),
			apply: options.apply ?? (async () => ({ kind: "updated", pending: false })),
		},
		discover: options.discover,
		settings: options.deps?.settings ?? surface,
		skills: options.deps?.skills,
	});
	const command = commands.get("bytefly");
	if (command === undefined) throw new Error("bytefly command not registered");
	return {
		command,
		notices,
		agentDir,
		get confirms() {
			return state.confirms;
		},
		get customs() {
			return state.customs;
		},
		get reloads() {
			return state.reloads;
		},
		run: (args) => withEnv(agentDir, () => command.handler(args, ctx)),
		renderMount: (width) => {
			if (mounted === undefined) return [];
			return [...mounted.render(width)];
		},
	};
}

function labels(h: Harness, prefix: string): string[] {
	return (h.command.getArgumentCompletions?.(prefix) ?? []).map((entry) => entry.label);
}

describe("the /bytefly command", () => {
	test("registers one command whose completions offer only the first-token words", async () => {
		const h = await harness();
		expect(h.command.description).toContain("bytefly");
		expect(labels(h, "")).toEqual(["prices", "settings", "skills", "update", "upgrade"]);
		expect(labels(h, "se")).toEqual(["settings"]);
		expect(h.command.getArgumentCompletions?.("set")?.[0]?.value).toBe("settings ");
		expect(labels(h, "up")).toEqual(["update", "upgrade"]);
		expect(h.command.getArgumentCompletions?.("settings ")).toBeNull();
		expect(h.command.getArgumentCompletions?.("plan")).toBeNull();
		expect(h.command.getArgumentCompletions?.("plan ")).toBeNull();
	});

	test("refuses an extension name after settings or skills before resolving anything", async () => {
		const never = async (): Promise<Discovery> => {
			throw new Error("should not resolve");
		};
		const settings = await harness({ discover: never });
		await settings.run("settings plan");
		expect(settings.notices.at(-1)?.message).toContain("settings takes no extension name");
		expect(settings.notices.at(-1)?.message).toContain("plan");

		const skills = await harness({ discover: never });
		await skills.run("skills plan");
		expect(skills.notices.at(-1)?.message).toContain("skills takes no extension name");
	});

	test("prints the grouped extension listing outside tui", async () => {
		const h = await harness({
			discover: async () => discoveryOf({ globalExtensions: [item("/agent/extensions/plan/index.ts")] }),
		});
		await h.run("");
		const text = h.notices.at(-1)?.message ?? "";
		expect(text).toContain("bytefly: Project · 1 extension");
		expect(text).toContain("[x] plan");
		expect(text).not.toContain("plan/index.ts");
	});

	test("prints the skills listing from the injected skill index", async () => {
		const path = "/agent/skills/pdf/SKILL.md";
		const h = await harness({
			discover: async () => discoveryOf({ globalSkills: [item(path)] }),
			deps: {
				skills: () => new Map([[path, { name: "pdf-tools", description: "Read PDFs.", modelHidden: false }]]),
			},
		});
		await h.run("skills");
		const text = h.notices.at(-1)?.message ?? "";
		expect(text.split("\n")[0]).toBe("bytefly: Project · 1 skill");
		expect(text).toContain("[x] pdf-tools");
	});

	test("prints the settings listing without resolving packages, and names the remembered scope", async () => {
		const h = await harness({
			discover: async () => {
				throw new Error("should not resolve extensions");
			},
		});
		await h.run("settings");
		const text = h.notices.at(-1)?.message ?? "";
		expect(text).toContain("bytefly: Settings · Project · 14 settings");
		expect(text).toContain("Startup screen: Off");
		expect(text).toContain("Currency: CNY (¥)");

		writeScope(h.agentDir, "global");
		await h.run("settings");
		expect(h.notices.at(-1)?.message).toContain("bytefly: Settings · Global");
	});

	test("names the models a session could not price and says so when every record was priced", async () => {
		const at = "2026-10-26T08:00:00.000Z";
		const record = (model: string, input: number) => ({
			type: "usage",
			provider: "anthropic",
			model,
			usage: { input, output: 0, cacheRead: 0, cacheWrite: 0 },
			timestamp: at,
		});
		const unpriced = await harness({ entries: [record("claude-fable-5", 1_000), record("claude-fable-5", 1_000)] });
		await unpriced.run("prices");
		const report = unpriced.notices.at(-1)?.message ?? "";
		expect(report).toContain("2 records in 1 model have no rate");
		expect(report).toContain("anthropic/claude-fable-5 · 2 records");
		expect(report).toContain("price.rates");

		const clean = await harness({ entries: [] });
		await clean.run("prices");
		expect(clean.notices.at(-1)?.message).toBe("bytefly: every record in this session has a rate — nothing to add.");
	});

	test("warns on an unknown extension name, sanitizing it, and reports a discovery failure", async () => {
		const h = await harness({
			discover: async () => discoveryOf({ globalExtensions: [item("/agent/extensions/plan/index.ts")] }),
		});
		await h.run("nope");
		expect(h.notices.at(-1)?.message).toContain('no extension named "nope"');

		await h.run("bad\u001b[31m");
		expect(h.notices.at(-1)?.message).not.toContain("\u001b");
		expect(h.notices.at(-1)?.message).toContain('no extension named "bad');

		const failing = await harness({
			discover: async () => {
				throw new Error("no settings");
			},
		});
		await failing.run("");
		expect(failing.notices.at(-1)?.message).toContain("Could not list resources: no settings");
	});

	test("offers only this package's shipped themes to the settings runtime", async () => {
		let themes: readonly string[] | undefined;
		const h = await harness({
			themes: [
				{ name: "system" },
				{ name: "dark", path: "/pi/themes/dark.json" },
				{ name: "bytefly-dark", path: join(SHIPPED_THEMES_DIR, "bytefly-dark.json") },
				{ name: "mine", path: "/agent/themes/mine.json" },
			],
			deps: {
				settings: (deps) => {
					themes = deps.themes;
					return surface(deps);
				},
			},
			discover: async () => discoveryOf({ globalExtensions: [item("/agent/extensions/plan/index.ts")] }),
		});
		await h.run("settings");
		expect(themes).toEqual(["bytefly-dark"]);
	});

	test("answers update from the re-check and upgrade behind a confirmation", async () => {
		const updated = await harness({ recheck: async () => ({ kind: "current" }) });
		await updated.run("update");
		expect(updated.notices.at(-1)?.message).toContain("up to date");

		let applied = 0;
		const cancelled = await harness({
			confirmAnswer: false,
			apply: async () => {
				applied += 1;
				return { kind: "updated", pending: false };
			},
		});
		await cancelled.run("upgrade");
		expect(applied).toBe(0);
		expect(cancelled.confirms).toBe(1);
		expect(cancelled.notices.at(-1)?.message).toContain("update cancelled");

		const confirmed = await harness({
			confirmAnswer: true,
			apply: async () => {
				applied += 1;
				return { kind: "updated", pending: false };
			},
		});
		await confirmed.run("upgrade");
		expect(applied).toBe(1);
		expect(confirmed.notices.at(-1)?.message).toContain("every configured package is updated");
	});

	test("mounts the dock once in tui and budgets it above the footer", async () => {
		const h = await harness({
			mode: "tui",
			discover: async () => discoveryOf({ globalExtensions: [item("/agent/extensions/plan/index.ts")] }),
		});
		await h.run("");
		expect(h.customs).toBe(1);
		const lines = h.renderMount(80);
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.length).toBeLessThanOrEqual(40 - FOOTER_ROWS);
		expect(lines.join("\n")).toContain("Bytefly");
		expect(lines.join("\n")).toContain("plan");
	});
});
