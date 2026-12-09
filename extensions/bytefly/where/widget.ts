/**
 * The `Where` rail's component: one line, or nothing.
 *
 * The widget is a factory Pi calls at paint time, so it holds the text it was built with
 * and draws nothing while the session sits at its checkout's root. A rail is derived, never
 * authoritative: `cwd` and the anchor arrive from the runtime, and this component resolves
 * neither — it measures.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { whereLine, whereVisible } from "./format.ts";

/** Widget key used with `ctx.ui.setWidget()`. */
export const WIDGET_KEY = "where-widget";

/** What the line is drawn from: the live directory and the anchor it is compared with. */
export interface WhereView {
	cwd: string;
	/** The home a path shortens against, or `undefined` when none is known. */
	home: string | undefined;
	/** The main checkout's root, or `undefined` when nothing could name it. */
	mainRoot: string | undefined;
}

/** The persistent one-line rail shown above the editor while the session is away from its root. */
export class WhereWidget implements Component {
	constructor(
		private readonly view: WhereView,
		private readonly theme: Theme,
	) {}

	invalidate(): void {}

	render(width: number): string[] {
		if (!whereVisible(this.view.cwd, this.view.mainRoot)) return [];
		return [whereLine(this.view.cwd, this.view.home, this.theme, width)];
	}
}
