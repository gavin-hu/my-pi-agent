/**
 * The front door's story: a session that already knows what it is working on (dev tooling).
 *
 * The one session frame the docs lead with. Its turn asks who draws the transcript blocks, and the
 * answer is the pack's own `edit` block: the diff, the changed lines, the file it wrote. A notice
 * names the two runs that finished, and the rails say what the objective is — so the picture proves
 * three capabilities at once: the chrome it wears, the goal it is pursuing, and the list it is
 * working through. The board's own pictures are in `assets/cards/`, which are drawn for it.
 */

import { cacheHitRateOf } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/collect/entries.ts";
import { CURRENCY_DEFAULTS, DEFAULT_RATES_USD } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/price/config.ts";
import { createPricer } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/price/price.ts";
import type { StatusSnapshot } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import type { Goal } from "@gavin-hu/pi-bytefly/extensions/goal/types.ts";
import type { Todo } from "@gavin-hu/pi-bytefly/extensions/todo/types.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { TRANSCRIPT_NOTICE } from "../../../transcript-fixture.ts";
import { DEMO_HOME, DEMO_PROJECT } from "../workspace.ts";
import type { SessionFrame } from "../../session.ts";

/** The tokens the front door's footer reports, and the dollars the shipped rate table charges for them. */
export const HERO_TOKENS = { input: 42_000, output: 8_000, cacheRead: 96_000, cacheWrite: 0 } as const;
/** Two delegated runs from an earlier turn: session-scoped, so the frame's own calls need not add up to it. */
const HERO_DELEGATED_TOKENS = { input: 18_000, output: 2_400, cacheRead: 0, cacheWrite: 0 } as const;

/** The price table a USD-priced session runs: DeepSeek's published dollars, at the USD default precision. */
const HERO_PRICE = {
	currency: CURRENCY_DEFAULTS.USD,
	rates: DEFAULT_RATES_USD,
	// No peak windows: an undated record is charged at the published rate, never discounted.
	peak: { timezone: "Asia/Shanghai", windows: [] },
} as const;

/**
 * The frame's usage, priced by the code that prices a real session.
 *
 * Typed numbers used to disagree with the tokens beside them — `$0.31` for a session the
 * table charges 2.3 cents for — which is the one lie a footer about cost cannot afford.
 */
function pricedTokens(tokens: { input: number; output: number; cacheRead: number; cacheWrite: number }) {
	const record = {
		provider: "deepseek",
		model: "deepseek-flash",
		...tokens,
		recordedCost: 0,
		at: null,
		isAssistant: true,
	};
	const priced = createPricer(HERO_PRICE)([record]);
	return {
		...tokens,
		cost: priced.cost,
		unpriced: priced.unpriced,
		unpricedModels: priced.unpricedModels,
	};
}

/** The footer's snapshot, every field populated. */
export const CHROME_SNAPSHOT: StatusSnapshot = {
	branch: "main",
	// The directory the frame works in: the cell row 1 opens with, `~`-anchored under the fixture home.
	cwd: DEMO_PROJECT,
	home: DEMO_HOME,
	mail: 2,
	// Two commits ahead of its upstream: the frame is mid-work, and the chip says so.
	tracking: { ahead: 2, behind: 0 },
	// A lead who is also on the team: the seat is held by a named session, so the bar names it.
	teammateName: "gavin",
	// The seat and nothing else: a worktree chip beside `main` was a pair no session has.
	statuses: new Map([[STATUS_KEYS.leadMode, `${GLYPHS.lead} lead`]]),
	model: { id: "deepseek-flash", provider: "deepseek", reasoning: false },
	thinkingLevel: "off",
	context: { tokens: 124000, contextWindow: 200000, percent: 62 },
	usage: pricedTokens(HERO_TOKENS),
	currency: CURRENCY_DEFAULTS.USD,
	cacheHitRate: cacheHitRateOf(HERO_TOKENS.input, HERO_TOKENS.cacheRead, HERO_TOKENS.cacheWrite),
	providerCount: 1,
	// Two delegated runs, priced separately: the parent `usage` above is unchanged.
	delegation: { runs: 2, usage: pricedTokens(HERO_DELEGATED_TOKENS) },
};

/** The one turn: what a person asks the seat, and the answer the round pays for. */
const HERO_PROMPT = "who draws the transcript blocks — pi, or the pack?";
const HERO_ANSWER =
	"The pack does: `edit` is bytefly's own block, so the diff arrives as a patch with the changed lines marked.";

/** What is half-typed in the composer: the next request, which follows from the rails above it. */
export const HERO_INPUT = "re-shoot the hero from this frame";

/** The tool calls the frame draws, in order: the turn rule counts this list, not a number. */
export const HERO_CALLS = ["edit-hero"] as const;

/**
 * The top rail: the objective the frame is working on.
 *
 * No version in either rail. The header prints the package's *current* version, so a rail
 * that said `Cut 0.19.0` pending sat under a header already announcing `v0.19.0` — a
 * contradiction in the one part of the frame a reader can check against the other part.
 */
export const HERO_GOAL: Goal = { objective: "Ship the bytefly chrome", status: "active" };

/** The bottom rail: one completed item, the current one, and what follows. */
export const HERO_TODOS: Todo[] = [
	{ content: "Land the board page", status: "completed" },
	{ content: "Refresh the screenshots", status: "in_progress", activeForm: "Refreshing the screenshots" },
	{ content: "Write the changelog entry", status: "pending" },
];

/** The frame the registry draws for the `chrome` shot. */
export const OPEN_THE_SESSION: SessionFrame = {
	snapshot: CHROME_SNAPSHOT,
	input: HERO_INPUT,
	ask: HERO_PROMPT,
	answer: HERO_ANSWER,
	calls: HERO_CALLS,
	notice: TRANSCRIPT_NOTICE,
	turn: { number: 3, durationMs: 72_000 },
	goal: HERO_GOAL,
	todos: HERO_TODOS,
};
