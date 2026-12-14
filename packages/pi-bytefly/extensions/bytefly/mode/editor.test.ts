/**
 * The Shift+Tab mode editor: the key in both encodings, the mode-aware border,
 * the toggle request, and the cleanup that gives the editor and the thinking-cycle
 * chord back.
 *
 * The keybinding registry is global, so the suite installs its own manager and
 * restores the previous one after each test, the way the chrome suite does.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { getKeybindings, KeybindingsManager, setKeybindings, type TUI, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import type { KeybindingDefinitions } from "@earendil-works/pi-tui";
import { PLAN_TOGGLE_REQUEST } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { PLAN_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { editorTheme } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { isShiftTab } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { coloringTheme, createFakePi, ROLE_SGR, roleSgrTheme } from "../../../../../test/helpers/fakes.ts";
import { stateEntry } from "../../../../../test/helpers/fixtures/plan.ts";
import { setBorderStatus } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { attachModeKey, ModeEditor, placeBorderText } from "./editor.ts";

/** The editor factory the extension installs, as the host declares it. */
type EditorFactory = NonNullable<ReturnType<ExtensionContext["ui"]["getEditorComponent"]>>;

/** The editor only needs a repaint hook and a row count from the TUI. */
const tui = { requestRender: () => {}, terminal: { rows: 24 } } as unknown as TUI;

/** Definitions with the one app action this suite takes over. */
const DEFINITIONS = {
	...TUI_KEYBINDINGS,
	"app.thinking.cycle": { defaultKeys: "shift+tab", description: "Cycle thinking level" },
} as unknown as KeybindingDefinitions;

let previous: ReturnType<typeof getKeybindings>;
beforeEach(() => {
	previous = getKeybindings();
	setKeybindings(new KeybindingsManager(DEFINITIONS));
});
afterEach(() => {
	setKeybindings(previous);
});

/** A context double with the editor slot and a branch the border reads. */
function modeCtx(branch: unknown[] = []) {
	let factory: EditorFactory | undefined;
	const notifications: string[] = [];
	const ctx = {
		mode: "tui",
		sessionManager: { getBranch: () => branch },
		ui: {
			theme: coloringTheme,
			setEditorComponent: (next?: unknown) => {
				factory = next as EditorFactory;
			},
			getEditorComponent: () => factory,
			notify: (message: string) => notifications.push(message),
		},
	} as unknown as ExtensionContext;
	// The registry this suite installs is pi-tui's manager; the host hands its own subclass
	// of it to the factory, and the editor only reads keys through the same class.
	const editor = () => factory?.(tui, editorTheme(coloringTheme), getKeybindings() as Parameters<EditorFactory>[2]);
	return { ctx, editor, notifications };
}

/** A pi double that reports `plan` as loaded. */
function piWithPlan() {
	return createFakePi({ allTools: [{ name: PLAN_TOOL }] }).pi;
}

describe("Shift+Tab", () => {
	test("accepts the Kitty and legacy encodings, and nothing else", () => {
		expect(isShiftTab("\u001b[Z")).toBe(true);
		expect(isShiftTab("\t")).toBe(false);
		expect(isShiftTab("\u001b")).toBe(false);
		expect(isShiftTab("a")).toBe(false);
	});
});

