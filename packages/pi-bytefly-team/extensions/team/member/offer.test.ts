/**
 * The one-shot peer hint: a live peer on a TUI session this side of the team tells this session once
 * where `/team join` is; the hint writes nothing and headless or dead-peer paths never hint.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession } from "../session/roster.ts";
import * as teammate from "../roster/name.ts";
import { membershipAt } from "../roster/join.ts";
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
	test("tells a live peer once to run /team join and never writes membership", async () => {
		const { session, recorded } = fakeSession([row()]);
		const { ctx, notifications, selections } = fakeCtx();
		const offer = createPeerOffer({ session, pid: 1 });
		await offer.offer(ctx);
		expect(selections).toEqual([]);
		expect(notifications.at(-1)).toContain("/team join");
		expect(recorded).toEqual([]);

		await offer.offer(ctx);
		expect(notifications).toHaveLength(1);
	});

	test("waits for a live peer to appear, then tells once", async () => {
		const rows: RosterSession[] = [];
		const { session } = fakeSession(rows);
		const { ctx, notifications } = fakeCtx();
		const offer = createPeerOffer({ session, pid: 1 });
		await offer.offer(ctx);
		expect(notifications).toEqual([]);
		rows.push(row());
		await offer.offer(ctx);
		expect(notifications).toHaveLength(1);
	});

	test("a bus that is not loaded never hints", async () => {
		const off = fakeSession([row()]);
		const offCtx = fakeCtx();
		await createPeerOffer({
			session: off.session,
			busLoaded: () => false,
			pid: 1,
		}).offer(offCtx.ctx);
		expect(offCtx.notifications).toEqual([]);
	});

	test("headless and dead-peer paths never hint", async () => {
		const headless = fakeSession([row()]);
		const headlessCtx = fakeCtx({ mode: "print" });
		await createPeerOffer({ session: headless.session, pid: 1 }).offer(headlessCtx.ctx);
		expect(headlessCtx.notifications).toEqual([]);

		const dead = fakeSession([row({ pid: 9 })]);
		const deadCtx = fakeCtx();
		await createPeerOffer({
			session: dead.session,
			pid: 1,
			seams: { alive: () => false },
		}).offer(deadCtx.ctx);
		expect(deadCtx.notifications).toEqual([]);
	});

	test("an existing membership hints nothing", async () => {
		const { session } = fakeSession([meRow(), row()]);
		const { ctx, notifications } = fakeCtx();
		await createPeerOffer({ session, pid: 1 }).offer(ctx);
		expect(notifications).toEqual([]);
	});
});
