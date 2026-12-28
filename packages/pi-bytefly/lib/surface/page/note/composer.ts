/**
 * The composer protocol shared by Plan and Code Review: text validation, the submit chord, and
 * quote clipping.
 */

import { moduleSource } from "../../../base/page-source.ts";

/** What a field's keydown carries, as the submit chord reads it. */
export interface ModEnterEvent {
	key?: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	isComposing?: boolean;
	keyCode?: number;
	preventDefault(): void;
}

/** A field that can listen for the submit chord. */
export interface KeydownTarget<E extends ModEnterEvent = ModEnterEvent> {
	addEventListener(type: string, listener: (event: E) => void): void;
}

/** The result of checking a composer's text against its limit. */
export type ComposerCheck = { ok: true; text: string } | { ok: false; reason: "empty" | "too-long" };

/** Trim a composer's text and answer whether it can be submitted. */
export function checkComposerText(raw: string, max: number): ComposerCheck {
	const text = raw.trim();
	if (text === "") return { ok: false, reason: "empty" };
	if (text.length > max) return { ok: false, reason: "too-long" };
	return { ok: true, text };
}

/**
 * Submit a composing field on Ctrl+Enter (Cmd+Enter on a Mac), leaving Enter to the field's newline.
 * IME composition and Alt-modified presses never submit.
 */
export function submitOnModEnter<E extends ModEnterEvent>(area: KeydownTarget<E>, submit: () => void): void {
	area.addEventListener("keydown", function (event: E) {
		if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
		if (!event.ctrlKey && !event.metaKey) return;
		if (event.altKey) return;
		event.preventDefault();
		submit();
	});
}

/** Clip a quote to its character budget and say whether anything was cut. */
export function clipQuote(text: string, limit: number): { quote: string; clipped: boolean } {
	const clipped = text.length > limit;
	return { quote: clipped ? text.slice(0, limit) : text, clipped };
}

/** The composer protocol as a served module. */
export const NOTE_COMPOSER_MODULE_JS = [checkComposerText, submitOnModEnter, clipQuote].map(moduleSource).join("\n\n");