describe("ModeEditor", () => {
	function editor(isPlanning: () => boolean, onToggle: () => void, theme: Theme = coloringTheme): ModeEditor {
		return new ModeEditor(tui, editorTheme(theme), getKeybindings(), {
			onToggle,
			isPlanning,
			theme: () => theme,
		});
	}

	/** A status row as Pi caches it: the ink is baked into the string before the border is drawn. */
	function cachedStatus(text: string, ink: string): string {
		return `${ink}${text}\u001b[39m`;
	}

	/** Hand the editor a status the way Pi's indicator does, and return what it asked to repaint. */
	function withStatus(subject: ModeEditor, row: () => string): { repaints: () => number } {
		let repaints = 0;
		subject.setWorkingStatusIndicator({
			kind: "working",
			renderInBorder: row,
			renderSpinnerInBorder: row,
			invalidate: () => {
				repaints += 1;
			},
			dispose: () => {},
		} as unknown as Parameters<ModeEditor["setWorkingStatusIndicator"]>[0]);
		return { repaints: () => repaints };
	}

	test("consumes Shift+Tab instead of inserting it and leaves other keys alone", () => {
		let toggles = 0;
		const subject = editor(
			() => false,
			() => toggles++,
		);

		subject.handleInput("\u001b[Z");
		expect(toggles).toBe(1);
		expect(subject.getText()).toBe("");

		subject.handleInput("a");
		expect(toggles).toBe(1);
		expect(subject.getText()).toBe("a");
	});

	test("paints the border accent in auto and warning while planning", () => {
		let planning = false;
		const subject = editor(
			() => planning,
			() => {},
		);

		expect(subject.render(20)[0]).toContain("[accent]");

		planning = true;
		expect(subject.render(20)[0]).toContain("[warning]");
	});

	test("carries the working line on its top border, as Pi's own editor does", () => {
		const subject = editor(
			() => false,
			() => {},
		);
		// The host only hands the indicator to an editor that opted in, so a `false` here
		// is a working line pushed back into a row above the composer.
		expect(subject.embedWorkingStatus).toBe(true);

		subject.setWorkingStatusIndicator({
			kind: "working",
			renderInBorder: () => "◐ working · 12s",
			renderSpinnerInBorder: () => "◐",
			// The host's indicator extends `Loader`, so the ink it painted can always be repainted.
			invalidate: () => {},
			dispose: () => {},
		} as unknown as Parameters<ModeEditor["setWorkingStatusIndicator"]>[0]);

		const top = subject.render(60)[0] ?? "";
		expect(top).toContain("◐ working · 12s");
		// The rules around it take the mode's role, the same one the border paints with.
		expect(top).toContain("[accent]");
	});

	test("keeps one role in the row the working line rides when the mode flips", () => {
		let planning = false;
		// The host paints the embedded segment with the editor's OWN field, at the instant the
		// loader paints it, and keeps the painted string until something invalidates it. This
		// stub is that cache, and nothing else — it is real SGR because a `coloringTheme` tag is
		// not an escape, so it would survive the strip and hide the bug this case exists for.
		const subject = editor(
			() => planning,
			() => {},
			roleSgrTheme,
		);
		// A frame first, so the field holds the mode's ink before the loader paints its line; the
		// painted string is then what the border has to work from, however stale it turns.
		subject.render(60);
		const painted = subject.borderColor("◐ working");
		const { repaints } = withStatus(subject, () => painted);

		const settled = subject.render(60)[0] ?? "";
		expect(settled).toContain(ROLE_SGR.accent);
		expect(settled).not.toContain(ROLE_SGR.other);
		expect(repaints()).toBe(0);

		// The flip lands between the segment's paint and the frame that draws the rule: the row
		// is repainted whole, so the stale accent cannot survive in it.
		planning = true;
		const flipped = subject.render(60)[0] ?? "";
		expect(flipped).toContain(ROLE_SGR.other);
		expect(flipped).not.toContain(ROLE_SGR.accent);
		// Nothing asks the host to repaint its cache: the row is not assembled from it.
		expect(repaints()).toBe(0);
	});

	test("repaints the rule Pi's `/new` ink left behind, in the frame that follows", () => {
		// `updateEditorBorderColor()` writes the thinking level's ink onto whichever editor is
		// installed, and `/new` runs it after this extension installed one. The working line Pi
		// starts for the first turn is then painted with that field, and cached — so the stamp
		// outlives the field it came from unless the row is repainted whole.
		const subject = editor(
			() => false,
			() => {},
			roleSgrTheme,
		);
		subject.borderColor = (text) => `${ROLE_SGR.other}${text}\u001b[39m`;
		const painted = subject.borderColor("◐ working");
		withStatus(subject, () => painted);

		const row = subject.render(60)[0] ?? "";
		expect(row).toContain("◐ working");
		expect(row).toContain(ROLE_SGR.accent);
		expect(row).not.toContain(ROLE_SGR.other);
	});

	test("takes a fixed-role status, like a retry's warning, into the row's own ink", () => {
		// `RetryStatusIndicator` is built with `warning` and `muted` and no colorFn at all, and Pi
		// embeds it here because this editor asked for the working line in its border.
		const subject = editor(
			() => false,
			() => {},
			roleSgrTheme,
		);
		withStatus(subject, () => cachedStatus("Retrying (1/3) in 5s…", ROLE_SGR.other));

		const row = subject.render(60)[0] ?? "";
		expect(row).toContain("Retrying (1/3) in 5s…");
		expect(row).toContain(ROLE_SGR.accent);
		expect(row).not.toContain(ROLE_SGR.other);
	});
});

