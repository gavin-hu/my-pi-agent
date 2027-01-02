/**
 * The team entry: the one switch closes the whole round, and the enabled factory wires every
 * contribution and all three halves without opening a store, binding a port or entering a turn.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ARTIFACT_HELD_CHANNEL, ARTIFACT_LANDED_COLLECT_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { READINESS_COLLECT_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { POLICY_CONTRIBUTION_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/policy/contribution.ts";
import { SETTINGS_CONTRIBUTION_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { SESSION_LABEL_REQUEST } from "@gavin-hu/pi-bytefly/lib/record/session/label.ts";
import { FOOTER_CONTRIBUTION_CHANNEL } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import type { BoardSession } from "./card/session.ts";
import { BOARD_COMMAND, LEAD_COMMAND, NEXT_COMMAND } from "./command/board.ts";
import team from "./index.ts";
import { LANDED_TYPE } from "./tui/landed.ts";
import { COMMAND_NAME } from "./mail/protocol.ts";
import type { SessionBus } from "./mail/runtime.ts";
import { TEAM_COMMAND } from "./member/commands.ts";
import { CARD_TOOL, TEAM_TOOL } from "./tool/names.ts";
import type { BoardPage } from "./page/lifecycle.ts";
import {
	SESSION_CLAIM_REQUEST,
	SESSION_REGISTER_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	SESSION_UNREGISTER_REQUEST,
} from "./session/client.ts";
import type { TeamWindow } from "./member/window-types.ts";

const NOW = 1_700_000_000_000;

function fakeHost() {
	const tools: Array<{ name?: string }> = [];
	const commands: string[] = [];
	const renderers: string[] = [];
	const handlers = new Map<string, Array<unknown>>();
	const channels = new Map<string, Array<unknown>>();
	const pi = {
		on(event: string, handler: unknown) {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerTool(tool: { name?: string }) {
			tools.push(tool);
		},
		registerCommand(name: string) {
			commands.push(name);
		},
		registerMessageRenderer(type: string) {
			renderers.push(type);
		},
		events: {
			on(channel: string, handler: unknown) {
				const list = channels.get(channel) ?? [];
				list.push(handler);
				channels.set(channel, list);
				return () => {};
			},
			emit() {},
		},
		getAllTools: () => tools.map((tool) => ({ name: tool.name })),
		getActiveTools: () => [],
		setActiveTools: () => {},
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	return { pi, tools, commands, renderers, handlers, channels };
}

function fakeSession(): BoardSession {
	return {
		defer: { self: { get: async () => ({ sessionIdOf: () => "me" }) } },
		ownRoster: async () => [],
		roster: async () => [],
		now: () => NOW,
		store: async () => {
			throw new Error("the entry must not open a board store at registration");
		},
		who: async () => {
			throw new Error("the entry must not read a board actor at registration");
		},
		team: { last: () => undefined, record: () => {} },
	} as unknown as BoardSession;
}

function fakePage(): BoardPage {
	return {
		start: async () => ({ kind: "failed" as const, reason: "not used" }),
		refresh: async () => {},
		stop: async () => false,
		status: async () => ({ running: false }),
		dropStale: async () => "gone" as const,
		closeAll: async () => {},
	};
}

function fakeWindow(): TeamWindow {
	return {} as unknown as TeamWindow;
}

function fakeBus(): SessionBus {
	return {} as unknown as SessionBus;
}

function deps() {
	return {
		repo: { root: "/repo", key: "e2e", fromGit: true },
		member: { window: fakeWindow(), hasGit: async () => false },
		board: { session: fakeSession(), page: fakePage() },
		mail: { bus: fakeBus() },
	};
}

const RESTORE_ENV = "PI_DISABLED_EXTENSIONS";

describe("the team entry", () => {
	let previous: string | undefined;
	afterEach(() => {
		if (previous === undefined) delete process.env[RESTORE_ENV];
		else process.env[RESTORE_ENV] = previous;
		previous = undefined;
	});

	test("registers nothing when the team switch is off", () => {
		previous = process.env[RESTORE_ENV];
		process.env[RESTORE_ENV] = "team";
		const host = fakeHost();
		team(host.pi, deps());
		expect(host.tools).toEqual([]);
		expect(host.commands).toEqual([]);
		expect(host.renderers).toEqual([]);
		expect(host.handlers.size).toBe(0);
		expect(host.channels.size).toBe(0);
	});

	test("wires the contributions and all three halves when the switch is on", () => {
		const host = fakeHost();
		team(host.pi, deps());
		expect(host.tools.map((tool) => tool.name).sort()).toEqual([CARD_TOOL, TEAM_TOOL].sort());
		expect([...host.commands].sort()).toEqual(
			[BOARD_COMMAND, LEAD_COMMAND, NEXT_COMMAND, TEAM_COMMAND, COMMAND_NAME].sort(),
		);
		expect(host.renderers).toEqual([LANDED_TYPE]);
		for (const event of [
			"session_start",
			"session_tree",
			"session_shutdown",
			"before_agent_start",
			"agent_start",
			"agent_settled",
		]) {
			expect(host.handlers.has(event)).toBe(true);
		}
		for (const channel of [
			POLICY_CONTRIBUTION_CHANNEL,
			READINESS_COLLECT_CHANNEL,
			SETTINGS_CONTRIBUTION_CHANNEL,
			FOOTER_CONTRIBUTION_CHANNEL,
			ARTIFACT_HELD_CHANNEL,
			ARTIFACT_LANDED_COLLECT_CHANNEL,
			SESSION_REGISTER_REQUEST,
			SESSION_UNREGISTER_REQUEST,
			SESSION_SEND_REQUEST,
			SESSION_CLAIM_REQUEST,
			SESSION_RELEASE_REQUEST,
			SESSION_STATUS_REQUEST,
			SESSION_LABEL_REQUEST,
		]) {
			expect(host.channels.has(channel)).toBe(true);
		}
	});
});
