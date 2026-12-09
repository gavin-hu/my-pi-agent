/**
 * The footer's off-frame reads, as the installed bar wires them.
 *
 * One suite per capability rather than one per reader: what these cases check is the bar — the cell the
 * repository fills on the first frame, the counts the branch chip carries after a settle, and the frame
 * that costs neither a process — while the readers' own units live beside their modules
 * (`project.test.ts`, `tracking.test.ts`). Split out of `lifecycle.test.ts` when that suite passed its
 * size bar.
 */

import { describe, expect, test } from "bun:test";
import { emit } from "../../../test/helpers/fakes.ts";
import { settleRead, withRegisteredFooter } from "../../../test/helpers/fixtures/footer.ts";

describe("the installed bar's off-frame reads", () => {
	test("names the repository row 1 opens with, and asks for it once rather than per frame", async () => {
		let reads = 0;
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("my-pi-agent");

				// A bar redraws on every keystroke, so what a frame does is read the word the session already
				// resolved: two more frames cost nothing.
				h.render();
				h.render();
				expect(reads).toBe(1);
			},
			{
				readProject: async () => {
					reads += 1;
					return "/Users/u/repo/my-pi-agent";
				},
			},
		);
	});

	test("reads the repository again when the session moves inside a run, and repaints once", async () => {
		const roots = ["/repo/alpha", "/repo/beta"];
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("alpha");
				const before = h.frames();

				h.ctx.cwd = "/repo/alpha/.pi/worktrees/fix";
				await emit(h.pi, "turn_start", {}, h.ctx);
				await settleRead();

				expect(h.render()[0]).toContain("beta");
				expect(h.frames()).toBeGreaterThan(before);
			},
			{ readProject: async () => roots.shift() },
		);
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

	test("forgets the repository at shutdown, so the next session reads its own", async () => {
		const roots = ["/repo/alpha", "/repo/beta"];
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render()[0]).toContain("alpha");

				await h.stop();
				await h.start();
				await settleRead();
				expect(h.render()[0]).toContain("beta");
			},
			{ readProject: async () => roots.shift() },
		);
	});
});
