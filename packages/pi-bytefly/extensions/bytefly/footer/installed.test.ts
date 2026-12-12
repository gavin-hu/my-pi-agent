/**
 * The footer's reads, as the installed bar wires them.
 *
 * One suite per capability rather than one per reader: what these cases check is the bar — the cwd cell
 * a frame derives from the context with nothing behind it, the counts the branch chip carries after a
 * settle, and the frame that costs neither a process — while the reader's own unit lives beside its
 * module (`tracking.test.ts`). Split out of `lifecycle.test.ts` when that suite passed its size bar.
 */

import { describe, expect, test } from "bun:test";
import { emit } from "../../../../../test/helpers/fakes.ts";
import { settleRead, withRegisteredFooter } from "../../../../../test/helpers/fixtures/footer.ts";

describe("the installed bar's off-frame reads", () => {
	test("draws the session's own directory, on a frame that reads nothing", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			// A fixture home, so the spelling is the same on every machine: `~/repo/project`.
			expect(h.render()[0]).toContain("~/repo/project");

			// The cwd is a field of the context, not a read: no seam, no process, no repaint asked for.
			const before = h.frames();
			h.render();
			h.render();
			expect(h.frames()).toBe(before);
		});
	});

	test("follows a session that moves inside a run, with no read and no repaint request", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			const before = h.frames();

			// Entering a worktree changes the directory inside a run; the next frame draws it.
			h.ctx.cwd = "/home/u/repo/project/.pi/worktrees/fix";
			await emit(h.pi, "turn_start", {}, h.ctx);
			await settleRead();

			expect(h.render()[0]).toContain("~/repo/project/.pi/worktrees/fix");
			// Nothing was held, so nothing had to be re-read: the move costs no frame of its own.
			expect(h.frames()).toBe(before);
		});
	});

	test("carries the upstream distance into the branch chip, and asks for it once", async () => {
		let reads = 0;
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("⎇ main +2");
				// A bar redraws on every keystroke; the counts it draws are what the last settle read.
				h.render();
				h.render();
				expect(reads).toBe(1);
			},
			{
				readTracking: async () => {
					reads += 1;
					return { ahead: 2, behind: 0 };
				},
			},
		);
	});

	test("re-reads where a run settles, so a commit made during it shows up", async () => {
		const distances = [
			{ ahead: 2, behind: 0 },
			{ ahead: 3, behind: 0 },
		];
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("⎇ main +2");
				const before = h.frames();

				await emit(h.pi, "agent_end", {}, h.ctx);
				await settleRead();

				expect(h.render()[0]).toContain("⎇ main +3");
				expect(h.frames()).toBeGreaterThan(before);
			},
			{ readTracking: async () => distances.shift() },
		);
	});

	test("forgets the counts at shutdown, so the next session reads its own", async () => {
		const distances = [
			{ ahead: 2, behind: 0 },
			{ ahead: 5, behind: 1 },
		];
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("⎇ main +2");

				await h.stop();
				await h.start();
				await settleRead();
				expect(h.render()[0]).toContain("⎇ main +5 −1");
			},
			{ readTracking: async () => distances.shift() },
		);
	});

	test("draws the next session's directory, because the previous one held nothing", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			expect(h.render()[0]).toContain("~/repo/project");

			await h.stop();
			h.ctx.cwd = "/home/u/repo/other";
			await h.start();
			await settleRead();
			expect(h.render()[0]).toContain("~/repo/other");
		});
	});
});
