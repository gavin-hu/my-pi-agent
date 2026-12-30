/**
 * The board commands are team-mode surfaces: `/board` and `/next` refuse a solo session before the
 * page, store or card read is touched.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { BoardPage } from "../page/lifecycle.ts";
import type { BoardSession } from "../card/session.ts";
import { registerCommands } from "./board.ts";

function fakeHost() {
	const handlers = new Map<string, (args: string, ctx: ExtensionCommandContext) => Promise<void>>();
	const pi = {
		registerCommand: (
			name: string,
			command: { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> },
		) => {
			handlers.set(name, command.handler);
		},
		exec: async (_command: string, args: string[]) => {
			if (args.includes("--show-toplevel")) return { stdout: process.cwd(), stderr: "", code: 0 };
			if (args.includes("--git-common-dir")) return { stdout: `${process.cwd()}/.git`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 128 };
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		run: async (name: string, args: string, ctx: ExtensionCommandContext) => {
			const handler = handlers.get(name);
			if (handler === undefined) throw new Error(`${name} was not registered`);
			await handler(args, ctx);
		},
	};
}

function fakePage() {
	let starts = 0;
	const page = {
		start: async () => {
			starts += 1;
			return { kind: "failed" as const, reason: "not used" };
		},
		closeAll: async () => {},
	} as unknown as BoardPage;
	return { page, starts: () => starts };
}

const GATE = "Not on the team: the session bus has no record of this session. Join with `/team join <label>`.";

function ctxOf(cwd: string) {
	const notifications: Array<{ text: string; kind: string }> = [];
	const ctx = {
		cwd,
		ui: {
			notify: (text: string, kind: string) => notifications.push({ text, kind }),
		},
	} as unknown as ExtensionCommandContext;
	return { ctx, notifications };
}

describe("the board command boundary", () => {
	test("solo /board and /next refuse before the page or store is opened", async () => {
		const host = fakeHost();
		const fake = fakePage();
		const session = {
			store: async () => {
				throw new Error("store must not open in solo");
			},
		} as unknown as BoardSession;
		registerCommands(host.pi, session, fake.page, {
			defer: {} as never,
			teamGate: async () => GATE,
		});

		const board = ctxOf(process.cwd());
		await host.run("board", "", board.ctx);
		expect(board.notifications).toEqual([{ text: GATE.replaceAll("`", ""), kind: "warning" }]);

		const next = ctxOf(process.cwd());
		await host.run("next", "", next.ctx);
		expect(next.notifications).toEqual([{ text: GATE.replaceAll("`", ""), kind: "warning" }]);
		expect(fake.starts()).toBe(0);
	});
});
