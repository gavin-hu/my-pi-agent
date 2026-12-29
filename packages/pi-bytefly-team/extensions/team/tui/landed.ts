/**
 * The landing's transcript record: the `landed` custom-message type and its bytefly renderer.
 *
 * A loading record is prose the door wrote, not a tool result: every line wraps under the
 * transcript rail and nothing is clipped, because the `/reload` clause it may carry is the one
 * fact older panes act on (#1728). Pi resolves a message renderer by exact `customType`, so the
 * type lives here with the renderer that claims it, and `land.ts` imports the constant rather
 * than typing a second copy.
 *
 * The component is pure of session state: it is a function of the message text, the theme and
 * the width, rebuilt by Pi when the theme changes and memoized on the width while it does not.
 */

import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { BODY_INDENT, indentBlockLines } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

/** The custom-message type a landing posts its record under. */
export const LANDED_TYPE = "landed";

/** The rail glyph a landing's body hangs from: the shared default, spelled without bytefly's config. */
const LANDED_RAIL = GLYPHS.divider;

/** The text of a custom message, whether Pi hands it as a string or a block list. */
function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const part of content) {
		if (typeof part !== "object" || part === null) continue;
		const block = part as { type?: unknown; text?: unknown };
		if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
	}
	return parts.join("\n");
}

/**
 * The landing block: the first non-blank line at the transcript margin as the headline, every
 * other line wrapped under the rail. Each source line is wrapped to the body's inner width, so
 * no line is handed to Pi's clipper and the `/reload` clause survives whole.
 */
export function landedLines(text: string, theme: Theme, width: number, pad = 0): string[] {
	const w = Math.max(1, width);
	const outputPad = Math.max(0, Math.floor(pad));
	const indent = outputPad + BODY_INDENT;
	const inner = Math.max(1, w - indent);
	const source = text.replace(/\r\n?/g, "\n").split("\n").map(sanitizeLine);
	const first = source.findIndex((line) => line !== "");
	if (first === -1) return [];

	// The headline takes the first wrapped row of the opening sentence; its continuations and
	// every following source line sit under the rail at the body's own width.
	const head = wrapTextWithAnsi(source[first] ?? "", inner);
	const rows: Array<{ text: string; role: TuiRole }> = head
		.slice(1)
		.map((line) => ({ text: line, role: "label" as TuiRole }));
	for (const line of source.slice(first + 1)) {
		if (line === "") {
			rows.push({ text: "", role: "meta" });
			continue;
		}
		for (const wrapped of wrapTextWithAnsi(line, inner)) {
			rows.push({ text: wrapped, role: "meta" });
		}
	}

	const headline = paint(theme, "label", head[0] ?? "");
	const body = rows.map((row) => (row.text === "" ? "" : paint(theme, row.role, row.text)));
	return indentBlockLines([headline, ...body], w, {
		indent,
		rail: paint(theme, "faint", LANDED_RAIL),
		headline: true,
		trimTrailing: true,
	});
}

/**
 * The `Component` Pi mounts for a `landed` custom message.
 *
 * `render` runs on every frame Pi draws and the lines are a pure function of the fixed text,
 * theme and width, so they are memoized on the width (`RenderCache`); a theme change rebuilds
 * the component (`CustomMessageComponent.invalidate` re-runs the renderer), and `invalidate`
 * drops the memo in case it does not.
 */
export class LandedComponent implements Component {
	private readonly cache = new RenderCache();

	constructor(
		private readonly text: string,
		private readonly theme: Theme,
		private readonly pad = 0,
	) {}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.cache.keyed([w, this.text, this.theme, this.pad], () =>
			landedLines(this.text, this.theme, w, this.pad),
		);
	}
}

/** Register the landing record's renderer; empty content keeps Pi's fallback. */
export function registerLanded(pi: Pick<ExtensionAPI, "registerMessageRenderer">): void {
	pi.registerMessageRenderer(LANDED_TYPE, (message, options, theme) => {
		const text = messageText(message.content);
		if (text.trim() === "") return undefined;
		return new LandedComponent(text, theme, Math.max(0, options.outputPad));
	});
}
