/**
 * The `/mails` board's bus: this session, two peers — one of them not listening and one whose
 * process is gone — three held paths, four waiting messages, and the inbox watch armed.
 *
 * Both marks the board can draw are here because the frame is what a reader learns them from: a
 * capture with three healthy rows would show neither. The unread mail is an `ask` for the same
 * reason: it is the one kind a person can answer from the board, so `Enter reply` is on the footer
 * the shot draws.
 *
 * The other three are the quiet kinds on purpose. A scope of one row would show the strip's `Mail 1`
 * as a remainder rather than a list; four rows say that a tab is a list that can scroll, and each
 * kind of notice a sender can write is on the picture the page shows.
 */

import type { BoardSnapshot } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/types.ts";
import { now } from "./shared.ts";

/** The board one frame of `/mails` draws. */
export const BUS_BOARD: BoardSnapshot = {
	status: {
		me: { id: "3f9a2c1b7d40", label: "billing-core" },
		onBus: true,
		watching: { armed: true, wake: false },
		sessions: [
			{
				id: "3f9a2c1b7d40",
				label: "billing-core",
				pid: 48213,
				cwd: "/home/u/repo/billing",
				repoRoot: "/home/u/repo/billing",
				mode: "tui",
				startedAt: now - 41 * 60_000,
				lastSeen: now - 2_000,
				unread: 1,
				state: "live",
				// The same watch the summary chip draws: one frame cannot say `you: watch on` and
				// `watch: not recorded` about one session.
				watching: { armed: true, wake: false },
			},
			{
				id: "8c14de60a2f1",
				label: "integrator",
				pid: 48240,
				cwd: "/home/u/repo/billing",
				repoRoot: "/home/u/repo/billing",
				mode: "tui",
				startedAt: now - 33 * 60_000,
				lastSeen: now - 4_000,
				unread: 0,
				state: "live",
				watching: { armed: false, wake: false },
			},
			{
				id: "a71f90c3e5b2",
				label: "verify-billing",
				pid: 48288,
				cwd: "/home/u/repo/billing",
				repoRoot: "/home/u/repo/billing",
				mode: "rpc",
				startedAt: now - 12 * 60_000,
				lastSeen: now - 9_000,
				unread: 1,
				state: "gone",
			},
		],
		claims: [
			{ path: "src/api", owner: "3f9a2c1b7d40", ownerLabel: "billing-core", at: now - 5 * 60_000 },
			{ path: "src/api/routes.ts", owner: "3f9a2c1b7d40", ownerLabel: "billing-core", at: now - 5 * 60_000 },
			{ path: "src/db", owner: "8c14de60a2f1", ownerLabel: "integrator", at: now - 3 * 60_000 },
		],
		// Mail whose recipient's record is gone: the Store tab's rows, and the cell on Sessions that
		// points at them. One frame has to show both halves of that sentence.
		unaccounted: {
			count: 1,
			messages: [
				{
					message: {
						id: "1796031200000-1f4e9c2a",
						from: "a71f90c3e5b2",
						fromLabel: "verify-billing",
						to: "a71f90c3e5b2",
						toLabel: "verify-billing",
						kind: "handoff",
						text: "suite is green on the idempotency header; the 409 path is yours",
						at: now - 26 * 60 * 60_000,
					},
					at: now - 26 * 60 * 60_000,
				},
			],
		},
	},
	messages: [
		{
			id: "1-a",
			from: "8c14de60a2f1",
			fromLabel: "integrator",
			to: "3f9a2c1b7d40",
			toLabel: "billing-core",
			kind: "ask",
			text: "is POST /orders free on src/api for the idempotencyKey header?",
			paths: ["src/api"],
			at: now - 21 * 60_000,
		},
		{
			id: "1-b",
			from: "a71f90c3e5b2",
			fromLabel: "verify-billing",
			to: "3f9a2c1b7d40",
			toLabel: "billing-core",
			kind: "event",
			text: "the idempotency suite is green on main, so src/db is free before 18:00",
			at: now - 11 * 60_000,
		},
		{
			id: "1-c",
			from: "8c14de60a2f1",
			fromLabel: "integrator",
			to: "3f9a2c1b7d40",
			toLabel: "billing-core",
			kind: "message",
			text: "the 409 path wants the header echoed back, and not a second key",
			paths: ["src/api/routes.ts"],
			at: now - 14 * 60_000,
		},
		{
			id: "1-d",
			from: "8c14de60a2f1",
			fromLabel: "integrator",
			to: "3f9a2c1b7d40",
			toLabel: "billing-core",
			kind: "event",
			text: "billing-web shipped 0.34.0, so the header is live in staging",
			at: now - 2 * 60_000,
		},
	],
};
