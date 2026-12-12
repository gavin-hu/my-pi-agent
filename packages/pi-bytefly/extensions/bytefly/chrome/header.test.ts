/**
 * The header suites: the component's rows and shedding rules, the terminal-height help
 * ladder, the factory, and the lifecycle that installs and refreshes it. The shared setup
 * comes from `test/helpers/fixtures/bytefly-chrome.ts`.
 */
import { describe, expect, test } from "bun:test";
import { KeybindingsManager, setKeybindings, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";
import { coloringTheme, emit, fakeTheme, fakeTui } from "../../../../../test/helpers/fakes.ts";
import {
	APP_BINDINGS,
	bootHeader,
	chromeView as view,
	header,
	renderLast,
	useAppKeybindings,
} from "../../../../../test/helpers/fixtures/bytefly-chrome.ts";
import { ByteflyHeader, createHeader } from "../header/component.ts";
import { HEADER_CONFIG } from "../header/config.ts";

/** The full chrome identity on the second row, with the package's own version. */
const chrome = `enhanced by bytefly v${HEADER_CONFIG.chromeVersion}`;

describe("ByteflyHeader", () => {
	useAppKeybindings();
	// Pi mounts the built-in header inside `Spacer(1)`s, but the silenced branch keeps
	// no spacer for a custom header, so the component owns the leading blank row.
	test("opens with a blank row above the mark", () => {
		expect(header().render(80)[0]).toBe("");
	});

	test("renders the mark, identity, rule, and grouped help", () => {
		const lines = header().render(80);

		expect(lines).toHaveLength(7);
		expect(lines[1]).toContain("█▀█");
		expect(lines[1]).toContain("Pi v1.2.0");
		expect(lines[2]).toContain("█▀ █");
		expect(lines[2]).toContain(chrome);
		expect(lines[3]).toContain("─");
		expect(lines[4]).toContain("escape");
		expect(lines[4]).toContain("to interrupt");
		expect(lines[5]).toContain("to expand tools");
		expect(lines[6]).toContain("/ commands");
		expect(lines[6]).toContain("/bytefly extensions");
	});

	test("stops the rule at the transcript's right edge", () => {
		expect(visibleWidth(header().render(80)[3] ?? "")).toBe(79);
		expect(visibleWidth(header(view({ pad: 0 })).render(80)[3] ?? "")).toBe(80);
	});

	test("hangs the help one body indent inside the margin", () => {
		const flush = header(view({ pad: 0 })).render(80);

		expect(flush[1]?.startsWith("█▀█")).toBe(true);
		expect(visibleWidth(flush[3] ?? "")).toBe(80);
		expect(flush[4]?.startsWith("  escape")).toBe(true);
	});

	test("starts both identity cells at the same column", () => {
		const lines = header().render(80);
		expect(lines[1]?.indexOf("Pi v1.2.0")).toBe(lines[2]?.indexOf("enhanced by"));
	});

	test("drops the Pi version when showVersion is off", () => {
		const line = header(view({ showVersion: false })).render(80)[1] ?? "";
		expect(line).toContain("Pi");
		expect(line).not.toContain("v1.2.0");
	});

	test("falls back to the wordmark when half blocks do not render", () => {
		const lines = header(view({ halfBlocks: false })).render(80);

		// The wordmark is the app name, so it is not repeated beside the version.
		expect(lines[1]).toContain("Pi");
		expect(lines[1]).not.toContain("█");
		expect(lines[1]?.indexOf("v1.2.0")).toBe(6);
		expect(lines[1]?.split("Pi")).toHaveLength(2);
		expect(lines[2]).toContain(chrome);
		expect(lines[2]?.indexOf("enhanced by")).toBe(6);
	});

	test("omits a help row whose keybindings are all unbound and keeps the raw keys", () => {
		setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS));
		const lines = header().render(80);

		expect(lines[4]).toBe("");
		expect(lines[5]).toContain("shift+tab to toggle plan");
		const row = lines[6] ?? "";
		expect(row.indexOf("/")).toBe(3);
		expect(row).toContain("/ commands · ! bash · !! bash (no context) · /bytefly extensions");
	});

	test("resolves a chord live, so a rebound key shows up", () => {
		setKeybindings(
			new KeybindingsManager({
				...TUI_KEYBINDINGS,
				...APP_BINDINGS,
				"app.exit": { defaultKeys: "ctrl+x", description: "Exit when editor is empty" },
			}),
		);
		const line = header().render(80)[4] ?? "";

		expect(line).toContain("ctrl+x to exit");
		expect(line).not.toContain("ctrl+d");
	});

	test("adds the update marker after the chrome version", () => {
		expect(header(view({ latest: "0.12.0" })).render(80)[2]).toEndWith(`↑0.12.0`);
	});

	test("colors the marker with the accent, not a warning colour", () => {
		const lines = new ByteflyHeader(
			() => coloringTheme,
			() => view({ latest: "0.12.0" }),
			"1.2.0",
		).render(80);

		expect(lines[2]).toContain("[accent]↑0.12.0");
		expect(lines[2]).toContain(`[dim]v${HEADER_CONFIG.chromeVersion}`);
	});

	test("sheds the marker before the version, then the chrome line, then the agent", () => {
		const marked = view({ latest: "0.12.0" });

		expect(header(marked).render(41)[2]).toContain(chrome);
		expect(header(marked).render(41)[2]).toContain("↑0.12.0");
		expect(header(marked).render(40)[2]).toContain(chrome);
		expect(header(marked).render(40)[2]).not.toContain("↑0.12.0");
		expect(header(marked).render(32)[2]).toContain("enhanced by bytefly");
		expect(header(marked).render(32)[2]).not.toContain(`v${HEADER_CONFIG.chromeVersion}`);
		expect(header(marked).render(24)[1]).toContain("Pi v1.2.0");
		expect(header(marked).render(24)[2]).not.toContain("enhanced by");
		expect(header(marked).render(14)[1]).toContain("█▀█");
		expect(header(marked).render(14)[1]).not.toContain("Pi");
	});

	test("sheds the chrome version, then the chrome line, then the agent", () => {
		expect(header().render(25)[2]).toContain("enhanced by bytefly");
		expect(header().render(25)[2]).not.toContain(`v${HEADER_CONFIG.chromeVersion}`);
		expect(header().render(20)[1]).toContain("Pi v1.2.0");
		expect(header().render(20)[2]).not.toContain("enhanced by");
		expect(header().render(10)[1]).toContain("█▀█");
		expect(header().render(10)[1]).not.toContain("Pi");
		expect(header().render(10)[2]).toContain("█▀ █");
	});

	test("every line fits the requested width at any size", () => {
		for (const width of [1, 2, 4, 5, 14, 15, 24, 25, 31, 32, 45, 80]) {
			for (const halfBlocks of [true, false]) {
				for (const pad of [0, 1]) {
					const lines = header(view({ halfBlocks, pad })).render(width);
					expect(lines).toHaveLength(7);
					expect(lines[0]).toBe("");
					for (const line of lines) {
						expect(visibleWidth(line)).toBeLessThanOrEqual(width);
					}
				}
			}
		}
	});

	test("colors the mark, identity, rule, and help from the active theme", () => {
		const lines = new ByteflyHeader(
			() => coloringTheme,
			() => view(),
			"1.2.0",
		).render(80);

		expect(lines[1]).toContain("[accent]█▀█");
		expect(lines[1]).toContain("[bold][text]Pi");
		expect(lines[1]).toContain("[dim]v1.2.0");
		expect(lines[2]).toContain("[mdListBullet]█▀ █");
		expect(lines[2]).toContain("[muted]bytefly");
		expect(lines[3]).toContain("[accent]");
		expect(lines[3]).toContain("[borderMuted]");
		expect(lines[4]).toContain("[dim]escape");
		expect(lines[4]).toContain("[muted] to interrupt");
	});

	test("anchors the rule's accent lead under the mark", () => {
		const lines = new ByteflyHeader(
			() => coloringTheme,
			() => view(),
			"1.2.0",
		).render(80);

		expect(lines[3]?.startsWith(" [accent]────[borderMuted]")).toBe(true);
	});

	test("reads the live theme on every render", () => {
		let theme = fakeTheme;
		const component = new ByteflyHeader(
			() => theme,
			() => view(),
			"1.2.0",
		);

		expect(component.render(80)[1]).toContain("Pi v1.2.0");
		theme = coloringTheme;
		expect(component.render(80)[1]).toContain("[accent]█▀█");
	});

	test("returns the same lines on a repeat render", () => {
		const component = new ByteflyHeader(
			() => fakeTheme,
			() => view(),
			"1.2.0",
		);

		expect(component.render(80)).toBe(component.render(80));
	});

	test("rebuilds when the width or the view changes", () => {
		let headerView = view();
		const component = new ByteflyHeader(
			() => fakeTheme,
			() => headerView,
			"1.2.0",
		);
		const first = component.render(80);

		expect(component.render(81)).not.toBe(first);
		headerView = { ...view(), halfBlocks: false };
		expect(component.render(81)).not.toBe(first);
	});

	test("rebuilds when a keybinding changes", () => {
		const component = new ByteflyHeader(
			() => fakeTheme,
			() => view(),
			"1.2.0",
		);
		const beforeRebind = component.render(80);

		setKeybindings(
			new KeybindingsManager({
				...TUI_KEYBINDINGS,
				...APP_BINDINGS,
				"app.interrupt": { defaultKeys: "ctrl+q", description: "Cancel or abort" },
			}),
		);
		expect(component.render(80)).not.toBe(beforeRebind);
		expect(component.render(80).join("\n")).toContain("ctrl+q");
	});

	test("rebuilds when the update marker appears, and after invalidate", () => {
		let headerView = view();
		const component = new ByteflyHeader(
			() => fakeTheme,
			() => headerView,
			"1.2.0",
		);
		const before = component.render(80);

		headerView = view({ latest: "0.12.0" });
		expect(component.render(80)).not.toBe(before);
		expect(component.render(80)[2]).toContain("↑0.12.0");

		const marked = component.render(80);
		component.invalidate();
		expect(component.render(80)).not.toBe(marked);
	});
});

