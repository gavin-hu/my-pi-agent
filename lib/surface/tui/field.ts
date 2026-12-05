/**
 * The field: the place a screen collects an answer, and the footer row it owns.
 *
 * Three questions reach a docked screen and all three are the same shape — a prompt that takes the
 * keyboard until it is answered, then hands the answer to a closure the screen wrote. A y/N
 * confirmation asks before something irreversible ([`confirm.ts`](./confirm.ts)); a one-line field
 * asks for a value ([`compose.ts`](./compose.ts)); both replace the hint row while they are open, so
 * a person typing can never reach the list underneath.
 *
 * This module is that seam and nothing else: which of the two is open, the key that settles it, the
 * row the footer owes it, and the one event a screen must hear — that a confirmation was accepted, so
 * it can re-anchor a cursor on rows the answer may have removed. The screen owns what a question
 * means; the field owns that only one of them is ever open and that it cannot be talked past.
 *
 * Value-only for everything but the answer: the pending question lives on the instance, and dies
 * with the screen.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { clip } from "./fit.ts";
import { ComposeState } from "./compose.ts";
import { ConfirmState } from "./confirm.ts";
import { paint } from "./tokens.ts";

/** What taking one key did, so a screen can tell "nothing was open" from "a question was answered". */
export type FieldOutcome = "none" | "consumed" | "accepted";

/** The place a screen collects an answer: one line, or a y/N. */
export class Field {
	private readonly confirmState = new ConfirmState();
	private readonly composeState = new ComposeState();

	/** `requestRender` repaints the shadow the answer lands in; the screen supplies it. */
	constructor(private readonly requestRender: () => void) {}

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
		return this.composeState.pending !== undefined || this.confirmState.pending !== undefined;
	}

	/**
	 * Take one key while a question is open.
	 *
	 * `accepted` is the one outcome a screen must hear: the answer may have removed the row under the
	 * cursor, and only the screen can re-anchor it.
	 */
	handle(data: string): FieldOutcome {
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
