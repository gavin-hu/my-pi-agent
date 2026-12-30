/**
 * The `/team` command's strict boundary: non-membership words require team mode, and a successful
 * leave reconciles the active tools immediately.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { registerCommands } from "./commands.ts";
import type { TeamWindow } from "./window.ts";

function fakeHost() {
	let handler: ((args: string, ctx: ExtensionCommandContext) => Promise<void>) | undefined;
	const pi = {
		registerCommand: (_name: string, command: { handler: typeof handler }) => {
			handler = command.handler;
		},
		on: () => () => {},
		exec: async (_command: string, args: string[]) => {
			if (args.includes("--show-toplevel")) return { stdout: process.cwd(), stderr: "", code: 0 };
			if (args.includes("--git-common-dir")) return { stdout: `${process.cwd()}/.git`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 128 };
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		run: async (args: string, ctx: ExtensionCommandContext) => {
			if (handler === undefined) throw new Error("command was not registered");
			await handler(args, ctx);
		},
	};
}

function fakeCtx(cwd: string) {
	const notifications: Array<{ text: string; kind: string }> = [];
	const ctx = {
		cwd,
		ui: {
			notify: (text: string, kind: string) => notifications.push({ text, kind }),
		},
	} as unknown as ExtensionCommandContext;
	return { ctx, notifications };
}

function gateRefusal() {
	return "Not on the team: the session bus has no record of this session. Join with `/team join <label>`.";
}

describe("the /team command boundary", () => {
	test("rename and bare listing refuse a solo session without opening the store or registering", async () => {
		let registrations = 0;
		let storeCalls = 0;
		const { pi, run } = fakeHost();
		const session = {
			who: async () => {
				throw new Error("who must not run in solo");
			},
			store: async () => {
				storeCalls += 1;
				return { list: async () => [] };
			},
		} as unknown as TeamWindow;
		registerCommands(pi, session, {
			team: {
				register: async () => {
					registrations += 1;
					return { ok: false, error: "must not register" };
				},
			} as never,
			teamGate: async () => gateRefusal(),
			defer: {} as never,
		});

		const rename = fakeCtx(process.cwd());
		await run("rename new-name", rename.ctx);
		expect(rename.notifications).toEqual([{ text: gateRefusal().replaceAll("`", ""), kind: "warning" }]);
		expect(registrations).toBe(0);

		const listing = fakeCtx(process.cwd());
		await run("", listing.ctx);
		expect(listing.notifications).toEqual([{ text: gateRefusal().replaceAll("`", ""), kind: "warning" }]);
		expect(storeCalls).toBe(0);
	});

	test("a successful leave reconciles tools before announcing the bar", async () => {
		const calls: string[] = [];
		const { pi, run } = fakeHost();
		const session = {
			who: async () => ({ id: "me", label: "gavin" }),
			store: async () => ({ list: async () => [] }),
			ownRoster: async () => [],
			now: () => 1_700_000_000_000,
			team: { last: () => undefined, record: () => {} },
		} as unknown as TeamWindow;
		registerCommands(pi, session, {
			leave: {
				unregister: async () => ({ ok: true, removed: true, record: { id: "me" }, released: [] }),
			} as never,
			sync: async () => {
				calls.push("sync");
			},
			announce: async () => {
				calls.push("announce");
			},
			teamGate: async () => gateRefusal(),
			defer: {} as never,
		});

		const leave = fakeCtx(process.cwd());
		await run("leave", leave.ctx);
		expect(calls).toEqual(["sync", "announce"]);
		expect(leave.notifications.at(-1)?.kind).toBe("info");
	});
});