describe("ByteflyHeader by terminal height", () => {
	useAppKeybindings();
	test("prints every help group at a tall terminal", () => {
		expect(header(view({ rows: 40 })).render(80)).toHaveLength(7);
	});

	test("drops the middle help group when the terminal is short", () => {
		const lines = header(view({ rows: 24 })).render(80);

		expect(lines).toHaveLength(6);
		expect(lines[4]).toContain("escape to interrupt");
		expect(lines[5]).toContain("/ commands");
		expect(lines.join("\n")).not.toContain("expand tools");
	});

	test("keeps only the commands row on a shorter terminal", () => {
		const lines = header(view({ rows: 18 })).render(80);

		expect(lines).toHaveLength(5);
		expect(lines[4]).toContain("/ commands");
	});

	test("drops the help block and its leading blank below the floor", () => {
		const lines = header(view({ rows: 10 })).render(80);

		expect(lines).toHaveLength(3);
		expect(lines[0]).toContain("Pi v1.2.0");
		expect(lines[1]).toContain("enhanced by");
		expect(lines[2]).toContain("─");
	});

	test("treats a missing or impossible height as tall", () => {
		expect(header(view()).render(80)).toHaveLength(7);
		expect(header(view({ rows: 0 })).render(80)).toHaveLength(7);
	});

	test("rebuilds when the terminal height changes", () => {
		let headerView = view({ rows: 40 });
		const component = new ByteflyHeader(
			() => fakeTheme,
			() => headerView,
			"1.2.0",
		);
		const tall = component.render(80);

		headerView = view({ rows: 10 });

		expect(component.render(80)).not.toBe(tall);
		expect(component.render(80)).toHaveLength(3);
	});
});

