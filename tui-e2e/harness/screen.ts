/**
 * A headless `pi-tui` frame: a real `TuiAltScreen` over the terminal double, with synchronous paint.
 */

import { type Component, stripTerminalSequences, TuiAltScreen } from "@earendil-works/pi-tui";
import { COLUMNS, ROWS } from "../config.ts";
import { HeadlessTerminal } from "./terminal.ts";

/** A vertical stack of components, rendered at the width each one asks for. */
export class FrameStack implements Component {
	constructor(private readonly children: readonly Component[] = []) {}

	render(width: number): string[] {
		return this.children.flatMap((child) => child.render(width));
	}

	invalidate(): void {
		for (const child of this.children) child.invalidate();
	}
}

export class HeadlessScreen {
	readonly terminal: HeadlessTerminal;
	readonly tui: TuiAltScreen;

	constructor(options: { columns?: number; rows?: number } = {}) {
		this.terminal = new HeadlessTerminal({
			columns: options.columns ?? COLUMNS,
			rows: options.rows ?? ROWS,
		});
		this.tui = new TuiAltScreen(this.terminal, false, undefined, { mouse: false });
		this.tui.start();
	}

	/** Mount one component as the frame's root, focus it when it takes keys, and paint it now. */
	show(component: Component): void {
		this.tui.setLayoutRoot(component);
		const withInput = component as Component & { handleInput?: (data: string) => void };
		this.tui.setFocus(typeof withInput.handleInput === "function" ? withInput : null);
		this.tui.renderNow(true);
	}

	/** Send a key sequence through the terminal and repaint the frame synchronously. */
	press(data: string): void {
		this.terminal.send(data);
		this.tui.renderNow(true);
	}

	/** The last rendered frame: stripped of styling, one row per line, trailing blanks trimmed. */
	lines(): string[] {
		this.tui.renderNow(true);
		return this.tui.getScreenLines().map((line) => stripTerminalSequences(line).replace(/\s+$/, ""));
	}

	/** The last rendered frame as one string. */
	text(): string {
		return this.lines().join("\n");
	}

	/** End the frame and let the terminal go; idempotent. */
	close(): void {
		this.tui.stop({ preserveScreen: true });
	}
}
