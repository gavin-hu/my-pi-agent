/**
 * The frames this tooling draws, one entry per session window (dev tooling).
 *
 * Every frame here is a whole session: the header, one turn, the rails under it, and the footer.
 * A capability is proved where a person meets it — in a window — rather than by a poster of one
 * component in a window of its own, so a frame carries several capabilities at once and the set
 * of pictures stays small. What a frame proves is in `stories.ts`; what it looks like is here.
 *
 * The four browser drawings (the board, a plan review, a codebase view) are not frames: they are
 * pages other commands shoot, and `stories.ts` names them the same way.
 */

import { pageColors } from "../theme.ts";
import { frameLines } from "./frames.ts";
import { renderSession, type SessionFrame } from "./session.ts";
import {
	FINISH_ONE_CARD,
	HAND_PART_OF_IT_OFF,
	IT_ASKS_INSTEAD_OF_GUESSING,
	MY_PHONE_ASKS,
	OPEN_THE_SESSION,
	SEE_WHERE_THE_WINDOW_GOES,
	THE_REPO_WAITS,
	THE_WHOLE_PACK,
	WINDOW_BOUNDS,
	WHAT_IT_MAY_TOUCH,
} from "./fixtures/index.ts";

export interface Screen {
	asset: string;
	title: string;
	/**
	 * Terminal window bounds in logical points, when the frame needs a specific one. A session
	 * frame's window is sized from its own grid (`size`), so none of them sets bounds.
	 */
	bounds?: typeof WINDOW_BOUNDS;
	/**
	 * The frame's grid: its columns, and the rows it fills.
	 *
	 * A session fills the window it is handed, so its rows are the window — and they are the
	 * frame's content height, which the suite proves rather than a comment about a row count.
	 */
	size: { width: number; rows: number };
	render(width: number, rows: number): string[];
}

/**
 * The window every session frame is shot in.
 *
 * One size for the whole set, because a reader compares pictures: two frames of one product in
 * two windows read as two terminals. The rows are the tallest content any frame draws —
 * `context` reports where the window went — and every other frame fills the difference the way a
 * live window does, with the spare rows between the turn rule and the composer.
 *
 * The width is the post's, not the content's: a captured frame is `width + 2` columns (the crop
 * keeps two spare ones) by `rows` rows, and the capture's Menlo 11 cell is 7.13 by 14.37 points, so
 * 120 columns at 32 rows is 1740×920 — the 1.9:1 a timeline shows whole, the box `assets/cards/`
 * draws its link card in. Each story is written to fit that window rather than the other way round:
 * a picture is what a reader can take in at a glance, and its page says the rest.
 */
export const SESSION_WINDOW = { width: 120, rows: 32 } as const;

/**
 * The front door's window: the one frame that is not in `SESSION_WINDOW`.
 *
 * The hero proves four packs at once — the round's line, a card, a review page, the phone — and four
 * blocks over the rails and the composer do not fit in the set's 32 rows. It is the entry README's own
 * picture rather than a page's, so the comparison the set's one size exists for (two frames of one
 * product read as two terminals) does not apply to it: a reader meets it alone, at the top of the front
 * door, and every other frame stays the set's size.
 */
export const HERO_WINDOW = { width: 160, rows: 46 } as const;

/**
 * The one frame shot in `HERO_WINDOW`: the entry README's hero.
 *
 * Named here rather than in a suite, because three readers need the same answer — the picture's own
 * size rule, the spine's one-window rule, and the front door's alt text — and a magic string in each
 * of them is how a second hero arrives unnoticed.
 */
export const HERO = "pack";

/** One session window: the same renderer and the same window for every frame, which is the point. */
function session(frame: SessionFrame): Screen {
	return {
		asset: "",
		title: "",
		size: { ...SESSION_WINDOW },
		render: (width, height) => renderSession(frame, width, height),
	};
}

/** The frames, each named and titled for its window. */
export const SCREENS: Record<string, Screen> = {
	// The front door's hero: four packs in one session, at the one window wider than the set's.
	pack: {
		...session(THE_WHOLE_PACK),
		asset: "pack",
		title: "π - my-pi-agent · the whole pack",
		size: { ...HERO_WINDOW },
	},
	chrome: {
		...session(OPEN_THE_SESSION),
		asset: "chrome",
		title: "π - my-pi-agent · chrome",
	},
	reach: {
		...session(WHAT_IT_MAY_TOUCH),
		asset: "reach",
		title: "π - my-pi-agent · reach",
	},
	"hand-off": {
		...session(HAND_PART_OF_IT_OFF),
		asset: "hand-off",
		title: "π - my-pi-agent · hand-off",
	},
	card: {
		...session(FINISH_ONE_CARD),
		asset: "card",
		title: "π - my-pi-agent · card",
	},
	question: {
		...session(IT_ASKS_INSTEAD_OF_GUESSING),
		asset: "question",
		title: "π - my-pi-agent · question",
	},
	context: {
		...session(SEE_WHERE_THE_WINDOW_GOES),
		asset: "context",
		title: "π - my-pi-agent · context",
	},
	outlives: {
		...session(THE_REPO_WAITS),
		asset: "outlives",
		title: "π - my-pi-agent · outlives",
	},
	wechat: {
		...session(MY_PHONE_ASKS),
		asset: "wechat",
		title: "π - my-pi-agent · wechat",
	},
};

/** The ANSI frame for one screen, sized to the live terminal or the overrides. */
export function frame(screen: Screen, width: number, rows: number): string {
	// Drawn through the same clock the record and the test use, so the picture is the
	// frame whose fingerprint `captureScreen` writes beside it.
	const lines = frameLines(screen, width, rows);
	// Reset the terminal palette to the theme, clear, then draw the frame and
	// hide the cursor so the capture has no stray glyph.
	const background = `\u001b]11;${pageColors.background}\u0007\u001b]10;${pageColors.text}\u0007`;
	return `\u001b[2J\u001b[H${background}\u001b]0;${screen.title}\u0007${lines.join("\n")}\u001b[J\u001b[?25l`;
}
