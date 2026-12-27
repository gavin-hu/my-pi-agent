/**
 * Shared UI vocabulary: status-chip glyphs, separators, status keys, and the
 * expand-toggle keybinding id.
 *
 * The bytefly extension routes and re-renders the chips these extensions publish, so
 * the glyph and the `ctx.ui.setStatus` key must agree across both sides. Keep
 * the literals here and import them, never re-type them.
 *
 * The rules — one column with its class recorded, one meaning, one ink per family,
 * one shape allowed to serve several jobs — are [`README.md`](./README.md#a-glyph-is-one-column-and-one-meaning),
 * and each is a gate here rather than a wish: the recorded class and the meaning
 * are held together.
 *
 * `GLYPHS` owns each literal; {@link GLYPH_SPECS} the facts about it, and its
 * mapped type holds the two together — a glyph without a record, or a record
 * without a glyph, does not compile.
 */

import { keyText, type Theme } from "@earendil-works/pi-coding-agent";
import { paint } from "./tokens.ts";

/**
 * Leading glyphs for status chips, footer segments, and transcript rails.
 *
 * A glyph is a single terminal column, and its measured class is recorded in
 * {@link GLYPH_SPECS} — `neutral` and `narrow` are one column in every profile,
 * `ambiguous` is two under a CJK-width profile. Add a glyph only after checking
 * its `East_Asian_Width` against `EastAsianWidth.txt`, and add its record in the
 * same edit so the recorded class stays against the measured one.
 */
export const GLYPHS = {
	branch: "⎇",
	detached: "⚠",
	worktree: "⑂",
	rewind: "↺",
	snapshot: "⬥",
	arrow: "→",
	/** Two steps off one parent: the call draws them side by side, in no ink of their own. */
	parallel: "∥",
	/** A count of runs behind one row: `worker ×11`, `items(worker ×2)`. */
	times: "×",
	/** A conditional edge: the step it points at may decide not to run. */
	conditional: "⇢",
	/** One step that runs many: a group header, carrying no status of its own. */
	fanOut: "⇉",
	/** Many runs feeding one step: a tail fact, and never a mark of its own. */
	fanIn: "⇇",
	/** A step that ran nothing — skipped, or never reached. `meta` ink, never `warn`. */
	ranNothing: "–",
	/** A contract the step's own output parsed as: the expanded block's first faint row. */
	parsed: "⇒",
	plan: "≡",
	/** A held position: the mark a session wears when it holds one. */
	flag: "⚑",
	/** Two sessions joined together: the mark the footer's first cell wears. */
	paired: "⋈",
	jobsRunning: "▸",
	jobsFailure: "✗",
	stopped: "⊘",
	http: "◉",
	delegation: "↳",
	/** A message is waiting in this session's inbox. */
	envelope: "✉",
	bridge: "✆",
	gaugeFull: "▰",
	gaugeEmpty: "▱",
	turnRule: "╌",
	divider: "╎",
	ruleFill: "─",
	changed: "·",
	overflow: "…",
	check: "✓",
	warn: "!",
	cross: "✕",
	disabled: "∅",
	half: "◒",
	pending: "◌",
	target: "⊚",
	killed: "⊝",
	unknown: "?",
	boxOn: "◼",
	boxOff: "◻",
	foldOpen: "▾",
	prev: "‹",
	next: "›",
	update: "↑",
	hintDown: "↓",
	reload: "⟳",
	edit: "✎",
	autoMode: "▶",
	prompt: "❯",
	continuation: "\\",
} as const;

/** Every glyph name the vocabulary knows. */
export type GlyphName = keyof typeof GLYPHS;

/**
 * How much ink a glyph puts in its cell.
 *
 * The class is a reading property, not decoration: a row that alternates a
 * filled shape with a hairline one reads as two vocabularies, so a slot picks
 * one ink for its family and the records keep it.
 */
export type GlyphInk =
	/** A filled shape: the heaviest mark, read at a glance. */
	| "solid"
	/** A closed shape drawn in strokes: a state, legible but not loud. */
	| "outline"
	/** Open strokes: bars, arrows, and the line art of a join. */
	| "line";

