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
import { SUBAGENT_FINISHED_CHANNEL, TEAMMATE_CHANNEL } from "../../../lib/host/events.ts";
import type { Tracking } from "../../../lib/host/git/read.ts";
import { createSnapshotReader, type SnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { loadByteflyConfig } from "./price/config.ts";
import { createFooter } from "./render/footer.ts";
import { FOOTER_ROWS } from "./render/lines.ts";
import type { ProjectReader } from "./project.ts";
import type { TrackingReader } from "./tracking.ts";
import type { TuiLike } from "./types.ts";
import { unpricedBody, unpricedNotice } from "./unpriced.ts";

/**
 * The dock leaf, loaded when the bar installs rather than at registration: `ENTRY_BUDGET` may only
 * fall, and one loader per entry is the rule `test/dependencies.test.ts` holds — so the panel asks
 * this one too instead of reaching the leaf itself.
 */
export const loadDock = () => import("../../../lib/surface/tui/dock.ts");

/** How often the bar re-reads its own name: the cadence the board's Team tab pays for the same rows. */
const NAME_TICK_MS = 2_000;

/** Host seams, injected by the composition root and by tests. */
export interface FooterDeps {
	/** Raise one OS notification through bytefly's notify capability. */
	notify?: (body: string) => void;
	/** The team's word for this session, read for the chip; absent reads the session's own row. */
	readName?: (ctx: ExtensionContext) => Promise<string | null>;
	/** The main checkout's root, read for the project cell; absent asks git's `worktree list`. */
	readProject?: (cwd: string) => Promise<string | undefined>;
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
 * The chip's answer: `lib/record/session/membership.ts`'s, and the row's name only while it is a membership.
 *
 * One rule, asked by the bar and by `/lead` alike — which is the point: a name drawn from a record
 * whose process has ended was a chip the gate would refuse, and this reader used to take the row's
 * name alone, so the two surfaces disagreed for the life of the record. A read that does not name
 * this machine cannot vouch for any row (`recordFacts` calls every hosted one foreign), so it draws
 * nothing rather than guessing.
 */
async function createRosterReader(pi: ExtensionAPI): Promise<(ctx: ExtensionContext) => Promise<string | null>> {
	const [{ busDirForCwd }, { readRoster }, { membershipOf }, { teammateOf }, { sessionIdOf }, { readHostIdentity }] =
		await Promise.all([
			import("../../../lib/record/store/store-paths.ts"),
			import("../../../lib/record/session/roster-read.ts"),
			import("../../../lib/record/session/membership.ts"),
			import("../../../lib/record/team/teammate.ts"),
			import("../../../lib/record/session/self.ts"),
			import("../../../lib/record/session/hosts.ts"),
		]);
	// Asked once and held: the bus's directory is one per working directory, and this machine's
	// identity is one per installation, while the bar re-reads the roster every two seconds.
	const agentDir = getAgentDir();
	let dir: Promise<string> | undefined;
	let host: Promise<string | undefined> | undefined;
	return async (ctx) => {
		const id = sessionIdOf(ctx);
		if (id === undefined) return null;
		dir ??= busDirForCwd(pi, ctx.cwd, agentDir);
		host ??= readHostIdentity(agentDir).then((found) => found?.id);
		const rows = await readRoster(await dir, { host: await host });
		const membership = membershipOf(rows, { id, pid: process.pid }, Date.now());
		return membership.kind === "member" ? (teammateOf(membership.row.details)?.name ?? null) : null;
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
	 * The repository's name reader, and the module behind it.
	 *
	 * Both land on the first install rather than at registration: the entry pays for what it registers,
	 * and a bar nobody has installed has no cell to fill. The module is asked for once per process and
	 * its reader is kept across a tree hop, because its own cache is keyed on the directory.
	 */
	let project: ProjectReader | undefined;
	let projectModule: Promise<typeof import("./project.ts")> | undefined;

	/** The word the project cell draws: the last read's answer, and never a lookup. */
	const projectName = (): string | null => project?.name() ?? null;

	/**
	 * Ask the reader to look again, and repaint only when the word it draws moved.
	 *
	 * A read costs a process, so this is called where a session can have moved — an install and a turn's
	 * start — and never from a render. A failed read leaves the cell as it was.
	 */
	const refreshProject = async (ctx: ExtensionContext): Promise<void> => {
		const reader = project;
		if (reader === undefined) return;
		let changed: boolean;
		try {
			changed = await reader.sync(ctx);
		} catch {
			return;
		}
		if (changed) liveTui?.requestRender();
	};

	/** Load the reader once, then ask it for the cell the first read fills. */
	const attachProject = (ctx: ExtensionContext): void => {
		void (projectModule ??= import("./project.ts")).then(({ createProjectReader }) => {
			project ??= createProjectReader(pi, { read: deps.readProject });
			// A shutdown or a newer session may have landed while the module loaded; its read would fill
			// a cell the next install is about to draw for another directory.
			if (installed === ctx) void refreshProject(ctx);
		});
	};

	/**
	 * The branch's tracking reader, and the module behind it.
	 *
	 * Loaded and cleared exactly like the project reader, and asked to look again at every settle point
	 * instead of once per directory: a commit moves the counts in place, so there is no directory key
	 * they could hide behind.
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
		// The repository's cell is read off frame, like the name above it: a render asks the snapshot, and
		// the snapshot asks the reader for the word it already holds.
		attachProject(ctx);
		// The counts beside the branch are read the same way, and re-read at every settle point below.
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
		const read = createSnapshotReader(config, delegation, nameOf, projectName, trackingOf);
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
	// A session can move inside a run — entering a worktree changes the directory — so the repository is
	// re-read where a run begins; a frame between the move and that read still draws the old word, which
	// is the address the session was at rather than a guess.
	pi.on("turn_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		void refreshProject(ctx);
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
		// The next session reads its own repository and its own branch: a word or a count left here
		// would be drawn before that read, for a directory the session may have left.
		project?.clear();
		tracking?.clear();
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter(undefined);
	});
}
