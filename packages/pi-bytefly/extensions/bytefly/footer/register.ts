/**
 * The footer surface: the two-line status bar and the session lifecycle that
 * installs and restores it.
 *
 * The footer is installed only in interactive (`tui`) sessions, and the price
 * configuration is read once per install, so starting a new session or changing the session
 * tree is how an edited `bytefly.json` is picked up. Nothing watches the file.
 *
 * Base owns the shell and its own cells; another pack contributes cells through
 * `lib/surface/tui/footer-slot.ts`'s neutral contract. The bar collects the loaded contributions
 * when it installs, asks them to refresh on the two-second tick and when the generic refresh signal
 * fires, and repaints only when a contribution reports a change. A contribution reads its own facts
 * and holds them between reads, so a render never touches a file, a store or a process on any
 * pack's behalf.
 */

import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SUBAGENT_FINISHED_CHANNEL, WORKTREE_CHANGED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import {
	collectFooterContributions,
	type FooterContribution,
	onFooterRefresh,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { createSnapshotReader, type SnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { loadByteflyConfig } from "./price/config.ts";
import { createFooter } from "./render/footer.ts";
import { FOOTER_ROWS } from "./render/lines.ts";
import type { TrackingReader } from "./tracking.ts";
import type { TuiLike } from "./types.ts";
import { unpricedBody, unpricedNotice } from "./unpriced.ts";

/**
 * The dock leaf, loaded when the bar installs rather than at registration: a start pays every
 * static import of every entry, and one loader per entry is the rule — so the panel asks
 * this one too instead of reaching the leaf itself.
 */
export const loadDock = () => import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");

/** How often the bar asks its contributions to re-read what they draw. */
const REFRESH_TICK_MS = 2_000;

/** Host seams, injected by the composition root and by tests. */
export interface FooterDeps {
	/** Raise one OS notification through bytefly's notify capability. */
	notify?: (body: string) => void;
	/** The home a path shortens against; absent is the process's own. */
	readHome?: () => string | undefined;
	/** The branch's distance from its upstream, read for the branch chip; absent asks git. */
	readTracking?: (cwd: string) => Promise<Tracking | undefined>;
	/** The repeat timer behind the contribution refresh; absent is the host's own. */
	interval?: (ms: number, run: () => void) => () => void;
	/** Test seam: contributions of its own, instead of the ones collected from loaded extensions. */
	contributions?: readonly FooterContribution[];
}

/** The host's repeat timer, as the factory hands one out. */
function hostInterval(ms: number, run: () => void): () => void {
	const timer = setInterval(run, ms);
	return () => clearInterval(timer);
}

/** Register the footer install/restore lifecycle. */
export function registerFooter(pi: ExtensionAPI, deps: FooterDeps = {}): void {
	// One ledger per load: it is this session's child-run accounting, priced by
	// whichever reader is installed (a config change installs a new one).
	const delegation = createDelegationLedger();
	pi.events.on(SUBAGENT_FINISHED_CHANNEL, (event) => delegation.note(event));

	const interval = deps.interval ?? hostInterval;
	/** The contributions the bar paints: collected on install unless a suite handed its own in. */
	let contributions: readonly FooterContribution[] = deps.contributions ?? [];
	/** The context the bar is installed over: what a contribution's read resolves against. */
	let installed: ExtensionContext | undefined;
	let stopTick: (() => void) | undefined;
	/** The host of the installed bar, so a changed contribution repaints now rather than at the next frame. */
	let liveTui: TuiLike | undefined;

	/**
	 * The branch's tracking reader, and the module behind it.
	 *
	 * Loaded on the first install rather than at registration and cleared on shutdown, and asked to look
	 * again at every settle point: a commit moves the counts in place, so there is no directory key they
	 * could hide behind.
	 */
	let tracking: TrackingReader | undefined;
	const trackingModule = lazy(() => import("./tracking.ts"));

	/** The counts the branch cell draws: the last read's answer, and never a lookup. */
	const trackingOf = (): Tracking | null => tracking?.value() ?? null;

	/** Ask the reader to look again, and repaint only when the counts moved. */
	const refreshTracking = async (ctx: ExtensionContext): Promise<void> => {
		const reader = tracking;
		if (reader === undefined) return;
		let changed: boolean;
		try {
			changed = await reader.sync(ctx);
		} catch {
			return;
		}
		if (changed) liveTui?.requestRender();
	};

	/** Load the reader once, then ask it for the counts the chip carries. */
	const attachTracking = (ctx: ExtensionContext): void => {
		void trackingModule.get().then(({ createTrackingReader }) => {
			tracking ??= createTrackingReader(pi, { read: deps.readTracking });
			if (installed === ctx) void refreshTracking(ctx);
		});
	};

	/** The branch-change subscription, replaced rather than stacked on a re-install. */
	let stopBranchWatch: (() => void) | undefined;

	/**
	 * Ask every contribution to read again, and repaint only when one reports a change.
	 *
	 * A failed read costs that contribution's cells and not the bar: this is derived state feeding a
	 * footer, so a read that will not settle leaves the contribution's last state rather than taking
	 * the surface down with it.
	 */
	const refreshContributions = async (): Promise<void> => {
		const ctx = installed;
		if (ctx === undefined) return;
		const list = contributions;
		const outcomes = await Promise.allSettled(
			list.map(async (contribution) => {
				if (contribution.refresh === undefined) return false;
				return await contribution.refresh(ctx);
			}),
		);
		if (outcomes.some((outcome) => outcome.status === "fulfilled" && outcome.value)) {
			liveTui?.requestRender();
		}
	};

	// One subscription for the process: a contribution's source says something it draws moved, and the
	// bar asks every contribution to read again. The signal carries nothing in flight.
	onFooterRefresh(pi, () => {
		void refreshContributions();
	});

	// Entering or leaving a worktree moves the path, branch and tracking the bar draws; repaint and
	// ask the tracking reader for the new tree's counts.
	pi.events.on(WORKTREE_CHANGED_CHANNEL, () => {
		const ctx = installed;
		if (ctx === undefined) return;
		void refreshTracking(ctx).then(() => liveTui?.requestRender());
	});

	/** The installed reader, while a footer is up: the unpriced notice reads it after a turn. */
	let installedRead: SnapshotReader | undefined;
	/** The unpriced notice is once per session, so a re-install must not repeat it. */
	let warnedUnpriced = false;
	/** The bar's height in the process's dock registry, while it draws; cleared on shutdown. */
	let clearChromeBelow: (() => void) | undefined;

	const install = (ctx: ExtensionContext): void => {
		if (ctx.mode !== "tui") return;
		// A re-install (a session tree hop) replaces the tick rather than stacking a second one.
		stopTick?.();
		stopTick = undefined;
		installed = ctx;
		contributions = deps.contributions ?? collectFooterContributions(pi);
		void refreshContributions();
		// The counts beside the branch are read off frame and re-read at every settle point below.
		attachTracking(ctx);
		// The bar is chrome under the editor slot, so a docked screen budgets `terminal − these rows`.
		// Registering on install keeps it true across a tree hop; the owner key means a re-register
		// replaces rather than stacks a second bar's worth. The leaf loads here, once, so nothing the
		// entry registers pays for it.
		void loadDock().then(({ registerChromeBelow }) => {
			clearChromeBelow?.();
			clearChromeBelow = registerChromeBelow("bytefly.footer", FOOTER_ROWS);
		});
		const config = loadByteflyConfig(ctx.cwd);
		const read = createSnapshotReader(config, delegation, deps.readHome, trackingOf);
		installedRead = read;

		ctx.ui.setFooter((tui, _theme, footerData) => {
			// The one host handle a changed contribution needs: the bar is already up, so the repaint is
			// what draws it rather than a frame nobody asks the observer for.
			liveTui = tui;
			// A branch change is a new distance from a different upstream: the chip's counts are re-read
			// there, once, rather than guessed at from the branch name.
			stopBranchWatch?.();
			stopBranchWatch = footerData.onBranchChange(() => {
				void refreshTracking(ctx);
			});
			return createFooter(
				tui,
				footerData,
				() => read(ctx, footerData),
				() => ctx.ui.theme,
				contributions,
			);
		});
		stopTick = interval(REFRESH_TICK_MS, () => {
			void refreshContributions();
		});
	};

	pi.on("session_start", (_event, ctx) => {
		// A new session in this process starts from zero: the ledger is not branch state.
		delegation.reset();
		warnedUnpriced = false;
		install(ctx);
	});
	pi.on("session_tree", (_event, ctx) => install(ctx));
	// A session can move inside a run — entering a worktree changes the effective root and branch, and
	// the snapshot derives both from the published workspace on the next frame. The counts are not
	// free, so they are re-read where a run begins and where the workspace changes.
	pi.on("turn_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		// A commit lands during a run, so the counts are re-read where the run settles rather than only
		// where the session moved.
		void refreshTracking(ctx);
	});
	pi.on("agent_end", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		void refreshTracking(ctx);
	});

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
		// The bar is about to stop drawing: nothing is chrome below the slot from here on.
		clearChromeBelow?.();
		clearChromeBelow = undefined;
		installedRead = undefined;
		stopTick?.();
		stopTick = undefined;
		stopBranchWatch?.();
		stopBranchWatch = undefined;
		// A transcript that ends keeps no contribution state of its own: the next install reads what its
		// contributions draw rather than drawing a word left from the previous session.
		for (const contribution of contributions) contribution.reset?.();
		contributions = deps.contributions ?? [];
		installed = undefined;
		liveTui = undefined;
		// The next session reads its own branch: a count left here would be drawn before that read, for a
		// directory the session may have left.
		tracking?.clear();
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter(undefined);
	});
}