describe("bytefly header factory", () => {
	useAppKeybindings();
	test("createHeader returns a factory that builds a component", () => {
		const factory = createHeader(
			() => fakeTheme,
			(rows) => view({ rows }),
		);

		expect(typeof factory).toBe("function");
		expect(factory(fakeTui(), fakeTheme).render(80)).toHaveLength(7);
	});

	test("reads the terminal height from the host", () => {
		const factory = createHeader(
			() => fakeTheme,
			(rows) => view({ rows }),
		);
		const host = fakeTui(18);

		expect(factory(host, fakeTheme).render(80)).toHaveLength(5);
	});
});

describe("header lifecycle", () => {
	useAppKeybindings();
	test("installs the custom header when the bytefly startup TUI is on", async () => {
		const { pi, ctx, headers } = bootHeader({ quietStartup: true });

		await emit(pi, "session_start", {}, ctx);

		expect(typeof headers.at(-1)).toBe("function");
	});

	test("hands the installed header the terminal height", async () => {
		const { pi, ctx, headers } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);

		expect(renderLast(headers, 40)).toHaveLength(7);
		expect(renderLast(headers, 18)).toHaveLength(5);
		expect(renderLast(headers, 10)).toHaveLength(3);
	});

	test("leaves Pi's built-in header for every other quietStartup value", async () => {
		for (const quietStartup of [false, "header", undefined]) {
			const { pi, ctx, headers } = bootHeader({ quietStartup });

			await emit(pi, "session_start", {}, ctx);

			expect(headers.at(-1), JSON.stringify(quietStartup)).toBeUndefined();
		}
	});

	test("does nothing outside the interactive mode", async () => {
		const { pi, ctx, headers } = bootHeader({ quietStartup: true }, "print");

		await emit(pi, "session_start", {}, ctx);

		expect(headers).toEqual([]);
	});

	test("restores the built-in header on shutdown", async () => {
		const { pi, ctx, headers } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);

		await emit(pi, "session_shutdown", {}, ctx);

		expect(headers.at(-1)).toBeUndefined();
	});
});
