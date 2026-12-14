/**
 * `/board land <id>` — the keyboard's landing: the pen that signed a card publishes it.
 *
 * The door is `landCardDoor`'s and nothing here re-decides it: the card, its lane, its sign, its tree,
 * the arena, the merge and the push are the same call `card land` makes, and the only difference is the
 * hand asking — `personActor()`, because a `/` word is a keystroke, which is the one fact this host reads
 * as attendance. Before #1736 the word did not exist, so a person who had signed a card had no way to
 * publish it, and a session holding a card in `execute` could never take the seat that was the only door;
 * the refusal those two met named a `/lead steal` the second is refused at too.
 *
 * Its own module because `commands.ts` is the surface, and this is one word's body, loaded by that word
 * through the entry's record — a session that never lands pays nothing for the arena or the gate.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { isPlanExtensionLoaded } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { type BorderStatus, setBorderStatus } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { defaultInterval } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { landCardDoor, landSeatFrom } from "./card/land-door.ts";
import type { LandPhase } from "./card/land.ts";
import type { Door, Line, WordParse } from "./commands.ts";

/**
 * The custom-message type a landing posts its record under.
 *
 * The team pack's own, spelled the way `board-context.ts` spells `board-context` (#1265): `display: true`
 * with no renderer registered means Pi draws the content with its built-in markdown box, which wraps.
 * A type that a renderer claimed would be a second place the landing's sentence is decided.
 */
export const LANDED_TYPE = "landed";

/**
 * Land the card this session's board holds in `execute`, as the person whose keyboard typed the line.
 *
 * A landing is minutes rather than a keystroke — it cuts an arena, merges, runs the repository's gate and
 * pushes — so it reports the phase it is in, once a second, at the right end of the composer's top border:
 * `▸ landing #856 · merge 9s`. What it says is the phase the verb has reached and nothing it has not, and
 * the status is cleared on every path — published, refused, thrown. A refusal publishes nothing at all,
 * because the verb states its first phase after the questions the door can answer, so a card that cannot
 * be landed costs one line and no border at all (#1769).
 *
 * What it says when it is done is the door's own answer, and it says it twice over: the whole record —
 * the merge, the proof, what the merge took out of the tree, the push, the close and the claims it freed —
 * goes to the transcript as a `landed` message, where a repaint cannot replace it and `/resume` still
 * reads it; the line the terminal gets is the glance, because a toast is a thing the person is looking
 * at and not a thing the session can read back.
 */
