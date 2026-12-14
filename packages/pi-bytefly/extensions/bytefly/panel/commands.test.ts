/**
 * `/bytefly`: the one command, the subcommands it completes, and the text modes
 * it prints — the listings and their flags.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { withAgentDir } from "../../../../../test/helpers/env.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import {
	bootPanel,
	commandDiscovery,
	pathRow,
	skillIndex,
	userRow,
} from "../../../../../test/helpers/fixtures/panel.ts";
import { fakeSettings } from "../../../../../test/helpers/fixtures/settings.ts";
import { makeDiscovery, packageExtension, skillItem } from "../../../../../test/helpers/fixtures/picker.ts";
import { writeScope } from "./scope-memory.ts";
import { SHIPPED_THEMES_DIR } from "./themes.ts";
import { MAX_SETTING_ROWS } from "./settings.ts";
import { FOOTER_ROWS } from "../footer/render/lines.ts";

/** The host's custom-UI factory, narrowed to what these tests drive. */
type ScreenFactory = (
	tui: { requestRender: () => void; terminal: { rows: number } },
	theme: typeof fakeTheme,
	keybindings: Record<string, never>,
	done: (result?: void) => void,
) => { render: (width: number) => string[] };

/** The frame `/bytefly settings` mounts, at 96 columns and 40 rows, so every heading is drawn. */
async function settingsFrame(discover?: () => Promise<ReturnType<typeof commandDiscovery>>): Promise<string> {
	const { commands } = bootPanel({ discover });
	const { ctx } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });
	let rendered = "";
	ctx.ui.custom = async (factory: ScreenFactory) => {
		const component = factory({ requestRender: () => {}, terminal: { rows: 40 } }, fakeTheme, {}, () => {});
		rendered = component.render(96).join("\n");
		return undefined;
	};

	await commands.get("bytefly").handler("settings", ctx);
	return rendered;
}

