/**
 * The field: the place a screen collects an answer, and the keyboard it owns while one is open.
 *
 * Three questions reach a docked screen and all three are the same shape — a prompt that takes the
 * keyboard until it is answered, then hands the answer to a closure the screen wrote. A y/N
 * confirmation asks before something irreversible ([`confirm.ts`](./confirm.ts)); a one-line field
 * asks for a value ([`compose.ts`](./compose.ts)); a multi-line `Editor` the screen builds itself asks
 * for prose. Each replaces the hint row or the body while it is open, so a person typing can never
 * reach the list underneath.
 *
 * This module is that seam and nothing else: which of the three is open, the key that settles it, what
 * the footer owes it, and the one event a screen must hear — that a confirmation was accepted, so it
 * can re-anchor a cursor on rows the answer may have removed. The screen owns what a question means and
 * what frame it draws around its editor; the field owns that only one of them is ever open, and that
 * it cannot be talked past.
 *
 * Value-only for everything but the answer: the pending question lives on the instance, and dies
 * with the screen.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import { clip } from "./fit.ts";
import { ComposeState } from "./compose.ts";
import { ConfirmState } from "./confirm.ts";
import { paint } from "./tokens.ts";

/** What taking one key did, so a screen can tell "nothing was open" from "a question was answered". */
export type FieldOutcome = "none" | "consumed" | "accepted";

/**
 * The multi-line editor a screen hands in, as the field needs to see it.
 *
 * A structural type rather than the host's `Editor`, so the kit never constructs one and never
 * imports the component: the screen owns the editor's buffer, its submit and its `SKILL` of keys, and
 * the field owns that it holds the keyboard while it is open and that focus follows it.
 */
export interface FieldEditor {
	/** True while the editor takes keys: the field sets it as the mode opens and closes. */
	focused: boolean;
	render(width: number): string[];
	handleInput(data: string): void;
}

/** The place a screen collects an answer: a y/N, one line, or an editor it handed in. */
export class Field {
	private readonly confirmState = new ConfirmState();
	private readonly composeState = new ComposeState();
	private editor: { readonly editor: FieldEditor; readonly cancel: () => void } | undefined;

	/** `requestRender` repaints the shadow the answer lands in; the screen supplies it. */
	constructor(private readonly requestRender: () => void) {}

	/**
	 * Open a multi-line editor. `cancel` runs when the reader escapes out of it — the innermost thing
	 * open is the edit, so `Esc` must not reach the screen.
	 */
	edit(editor: FieldEditor, cancel: () => void): void {
		this.editor = { editor, cancel };
		editor.focused = true;
		this.requestRender();
	}

	/** Whether an editor owns the body, so a screen knows to draw the editor's own frame. */
	get editing(): boolean {
		return this.editor !== undefined;
	}

	/** The open editor, for the screen to render as its body. */
	get openEditor(): FieldEditor | undefined {
		return this.editor?.editor;
	}

	/** Close the editor and hand focus back to the screen. */
	closeEdit(): void {
		if (this.editor === undefined) return;
		this.editor.editor.focused = false;
		this.editor = undefined;
		this.requestRender();
	}

	/** Ask for a y/N confirmation before `accept` runs. The prompt ends in `? y/N`. */
	ask(prompt: string, accept: () => void): void {
		this.confirmState.ask(prompt, accept);
		this.requestRender();
	}

	/**
	 * Ask for one line of text before `submit` runs, in the footer.
	 *
	 * The screen owns what submitting does, so the request carries no type and no payload: a verb
	 * hands over a closure, exactly as {@link ask} does.
	 */
	askLine(prompt: string, submit: (text: string) => void): void {
		this.composeState.ask({ prompt, submit });
		this.requestRender();
	}

	/** Whether a question owns the keyboard, so a screen can refuse a second one. */
	get pending(): boolean {
		return (
			this.editor !== undefined || this.composeState.pending !== undefined || this.confirmState.pending !== undefined
		);
	}

	/**
	 * Take one key while a question is open.
	 *
	 * `accepted` is the one outcome a screen must hear: the answer may have removed the row under the
	 * cursor, and only the screen can re-anchor it.
	 */
	handle(data: string): FieldOutcome {
		// The editor takes every key, `Esc` included: it leaves the edit rather than the screen.
		if (this.editor !== undefined) {
			if (matchesKey(data, Key.escape)) {
				const { editor, cancel } = this.editor;
				// Drop ownership before the callback runs, so a cancel that only cleans up the
				// screen's own state cannot leave the field swallowing every later key.
				editor.focused = false;
				this.editor = undefined;
				cancel();
			} else {
				this.editor.editor.handleInput(data);
			}
			this.requestRender();
			return "consumed";
		}
		if (this.composeState.pending) {
			this.composeState.resolve(data);
			this.requestRender();
			return "consumed";
		}
		if (!this.confirmState.pending) return "none";
		const outcome = this.confirmState.resolve(data);
		if (outcome === undefined) return "consumed";
		this.requestRender();
		return outcome === "accept" ? "accepted" : "consumed";
	}

	/** The footer row a question owes: the field being typed into, or the prompt being answered. */
	line(theme: Theme, width: number): string | undefined {
		if (this.composeState.pending) {
			const w = Math.max(1, width);
			return clip(`  ${this.composeState.render(Math.max(1, w - 2))}`, w);
		}
		const pending = this.confirmState.pending;
		if (pending === undefined) return undefined;
		return clip(`  ${paint(theme, "warn", pending.prompt)}`, width);
	}
}
