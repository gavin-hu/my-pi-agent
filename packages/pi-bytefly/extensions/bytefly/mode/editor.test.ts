/**
 * The composer border's ink and the session-replacement handoff.
 *
 * Pi stamps the host editor's `borderColor` with the thinking-level colour on
 * every session bind and restores its own editor during `/new`; these cases pin
 * that bytefly's border rows never wear that ink and that the editor can be
 * re-seated before the host's default-editor frame shows.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, KeybindingsManager, TUI } from "@earendil-works/pi-tui";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { ModeEditor, attachModeKey, createModeEditorHost, reseatModeKey } from "./editor.ts";

const PURPLE = (text: string): string => `PURPLE(${text})`;
const ACCENT_TOKEN = "accent";
const WARN_TOKEN = "warning";

function fakeTheme(): Theme {
	return {
		fg: (token: string, text: string) => `\x1b[${token}:${text}\x1b[39m`,
	} as unknown as Theme;
}

function fakeTui(): TUI {
	return {
		terminal: { rows: 30, columns: 40 },
		requestRender: () => undefined,
	} as unknown as TUI;
}

function fakeEditorTheme(): EditorTheme {
	return { borderColor: PURPLE, selectList: {} } as unknown as EditorTheme;
}

function fakeKeybindings(): KeybindingsManager {
	return { matches: () => false } as unknown as KeybindingsManager;
}

function renderEditor(planning: boolean, width = 40): ModeEditor {
	const editor = new ModeEditor(fakeTui(), fakeEditorTheme(), fakeKeybindings(), {
		onToggle: () => undefined,
		isPlanning: () => planning,
		theme: fakeTheme,
	});
	// The host restamps the inherited field; render must still use its own role ink.
	editor.borderColor = PURPLE;
	editor.render(width);
	return editor;
}

describe("ModeEditor border ink", () => {
	test("both border rows use accent at rest and warning while planning", () => {
		for (const [planning, token] of [
			[false, ACCENT_TOKEN],
			[true, WARN_TOKEN],
		] as const) {
			const lines = renderEditor(planning).render(40);
			const top = lines[0] ?? "";
			const bottom = lines[lines.length - 1] ?? "";
			expect(top).toContain(`\x1b[${token}:`);
			expect(top).not.toContain("PURPLE(");
			expect(bottom).toContain(`\x1b[${token}:`);
			expect(bottom).not.toContain("PURPLE(");
		}
	});

	test("a host stamp between frames cannot paint either border", () => {
		const editor = renderEditor(false);
		editor.borderColor = PURPLE;
		const lines = editor.render(40);
		expect(lines[0]).toContain(`\x1b[${ACCENT_TOKEN}:`);
		expect(lines[0]).not.toContain("PURPLE(");
		expect(lines[lines.length - 1]).toContain(`\x1b[${ACCENT_TOKEN}:`);
		expect(lines[lines.length - 1]).not.toContain("PURPLE(");
	});
});

interface Recorded {
	installed: unknown[];
	current: unknown;
}

function fakeContext(recorded: Recorded): {
	mode: string;
	ui: {
		setEditorComponent(factory: unknown): void;
		getEditorComponent(): unknown;
		theme: Theme;
	};
	sessionManager: { getBranch(): unknown[] };
} {
	return {
		mode: "tui",
		ui: {
			setEditorComponent(factory: unknown) {
				recorded.current = factory;
				recorded.installed.push(factory);
			},
			getEditorComponent: () => recorded.current,
			theme: fakeTheme(),
		},
		sessionManager: { getBranch: () => [] },
	};
}

const fakePi = {
	events: { on: () => () => undefined, emit: () => undefined },
	getAllTools: () => [{ name: "plan" }],
};

describe("session replacement", () => {
	test("the host options survive a cleared context and still paint the last theme", () => {
		const recorded: Recorded = { installed: [], current: undefined };
		const ctx = fakeContext(recorded);
		const host = createModeEditorHost(fakePi as never, ctx as never);
		const handle = attachModeKey(fakePi as never, ctx as never, host);
		expect(handle).toBeDefined();
		expect(recorded.current).toBe(handle?.factory);
		expect(host.options.isPlanning()).toBe(false);
		host.clear();
		expect(host.options.isPlanning()).toBe(false);
		expect(host.options.theme()).toBe(ctx.ui.theme);
		handle?.release();
		expect(recorded.current).toBeUndefined();
	});

	test("a re-seat installs the saved factory once, and yields to a newer session", () => {
		const recorded: Recorded = { installed: [], current: undefined };
		const ui = fakeContext(recorded).ui;
		const calls: Array<() => void> = [];
		let cancelled = false;
		const timer: ArmTimer = (_ms, fn) => {
			calls.push(fn);
			return () => {
				cancelled = true;
			};
		};
		const factory = () => undefined;
		let current = true;
		const cancel = reseatModeKey(ui as never, factory as never, () => current, timer);
		expect(calls).toHaveLength(1);
		calls[0]?.();
		expect(recorded.installed).toEqual([factory]);
		expect(cancelled).toBe(false);
		current = false;
		calls[0]?.();
		expect(recorded.installed).toEqual([factory]);
		cancel();
		expect(cancelled).toBe(true);
	});
});
