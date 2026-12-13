/**
 * The two questions the set answers with one window each (dev tooling).
 *
 * A dialog and a report are never transcript blocks: the host draws them over the editor, so a
 * session frame that puts one in the composer's slot is what a person actually sees. Each of
 * these proves its capability without a poster of the component in a window of its own, and each
 * panel is drawn for the rows the window leaves it — a report taller than that scrolls, as the
 * live one does.
 */

import { ContextComponent } from "@gavin-hu/pi-bytefly/extensions/context/view/context-report.ts";
import { askViaTui } from "@gavin-hu/pi-bytefly/extensions/question/view/question-screen.ts";
import { theme } from "../../../theme.ts";
import { CONTEXT_REPORT } from "../context.ts";
import { QUESTIONS } from "../questions.ts";
import { noop } from "../shared.ts";
import { CHROME_SNAPSHOT } from "./open-the-session.ts";
import type { SessionFrame } from "../../session.ts";

/** The dialog, drawn the way `ctx.ui.custom` builds it: a component the frame renders. */
function questionPanel(width: number): string[] {
	let component: { render(w: number): string[] } | undefined;
	const tui = { requestRender: noop, terminal: { rows: 18, columns: width } };
	const ctx = {
		ui: {
			custom: (
				factory: (tui: unknown, theme: unknown, keybindings: unknown, done: unknown) => { render(w: number): string[] },
			) =>
				new Promise(() => {
					component = factory(tui, theme, undefined, noop);
				}),
		},
	};
	// The dialog stays open: a frame captures the moment it waits, so the promise never settles.
	void askViaTui(ctx as never, QUESTIONS);
	return component ? component.render(width) : [];
}

export const IT_ASKS_INSTEAD_OF_GUESSING: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	ask: "pick the auth scheme for the public API, and I will build the rest on it",
	answer: "Then it is a decision, not a guess: the dialog holds the composer's place until you answer it.",
	calls: [],
	turn: { number: 3, durationMs: 18_000 },
	panel: questionPanel,
};

export const SEE_WHERE_THE_WINDOW_GOES: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	ask: "where is my context going?",
	answer:
		"124k of 200k, and the seven parts that make it up. The report is a panel rather than a tool, " +
		"so the model's own budget is untouched — and `c` compacts from here when the window is nearly full.",
	calls: [],
	turn: { number: 6, durationMs: 12_000 },
	panel: (width) =>
		new ContextComponent({
			theme,
			report: CONTEXT_REPORT,
			read: () => CONTEXT_REPORT,
			isIdle: () => true,
			compact: noop,
			close: noop,
			requestRender: noop,
			viewportRowsSource: () => 13,
		}).render(width),
};