describe("the border status", () => {
	/** The landing's two spellings, as the verb composes them (#1769). */
	const status = { text: "▸ landing #1768 · merge 9s", brief: "▸ merge 9s" };
	const rule = (width: number) => "─".repeat(width);

	test("draws the widest spelling that fits, and nothing when neither does", () => {
		// 120/80/60 hold the whole sentence, 40 the phase and its clock, and 24 says nothing rather than
		// spending more than half the row — a status that took more would read as a footer.
		for (const width of [120, 80, 60]) {
			expect(placeBorderText(rule(width), status, width)).toBe(`${rule(width - 30)} ▸ landing #1768 · merge 9s ──`);
		}
		expect(placeBorderText(rule(40), status, 40)).toBe(`${rule(26)} ▸ merge 9s ──`);
		expect(placeBorderText(rule(24), status, 24)).toBe(rule(24));
	});

	test("hands back the row byte for byte when there is no status", () => {
		expect(placeBorderText(rule(60), undefined, 60)).toBe(rule(60));
	});

	test("rides the right end beside the working line, and yields when the two would touch", () => {
		const subject = new ModeEditor(tui, editorTheme(coloringTheme), getKeybindings(), {
			onToggle: () => {},
			isPlanning: () => false,
			theme: () => coloringTheme,
		});
		subject.setWorkingStatusIndicator({
			kind: "working",
			renderInBorder: () => "◐ working · 12s",
			renderSpinnerInBorder: () => "◐",
			invalidate: () => {},
			dispose: () => {},
		} as unknown as Parameters<ModeEditor["setWorkingStatusIndicator"]>[0]);
		subject.setBorderStatus(status);

		// Wide: both tenants, one role, the working line on the left and the status on the right.
		const wide = subject.render(60)[0] ?? "";
		expect(wide).toContain("◐ working · 12s");
		expect(wide).toContain("▸ landing #1768 · merge 9s");

		// Tighter than the border can hold both: the working line is the streaming turn's own signal, so the
		// status is the one that stands down.
		const tight = subject.render(24)[0] ?? "";
		expect(tight).toContain("◐ working");
		expect(tight).not.toContain("▸ merge 9s");
	});
});

describe("attachModeKey", () => {
	test("does nothing without the plan extension", () => {
		const { pi } = createFakePi();
		const { ctx, editor } = modeCtx();

		expect(attachModeKey(pi, ctx)).toBeUndefined();
		expect(editor()).toBeUndefined();
		expect(getKeybindings().getKeys("app.thinking.cycle")).toEqual(["shift+tab"]);
	});

	test("installs the editor, takes the chord, and restores both on cleanup", () => {
		const bindings = getKeybindings();
		bindings.setUserBindings({ "app.thinking.cycle": "ctrl+shift+t" });
		const { ctx, editor } = modeCtx([stateEntry(true)]);

		const detach = attachModeKey(piWithPlan(), ctx);

		expect(editor()).toBeDefined();
		expect(getKeybindings().getKeys("app.thinking.cycle")).toEqual([]);

		detach?.();
		expect(editor()).toBeUndefined();
		expect(getKeybindings().getKeys("app.thinking.cycle")).toEqual(["ctrl+shift+t"]);
	});

	test("sends the toggle request when Shift+Tab is pressed", async () => {
		const pi = piWithPlan();
		let asked = 0;
		pi.events.on(PLAN_TOGGLE_REQUEST, (data: unknown) => {
			asked++;
			(data as { respond: (enabled: boolean) => void }).respond(true);
		});
		const { ctx, editor } = modeCtx();
		const detach = attachModeKey(pi, ctx);

		editor()?.handleInput("\u001b[Z");
		await Promise.resolve();

		expect(asked).toBe(1);
		detach?.();
	});

	test("takes a published status onto the border, and reads the row it drew once cleared", () => {
		const { ctx } = modeCtx([stateEntry(true)]);
		const pi = piWithPlan();
		const detach = attachModeKey(pi, ctx);
		const installed = ctx.ui.getEditorComponent();
		const subject = installed?.(
			tui,
			editorTheme(coloringTheme),
			getKeybindings() as Parameters<EditorFactory>[2],
		) as ModeEditor;
		const plain = subject.render(60)[0] ?? "";

		setBorderStatus(pi, { text: "▸ landing #1768 · merge 9s", brief: "▸ merge 9s" });
		expect(subject.render(60)[0]).toContain("▸ landing #1768 · merge 9s");

		setBorderStatus(pi, undefined);
		expect(subject.render(60)[0]).toBe(plain);

		detach?.();
	});

	test("leaves an editor a later extension installed in place", () => {
		const { ctx } = modeCtx();
		const detach = attachModeKey(piWithPlan(), ctx);
		const later = (() => ({ render: () => [], handleInput: () => {} })) as never;
		ctx.ui.setEditorComponent(later);

		detach?.();

		expect(ctx.ui.getEditorComponent()).toBe(later);
		// The binding is still ours to restore, because the editor check and the
		// binding check are independent.
		expect(getKeybindings().getKeys("app.thinking.cycle")).toEqual(["shift+tab"]);
	});
});
