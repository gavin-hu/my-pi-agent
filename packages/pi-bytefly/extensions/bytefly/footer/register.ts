/**
 * The footer surface: the two-line status bar and the session lifecycle that
 * installs and restores it.
 *
 * The footer is installed only in interactive (`tui`) sessions, and the price
 * configuration is read once per install, so starting a new session or changing the session
 * tree is how an edited `bytefly.json` is picked up. Nothing watches the file.
 *
 * The teammate chip is a read, not a message. The bar asks the roster for this session's membership
 * — one rule, `lib/record/session/membership.ts`'s — and draws the name of the row it is, while that row's
 * process is still one: a `/new` moves the transcript's id while the row keeps the one it minted
 * (#915), so a bar keyed on the transcript loses the chip and the pane's row read cannot. The channel
 * between extensions carries one fact, "the row changed, look again" (`lib/host/events.ts`), and a
 * two-second tick covers the rest, so a row that goes quiet stops naming a teammate without anything
 * announcing it.
 */

import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { SUBAGENT_FINISHED_CHANNEL, TEAMMATE_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { createSnapshotReader, type SnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { loadByteflyConfig } from "./price/config.ts";
import { createFooter } from "./render/footer.ts";
import { FOOTER_ROWS } from "./render/lines.ts";
import type { TrackingReader } from "./tracking.ts";
import type { TuiLike } from "./types.ts";
import { unpricedBody, unpricedNotice } from "./unpriced.ts";

/**
 * The dock leaf, loaded when the bar installs rather than at registration: `ENTRY_BUDGET` may only
 * fall, and one loader per entry is the rule `test/dependencies.test.ts` holds — so the panel asks
 * this one too instead of reaching the leaf itself.
 */
export const loadDock = () => import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");

/** How often the bar re-reads its own name: the cadence the board's Team tab pays for the same rows. */
const NAME_TICK_MS = 2_000;

/** Host seams, injected by the composition root and by tests. */
export interface FooterDeps {
	/** Raise one OS notification through bytefly's notify capability. */
	notify?: (body: string) => void;
	/** The team's word for this session, read for the chip; absent reads the session's own row. */
	readName?: (ctx: ExtensionContext) => Promise<string | null>;
	/** The home a path shortens against; absent is the process's own. */
	readHome?: () => string | undefined;
	/** How much mail waits for this session; absent counts the bus's own inbox. */
	readMail?: (ctx: ExtensionContext) => Promise<number>;
	/** The branch's distance from its upstream, read for the branch chip; absent asks git. */
	readTracking?: (cwd: string) => Promise<Tracking | undefined>;
	/** The repeat timer behind that re-read; absent is the host's own. */
	interval?: (ms: number, run: () => void) => () => void;
}

/**
 * The name this session's row carries, read from the roster the bus and the board already share.
 *
 * The modules arrive by `import()`: an entry pays for its static graph, and a footer that draws no
 * chip must not pay for the roster reader. The board session is opened once and asked for a roster
 * per read, because a `/new` is where the cwd a read resolves against can move.
 */
function rosterName(pi: ExtensionAPI): (ctx: ExtensionContext) => Promise<string | null> {
	let reader: Promise<(ctx: ExtensionContext) => Promise<string | null>> | undefined;
	return async (ctx) => (await (reader ??= createRosterReader(pi)))(ctx);
}

/**
 * One row's word for the chip: its recorded team name when it carries one, else the configured
 * teammate its label names — matched without case — and nothing when neither answers.
 *
 * Exported for the footer's own suite: the fallback is a rule over a row and the team's list, and
 * stating it here keeps the chip and the default `team.teammates` list on one reading.
 */
export async function teammateNameOf(
	row: { readonly details?: Readonly<Record<string, unknown>>; readonly label: string },
	teammates: readonly string[],
): Promise<string | null> {
	const [{ teammateOf }, { sameWord }] = await Promise.all([
		import("@gavin-hu/pi-bytefly/lib/record/team/teammate.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/who.ts"),
	]);
	const named = teammateOf(row.details)?.name;
	if (named !== undefined) return named;
	return teammates.find((name) => sameWord(name, row.label)) ?? null;
}

/**
 * The chip's answer: `lib/record/session/membership.ts`'s, and the row's word only while it is a membership.
 *
 * One rule, asked by the bar and by `/lead` alike — which is the point: a name drawn from a record
 * whose process has ended was a chip the gate would refuse, and this reader used to take the row's
 * name alone, so the two surfaces disagreed for the life of the record. A read that does not name
 * this machine cannot vouch for any row (`recordFacts` calls every hosted one foreign), so it draws
 * nothing rather than guessing.
 *
 * The store and the settings root follow the session's current effective directory: a session that
 * enters a worktree or moves repositories reads that root's roster and `bytefly.json`, not the first
 * one it saw. A missed host identity is asked again on the next read, while a found one is held.
 */
export async function createRosterReader(pi: ExtensionAPI): Promise<(ctx: ExtensionContext) => Promise<string | null>> {
	const [
		{ openTeamStore },
		{ readRoster },
		{ membershipOf },
		{ sessionIdOf },
		{ readHostIdentity },
		{ readTeamConfig },
		{ checkoutRoot, resolveEffectiveCwd },
	] = await Promise.all([
		import("@gavin-hu/pi-bytefly/lib/record/team/open.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/membership.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/self.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/hosts.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/board/settings.ts"),
		import("@gavin-hu/pi-bytefly/lib/host/env.ts"),
	]);
	const agentDir = getAgentDir();
	/** The store and settings root one effective directory resolves to, keyed by that directory. */
	const roots = new Map<string, Promise<{ dir: string; settingsRoot: string }>>();
	const rootOf = (base: string): Promise<{ dir: string; settingsRoot: string }> => {
		const cached = roots.get(base);
		if (cached !== undefined) return cached;
		const pending = openTeamStore(pi, base, agentDir)
			.then((located) => ({
				dir: located.dir,
				settingsRoot: checkoutRoot(located.repo.root) ?? located.repo.root,
			}))
			.catch((error: unknown) => {
				roots.delete(base);
				throw error;
			});
		roots.set(base, pending);
		return pending;
	};
	// This machine's identity: a miss on a fresh agent dir is asked again on the next read, while a
	// found identity is held, as `member/window.ts` and `card/session.ts` settle it.
	let host: Promise<string | undefined> | undefined;
	const hostId = async (): Promise<string | undefined> => {
		const found = await (host ??= readHostIdentity(agentDir).then((identity) => identity?.id));
		if (found === undefined) host = undefined;
		return found;
	};
	return async (ctx) => {
		const id = sessionIdOf(ctx);
		if (id === undefined) return null;
		const base = resolveEffectiveCwd(ctx.cwd);
		const [located, machine] = await Promise.all([rootOf(base), hostId()]);
		const rows = await readRoster(located.dir, { host: machine });
		const membership = membershipOf(rows, { id, pid: process.pid }, Date.now());
		if (membership.kind !== "member") return null;
		const { teammates } = readTeamConfig(located.settingsRoot, { agentDir });
		return teammateNameOf(membership.row, teammates);
	};
}

/**
 * How many messages this session's inbox holds, read from the bus's own layout.
 *
 * A `readdir` on the roster tick, never on a frame — and never a take: the mail module's own rule is
 * that waiting is a read, so a bar that counted by consuming would eat the mail it described. The
 * modules arrive by `import()`, and a directory no bus ever wrote simply has no files.
 */
function inboxCounter(pi: ExtensionAPI): (ctx: ExtensionContext) => Promise<number> {
	let modules:
		| Promise<
				[
					typeof import("@gavin-hu/pi-bytefly/lib/record/team/open.ts"),
					typeof import("@gavin-hu/pi-bytefly/lib/record/session/self.ts"),
					typeof import("@gavin-hu/pi-bytefly/lib/record/session/layout.ts"),
					typeof import("@gavin-hu/pi-bytefly/lib/record/session/mail.ts"),
				]
		  >
		| undefined;
	return async (ctx) => {
		const [store, self, layout, mail] = await (modules ??= Promise.all([
			import("@gavin-hu/pi-bytefly/lib/record/team/open.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/self.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/layout.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/mail.ts"),
		]));
		const id = self.sessionIdOf(ctx);
		if (id === undefined) return 0;
		const dir = (await store.openTeamStore(pi, ctx.cwd, getAgentDir())).dir;
		return (await mail.listMessages(layout.busPaths(dir).inboxOf(id))).length;
	};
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

	const readName = deps.readName ?? rosterName(pi);
	const interval = deps.interval ?? hostInterval;
	/** The name the bar draws: the last read, because a render cannot wait on a file. */
	let ownName: string | null | undefined;
	/** The context the bar is installed over: what a read resolves its roster against. */
	let installed: ExtensionContext | undefined;
	let stopTick: (() => void) | undefined;
	/** The host of the installed bar, so a changed name repaints now rather than at the next frame. */
	let liveTui: TuiLike | undefined;

	/**
	 * The branch's tracking reader, and the module behind it.
	 *
	 * Loaded on the first install rather than at registration and cleared on shutdown, and asked to look
	 * again at every settle point: a commit moves the counts in place, so there is no directory key they
	 * could hide behind.
	 */
	let tracking: TrackingReader | undefined;
	let trackingModule: Promise<typeof import("./tracking.ts")> | undefined;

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
		void (trackingModule ??= import("./tracking.ts")).then(({ createTrackingReader }) => {
			tracking ??= createTrackingReader(pi, { read: deps.readTracking });
			if (installed === ctx) void refreshTracking(ctx);
		});
	};

	/** The branch-change subscription, replaced rather than stacked on a re-install. */
	let stopBranchWatch: (() => void) | undefined;

	/**
	 * Read the name again, and repaint only when it changed.
	 *
	 * A failed read costs the chip and not the bar: this is derived state feeding a footer, so a
	 * roster that will not read leaves the last word rather than taking the surface down with it.
	 */
	const refreshName = async (): Promise<void> => {
		const ctx = installed;
		if (ctx === undefined) return;
		let next: string | null;
		try {
			next = await readName(ctx);
		} catch {
			return;
		}
		if (next === ownName) return;
		ownName = next;
		liveTui?.requestRender();
	};

	// One subscription for the process: a door says the row changed and the bar reads it back. The
	// payload is never read — a name in flight is a name a listener can lose.
	pi.events.on(TEAMMATE_CHANNEL, () => {
		void refreshName();
	});

	/** The name for the render: the last read, and never a lookup. */
	const nameOf = (): string | null => ownName ?? null;

	/** The count for the render: the last tick's answer, and never a read. */
	let waiting: number | undefined;
	const mailOf = (): number => waiting ?? 0;
	const readMail = deps.readMail ?? inboxCounter(pi);

	/**
	 * Read the inbox again, and repaint only when the count moved.
	 *
	 * A tree that cannot be read is not an error surface: the badge is a nudge, so a failed count
	 * leaves the last number rather than taking the bar down or clearing it.
	 */
	const refreshMail = async (): Promise<void> => {
		const ctx = installed;
		if (ctx === undefined) return;
		let next: number;
		try {
			next = await readMail(ctx);
		} catch {
			return;
		}
		if (next === waiting) return;
		waiting = next;
		liveTui?.requestRender();
	};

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
		void refreshName();
		void refreshMail();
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
		const read = createSnapshotReader(config, delegation, nameOf, deps.readHome, mailOf, trackingOf);
		installedRead = read;

		ctx.ui.setFooter((tui, _theme, footerData) => {
			// The one host handle a changed name needs: the bar is already up, so the repaint is what
			// draws it rather than a frame nobody asks the observer for.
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
			);
		});
		stopTick = interval(NAME_TICK_MS, () => {
			void refreshName();
			void refreshMail();
		});
	};

	pi.on("session_start", (_event, ctx) => {
		// A new session in this process starts from zero: the ledger is not branch state. The name is
		// read rather than reset — a `/new` and a `/reload` keep the row it belongs to, and the read
		// follows the row rather than the transcript id the reset replaced.
		delegation.reset();
		warnedUnpriced = false;
		install(ctx);
	});
	pi.on("session_tree", (_event, ctx) => install(ctx));
	// A session can move inside a run — entering a worktree changes the directory, and the cwd cell
	// follows it on the next frame because the snapshot reads it from the context. The counts are not
	// free, so they are re-read where a run begins.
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
		// A transcript that ends keeps no name of its own: the next install reads the row it belongs to,
		// and a word left here would be drawn before that read landed.
		installed = undefined;
		ownName = undefined;
		liveTui = undefined;
		waiting = undefined;
		// The next session reads its own branch: a count left here would be drawn before that read, for a
		// directory the session may have left.
		tracking?.clear();
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter(undefined);
	});
}
