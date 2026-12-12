/**
 * The setup the header suites share: the app keybindings the header resolves, and the pi
 * double that installs and re-renders the header at a given terminal height.
 */
import { afterEach, beforeEach } from "bun:test";
import { getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import { ByteflyHeader, type HeaderView } from "@gavin-hu/pi-bytefly/extensions/bytefly/header/component.ts";
import { registerHeader } from "@gavin-hu/pi-bytefly/extensions/bytefly/header/register.ts";
import { createUpdateState } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/state.ts";
import { fakeCtx } from "../context.ts";
import { createFakePi, fakeTheme } from "../fakes.ts";

/** The app keybindings the header resolves, with Pi's default chords. */
export const APP_BINDINGS = {
	"app.interrupt": { defaultKeys: "escape", description: "Cancel or abort" },
	"app.clear": { defaultKeys: "ctrl+c", description: "Clear editor" },
	"app.exit": { defaultKeys: "ctrl+d", description: "Exit when editor is empty" },
	"app.suspend": { defaultKeys: "ctrl+z", description: "Suspend to background" },
	"app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
	"app.thinking.toggle": { defaultKeys: "ctrl+t", description: "Toggle thinking blocks" },
	"app.thinking.cycle": { defaultKeys: "shift+tab", description: "Cycle thinking level" },
	"app.model.cycleForward": { defaultKeys: "ctrl+p", description: "Cycle to next model" },
	"app.model.select": { defaultKeys: "ctrl+l", description: "Open model selector" },
	"app.editor.external": { defaultKeys: "ctrl+g", description: "Open external editor" },
	"app.message.followUp": { defaultKeys: "alt+enter", description: "Queue follow-up message" },
	"app.clipboard.pasteImage": { defaultKeys: "ctrl+v", description: "Paste from clipboard" },
} as const;

/** Register the app keybindings for one suite and restore the previous set after each case. */
export function useAppKeybindings(): void {
	// The previous set lives in this call's closure rather than the module: two suites that register
	// their own hooks would otherwise share one slot, and the value-only rule asks the same.
	let previous: ReturnType<typeof getKeybindings>;
	beforeEach(() => {
		previous = getKeybindings();
		setKeybindings(new KeybindingsManager({ ...TUI_KEYBINDINGS, ...APP_BINDINGS }));
	});
	afterEach(() => {
		setKeybindings(previous);
	});
}

/** A view with overrides, so each test states only what it exercises. */
export const chromeView = (overrides: Partial<HeaderView> = {}): HeaderView => ({
	showVersion: true,
	halfBlocks: true,
	pad: 1,
	...overrides,
});

export function header(viewValue: HeaderView = chromeView(), version = "1.2.0"): ByteflyHeader {
	return new ByteflyHeader(
		() => fakeTheme,
		() => viewValue,
		version,
	);
}

/** Boot the header surface and record every `setHeader` call. */
export function bootHeader(settings: Record<string, unknown>, mode = "tui") {
	const { pi } = createFakePi({ settings });
	const headers: Array<unknown> = [];
	const { ctx } = fakeCtx({ mode });
	ctx.ui.setHeader = (factory: unknown) => {
		headers.push(factory);
	};
	const updates = createUpdateState();
	const piUpdates = createUpdateState();
	const handle = registerHeader(pi, updates, piUpdates);
	return { pi, ctx, headers, updates, piUpdates, handle };
}

/** Render the last installed header at 80 columns, at an optional terminal height. */
export function renderLast(headers: unknown[], rows?: number, width = 80): string[] {
	const factory = headers.at(-1) as ((tui: unknown, theme: unknown) => { render(width: number): string[] }) | undefined;
	if (typeof factory !== "function") return [];
	return factory(rows === undefined ? {} : { terminal: { rows } }, fakeTheme).render(width);
}
