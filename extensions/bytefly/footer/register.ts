/**
 * The footer surface: the two-line status bar and the session lifecycle that
 * installs and restores it.
 *
 * The footer is installed only in interactive (`tui`) sessions, and the price
 * configuration is read once per install, so starting a new session or changing the session
 * tree is how an edited `bytefly.json` is picked up. Nothing watches the file. The teammate
 * chip is not read from a file at all: the team announces the name the slot holds, and the bar
 * draws the last event it heard, resolved by id at read time (card #1057) — an announcement for
 * this transcript can arrive before this entry has installed the bar, and is kept rather than
 * dropped.
 */

import { homedir } from "node:os";
import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SUBAGENT_FINISHED_CHANNEL, TEAMMATE_CHANNEL, type TeammateEvent } from "../../../lib/host/events.ts";
import { asRecord } from "../../../lib/core/value.ts";
import { sessionIdOf } from "../../../lib/session/self.ts";
import { createSnapshotReader, type SnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { loadByteflyConfig } from "./price/config.ts";
import { createFooter } from "./render/footer.ts";
import type { TuiLike } from "./types.ts";
import { unpricedBody, unpricedNotice } from "./unpriced.ts";

/** Host seams, injected by the composition root and by tests. */
export interface FooterDeps {
	/** Raise one OS notification through bytefly's notify capability. */
	notify?: (body: string) => void;
}

/**
 * A payload the team typed as `unknown`, narrowed to the one channel that carries a name.
 *
 * The shape is `lib/events.ts`'s, and the bus carries nothing else: a consumer that trusted what it
 * was handed would draw any string at all as a teammate.
 */
function isTeammateEvent(value: unknown): value is TeammateEvent {
	const record = asRecord(value);
	return typeof record?.id === "string" && (record.name === undefined || typeof record.name === "string");
}

/** Register the footer install/restore lifecycle. */
export function registerFooter(pi: ExtensionAPI, deps: FooterDeps = {}): void {
	// One ledger per load: it is this session's child-run accounting, priced by
	// whichever reader is installed (a config change installs a new one).
	const delegation = createDelegationLedger();
	pi.events.on(SUBAGENT_FINISHED_CHANNEL, (event) => delegation.note(event));

	// The name the bar draws: the last name event the team announced, kept whole so the bar can
	// resolve it by id at read time. `team` is loaded before this entry, so its `session_start`
	// announces before this one installs the bar; an event discarded for want of an `ownId` would
	// cost the session its chip. `null` is a session the team holds no slot for, which draws no
	// chip rather than the address the bus would have to guess at.
	let teammateEvent: TeammateEvent | undefined;
	/** This transcript's id, which is the one the team's event names. */
	let ownId: string | undefined;
	/** The host of the installed bar, so a name that arrives repaints now rather than at the next frame. */
	let liveTui: TuiLike | undefined;

	// One subscription for the process, installed at registration: the announcer names the transcript
	// it means, so a reset changes `ownId` rather than the listener. An event for another transcript is
	// not this bar's; one for this transcript before `install` is kept, because the comparison belongs
	// where the bar reads, not where the event arrives.
	pi.events.on(TEAMMATE_CHANNEL, (event) => {
		if (!isTeammateEvent(event)) return;
		if (ownId !== undefined && event.id !== ownId) return;
		teammateEvent = event;
		liveTui?.requestRender();
	});

	/** The name by the event's own id, every frame: a comparison, never a store read. */
	const nameOf = (): string | null =>
		teammateEvent !== undefined && teammateEvent.id === ownId ? (teammateEvent.name ?? null) : null;

	/** The installed reader, while a footer is up: the unpriced notice reads it after a turn. */
	let installedRead: SnapshotReader | undefined;
	/** The unpriced notice is once per session, so a re-install must not repeat it. */
	let warnedUnpriced = false;

	const install = (ctx: ExtensionContext): void => {
		if (ctx.mode !== "tui") return;
		ownId = sessionIdOf(ctx);
		const config = loadByteflyConfig(ctx.cwd);
		const read = createSnapshotReader(config, delegation, nameOf);
		installedRead = read;

		ctx.ui.setFooter((tui, _theme, footerData) => {
			// The one host handle a name arriving later needs: the bar is already up, so the event itself
			// is what asks for the frame that draws it.
			liveTui = tui;
			return createFooter(
				tui,
				footerData,
				() => read(ctx, footerData),
				() => ctx.ui.theme,
				homedir(),
			);
		});
	};

	pi.on("session_start", (_event, ctx) => {
		// A new session in this process starts from zero: the ledger is not branch state. A name event is
		// not reset here — `team` announces this transcript's before this entry's `session_start` runs,
		// and `nameOf` compares its id, so an event for the previous transcript draws nothing.
		delegation.reset();
		warnedUnpriced = false;
		install(ctx);
	});
	pi.on("session_tree", (_event, ctx) => install(ctx));

	// A turn's cost is final when the run settles, and that is when the user can act
	// on it. Rendering never posts anything: the footer is derived state.
	pi.on("agent_settled", (_event, ctx) => {
		if (!installedRead || ctx.mode !== "tui") return;
		const peeked = installedRead.peek();
		if (!peeked) return;
		// A model with no rate contributes nothing: CNY has no fallback, and USD's fallback
		// is Pi's own amount, which is zero for a model its catalog cannot price either.
		const { unpricedModels } = peeked;
		if (warnedUnpriced || unpricedModels.length === 0) return;
		warnedUnpriced = true;
		pi.sendMessage(unpricedNotice(unpricedModels));
		deps.notify?.(unpricedBody(unpricedModels));
	});

	pi.on("session_shutdown", (_event, ctx) => {
		installedRead = undefined;
		// The next transcript announces its own name before this entry installs for it, so both the id
		// and the event it belonged to go: an id kept here would refuse the announcement it needs.
		ownId = undefined;
		teammateEvent = undefined;
		liveTui = undefined;
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter(undefined);
	});
}