/** The East-Asian width class a glyph is measured as; never wide or fullwidth. */
export type GlyphWidth = "narrow" | "neutral" | "ambiguous";

/** The facts one glyph carries besides its literal. */
export interface GlyphFacts {
	/** How much ink it puts in the cell. */
	ink: GlyphInk;
	/** The width class `EastAsianWidth.txt` gives it, recorded so a test can hold it. */
	width: GlyphWidth;
	/** What it says, in a few words; unique across the vocabulary. */
	says: string;
	/** Other jobs the one literal serves, when a shape carries two. */
	also?: readonly string[];
	/** Genuine prose as often as a mark (`·` between two facts), so the scan skips it. */
	prose?: true;
	/** Plain ASCII, indistinguishable from prose (`!`, `?`), so the scan skips it. */
	ascii?: true;
}

/**
 * One record per glyph, held total by the mapped type: a name added to
 * {@link GLYPHS} and not here does not compile, and neither does a record for a
 * glyph that is not there.
 */
export const GLYPH_SPECS: { readonly [K in GlyphName]: GlyphFacts } = {
	branch: { ink: "line", width: "neutral", says: "a git branch" },
	detached: { ink: "solid", width: "neutral", says: "the checkout is not on a branch" },
	worktree: { ink: "line", width: "neutral", says: "a managed worktree" },
	rewind: { ink: "line", width: "neutral", says: "a prompt snapshot" },
	snapshot: { ink: "solid", width: "neutral", says: "a recorded state" },
	arrow: { ink: "line", width: "ambiguous", says: "one state becomes another", also: ["separator"], prose: true },
	parallel: { ink: "line", width: "ambiguous", says: "two steps waiting on one" },
	// A multiplication sign as often as a mark (`2×` asset scale, `1.5×`), so like the item
	// separator and the range dash it is prose no scan can tell from a row — and it is recorded
	// here so a count of runs is spelled once rather than in the eight modules already drawing one.
	times: { ink: "line", width: "ambiguous", says: "how many runs stand behind a row", prose: true },
	conditional: { ink: "line", width: "neutral", says: "an edge a step may not take" },
	fanOut: { ink: "line", width: "neutral", says: "one step that runs many" },
	fanIn: { ink: "line", width: "neutral", says: "many runs feeding one step" },
	// A range dash as often as a mark (`chars 1–40,000`, `30–37`), so no scan can tell it from
	// prose: recording it is what keeps `–` out of the re-typed-glyph ban rather than reddening
	// the four modules that already draw a range.
	ranNothing: { ink: "line", width: "ambiguous", says: "a step that ran nothing", prose: true },
	parsed: { ink: "line", width: "ambiguous", says: "a contract a step's output parsed as" },
	plan: { ink: "line", width: "ambiguous", says: "the plan, as a written list" },
	flag: { ink: "solid", width: "neutral", says: "a position is held" },
	paired: { ink: "line", width: "neutral", says: "two sessions joined" },
	jobsRunning: { ink: "solid", width: "neutral", says: "a job is running", also: ["fold closed"] },
	jobsFailure: { ink: "line", width: "neutral", says: "a job failed" },
	stopped: { ink: "outline", width: "neutral", says: "stopped, not failed" },
	http: { ink: "outline", width: "neutral", says: "a served page's port", also: ["live"] },
	delegation: { ink: "line", width: "neutral", says: "work handed to another agent" },
	envelope: { ink: "line", width: "neutral", says: "a message is waiting" },
	bridge: { ink: "solid", width: "neutral", says: "a messaging bridge" },
	gaugeFull: { ink: "solid", width: "neutral", says: "a filled gauge block" },
	gaugeEmpty: { ink: "outline", width: "neutral", says: "an empty gauge block" },
	turnRule: { ink: "line", width: "neutral", says: "a turn's centered rule" },
	divider: { ink: "line", width: "neutral", says: "a vertical divider" },
	ruleFill: { ink: "line", width: "ambiguous", says: "the rule's fill" },
	changed: { ink: "solid", width: "ambiguous", says: "a changed line", also: ["separator"], prose: true },
	overflow: { ink: "line", width: "ambiguous", says: "the line was cut short", prose: true },
	check: { ink: "line", width: "neutral", says: "yes, done" },
	warn: { ink: "line", width: "narrow", says: "attention, not an error", ascii: true },
	cross: { ink: "line", width: "neutral", says: "no, failed" },
	disabled: { ink: "outline", width: "neutral", says: "switched off" },
	half: { ink: "outline", width: "neutral", says: "half of it" },
	pending: { ink: "outline", width: "neutral", says: "waiting" },
	target: { ink: "outline", width: "neutral", says: "where an item lands" },
	killed: { ink: "outline", width: "neutral", says: "killed on purpose" },
	unknown: { ink: "line", width: "narrow", says: "a value this build cannot read", ascii: true },
	boxOn: { ink: "solid", width: "neutral", says: "checked" },
	boxOff: { ink: "outline", width: "neutral", says: "not checked" },
	foldOpen: { ink: "solid", width: "neutral", says: "an open fold" },
	prev: { ink: "line", width: "neutral", says: "previous" },
	next: { ink: "line", width: "neutral", says: "next" },
	update: { ink: "line", width: "ambiguous", says: "a newer version", also: ["hint up", "input tokens"] },
	hintDown: { ink: "line", width: "ambiguous", says: "hint down", also: ["output tokens"] },
	reload: { ink: "line", width: "neutral", says: "reload" },
	edit: { ink: "line", width: "neutral", says: "write here" },
	autoMode: { ink: "solid", width: "ambiguous", says: "no mode is held" },
	prompt: { ink: "solid", width: "neutral", says: "the input line" },
	continuation: { ink: "line", width: "narrow", says: "a code row that continues below", ascii: true },
};

