/**
 * The one-shot peer offer: a live peer on a TUI session this side of the team asks once; joining
 * uses the shared free name and records the standing, staying solo and headless write nothing.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession } from "../session/roster.ts";
import * as teammate from "../roster/name.ts";
import { membershipAt } from "../roster/join.ts";
import type { Register } from "../session/client.ts";
import type { TeamWindow } from "./window.ts";
import { createPeerOffer, hasLivePeer } from "./offer.ts";

const NOW = 1_700_000_000_000;

function row(overrides: Partial<RosterSession> = {}): RosterSession {
	return { id: "peer", label: "sam", mode: "tui", lastSeen: NOW, mail: 0, ...overrides };
}

function meRow(): RosterSession {
	return { id: "me", label: "me", mode: "tui", lastSeen: NOW, mail: 0 };
}

function fakeSession(rows: RosterSession[]) {
	const recorded: unknown[] = [];
	const session = {
		team: { last: () => undefined, record: (value: unknown) => recorded.push(value) },
		ownRoster: async () => rows,
		now: () => NOW,
		who: async () => ({ id: "me" }),
		defer: {
			self: { get: async () => ({ sessionIdOf: () => "me" }) },
			join: {
				get: async () => ({
					membershipAt,
					namePool: async () => ({ worn: [], names: ["gavin"], retired: new Map(), mine: undefined }),
				}),
			},
			teammate: { get: async () => teammate },
		},
	} as unknown as TeamWindow;
	return { session, recorded };
}

function fakeRegister() {
	const calls: Array<{ wake?: boolean; details?: unknown }> = [];
	const register = {
		register: async (_ctx: ExtensionContext, input: { wake?: boolean; details?: unknown } = {}) => {
			calls.push(input);
			return {
				ok: true,
				record: { id: "me", label: "gavin", mode: "tui", lastSeen: NOW, mail: 0, details: input.details },
			};
		},
	} as unknown as Register;
	return { register, calls };
}

function fakeCtx(options: { mode?: string; hasUI?: boolean; choice?: string } = {}) {
	const notifications: string[] = [];
	const selections: Array<{ title: string; options: string[] }> = [];
	const ctx = {
		cwd: "/repo",
		mode: options.mode ?? "tui",
		hasUI: options.hasUI ?? true,
		ui: {
			select: async (title: string, opts: string[]) => {
				selections.push({ title, options: opts });
				return options.choice;
			},
			notify: (text: string) => {
				notifications.push(text);
			},
		},
	} as unknown as ExtensionContext;
	return { ctx, notifications, selections };
}

describe("hasLivePeer", () => {
	test("ignores empty rosters, this session's own rows and gone peers", () => {
		expect(hasLivePeer(undefined, NOW, { id: "me", pid: 1 })).toBe(false);
		expect(hasLivePeer([], NOW, { id: "me", pid: 1 })).toBe(false);
		expect(hasLivePeer([meRow()], NOW, { id: "me", pid: 1 })).toBe(false);
		expect(hasLivePeer([row({ pid: 9 })], NOW, { id: "me", pid: 1 }, { alive: () => true })).toBe(true);
		expect(hasLivePeer([row({ pid: 9 })], NOW, { id: "me", pid: 1 }, { alive: () => false })).toBe(false);
		expect(hasLivePeer([row()], NOW, { id: "me", pid: 1 })).toBe(true);
	});
});

describe("createPeerOffer", () => {
	test("asks once, joins under the first free name, records the standing and announces", async () => {
		const { session, recorded } = fakeSession([row()]);
		const { register, calls } = fakeRegister();
		const { ctx, notifications, selections } = fakeCtx({ choice: "Join the round as gavin" });
		let activated = 0;
		let announced = 0;
		const offer = createPeerOffer({
			session,
			team: register,
			activate: async () => {
				activated += 1;
			},
			announce: async () => {
				announced += 1;
			},
			pid: 1,
		});
		await offer.offer(ctx);
		expect(selections).toHaveLength(1);
		expect(selections[0]?.options).toEqual(["Join the round as gavin", "Stay solo"]);
		expect(calls).toEqual([{ wake: true, details: { team: { name: "gavin" } } }]);
		expect(recorded).toHaveLength(1);
		expect(activated).toBe(1);
		expect(announced).toBe(1);
		expect(notifications.at(-1)).toContain("Joined the round as gavin");

		await offer.offer(ctx);
		expect(selections).toHaveLength(1);
		expect(calls).toHaveLength(1);
	});

	test("stay solo writes nothing and does not ask again in the session", async () => {
		const { session, recorded } = fakeSession([row()]);
		const { register, calls } = fakeRegister();
		const { ctx, selections } = fakeCtx({ choice: "Stay solo" });
		const offer = createPeerOffer({ session, team: register, pid: 1 });
		await offer.offer(ctx);
		expect(selections).toHaveLength(1);
		expect(calls).toEqual([]);
		expect(recorded).toEqual([]);
		await offer.offer(ctx);
		expect(selections).toHaveLength(1);
	});

	test("waits for a live peer to appear, then asks once", async () => {
		const rows: RosterSession[] = [];
		const { session } = fakeSession(rows);
		const { register, calls } = fakeRegister();
		const { ctx, selections } = fakeCtx({ choice: "Stay solo" });
		const offer = createPeerOffer({ session, team: register, pid: 1 });
		await offer.offer(ctx);
		expect(selections).toEqual([]);
		rows.push(row());
		await offer.offer(ctx);
		expect(selections).toHaveLength(1);
		expect(calls).toEqual([]);
	});

	test("a bus that is not loaded never prompts", async () => {
		const off = fakeSession([row()]);
		const offRegister = fakeRegister();
		const offCtx = fakeCtx({ choice: "Join the round as gavin" });
		await createPeerOffer({
			session: off.session,
			team: offRegister.register,
			busLoaded: () => false,
			pid: 1,
		}).offer(offCtx.ctx);
		expect(offCtx.selections).toEqual([]);
		expect(offRegister.calls).toEqual([]);
	});

	test("headless and dead-peer paths never prompt", async () => {
		const headless = fakeSession([row()]);
		const headlessRegister = fakeRegister();
		const headlessCtx = fakeCtx({ mode: "print", choice: "Join the round as gavin" });
		await createPeerOffer({ session: headless.session, team: headlessRegister.register, pid: 1 }).offer(
			headlessCtx.ctx,
		);
		expect(headlessCtx.selections).toEqual([]);
		expect(headlessRegister.calls).toEqual([]);

		const dead = fakeSession([row({ pid: 9 })]);
		const deadRegister = fakeRegister();
		const deadCtx = fakeCtx({ choice: "Join the round as gavin" });
		await createPeerOffer({
			session: dead.session,
			team: deadRegister.register,
			pid: 1,
			seams: { alive: () => false },
		}).offer(deadCtx.ctx);
		expect(deadCtx.selections).toEqual([]);
		expect(deadRegister.calls).toEqual([]);
	});

	test("an existing membership asks nothing", async () => {
		const { session } = fakeSession([meRow(), row()]);
		const { register, calls } = fakeRegister();
		const { ctx, selections } = fakeCtx({ choice: "Join the round as gavin" });
		await createPeerOffer({ session, team: register, pid: 1 }).offer(ctx);
		expect(selections).toEqual([]);
		expect(calls).toEqual([]);
	});
});
