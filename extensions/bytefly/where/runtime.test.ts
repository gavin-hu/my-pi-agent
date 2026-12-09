import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fakeTheme, makeFakePi } from "../../../test/helpers/fakes.ts";
import { announceRailChanged, withRailsSuppressed } from "../../../lib/host/rails.ts";
import { createWhereRuntime, type WhereDeps } from "./runtime.ts";
import { WIDGET_KEY } from "./widget.ts";

/** The main checkout's root, and the worktree a session can move into. */
const MAIN = "/home/u/repo/project";
const WORKTREE = "/home/u/repo/project/.pi/worktrees/fix";

/** What one `setWidget` call did: the factory set, or `undefined` for a removal. */
type Set = { key: string; factory: unknown };

/** A context double carrying only what the rail reads. */
function fakeCtx(mode = "tui"): ExtensionContext & { sets: Set[]; drawn(): string[] } {
	const sets: Set[] = [];
	const ctx = {
		mode,
		cwd: MAIN,
		ui: {
			theme: fakeTheme,
			setWidget: (key: string, factory: unknown) => sets.push({ key, factory }),
		},
	} as unknown as ExtensionContext & { sets: Set[]; drawn(): string[] };
	Object.defineProperty(ctx, "sets", { value: sets, enumerable: false });
	Object.defineProperty(ctx, "drawn", {
		value: (): string[] => {
			const last = sets.at(-1);
			if (!last || typeof last.factory !== "function") return [];
			const factory = last.factory as (tui: unknown, theme: unknown) => { render(width: number): string[] };
			return factory(undefined, fakeTheme).render(80);
		},
		enumerable: false,
	});
	return ctx;
}

/** A runtime over a resolver a case controls, with a `HOME` that shortens paths. */
function build(pi = makeFakePi().pi, deps: WhereDeps = {}) {
	const answers: Array<string | undefined | Error> = [];
	const asked: string[] = [];
	const runtime = createWhereRuntime(pi, {
		home: "/home/u",
		...deps,
		resolve: async (cwd) => {
			asked.push(cwd);
			const answer = answers.shift();
			if (answer instanceof Error) throw answer;
			return answer;
		},
	});
	return { runtime, answers, asked, pi };
}

describe("the where rail's lifecycle", () => {
	test("draws nothing at the checkout's root and says where it is in a worktree", async () => {
		const ctx = fakeCtx();
		const { runtime, answers } = build();
		answers.push(MAIN);
		await runtime.refresh(ctx);
		expect(ctx.drawn()).toEqual([]);

		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);
		expect(ctx.drawn().join("\n")).toContain("Where · ~/repo/project/.pi/worktrees/fix");
	});

	test("keeps its last anchor when the read fails, so the rail never blinks", async () => {
		const ctx = fakeCtx();
		const { runtime, answers } = build();
		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);
		const shown = ctx.drawn();

		answers.push(new Error("git is slow"));
		await runtime.refresh(ctx);
		expect(ctx.drawn()).toEqual(shown);
	});

	test("follows a session that leaves the worktree mid-run", async () => {
		// The move happens inside a run, so the anchor is re-read after it and the render
		// compares the live directory rather than the one the session started in.
		const ctx = fakeCtx();
		const { runtime, answers, asked } = build();
		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);
		expect(asked.at(-1)).toBe(WORKTREE);

		answers.push(MAIN);
		ctx.cwd = MAIN as typeof ctx.cwd;
		await runtime.refresh(ctx);
		expect(ctx.drawn()).toEqual([]);
	});

	test("hides behind a dock screen and comes back when the last one closes", async () => {
		const { runtime, answers, pi } = build();
		const ctx = fakeCtx();
		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);

		await withRailsSuppressed(pi, async () => {
			expect(ctx.sets.at(-1)?.key).toBe(WIDGET_KEY);
			expect(ctx.drawn()).toEqual([]);
		});
		expect(ctx.drawn().join("\n")).toContain("Where ·");
	});

	test("re-asserts itself when a rail above it moves, so the stack keeps its order", async () => {
		const { runtime, answers, pi } = build();
		const ctx = fakeCtx();
		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);
		const before = ctx.sets.length;

		announceRailChanged(pi, "todo");
		expect(ctx.sets.length).toBe(before + 1);
	});

	test("removes the widget on shutdown and forgets the context", async () => {
		const { runtime, answers } = build();
		const ctx = fakeCtx();
		answers.push(MAIN);
		ctx.cwd = WORKTREE as typeof ctx.cwd;
		await runtime.refresh(ctx);

		runtime.clear(ctx);
		expect(ctx.sets.at(-1)?.factory).toBeUndefined();
	});

	test("does nothing outside an interactive session", async () => {
		const { runtime, answers, asked } = build();
		const ctx = fakeCtx("print");
		answers.push(MAIN);
		await runtime.refresh(ctx);

		expect(asked).toEqual([]);
		expect(ctx.sets).toEqual([]);
	});
});
