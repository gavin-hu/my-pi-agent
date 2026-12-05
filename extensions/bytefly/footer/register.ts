/**
 * The footer surface: the two-line status bar and the session lifecycle that
 * installs and restores it.
 *
 * The footer is installed only in interactive (`tui`) sessions, and the price
 * configuration is read once per install, so starting a new session or changing the session
 * tree is how an edited `bytefly.json` is picked up. Nothing watches the file.
 *
 * The teammate chip is a read, not a message. The bar asks the roster for this session's membership
 * — one rule, `lib/shared/session/membership.ts`'s — and draws the name of the row it is, while that row's
 * process is still one: a `/new` moves the transcript's id while the row keeps the one it minted
 * (#915), so a bar keyed on the transcript loses the chip and the pane's row read cannot. The channel
 * between extensions carries one fact, "the row changed, look again" (`lib/kernel/host/events.ts`), and a
 * two-second tick covers the rest, so a row that goes quiet stops naming a teammate without anything
 * announcing it.
 */

import { homedir } from "node:os";
import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { SUBAGENT_FINISHED_CHANNEL, TEAMMATE_CHANNEL } from "../../../lib/kernel/host/events.ts";
import { createSnapshotReader, type SnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { loadByteflyConfig } from "./price/config.ts";
import { createFooter } from "./render/footer.ts";
import { FOOTER_ROWS } from "./render/lines.ts";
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
 * The chip's answer: `lib/shared/session/membership.ts`'s, and the row's name only while it is a membership.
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
			import("../../../lib/shared/store-paths.ts"),
			import("../../../lib/shared/session/roster-read.ts"),
			import("../../../lib/shared/session/membership.ts"),
			import("../../../lib/shared/team/teammate.ts"),
			import("../../../lib/shared/session/self.ts"),
			import("../../../lib/shared/session/hosts.ts"),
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
		// The bar is chrome under the editor slot, so a docked screen budgets `terminal − these rows`.
		// Registering on install keeps it true across a tree hop; the owner key means a re-register
		// replaces rather than stacks a second bar's worth. The leaf loads here, once, so nothing the
		// entry registers pays for it.
		void loadDock().then(({ registerChromeBelow }) => {
			clearChromeBelow?.();
			clearChromeBelow = registerChromeBelow("bytefly.footer", FOOTER_ROWS);
		});
		const config = loadByteflyConfig(ctx.cwd);
		const read = createSnapshotReader(config, delegation, nameOf);
		installedRead = read;

		ctx.ui.setFooter((tui, _theme, footerData) => {
			// The one host handle a changed name needs: the bar is already up, so the repaint is what
			// draws it rather than a frame nobody asks the observer for.
			liveTui = tui;
			return createFooter(
				tui,
				footerData,
				() => read(ctx, footerData),
				() => ctx.ui.theme,
				homedir(),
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
		// A transcript that ends keeps no name of its own: the next install reads the row it belongs to,
		// and a word left here would be drawn before that read landed.
		installed = undefined;
		ownName = undefined;
		liveTui = undefined;
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter(undefined);
	});
}