/**
 * A multi-frame mark, where the movement is the meaning.
 *
 * One record per set rather than one per frame: a spinner is a sequence, and
 * every frame has to be one column for the row not to jump.
 */
export const GLYPH_SEQUENCES = {
	spinner: {
		frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
		ink: "line",
		says: "a run in progress",
	},
} as const satisfies Record<string, { frames: readonly string[]; ink: GlyphInk; says: string }>;

/**
 * The three session modes' glyphs, one silhouette each.
 *
 * `plan` is the document, `held` the held position, `auto` the resting default.
 * The slot draws one of them at a time, so they are compared from memory rather
 * than side by side — which is why no two may share a silhouette, the reason
 * `held` is not a second right-pointing triangle. A planted flag says the
 * position is held, and its asymmetry keeps it apart from the round marks.
 */
export const MODE_GLYPHS = {
	auto: GLYPHS.autoMode,
	plan: GLYPHS.plan,
	held: GLYPHS.flag,
} as const;

/** Columns between a rail body glyph and its text. */
export const GLYPH_GAP = 1;

/**
 * The state-change arrow: `memory → add (project)`, `→ clear list`.
 *
 * Two jobs, one literal, spelled once as {@link GLYPHS.arrow}: a join between
 * two states, and a lead with no left-hand state (`→ clear`, `→ 3/5`) where the
 * call site keeps its own spacing. U+2192 is East-Asian *A (ambiguous)* — the
 * class the vocabulary allows with `▸`, `⊚` and `›`, so it is one column by
 * default and two under a CJK-width profile, so a hand-copied wide arrow is caught against
 * the recorded class.
 */
export const ARROW = GLYPHS.arrow;

/** Padding used to join UI segments. */
export const SEPARATORS = {
	item: " · ",
	/** Between two states, spaced on both sides: `billing-core → #12`. */
	arrow: ` ${ARROW} `,
} as const;

/** `ctx.ui.setStatus` keys; one per extension that publishes a chip. */
export const STATUS_KEYS = {
	worktree: "worktree",
	planMode: "plan-mode",
	/** The second mode chip, kept out of the statuses segment by {@link MODE_STATUS_KEYS}. */
	heldMode: "lead-mode",
	jobs: "jobs",
	jobsFailure: "jobs-failure",
	watch: "watch",
	watchMatches: "watch-matches",
	http: "http",
	rewind: "rewind",
	bridge: "bridge",
} as const;

