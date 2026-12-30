/**
 * The `/mails` command: its git gate, the listing a screenless mode gets, and the TUI board's
 * mount, poll and row callbacks — driven with a fake timer and screen so no test waits on the clock.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { withPolledScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/screen-session.ts";
import { teamGitRefusal } from "../board/open.ts";
import type { SessionChannel } from "./bus-types.ts";
import { registerCommands } from "./commands.ts";
import { formatSend } from "./format.ts";
import { COMMAND_NAME } from "./protocol.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "./types.ts";
import { SessionListComponent } from "./view/session-list.ts";

type SessionRow = SessionStatus["sessions"][number];
type SendResult = Awaited<ReturnType<SessionChannel["send"]>>;

const NOW = 1_700_000_000_000;

const THEME = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function session(id: string, label: string, overrides: Partial<SessionRow> = {}): SessionRow {
	return {
		id,
		label,
		pid: 100,
		cwd: "/repo",
		repoRoot: "/repo",
		mode: "tui",
		startedAt: NOW - 3_600_000,
		lastSeen: NOW - 5_000,
		unread: 0,
		state: "live",
		...overrides,
	};
}

function message(overrides: Partial<BusMessage> & Pick<BusMessage, "id">): BusMessage {
	return {
		from: "peer",
		fromLabel: "sam",
		to: "me",
		toLabel: "gavin",
		kind: "message",
		text: `body of ${overrides.id}`,
		at: NOW - 10_000,
		...overrides,
	};
}

function board(): BoardSnapshot {
	return {
		status: {
			me: { id: "me", label: "gavin" },
			onBus: true,
			sessions: [session("me", "gavin"), session("peer", "sam"), session("gone", "old", { state: "gone", unread: 2 })],
			claims: [{ path: "src/a.ts", owner: "me", ownerLabel: "gavin", at: NOW - 30_000 }],
		},
		messages: [
			message({ id: "m-1", at: NOW - 20_000 }),
			message({ id: "ask-1", kind: "ask", text: "ready?", at: NOW - 10_000 }),
		],
	};
}

interface CommandSpec {
	description?: string;
	handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
}

function fakeHost(gitRoot: string) {
	const commands: Array<{ name: string; options: CommandSpec }> = [];
	const events: Array<{ channel: string; data: unknown }> = [];
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
	const fail = () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false });
	const pi = {
		registerCommand: (name: string, options: CommandSpec) => {
			commands.push({ name, options });
		},
		exec: async (command: string, args: string[]) => {
			if (command !== "git") return fail();
			const joined = args.join(" ");
			if (joined === "rev-parse --show-toplevel") return ok(`${gitRoot}\n`);
			if (args.includes("--git-common-dir")) return ok(`${join(gitRoot, ".git")}\n`);
			return fail();
		},
		events: {
			emit: (channel: string, data: unknown) => {
				events.push({ channel, data });
			},
			on: () => () => {},
		},
	} as unknown as ExtensionAPI;
	const command = (): CommandSpec => {
		const found = commands.find((entry) => entry.name === COMMAND_NAME);
		if (!found) throw new Error("command not registered");
		return found.options;
	};
	return { pi, commands, events, command };
}

function fakeBus(initial: BoardSnapshot) {
	const state = {
		board: initial,
		starts: 0,
		statusCalls: 0,
		snapshots: 0,
		peeks: 0,
		watches: [] as string[],
		releases: [] as string[],
		discards: [] as string[][],
		sends: [] as unknown[],
		removes: [] as string[],
		startError: undefined as Error | undefined,
		snapshotError: undefined as Error | undefined,
		sendResult: { delivered: ["peer"], failed: [], messageId: "sent-1" } as SendResult,
	};
	const bus = {
		start: async () => {
			state.starts += 1;
			if (state.startError !== undefined) throw state.startError;
		},
		status: async () => {
			state.statusCalls += 1;
			return state.board.status;
		},
		snapshot: async () => {
			state.snapshots += 1;
			if (state.snapshotError !== undefined) throw state.snapshotError;
			return state.board.status;
		},
		peek: async () => {
			state.peeks += 1;
			return {
				mail: [...state.board.messages],
				unread: new Set(state.board.messages.map((entry) => entry.id)),
				unreadable: [],
			};
		},
		watchMode: async (mode: string) => {
			state.watches.push(mode);
			return { armed: mode !== "off", wake: mode === "wake" };
		},
		releaseStored: async (path: string) => {
			state.releases.push(path);
			return true;
		},
		discard: async (ids: readonly string[]) => {
			state.discards.push([...ids]);
			state.board = {
				...state.board,
				messages: state.board.messages.filter((entry) => !ids.includes(entry.id)),
			};
			return { discarded: [...ids], kept: [] };
		},
		send: async (input: unknown) => {
			state.sends.push(input);
			return state.sendResult;
		},
		removeRecord: async (id: string) => {
			state.removes.push(id);
			state.board = {
				...state.board,
				status: {
					...state.board.status,
					sessions: state.board.status.sessions.filter((entry) => entry.id !== id),
				},
			};
			return { label: "old" };
		},
	} as unknown as SessionChannel;
	return { bus, state };
}

async function until(check: () => boolean): Promise<void> {
	for (let index = 0; index < 500; index++) {
		if (check()) return;
		await Promise.resolve();
	}
	throw new Error("condition did not settle");
}

function plain(component: SessionListComponent, width = 100): string {
	return component
		.render(width)
		.join("\n")
		.replace(/\u001b\[[0-9;]*m/gu, "");
}

function plainUi(mode: string, cwd: string) {
	const notifications: Array<{ message: string; kind: string | undefined }> = [];
	const ctx = {
		mode,
		cwd,
		ui: {
			notify: (message: string, kind?: string) => {
				notifications.push({ message, kind });
			},
		},
	} as unknown as ExtensionCommandContext;
	return { ctx, notifications };
}

describe("registerCommands", () => {
	let base = "";
	let gitRoot = "";
	let nonRepo = "";
	let previousRoot: string | undefined;
	let previousCheckout: string | undefined;

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-team-command-"));
		gitRoot = join(base, "repo");
		nonRepo = join(base, "plain");
		mkdirSync(join(gitRoot, ".git"), { recursive: true });
		mkdirSync(nonRepo, { recursive: true });
		previousRoot = process.env.PI_WORKTREE_ROOT;
		previousCheckout = process.env.PI_WORKTREE_MAIN;
		delete process.env.PI_WORKTREE_ROOT;
		delete process.env.PI_WORKTREE_MAIN;
	});

	afterEach(() => {
		if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
		else process.env.PI_WORKTREE_ROOT = previousRoot;
		if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
		else process.env.PI_WORKTREE_MAIN = previousCheckout;
		rmSync(base, { recursive: true, force: true });
	});

	test("registers /mails and prints the screenless listing with an args warning", async () => {
		const host = fakeHost(gitRoot);
		const { bus, state } = fakeBus(board());
		registerCommands(host.pi, bus, undefined, { teamGate: async () => undefined });
		expect(host.commands.map((entry) => entry.name)).toEqual([COMMAND_NAME]);
		expect(host.command().description).toContain("Open the bus board");

		const { ctx, notifications } = plainUi("print", gitRoot);
		await host.command().handler("clean", ctx);
		expect(state.starts).toBe(1);
		expect(state.statusCalls).toBe(1);
		expect(notifications).toHaveLength(2);
		expect(notifications[0]?.kind).toBe("warning");
		expect(notifications[0]?.message).toContain("sessions takes no words");
		expect(notifications[0]?.message).toContain('"clean" was not run');
		expect(notifications[1]?.kind).toBe("info");
		expect(notifications[1]?.message).toContain("Sessions (3)");
		expect(notifications[1]?.message).toContain("board's acts are keys");
		expect(notifications[1]?.message).toContain("read-only");
	});

	test("a screenless run with no words notifies once, and is refused outside git", async () => {
		const host = fakeHost(gitRoot);
		const { bus, state } = fakeBus(board());
		registerCommands(host.pi, bus, undefined, { teamGate: async () => undefined });
		const silent = plainUi("print", gitRoot);
		await host.command().handler("  ", silent.ctx);
		expect(silent.notifications).toHaveLength(1);
		expect(state.starts).toBe(1);

		const refused = plainUi("print", nonRepo);
		await host.command().handler("", refused.ctx);
		expect(await teamGitRefusal(host.pi, nonRepo)).toContain("team requires a git repository");
		expect(refused.notifications).toHaveLength(1);
		expect(refused.notifications[0]?.kind).toBe("warning");
		expect(refused.notifications[0]?.message).toContain("team requires a git repository");
		expect(state.starts).toBe(1);
		expect(state.statusCalls).toBe(1);
	});

	test("a solo session is refused before the bus starts or the board opens", async () => {
		const host = fakeHost(gitRoot);
		const { bus, state } = fakeBus(board());
		registerCommands(host.pi, bus, undefined, {
			teamGate: async () =>
				"Not on the team: the session bus has no record of this session. Join with `/team join <label>`.",
		});
		const { ctx, notifications } = plainUi("print", gitRoot);
		await host.command().handler("", ctx);
		expect(state.starts).toBe(0);
		expect(state.statusCalls).toBe(0);
		expect(notifications).toEqual([
			{
				kind: "warning",
				message: expect.stringContaining("/team join"),
			},
		]);
	});

	test("a start failure is reported as the warning sentence", async () => {
		const host = fakeHost(gitRoot);
		const { bus, state } = fakeBus(board());
		state.startError = new Error("bus offline");
		registerCommands(host.pi, bus, undefined, { teamGate: async () => undefined });
		const { ctx, notifications } = plainUi("print", gitRoot);
		await host.command().handler("", ctx);
		expect(notifications).toEqual([{ message: "bus offline", kind: "warning" }]);
		expect(state.statusCalls).toBe(0);
	});

	test("mounts the TUI board, polls it, and routes the row verbs through the bus", async () => {
		const host = fakeHost(gitRoot);
		const { bus, state } = fakeBus(board());
		const timerState = {
			ms: 0,
			armed: 0,
			stopped: 0,
			tick: undefined as (() => void) | undefined,
		};
		const timer: RepeatTimer = (ms, tick) => {
			timerState.ms = ms;
			timerState.armed += 1;
			timerState.tick = tick;
			return () => {
				timerState.stopped += 1;
			};
		};
		let afterSendCalls = 0;
		registerCommands(
			host.pi,
			bus,
			async () => {
				afterSendCalls += 1;
			},
			{ timer, teamGate: async () => undefined },
		);

		let screen: SessionListComponent | undefined;
		let finish: ((value?: unknown) => void) | undefined;
		let tuiRenders = 0;
		const mountSignal: { resolve?: () => void } = {};
		const mountedScreen = new Promise<void>((resolve) => {
			mountSignal.resolve = resolve;
		});
		const notifications: Array<{ message: string; kind: string | undefined }> = [];
		const ui = {
			notify: (message: string, kind?: string) => {
				notifications.push({ message, kind });
			},
			custom: (factory: unknown): Promise<unknown> =>
				new Promise((resolve) => {
					finish = (value?: unknown) => resolve(value);
					const mount = factory as (
						tui: unknown,
						theme: Theme,
						keybindings: unknown,
						done: (value?: unknown) => void,
					) => unknown;
					const component = mount(
						{
							terminal: { rows: 24 },
							requestRender: () => {
								tuiRenders += 1;
							},
						},
						THEME,
						{},
						(value?: unknown) => resolve(value),
					);
					screen = component as SessionListComponent;
					mountSignal.resolve?.();
				}),
		};
		const ctx = { mode: "tui", cwd: gitRoot, ui } as unknown as ExtensionCommandContext;
		expect(typeof withPolledScreen).toBe("function");
		const running = host.command().handler("", ctx);
		await mountedScreen;
		if (screen === undefined) throw new Error("screen did not mount");
		const mounted = screen;
		expect(timerState.armed).toBe(1);
		expect(timerState.ms).toBe(1_000);
		expect(state.starts).toBe(2);
		expect(state.snapshots).toBe(1);
		expect(state.peeks).toBe(1);

		state.board = {
			...state.board,
			messages: [...state.board.messages, message({ id: "polled", at: NOW - 5_000 })],
		};
		timerState.tick?.();
		await until(() => state.snapshots === 2);
		await until(() => plain(mounted).includes("polled"));
		expect(tuiRenders).toBeGreaterThan(0);

		mounted.handleInput("w");
		await until(() => state.watches.length === 1);
		await until(() => plain(mounted).includes("Listening: new messages appear at your next turn."));
		expect(state.watches).toEqual(["on"]);

		mounted.handleInput("x");
		expect(plain(mounted)).toContain("Discard the message from sam? y/N");
		mounted.handleInput("y");
		await until(() => state.discards.length === 1);
		expect(state.discards).toEqual([["m-1"]]);
		await until(() => plain(mounted).includes("Discarded the message from sam."));

		mounted.handleInput("\r");
		for (const key of ["p", "o", "n", "g"]) mounted.handleInput(key);
		mounted.handleInput("\r");
		await until(() => state.sends.length === 1);
		expect(state.sends).toEqual([{ to: "peer", kind: "message", text: "pong", replyTo: "ask-1" }]);
		await until(() => afterSendCalls === 1);
		await until(() => plain(mounted).includes(formatSend(["peer"], "sent-1")));

		state.sendResult = {
			delivered: [],
			failed: [{ label: "sam", error: "gone" }],
			messageId: "sent-2",
		};
		mounted.handleInput("\r");
		for (const key of ["n", "o"]) mounted.handleInput(key);
		mounted.handleInput("\r");
		await until(() => state.sends.length === 2);
		await until(() => plain(mounted).includes("Not delivered to sam (gone)."));
		expect(afterSendCalls).toBe(1);

		mounted.handleInput("\t");
		plain(mounted);
		mounted.handleInput("j");
		plain(mounted);
		mounted.handleInput("x");
		expect(plain(mounted)).toContain("Release src/a.ts? y/N");
		mounted.handleInput("y");
		await until(() => state.releases.length === 1);
		expect(state.releases).toEqual(["src/a.ts"]);
		await until(() => plain(mounted).includes("Released src/a.ts."));

		mounted.handleInput("j");
		plain(mounted);
		mounted.handleInput("x");
		expect(plain(mounted)).toContain("Its 2 unread messages stay");
		mounted.handleInput("y");
		await until(() => state.removes.length === 1);
		expect(state.removes).toEqual(["gone"]);
		await until(() => plain(mounted).includes("Removed old's record; its mail is unaccounted now."));

		state.snapshotError = new Error("snapshot failed");
		const snapshotsBefore = state.snapshots;
		timerState.tick?.();
		await until(() => state.snapshots === snapshotsBefore + 1);
		await until(() => plain(mounted).includes("Removed old's record"));
		state.snapshotError = undefined;

		finish?.();
		await running;
		await until(() => timerState.stopped === 1);
		expect(timerState.stopped).toBe(1);
		const rails = host.events
			.filter((entry) => entry.channel === "my-pi-agent/rails-screen")
			.map((entry) => entry.data);
		expect(rails).toEqual([true, false]);
	});
});