export async function landLine(
	door: Door,
	ctx: ExtensionCommandContext,
	parsed: WordParse,
	deps: LandingDeps = {},
): Promise<Line> {
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: "board: land needs a card id — e.g. /board land 4", tone: "info" };
	// A status needs somebody to draw it, and the drawer is the mode editor: `attachModeKey` installs it only
	// when `plan` is loaded, so a TUI pane without plan has no border at all. That pane — and a print, JSON or
	// RPC run — gets the one line that says the landing started, which is all a reader can be given with no row
	// to paint. Keying on the bus instead would need a subscriber count the host does not offer.
	const drawn = ctx.mode === "tui" && isPlanExtensionLoaded(door.pi);
	const status = drawn ? landingBorder(door.pi, id, deps) : undefined;
	// A pane with no border to draw on still owes the start one line, fired at the first phase rather than
	// before the door: a refusal never reaches a phase, so its answer stays the one line it already is.
	let told = false;
	const announce = (phase: LandPhase): void => {
		if (status !== undefined) {
			status.show(phase);
			return;
		}
		if (told) return;
		told = true;
		// The door's own steps are not a gate: the gate ran at `present`, on the tree the sign recorded, and a
		// landing that moves the branch past it is refused rather than re-run.
		ctx.ui.notify(`board: landing ${cardRef(id)} — ${phase}`, "info");
	};
	try {
		// The store is opened twice on purpose: once here for the directory the lease lies beside, and once
		// by the door's own seam, which is the same open on the session's memo — one call, one directory.
		const store = await door.session.store(ctx.cwd);
		const answer = await landCardDoor({
			pi: door.pi,
			runtime: door.session,
			ctx,
			me: personActor(),
			card: id,
			seat: () => landSeatFrom(door.session, store, ctx.cwd),
			phase: announce,
			...(door.notify === undefined ? {} : { notify: door.notify }),
		});
		if (answer.kind === "refused") return { text: `board: ${answer.error}`, tone: "info" };
		// The record is the door's sentence and nothing else: a second summary here is the copy that drifts.
		const record = `board: ${answer.text}`;
		const recorded = send(door.pi, record);
		// A host with no transcript (a surface that cannot take a custom message) still owes the word its
		// answer, so the old behaviour is the fallback rather than a second channel: the toast carries it all.
		if (!recorded) return { text: record, tone: "info" };
		const resumed = answer.resumed ? ", resumed" : "";
		return { text: `board: ${cardRef(id)} landed — merge ${answer.merge.slice(0, 8)}${resumed}`, tone: "info" };
	} catch (error) {
		// A seam that threw is the door's failure, not a refusal: the notice says so rather than reading as
		// the board's judgement on the card.
		return { text: `board: land ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	} finally {
		// Every path: the launch is over whatever became of it, and a status left behind would outlive the
		// verb that published it.
		status?.clear();
	}
}

/** The clock and the tick, injected because a suite may not arm a real timer (`test/gates/rules/conventions.ts`). */
export interface LandingDeps {
	/** The clock the elapsed is read from. */
	now?: () => number;
	/** Start the repeating tick; returns a cancel handle. */
	schedule?: (tick: () => void, intervalMs: number) => () => void;
}

/**
 * The mark a phase leads with: the packing glyph for "a run is in flight", which `job` reads too.
 * Imported rather than typed, because a glyph is one column with one meaning and one home.
 */
const STATUS_MARK = GLYPHS.jobsRunning;

/** How often the elapsed advances, in milliseconds: one second, as the line reads. */
const STATUS_TICK_MS = 1000;

/**
 * One phase and its elapsed, in the two spellings the border may draw.
 *
 * Pure, and composed here because this is where the fact is known: the border knows the row's width and
 * nothing about a landing. The clock is the phase's own — it restarts as the verb reaches the next one —
 * and it is dropped at zero, so a phase that has just started reads as its name. Whole seconds, because
 * the tick advances once a second and a width is what this text is measured against.
 */
export function landingStatus(id: string, phase: LandPhase, elapsed: number): BorderStatus {
	const seconds = Number.isFinite(elapsed) && elapsed > 0 ? Math.floor(elapsed / 1000) : 0;
	const clock = seconds > 0 ? ` ${seconds}s` : "";
	return {
		text: `${STATUS_MARK} landing ${cardRef(id)} · ${phase}${clock}`,
		brief: `${STATUS_MARK} ${phase}${clock}`,
	};
}

/** What a landing's border status is: a way to show a phase, and a way to clear what it drew. */
export interface LandingStatus {
	show(phase: LandPhase): void;
	clear(): void;
}

/**
 * The landing's status on the composer's border, from the first phase to the clear.
 *
 * `show` states a phase and starts its clock; `clear` stops the tick and takes the status down. Both are
 * safe to call in any order, so the word's `finally` owes no bookkeeping — and a landing that never
 * reached a phase clears nothing, because a refusal publishes no status at all. Nothing here reads the
 * editor: the status crosses on the bus and the surface that draws a border subscribes to it.
 */
export function landingBorder(pi: Pick<Door["pi"], "events">, id: string, deps: LandingDeps = {}): LandingStatus {
	const now = deps.now ?? (() => Date.now());
	const schedule = deps.schedule ?? ((tick, intervalMs) => defaultInterval(intervalMs, tick));
	let phase: LandPhase | undefined;
	let startedAt = 0;
	let cancel: (() => void) | undefined;
	let shown = false;
	const publish = (): void => {
		if (phase !== undefined) setBorderStatus(pi, landingStatus(id, phase, now() - startedAt));
	};
	const stop = (): void => {
		cancel?.();
		cancel = undefined;
		phase = undefined;
	};
	return {
		show(next) {
			stop();
			phase = next;
			startedAt = now();
			shown = true;
			publish();
			cancel = schedule(publish, STATUS_TICK_MS);
		},
		clear() {
			stop();
			if (!shown) return;
			shown = false;
			setBorderStatus(pi, undefined);
		},
	};
}

/**
 * Put the landing's record in the transcript, and answer whether it went.
 *
 * `display: true` is what makes Pi draw it, and `LANDED_TYPE` has no renderer registered anywhere: Pi's
 * own markdown box draws the message, which wraps — the shared notice's renderer clips every row to the
 * terminal's width, and the one clause a landing must not cut is the `/reload` list (#1728). A refusal
 * from the host is a throw here and nothing more: the caller falls back to the line it was going to say.
 */
function send(pi: Door["pi"], content: string): boolean {
	try {
		pi.sendMessage({ customType: LANDED_TYPE, content, display: true });
		return true;
	} catch {
		return false;
	}
}
