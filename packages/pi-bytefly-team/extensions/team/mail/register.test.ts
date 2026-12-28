/**
 * The mail half's registration: one team tool, the `/mails` command, the bus request channels, the
 * turn hooks the board reads, and the pending-source lifecycle the drain drives.
 *
 * A fake host records what registration wires without opening a bus, binding a port or loading the
 * store, so a break in the surface names the call that went missing rather than a directory.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { SESSION_LABEL_REQUEST } from "@gavin-hu/pi-bytefly/lib/record/session/label.ts";
import {
	SESSION_CLAIM_REQUEST,
	SESSION_REGISTER_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	SESSION_UNREGISTER_REQUEST,
} from "../session/client.ts";
import { COMMAND_NAME, TOOL_NAME } from "./protocol.ts";
import { registerMail } from "./register.ts";
import type { SessionBus } from "./runtime.ts";

type OnHandler = (event: unknown, ctx: unknown) => unknown;
type ChannelHandler = (data: unknown) => void;

function fakeHost() {
	const handlers = new Map<string, OnHandler[]>();
	const channels = new Map<string, Set<ChannelHandler>>();
	const tools: Array<{ name?: unknown }> = [];
	const commands: Array<{ name: string }> = [];
	const events = {
		on(channel: string, handler: ChannelHandler): () => void {
			const set = channels.get(channel) ?? new Set<ChannelHandler>();
			set.add(handler);
			channels.set(channel, set);
			return () => set.delete(handler);
		},
		emit(channel: string, data: unknown): void {
			for (const handler of [...(channels.get(channel) ?? [])]) handler(data);
		},
	};
	const pi = {
		on(event: string, handler: OnHandler): () => void {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerTool(tool: { name?: unknown }): void {
			tools.push(tool);
		},
		registerCommand(name: string): void {
			commands.push({ name });
		},
		events,
		getAllTools: () => [],
	} as unknown as ExtensionAPI;
	return {
		pi,
		tools,
		commands,
		channels,
		handlers,
		async emit(event: string, ctx: unknown): Promise<void> {
			for (const handler of handlers.get(event) ?? []) await handler({}, ctx);
		},
	};
}

function fakeBus() {
	let turned = 0;
	let settled = 0;
	const bus = {
		turnStart: async () => {
			turned += 1;
		},
		turnSettled: async () => {
			settled += 1;
		},
		onWake: undefined as (() => void) | undefined,
		pending: () => [],
		wantsWake: () => false,
		markReported: () => {},
		start: async () => {},
		stop: async () => {},
	} as unknown as SessionBus;
	return {
		bus,
		turned: () => turned,
		settled: () => settled,
	};
}

const CTX = { cwd: "/repo" };

describe("registerMail", () => {
	test("registers the team tool and the /mails command", () => {
		const host = fakeHost();
		const { bus } = fakeBus();
		registerMail(host.pi, { bus });
		expect(host.tools.map((tool) => tool.name)).toEqual([TOOL_NAME]);
		expect(host.commands.map((command) => command.name)).toEqual([COMMAND_NAME]);
	});

	test("maps agent_start and agent_settled to the bus turn writes", async () => {
		const host = fakeHost();
		const fake = fakeBus();
		registerMail(host.pi, { bus: fake.bus });
		await host.emit("agent_start", CTX);
		await host.emit("agent_settled", CTX);
		expect(fake.turned()).toBe(1);
		expect(fake.settled()).toBe(1);
	});

	test("answers every bus request channel the callers ask", () => {
		const host = fakeHost();
		const { bus } = fakeBus();
		registerMail(host.pi, { bus });
		for (const channel of [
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

	test("registers the pending-source lifecycle handlers", () => {
		const host = fakeHost();
		const { bus } = fakeBus();
		registerMail(host.pi, { bus });
		for (const event of ["session_start", "session_tree", "session_shutdown"]) {
			expect(host.handlers.has(event)).toBe(true);
		}
	});
});
