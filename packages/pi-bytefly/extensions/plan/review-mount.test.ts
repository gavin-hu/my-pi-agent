/**
 * Where a browser page's prefix comes from, and what happens to it when the start fails.
 *
 * A page binds no socket of its own: it asks `serve` for a prefix on the session's one
 * server, and the spec it asks with carries the Pi session's id. `serve` keys the socket,
 * the remembered port, and the pin by that id, and draws the port chip in the context it
 * filed with it, so an id the session did not give it is a port nobody names.
 *
 * The shipped door — `/plans`'s read, whose `w` opens the page — is driven with the mount
 * substituted: the refusal stops the start before it would bind a socket or open a browser, and
 * the reason it refused is what the person reads.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import planMode from "./index.ts";
import { createPlanStore, type PlanStore } from "./plans.ts";
import { PLAN_TOOL } from "./runtime.ts";
import { createPlanWebReview } from "./web.ts";
import type { HttpMount, MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { withAgentDir } from "../../../../test/helpers/env.ts";
import { emitCollect as emit } from "../../../../test/helpers/fakes.ts";
import { makePlanPi, planCtx, planDeferred } from "../../../../test/helpers/fixtures/plan.ts";

describe("the review's mount", () => {
	test("asks for its prefix under the session's own id, and names what serve answered", async () => {
		await withAgentDir(async () => {
			const fakePi = makePlanPi({ active: ["read", PLAN_TOOL] });
			const { ctx, notifications } = planCtx({ cwd: "/repo", sessionId: "sess-review", mode: "tui" });
			const dir = await createPlanStore(fakePi.pi, { deferred: planDeferred() }).dirFor(ctx.cwd);
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, "2026-10-08-1530-demo.md"), "# Plan\n\n## Steps\n- [ ] one\n");
			const specs: MountSpec[] = [];
			planMode(fakePi.pi, {
				mount: async (spec) => {
					specs.push(spec);
					return { kind: "refused", reason: "no server in a test" };
				},
			});
			await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);
			// The list's Enter opens the read on the terminal; `w` on the read asks for the page, which is
			// the only door left that mounts a server. The third mount is the list the read returned to,
			// and it presses nothing, so the command ends there rather than reading again.
			let mounts = 0;
			ctx.ui.custom = async (
				factory: (tui: unknown, theme: unknown, keys: unknown, done: () => void) => { handleInput(data: string): void },
			) => {
				const component = factory(
					{ requestRender: () => {}, terminal: { rows: 24, columns: 80 } },
					ctx.ui.theme,
					{},
					() => {},
				);
				if (mounts === 0) component.handleInput("\r");
				else if (mounts === 1) component.handleInput("w");
				mounts += 1;
				return undefined;
			};

			await fakePi.commands.get("plans")?.handler("", ctx);

			expect(specs.map((spec) => spec.session)).toEqual(["sess-review"]);
			// The refusal is serve's own sentence: the view says why, instead of one line naming nothing.
			expect(notifications).toContain("Plan view: the browser server did not start (no server in a test).");
		});
	});

	test("answers a refused mount as a value, not a rejection", async () => {
		// The seam's contract: a refusal is the arm a caller narrows, so no `catch` stands between
		// serve's sentence and the person who reads it.
		const review = createPlanWebReview(storeOf(plan), {
			open: () => {},
			mount: async () => ({ kind: "refused", reason: "no server here" }),
			session: () => "s1",
		});

		expect(await review.start("/repo", plan)).toEqual({ kind: "refused", reason: "no server here" });
	});

	test("gives the prefix back when the start throws after the mount", async () => {
		// A page that failed halfway holds the session's port and a poll ticker until the process
		// ends, and every later attempt is refused as already served: the start releases what it took.
		const released: number[] = [];
		const mount: HttpMount = {
			base: "/plan/abcd1234",
			origin: "http://127.0.0.1:4781",
			port: 4781,
			release: async () => {
				released.push(1);
			},
		};
		const review = createPlanWebReview(storeOf(plan), {
			open: () => {},
			token: () => "tok",
			mount: async () => ({ kind: "mounted", mount }),
			session: () => "s1",
			// The poll ticker is armed after the mount, so a throw here is the one a page leaves behind.
			tick: () => {
				throw new Error("no ticker");
			},
		});

		await expect(review.start("/repo", plan)).rejects.toThrow("no ticker");
		expect(released).toEqual([1]);
	});
});

const plan = {
	path: "/plans/2026-10-08-1530-demo.md",
	relativePath: "2026-10-08-1530-demo.md",
	content: "# Plan\n\n## Steps\n- [ ] one\n",
	bytes: 28,
};

/**
 * A store holding one plan and changing nothing: the start under test throws before the review
 * renders a page, so `read` is the only door it reaches.
 */
function storeOf(only: typeof plan): PlanStore {
	return { read: async () => only } as unknown as PlanStore;
}
