/**
 * The `/mails` command: the board, and nothing else.
 *
 * In the TUI it opens the live board: one list in three sections — the mail this session is owed, the
 * sessions on the bus with their own claims, and the mail no record holds — where `x` ends the row
 * under the cursor, `Enter` is the row's door (an ask's is its answer), and `w` switches listening.
 * Every other mode prints the compact listing, because there is no dock to mount the screen in and
 * the acts need a screen to ask in — so the listing says that rather than pretending the door is
 * read-only.
 *
 * The acts are the board's and not this file's: `x` removes what is under the cursor (a claim this
 * session holds, a message this inbox or no record holds), which destroys evidence, so it belongs
 * to the screen's y/N line and to no session's tool call. `/mails` is a team-mode surface: a solo
 * session is sent to `/team join [<label>]` before the bus starts or the board opens.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { sanitizeLine, plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { notDeliveredLine } from "../session/client.ts";
import type { TeamGate } from "../session/membership.ts";
import type { SessionChannel } from "./bus-types.ts";
import { formatSend, formatStatus, formatWatch } from "./format.ts";
import { COMMAND_NAME } from "./protocol.ts";

/** How often the open board re-reads the bus. */
const BOARD_POLL_MS = 1_000;

/**
 * One board read at a time, shared by the open screen's poll and its watch verb.
 *
 * A read that is still running is skipped rather than queued, and a failed read
 * leaves the last board on screen; the bus's own heartbeat keeps this session's
 * record fresh, so a poll never has to write. Both reads are read-only: the
 * snapshot neither prunes nor refreshes, and the peek neither consumes nor marks.
 */
function createBoardReader(bus: SessionChannel): (screen: SessionsScreen) => Promise<void> {
	let busy = false;
	return async (screen) => {
		if (busy) return;
		busy = true;
		try {
			const [status, peeked] = await Promise.all([bus.snapshot(), bus.peek()]);
			screen.setBoard({ status, messages: peeked.mail });
		} catch {
			// Best-effort: the next tick tries again, and the board keeps its last read.
		} finally {
			busy = false;
		}
	};
}

/** The mounted board's type, without loading the screen at registration. */
type SessionsScreen = InstanceType<typeof import("./view/session-list.ts")["SessionListComponent"]>;

/** Open the TUI board, and resolve when it closes. */
async function openSessionsScreen(
	pi: ExtensionAPI,
	ctx: ExtensionCommandContext,
	bus: SessionChannel,
	options: MailCommandOptions,
	afterSend?: (ctx: ExtensionCommandContext) => Promise<void>,
): Promise<void> {
	// The board is the TUI's: the text paths below and registration load neither it
	// nor the dock screen's poll loop.
	const { withPolledScreen } = await import("@gavin-hu/pi-bytefly/lib/surface/tui/screen-session.ts");
	const { SessionListComponent } = await import("./view/session-list.ts");
	await bus.start(ctx);
	const [status, peeked] = await Promise.all([bus.snapshot(), bus.peek()]);
	const first = { status, messages: peeked.mail };
	let read: ((screen: SessionsScreen) => Promise<void>) | undefined;
	await withPolledScreen(
		pi,
		ctx,
		(screen) => {
			const reader = createBoardReader(bus);
			read = reader;
			// The verbs repaint the board they belong to; their callbacks only run after
			// construction, so a holder keeps the wiring one-directional.
			const holder: { screen?: SessionsScreen } = {};
			const component = new SessionListComponent({
				board: first,
				theme: screen.theme,
				callbacks: {
					toggleWatch: async (mode) => {
						// The mode is the bus's to set, and it refuses when this session has no record: a
						// read surface may change how mail reaches it, never whether it is on the bus.
						const watching = await bus.watchMode(mode);
						if (holder.screen) await reader(holder.screen);
						return formatWatch(watching);
					},
					releaseClaim: async (path) => {
						const released = await bus.releaseStored(path);
						if (holder.screen) await reader(holder.screen);
						return released;
					},
					discard: async (ids) => {
						const result = await bus.discard(ids);
						if (holder.screen) await reader(holder.screen);
						return result;
					},
					reply: async (message, text) => {
						// The ask's own `about` rides the answer, so the thread stays on the card it was about.
						const sent = await bus.send({
							to: message.from,
							kind: "message",
							text,
							replyTo: message.id,
							...(message.about === undefined ? {} : { about: message.about }),
						});
						if (sent.delivered.length > 0) await afterSend?.(ctx).catch(() => undefined);
						if (holder.screen) await reader(holder.screen);
						// A failure is the sentence; a delivery is `formatSend`'s, so no surface words it twice.
						return notDeliveredLine(sent.failed) ?? formatSend(sent.delivered, sent.messageId);
					},
					removeRecord: async (id) => {
						const removed = await bus.removeRecord(id);
						if (holder.screen) await reader(holder.screen);
						return `Removed ${sanitizeLine(removed.label)}'s record; its mail is unaccounted now.`;
					},
				},
				onClose: screen.close,
				requestRender: screen.requestRender,
				viewportRowsSource: screen.viewportRows,
			});
			holder.screen = component;
			return component;
		},
		{
			pollMs: BOARD_POLL_MS,
			poll: (component) => void read?.(component),
			...(options.timer === undefined ? {} : { timer: options.timer }),
		},
	);
}

