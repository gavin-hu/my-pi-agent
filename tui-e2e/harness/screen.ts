/**
 * A headless `pi-tui` frame: a real `TuiAltScreen` over the terminal double, with synchronous paint.
 */

import { type Component, stripTerminalSequences, TuiAltScreen } from "@earendil-works/pi-tui";
import { COLUMNS, FRAME_PAINT_MS, FRAME_POLL_MS, FRAME_WAIT_MS, ROWS } from "../config.ts";
import { HeadlessTerminal } from "./terminal.ts";

/** What a frame wait accepts: a fragment, a pattern, or a predicate over the whole frame. */
export type FrameMatcher = string | RegExp | ((text: string) => boolean);

function matchesFrame(want: FrameMatcher, text: string): boolean {
	if (typeof want === "string") return text.includes(want);
	if (want instanceof RegExp) return want.test(text);
	return want(text);
}

function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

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

	/** Send one key per character, as a person typing. */
	type(text: string): void {
		for (const character of text) this.press(character);
	}

	/** Poll the frame until it carries a fragment, a pattern or a predicate, or throw at the budget. */
	async waitFor(want: FrameMatcher, options: { timeoutMs?: number } = {}): Promise<string[]> {
		const budget = options.timeoutMs ?? FRAME_WAIT_MS;
		const attempts = Math.max(1, Math.ceil(budget / FRAME_POLL_MS));
		let lines = this.lines();
		for (let attempt = 0; attempt < attempts; attempt += 1) {
			if (matchesFrame(want, lines.join("\n"))) return lines;
			await pause(FRAME_POLL_MS);
			lines = this.lines();
		}
		if (matchesFrame(want, lines.join("\n"))) return lines;
		throw new Error(`frame never matched ${String(want)}; last frame:\n${lines.join("\n")}`);
	}

	/** Poll until the frame's text differs from the one seen before an action. */
	async waitForChange(before: string, options: { timeoutMs?: number } = {}): Promise<string[]> {
		return await this.waitFor((text) => text !== before, { timeoutMs: options.timeoutMs ?? FRAME_PAINT_MS });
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