/**
 * The keys a session's mode publishes its chip under, in the order the footer
 * prefers them: plan first, because its guarantee is the stronger one and a stale
 * chip must not advertise a weaker mode.
 *
 * One list rather than a field per key in the footer, so a third mode is one row
 * here and the bar and the mode reader cannot disagree about which keys are modes.
 */
export const MODE_STATUS_KEYS = [STATUS_KEYS.planMode, STATUS_KEYS.heldMode] as const;

/**
 * The chips that are up right now, as one fact the dock can read.
 *
 * Pi draws one row for extension statuses however many keys are set, so the dock's question is
 * "is any chip up", never "how many": a count would spend a row per chip the host never draws.
 * `setChip` is the only writer, and it sets the key and records it in the same call, because a
 * writer that had to remember a second line is a writer that forgets it (#1401).
 *
 * The record lives on `globalThis`: Pi loads each extension with its own module cache, so a module
 * variable would be one copy per entry, and the dock that reads this may be another entry's copy.
 *
 * Two chips stay out of the record, and both are named where the price is decided
 * (`dock.ts`): a key written with a bare `ui.setStatus`, and a chip from outside this pack.
 */
const CHIPS = Symbol.for("pi.pack.tui.chipsUp");

/** The live keys, created on first use: one set per process, whichever module cache asked. */
function chipsUp(): Set<string> {
	const host = globalThis as unknown as Record<symbol, Set<string> | undefined>;
	const existing = host[CHIPS];
	if (existing !== undefined) return existing;
	const created = new Set<string>();
	host[CHIPS] = created;
	return created;
}

/** What {@link setChip} writes to: the host's status surface, narrowed to the one call it makes. */
export interface ChipTarget {
	setStatus(key: string, text: string | undefined): void;
}

/**
 * Set one chip's key and record whether it is up: `undefined` clears it.
 *
 * The two halves are one call so a published chip cannot be invisible to the row budget. A write
 * that throws records nothing, so a headless UI leaves the row unsold rather than spent; a target
 * that is gone (`undefined`, a session shutting down) cannot draw a chip, so its claim goes.
 */
export function setChip(target: ChipTarget | undefined, key: string, value: string | undefined): void {
	if (target !== undefined) {
		try {
			target.setStatus(key, value);
		} catch {
			// A host without a status line still gets its boards; the row it draws is not this call's.
			return;
		}
	}
	const live = chipsUp();
	if (value === undefined || target === undefined) live.delete(key);
	else live.add(key);
}

/**
 * The rows Pi folds the pack's chips into: one while any key is live, none otherwise.
 *
 * One, never `live.size`: the host draws a single row for every extension status it holds, so a
 * second chip costs nothing and this must not ask the dock for a second row.
 */
export function chipRows(): 0 | 1 {
	return chipsUp().size > 0 ? 1 : 0;
}

/** Keybinding id for Pi's built-in expand toggle (`ctrl+o` by default). Bind a
 * collapse hint to it through `keyText` rather than retyping the key, so a
 * rebound key is respected. */
export const EXPAND_KEYBINDING = "app.tools.expand";

/** The bound expand key, in the faint role, or `""` when the binding is unknown. */
export function expandKey(theme: Theme): string {
	const key = keyText(EXPAND_KEYBINDING);
	return key ? paint(theme, "faint", key) : "";
}

/**
 * Pi's key-hint format: the key faint, its description meta. An unbound key
 * (`""`) yields `""`, so a hint never prints a stray description.
 */
export function keyHintText(theme: Theme, key: string, description: string): string {
	return key ? paint(theme, "faint", key) + paint(theme, "meta", ` ${description}`) : "";
}

/**
 * The built-in-style expand affordance: a meta `(ctrl+o to expand)` with the
 * key in faint. Degrades to `(to expand)` when the binding is unknown.
 *
 * The hint says `expand`, not "this block": the key flips Pi's global
 * `app.tools.expand`, so one press expands every tool block in the transcript,
 * and a block that is the only collapsed one is not the only one it changes.
 *
 * @see EXPAND_KEYBINDING
 */
export function expandHint(theme: Theme): string {
	const hint = keyHintText(theme, keyText(EXPAND_KEYBINDING), "to expand)");
	return paint(theme, "meta", "(") + (hint || paint(theme, "meta", "to expand)"));
}