/** What the door answers: the sentence a person reads, and the tone it reads in. */
type DoorAnswer = { text: string; kind: "info" | "warning" };

/**
 * The door's shape: start the bus, open the board, say what failed if anything did.
 *
 * One body for both modes — the failure sentence and its warning tone are written once, and a run
 * that says nothing itself has already spoken through `ui.notify`, which is what the mounted board
 * does.
 */
async function doorRun(
	ctx: ExtensionCommandContext,
	bus: SessionChannel,
	run: () => Promise<DoorAnswer | undefined>,
): Promise<void> {
	try {
		await bus.start(ctx);
		const answer = await run();
		if (answer !== undefined) ctx.ui.notify(plainDoor(answer.text), answer.kind);
	} catch (error) {
		// Two paths can arrive here — the start, and the status read a screenless mode makes — and both fail with
		// a sentence that names the session bus itself. Prefixing it said the name twice, so the door reports what
		// the runtime wrote. The refusals that do name nothing (`NOT_ON_BUS`, a path or a field) are the tool's,
		// and they come back as results on a surface that says which tool it was: they never reach this catch.
		ctx.ui.notify(plainDoor(messageOf(error)), "warning");
	}
}

/** The board, and the listing a mode with no screen can have instead. */
async function open(
	ctx: ExtensionCommandContext,
	pi: ExtensionAPI,
	bus: SessionChannel,
	options: MailCommandOptions,
	afterSend?: (ctx: ExtensionCommandContext) => Promise<void>,
): Promise<void> {
	await doorRun(ctx, bus, async () => {
		if (ctx.mode === "tui") {
			await openSessionsScreen(pi, ctx, bus, options, afterSend);
			return;
		}
		// Reading is all a mode with no screen can do: every act is a key on a row, and there is
		// nothing here to confirm in. The line names them, so the limit is stated rather than silent.
		const listing = formatStatus(await bus.status(), Date.now());
		return {
			text: `${listing}\n\nThe board's acts are keys — \`x\`, \`Enter\` and \`w\` — and need the TUI; this listing is read-only.`,
			kind: "info",
		};
	});
}

/** Test seams for the `/mails` command, so a suite drives its screen without a timer or host TUI. */
export interface MailCommandOptions {
	/** The board's poll ticker; defaults to the unref'd interval. */
	timer?: RepeatTimer;
	/** The live team-mode gate: `/mails` is a team-mode surface. */
	teamGate: TeamGate;
}

export function registerCommands(
	pi: ExtensionAPI,
	bus: SessionChannel,
	afterSend: ((ctx: ExtensionCommandContext) => Promise<void>) | undefined,
	options: MailCommandOptions,
): void {
	pi.registerCommand(COMMAND_NAME, {
		description: "Open the bus board: sessions, unread mail, mail no record holds, and path claims",
		handler: async (args, ctx) => {
			const { teamGitRefusal } = await import("../board/open.ts");
			const refused = await teamGitRefusal(pi, ctx.cwd);
			if (refused !== undefined) return ctx.ui.notify(plainDoor(refused), "warning");
			const gate = await options.teamGate(ctx);
			if (gate !== undefined) return ctx.ui.notify(plainDoor(gate), "warning");
			// One door and no words: an argument is answered with the keys and the board still opens,
			// because a person who typed the old verb wanted this screen.
			const typed = args.trim().split(/\s+/).filter(Boolean)[0];
			if (typed !== undefined) {
				ctx.ui.notify(
					`sessions takes no words — the board acts with x, Enter, and w; "${sanitizeLine(typed)}" was not run`,
					"warning",
				);
			}
			await open(ctx, pi, bus, options, afterSend);
		},
	});
}
