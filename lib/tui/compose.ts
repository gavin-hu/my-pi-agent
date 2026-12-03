/**
 * The one-line field a screen asks in: `ConfirmState`'s sibling for the acts whose answer is text.
 *
 * A reply, a note, a name — a verb that needs a body cannot be asked as y/N, and a docked screen has
 * one row to edit in: the footer's. This holds that row and the pending request beside it, and
 * nothing else: the payload is a closure the caller hands over, so this type carries no parameter
 * and the screen keeps its own runner.
 *
 * Enter submits, Escape drops it, and an empty body is a dismissal rather than a question — so no
 * verb has to guard one. Every other key belongs to the field, so what is typed cannot reach the
 * list underneath: that is the difference between a field and a filter, and it is why a key is never
 * left unclaimed while a request is open.
 *
 * Pi's `Input` is the text this wraps, so the editing a person expects — arrows, word keys, paste,
 * undo, a kill ring — is not re-implemented here. Value-only: the request lives on the instance.
 */

import { Input, Key, matchesKey } from "@earendil-works/pi-tui";
import { isCloseKey } from "./cursor.ts";

/** What one key did while the field was open. */
export type ComposeOutcome = "submit" | "dismiss" | "edit";

export interface ComposeRequest {
	/** The words before the field, e.g. `reply to jack:`. */
	prompt: string;
	/** What submitting runs. The body is trimmed, and never empty by the time this is called. */
	submit(text: string): void;
}

export class ComposeState {
	private request: ComposeRequest | undefined;
	private field: Input | undefined;

	/** The open request, or undefined when no field is up. */
	get pending(): ComposeRequest | undefined {
		return this.request;
	}

	/** Open the field over whatever was open before. */
	ask(request: ComposeRequest): void {
		this.request = request;
		this.field = new Input({ prompt: request.prompt });
		// The dock hands its focus to the screen, not to a component inside it, so the field takes
		// its own: without it Pi draws no cursor and a person cannot see where they are typing.
		this.field.focused = true;
	}

	/** Drop the field without submitting. */
	clear(): void {
		this.request = undefined;
		this.field = undefined;
	}

	/**
	 * Resolve one key against the open field.
	 *
	 * Every key is claimed here — the field is a mode, not a filter — so a screen calls this and
	 * repaints without asking what the key was. An empty Enter is a dismissal: a verb is never
	 * asked to send nothing.
	 */
	resolve(data: string): ComposeOutcome {
		const request = this.request;
		const field = this.field;
		if (request === undefined || field === undefined) return "dismiss";
		if (isCloseKey(data)) {
			this.clear();
			return "dismiss";
		}
		if (matchesKey(data, Key.enter)) {
			const text = field.getValue().trim();
			this.clear();
			if (text === "") return "dismiss";
			request.submit(text);
			return "submit";
		}
		field.handleInput(data);
		return "edit";
	}

	/** The field's one line, already carrying the request's prompt. */
	render(width: number): string {
		return this.field?.render(Math.max(1, width))[0] ?? "";
	}
}
