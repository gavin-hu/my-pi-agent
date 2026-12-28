/**
 * The chrome: the toolbar's subject and progress, the footer, the tab's name, and the ages.
 *
 * Three of its values cross the string boundary as holes rather than as bodies — `__PLURAL__`,
 * `__SKIPPED__` and `__TAB_TITLE__` — because the count's wording, the refused files and the
 * tab's shape are rules `lib/` owns and the page reads, never a second wording. `refreshAges` is
 * here because an age is chrome: the ticker re-reads every stamp already on the page rather than
 * letting a frame's ages slowly lie.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined after the helpers and before the
 * lanes, inside the same IIFE. `CHROME_CSS` at the foot of this module is the same chrome's one
 * colour: the meter the toolbar draws is the only gauge on any page that counts a lane.
 */
import { browserSource } from "./browser-source.ts";
import { LANE_WORDS } from "../card/tone.ts";

export const CHROME_JS = browserSource("chrome.js");

/**
 * The chrome's own sheet: the meter's margin, and the one colour it does not take from the kit.
 *
 * The kit fills every gauge with `--accent`, the page's cyan, because a gauge there reports how far a
 * page has got. This one counts the finished lane of the board in front of the reader — the same lane
 * whose head, dot and cards' marks wear the role `LANE_WORDS` gives it — so it wears that role too, and
 * a recoloured `done` recolours the meter rather than leaving a colour behind.
 *
 * Scoped under the page's own class, so the kit's `.bf-gauge` keeps its cyan on `/code` and `/plan`: two
 * classes against the kit's one, later in the sheet, so no `!important` is needed to win.
 */
export const CHROME_CSS = `.board-progress{margin:0;--lane-role:var(--${LANE_WORDS.done.role})}
.board-progress .bf-gauge__cells{color:var(--lane-role)}`;
