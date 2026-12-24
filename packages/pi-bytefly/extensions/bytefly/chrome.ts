/**
 * The transcript rail and the shared `chrome` section of `bytefly.json`.
 *
 * The rail is the vertical stroke that leads a block's body — a tool result, a
 * notice row — while the headline stays at the margin. Its glyph is the one
 * configurable part; the geometry is fixed by `lib/surface/tui/fit.ts`. A glyph must
 * be exactly one visible column, or it would push the body right and drift the
 * width math, so `normalizeChromeConfig` rejects anything else and falls back.
 *
 * The value is read at `session_start`/`session_tree` (nothing watches the
 * document), held in a `RailSource` closure created once per load, and read by
 * the renderers at render time, so no module state lives here.
 *
 * The same section names the label a *hidden* thinking run draws. It is the one
 * part of a message block this pack can shape: Pi owns the block, but
 * `setHiddenThinkingLabel` is its own door, and an empty label makes a hidden run
 * contribute nothing — not even the blank row the run would have owned
 * (`assistant-message.js`). Empty is the default, because a turn draws one
 * `Thinking...` per model round-trip and only one of those carries the answer;
 * `extensions/bytefly/composer/working/` is where a reader learns a run is underway.
 */

import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { cleanString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

/** How a railed block reads at a glance. */
export type RailStatus = "info" | "ok" | "warn" | "bad";

/**
 * Status to design role: a rail is neutral by default, so a finished or merely
 * informational block draws no colour and only `warn` and `bad` stand out. A
 * surface whose `info` means *active* rather than *informational* brightens it
 * itself — a running tool result takes the accent (see `block/config.ts`).
 */
export const RAIL_ROLES: Readonly<Record<RailStatus, TuiRole>> = {
	info: "info",
	ok: "faint",
	warn: "warn",
	bad: "bad",
};

/** The rail glyph, painted in the role. `lib/surface/tui/fit.ts` adds the gap. */
export function railGlyph(theme: Theme, role: TuiRole, glyph: string): string {
	return paint(theme, role, glyph);
}

/** Transcript chrome presentation. */
export interface ChromeConfig {
	/** The rail glyph: exactly one visible column. */
	rail: string;
	/** The label a hidden thinking run draws; empty draws nothing at all. */
	thinking: string;
}

/** The default rail glyph, from the shared vocabulary. */
export const DEFAULT_RAIL_GLYPH: string = GLYPHS.divider;

/**
 * The longest thinking label that still draws on one row.
 *
 * A label past this wraps the row it exists to keep short, so it is not one: the value
 * falls back rather than clipping a word the reader would have to guess at.
 */
export const MAX_THINKING_LABEL = 32;

export const DEFAULT_CHROME_CONFIG: ChromeConfig = { rail: DEFAULT_RAIL_GLYPH, thinking: "" };

/**
 * Whether `value` is a single, unstyled terminal column.
 *
 * The Settings row validates with this same function, so the editor cannot save
 * a glyph the next read would replace.
 */
export function isRailGlyph(value: string): boolean {
	// Control characters first: a bare ESC confuses a width measurement.
	if (/[\u0000-\u001f\u007f]/.test(value)) return false;
	return [...value].length === 1 && visibleWidth(value) === 1;
}

/**
 * Validate the `thinking` label: a string of at most {@link MAX_THINKING_LABEL} characters.
 *
 * Unlike every other string in this section, an empty one is a *value* rather than an unset
 * key — it is the default, and it means the run draws nothing — so this cannot lean on
 * `cleanString`, which answers its fallback for a blank.
 */
export function normalizeThinkingLabel(raw: unknown, base: string): string {
	if (typeof raw !== "string") return base;
	const label = raw.trim();
	return label.length > MAX_THINKING_LABEL ? base : label;
}

/** Validate the `chrome` section over `base`. Total: never throws, never guesses. */
export function normalizeChromeConfig(raw: Record<string, unknown> | undefined, base: ChromeConfig): ChromeConfig {
	if (!raw) return base;
	const rail = cleanString(raw.rail, "");
	return {
		rail: isRailGlyph(rail) ? rail : base.rail,
		thinking: normalizeThinkingLabel(raw.thinking, base.thinking),
	};
}

/** Effective chrome config for `cwd` (defaults, then the shared `chrome` section). */
export function loadChromeConfig(cwd: string): ChromeConfig {
	return loadConfigSection(cwd, "chrome", DEFAULT_CHROME_CONFIG, normalizeChromeConfig);
}

/** Where a render-time surface reads the current rail glyph. */
export interface RailSource {
	/** The configured glyph. */
	resolve(): string;
	/** Replace the glyph; a value that is not one column keeps the previous one. */
	set(glyph: string): void;
}

/** A store holding the configured rail glyph, created once per extension load. */
export function createRailSource(initial: string = DEFAULT_RAIL_GLYPH): RailSource {
	let glyph = isRailGlyph(initial) ? initial : DEFAULT_RAIL_GLYPH;
	return {
		resolve: () => glyph,
		set(next: string) {
			if (isRailGlyph(next)) glyph = next;
		},
	};
}

/** Register the chrome lifecycle and hand back the rail source it keeps current. */
export function registerChrome(pi: ExtensionAPI, rail: RailSource = createRailSource()): RailSource {
	/**
	 * Read the section, keep the rail, and hand the host the label every hidden thinking run
	 * draws. Only a TUI session draws a transcript, and both calls are optional: a mode with
	 * no transcript has no editor to label, and a host older than the label keeps its default.
	 */
	const load = (ctx: ExtensionContext): void => {
		const config = loadChromeConfig(ctx.cwd);
		rail.set(config.rail);
		if (ctx.mode !== "tui") return;
		ctx.ui?.setHiddenThinkingLabel?.(config.thinking);
	};
	pi.on("session_start", (_event, ctx) => load(ctx));
	pi.on("session_tree", (_event, ctx) => load(ctx));
	return rail;
}
