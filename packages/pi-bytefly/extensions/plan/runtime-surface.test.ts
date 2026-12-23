import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { createPlanRuntime, type PlanRuntime } from "./runtime.ts";

/** The runtime's surface memory needs only the registry, the branch, and a status sink. */
function runtimeFor(): { runtime: PlanRuntime; ctx: ExtensionContext } {
	let active: string[] = [];
	const pi = {
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			active = [...new Set(names)];
		},
		getAllTools: () => [],
		appendEntry: () => {},
		getFlag: () => false,
	} as unknown as ExtensionAPI;
	const ctx = {
		mode: "tui",
		cwd: "/repo",
		ui: { setStatus: () => {} },
		sessionManager: { getBranch: () => [] },
	} as unknown as ExtensionContext;
	return { runtime: createPlanRuntime(pi, { allows: () => true }), ctx };
}

describe("plan runtime surfaces", () => {
	test("remembers a review surface per plan path and a view surface for the session", () => {
		const { runtime } = runtimeFor();
		const one = resolve("/plans/one.md");
		const two = resolve("/plans/two.md");
		expect(runtime.reviewSurfaceFor(one)).toBeUndefined();
		runtime.rememberReviewSurface(one, "browser");
		runtime.rememberReviewSurface(two, "terminal");
		expect(runtime.reviewSurfaceFor(one)).toBe("browser");
		expect(runtime.reviewSurfaceFor(two)).toBe("terminal");
		expect(runtime.viewSurface()).toBeUndefined();
		runtime.rememberViewSurface("terminal");
		expect(runtime.viewSurface()).toBe("terminal");
	});

	test("leaving plan mode forgets both so a later run asks again", () => {
		const { runtime, ctx } = runtimeFor();
		runtime.enable(ctx);
		runtime.rememberReviewSurface(resolve("/plans/one.md"), "terminal");
		runtime.rememberViewSurface("browser");
		runtime.disable(ctx);
		expect(runtime.reviewSurfaceFor(resolve("/plans/one.md"))).toBeUndefined();
		expect(runtime.viewSurface()).toBeUndefined();
	});

	test("toggling plan mode off clears, and restoring an off branch clears", () => {
		const { runtime, ctx } = runtimeFor();
		runtime.toggle(ctx);
		runtime.rememberReviewSurface(resolve("/plans/one.md"), "browser");
		runtime.rememberViewSurface("browser");
		expect(runtime.toggle(ctx)).toBe(false);
		expect(runtime.reviewSurfaceFor(resolve("/plans/one.md"))).toBeUndefined();
		expect(runtime.viewSurface()).toBeUndefined();
		runtime.rememberReviewSurface(resolve("/plans/one.md"), "terminal");
		runtime.rememberViewSurface("terminal");
		runtime.restore(ctx);
		expect(runtime.reviewSurfaceFor(resolve("/plans/one.md"))).toBeUndefined();
		expect(runtime.viewSurface()).toBeUndefined();
	});
});