describe("bytefly panel command", () => {
	test("registers one /bytefly command", () => {
		const { commands } = bootPanel({});

		expect(commands.has("bytefly")).toBe(true);
		expect(commands.has("extensions")).toBe(false);
		expect(commands.has("doctor")).toBe(false);
	});

	test("completes only the first-token words", () => {
		const { commands } = bootPanel({});
		const labels = (prefix: string): string[] =>
			(commands.get("bytefly").getArgumentCompletions(prefix) ?? []).map((entry: { label: string }) => entry.label);

		expect(labels("")).toEqual(["prices", "settings", "skills", "update", "upgrade"]);
		expect(labels("se")).toEqual(["settings"]);
		expect(commands.get("bytefly").getArgumentCompletions("set")?.[0]?.value).toBe("settings ");
		expect(labels("up")).toEqual(["update", "upgrade"]);
		expect(commands.get("bytefly").getArgumentCompletions("settings ")).toBeNull();
		expect(commands.get("bytefly").getArgumentCompletions("skills ")).toBeNull();
		expect(commands.get("bytefly").getArgumentCompletions("update ")).toBeNull();
		expect(commands.get("bytefly").getArgumentCompletions("plan")).toBeNull();
		expect(commands.get("bytefly").getArgumentCompletions("plan ")).toBeNull();
	});

	test("rejects an extension name after settings before discovery", async () => {
		const { commands } = bootPanel({
			discover: async () => {
				throw new Error("should not resolve extensions");
			},
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("settings plan", ctx);

		expect(notifications.at(-1)).toContain("settings takes no extension name");
		expect(notifications.at(-1)).toContain("plan");
	});

	test("rejects an extension name after skills before discovery", async () => {
		const { commands } = bootPanel({
			discover: async () => {
				throw new Error("should not resolve resources");
			},
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("skills plan", ctx);

		expect(notifications.at(-1)).toContain("skills takes no extension name");
	});
});

describe("bytefly panel modes", () => {
	test("prints the grouped listing outside TUI mode", async () => {
		const { commands } = bootPanel({
			discover: async () => makeDiscovery({ extensions: [userRow("one")] }).discovery,
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("", ctx);

		const text = notifications.at(-1) ?? "";
		// The row is named for the extension directory, not for its `index.ts`.
		expect(text).toContain("[x] one");
		expect(text).not.toContain("one/index.ts");
	});

	test("prints the skills listing outside TUI mode", async () => {
		const index = skillIndex({
			"/agent/skills/pdf/SKILL.md": {
				name: "pdf-tools",
				description: "Read PDFs.",
				modelHidden: false,
			},
		});
		const { commands } = bootPanel({
			discover: async () =>
				makeDiscovery({
					extensions: [pathRow("/agent/extensions/one.ts")],
					skills: [skillItem("pdf")],
				}).discovery,
			skills: () => index,
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("skills", ctx);

		const text = notifications.at(-1) ?? "";
		expect(text.split("\n")[0]).toBe("bytefly: Project · 1 skill");
		expect(text).toContain("[x] pdf-tools");
		expect(text).not.toContain("one.ts");
	});

	test("names the models this session could not price", async () => {
		const { commands } = bootPanel({});
		// Two records for a model with no rate in the default (DeepSeek, CNY) table, and
		// one for a model it prices: the report names the first and not the second.
		const at = "2026-10-26T08:00:00.000Z";
		const record = (model: string, input: number) => ({
			type: "usage",
			provider: "anthropic",
			model,
			usage: { input, output: 0, cacheRead: 0, cacheWrite: 0 },
			timestamp: at,
		});
		const { ctx, notifications } = fakeCtx({
			mode: "print",
			entries: [record("claude-fable-5", 1_000), record("claude-fable-5", 1_000)],
		});

		await commands.get("bytefly").handler("prices", ctx);

		const report = notifications.at(-1) ?? "";
		expect(report).toContain("2 records in 1 model have no rate");
		expect(report).toContain("anthropic/claude-fable-5 · 2 records");
		expect(report).toContain("price.rates");
	});

	test("says so when every record was priced", async () => {
		const { commands } = bootPanel({});
		const { ctx, notifications } = fakeCtx({ mode: "print", entries: [] });

		await commands.get("bytefly").handler("prices", ctx);

		expect(notifications.at(-1)).toBe("bytefly: every record in this session has a rate — nothing to add.");
	});

	test("warns on an unknown extension name", async () => {
		const { commands } = bootPanel({});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("nope", ctx);

		expect(notifications.at(-1)).toContain('no extension named "nope"');
	});

	test("sanitizes the name in the unknown-extension warning", async () => {
		const { commands } = bootPanel({});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("bad\u001b[31m", ctx);

		expect(notifications.at(-1)).not.toContain("\u001b");
		expect(notifications.at(-1)).toContain('no extension named "bad');
	});

	test("reports a discovery failure instead of throwing", async () => {
		const { commands } = bootPanel({
			discover: async () => {
				throw new Error("no settings");
			},
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("", ctx);

		expect(notifications.at(-1)).toContain("Could not list resources: no settings");
	});

	test("prints the settings listing outside TUI mode without resolving extensions", async () => {
		await withAgentDir(async () => {
			const { commands } = bootPanel({
				discover: async () => {
					throw new Error("should not resolve extensions");
				},
			});
			const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

			await commands.get("bytefly").handler("settings", ctx);

			expect(notifications.at(-1)).toContain(`bytefly: Settings · Project · ${MAX_SETTING_ROWS} settings`);
			expect(notifications.at(-1)).toContain("Startup screen: Off");
			expect(notifications.at(-1)).toContain("Currency: CNY (¥)");
			expect(notifications.at(-1)).toContain("Theme: system");
		});
	});

	test("names the scope this agent dir remembers, as the screen would", async () => {
		// The record lives in the agent dir, so a print run has to read it: a listing that
		// recomputed trust itself is how a text mode and the screen disagreed before.
		await withAgentDir(async (agentDir) => {
			writeScope(agentDir, "global");
			const { commands } = bootPanel({});
			const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

			await commands.get("bytefly").handler("settings", ctx);

			expect(notifications.at(-1)).toContain(`bytefly: Settings · Global · ${MAX_SETTING_ROWS} settings`);
		});
	});

	test("offers only this package's themes to the settings runtime", async () => {
		let themes: readonly string[] | undefined;
		const { commands } = bootPanel({
			settings: (deps) => {
				themes = deps.themes;
				return fakeSettings();
			},
		});
		const { ctx } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });
		(ctx.ui as unknown as { getAllThemes: () => Array<{ name: string; path?: string }> }).getAllThemes = () => [
			{ name: "system" },
			{ name: "dark", path: "/pi/themes/dark.json" },
			{ name: "bytefly-dark", path: join(SHIPPED_THEMES_DIR, "bytefly-dark.json") },
			{ name: "mine", path: "/agent/themes/mine.json" },
			{ name: "bytefly-light", path: join(SHIPPED_THEMES_DIR, "bytefly-light.json") },
		];

		await commands.get("bytefly").handler("settings", ctx);

		expect(themes).toEqual(["bytefly-dark", "bytefly-light"]);
	});

	test("mounts the dock screen on the Settings section in TUI mode", async () => {
		const { commands } = bootPanel({});
		const { ctx } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });
		let rendered = "";
		ctx.ui.custom = async (factory: ScreenFactory) => {
			const component = factory({ requestRender: () => {}, terminal: { rows: 40 } }, fakeTheme, {}, () => {});
			rendered = component.render(80).join("\n");
			return undefined;
		};

		await commands.get("bytefly").handler("settings", ctx);

		expect(rendered).toContain(`Settings ${MAX_SETTING_ROWS}`);
		expect(rendered).toContain("Startup screen");
	});

	test("says a heading's extension is missing where it mounts the screen", async () => {
		const frame = await settingsFrame();

		expect(frame).toContain("Board (3) · not installed");
		expect(frame).toContain("Team (3) · not installed");
	});

	test("reads both discovery views, so a facet configured in Project is installed here", async () => {
		// The extension resolves in the session's view alone: a reading of the global view
		// would call a loaded `team` extension missing on the machine that runs it.
		const frame = await settingsFrame(
			async () => makeDiscovery({ extensions: [], effectiveExtensions: [packageExtension("team", true)] }).discovery,
		);

		expect(frame).toContain("Team (3)");
		expect(frame).not.toContain("not installed");
	});

	test("mounts the dock screen on the Skills section in TUI mode", async () => {
		const index = skillIndex({
			"/agent/skills/pdf/SKILL.md": {
				name: "pdf-tools",
				description: "Read PDFs.",
				modelHidden: false,
			},
		});
		const { commands } = bootPanel({
			discover: async () =>
				makeDiscovery({
					extensions: [pathRow("/agent/extensions/one.ts")],
					skills: [skillItem("pdf")],
				}).discovery,
			skills: () => index,
		});
		const { ctx } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });
		let rendered = "";
		ctx.ui.custom = async (factory: ScreenFactory) => {
			const component = factory({ requestRender: () => {}, terminal: { rows: 40 } }, fakeTheme, {}, () => {});
			rendered = component.render(80).join("\n");
			return undefined;
		};

		await commands.get("bytefly").handler("skills", ctx);

		expect(rendered).toContain("Skills 1");
		expect(rendered).toContain("pdf-tools");
	});

	test("mounts the dock screen once in TUI mode", async () => {
		const { commands } = bootPanel({});
		const { ctx, customCalls } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("", ctx);

		expect(customCalls).toHaveLength(1);
	});

	test("budgets the dock's slot, so the closing rule lands above the footer", async () => {
		const { commands } = bootPanel({});
		const { ctx } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });
		let lines: string[] = [];
		ctx.ui.custom = async (factory: ScreenFactory) => {
			lines = factory({ requestRender: () => {}, terminal: { rows: 40 } }, fakeTheme, {}, () => {}).render(80);
			return undefined;
		};

		await commands.get("bytefly").handler("", ctx);

		// Pi keeps the component's first `slot` lines and draws its footer in the rest: asking for
		// the whole terminal is what used to cost this screen its hint row and its closing rule.
		expect(lines.length).toBeLessThanOrEqual(40 - FOOTER_ROWS);
		expect(lines.at(-1)).toContain("─");
	});

	test("names no reading pause in the transcript, because the row is the screen's", async () => {
		// A transcript line above the dock costs the docked screen one of its own rows — the row its
		// closing rule needs (#1386) — so the pause is spent silently and the panel says what it is
		// doing in its hint row once it has the keyboard.
		const { notifications } = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } });
		let atEntry: readonly string[] = [];
		const { commands } = bootPanel({
			discover: async () => {
				atEntry = [...notifications];
				return makeDiscovery({ extensions: [pathRow("/agent/extensions/one.ts")] }).discovery;
			},
		});
		const ctx = fakeCtx({ mode: "tui", extra: { isProjectTrusted: () => true } }).ctx;

		await commands.get("bytefly").handler("", ctx);

		expect(atEntry).not.toContain("bytefly: reading extensions…");
	});

	test("says nothing about the pause outside TUI mode", async () => {
		const { commands } = bootPanel({});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });

		await commands.get("bytefly").handler("", ctx);

		expect(notifications.join("\n")).not.toContain("reading extensions");
	});
});
