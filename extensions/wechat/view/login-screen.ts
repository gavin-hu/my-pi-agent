/**
 * The `/wechat login` screen.
 *
 * `LoginScreenComponent` is mounted by `ctx.ui.custom`; it renders the QR (or
 * the login URL when the terminal is too narrow) and closes on Esc. The polling
 * loop is owned by the command, which updates `state` and repaints.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { screenFooter, screenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { isCloseKey } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { titleRule } from "@gavin-hu/pi-bytefly/lib/surface/tui/rules.ts";

export interface LoginViewState {
	/** Raw `get_qrcode_status` value, or `wait` before the first poll. */
	status: string;
	/** QR as terminal lines. */
	lines: string[];
	/** Login URL, shown when the QR does not fit the terminal. */
	url: string;
	/** An error to show instead of the status, when set. */
	error?: string;
}

const STATUS_TEXT: Record<string, string> = {
	wait: "Waiting for scan…",
	scaned: "Scanned; confirm on your phone…",
	confirmed: "Confirmed.",
	expired: "The QR code expired.",
	need_verifycode: "Enter the verification code…",
	verify_code_blocked: "Too many verification attempts.",
	scaned_but_redirect: "Scanned; finishing…",
	binded_redirect: "Already bound to another instance.",
};

/** A human label for a raw status value. */
export function statusLabel(status: string): string {
	return STATUS_TEXT[status] ?? status;
}

/** The screen body: status or error, then the QR (or the URL) fitted to `width`. */
export function loginBody(state: LoginViewState, width: number): string[] {
	const target = Math.max(1, width);
	// The status, the error, and the URL come from the server; the QR lines are blocks
	// this process drew, so only the first three are sanitized before they are shown.
	const lines: string[] = [];
	if (state.error) lines.push(sanitizeLine(state.error));
	else lines.push(sanitizeLine(statusLabel(state.status)));

	const url = sanitizeLine(state.url);
	if (state.lines.length > 0 && visibleWidth(state.lines[0]) <= target) {
		lines.push(...state.lines);
	} else if (url) {
		for (let index = 0; index < url.length; index += target) {
			lines.push(url.slice(index, index + target));
		}
	}
	return lines.map((line) => clip(line, target));
}

export interface LoginScreenOptions {
	theme: Theme;
	/** Live view state; read on every render. */
	state: () => LoginViewState;
	/** Called when the user presses Esc. */
	onCancel: () => void;
}

/** The QR login screen opened by `/wechat login`. */
export class LoginScreenComponent implements Component {
	constructor(private readonly options: LoginScreenOptions) {}

	handleInput(data: string): void {
		if (isCloseKey(data)) {
			this.options.onCancel();
		}
	}

	/** Stateless: every value is read live from `state()` on render. */
	invalidate(): void {}

	render(width: number): string[] {
		const target = Math.max(1, width);
		const theme = this.options.theme;
		return [
			titleRule(theme, target, "wechat · login"),
			"",
			...loginBody(this.options.state(), target),
			...screenFooter(theme, target, screenHint(theme, target, ["Esc cancel"])),
		];
	}
}
