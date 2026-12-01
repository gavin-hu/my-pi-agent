/**
 * The `/plans` door: the words, the listing, and the three refusals a delete owes.
 *
 * The runtime and the browser are doubles, so nothing here writes a plan or opens a socket. The
 * one real read is the board that protects a plan, because that refusal names a card — a double
 * answering "not recorded" for every name would prove nothing about it.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CARD_VERSION } from "../../lib/workflow/card.ts";
import { tempDir, withAgentDir } from "../../test/helpers/env.ts";
import { billingCard } from "../../test/helpers/fixtures/board.ts";
import { makePlanPi, planCtx } from "../../test/helpers/fixtures/plan.ts";
import { fakePlanRuntime, type PlanCommandOptions } from "../../test/helpers/plan-command.ts";
import { remoteCtx } from "../../test/helpers/remote-ui.ts";
import type { PlanSummary, StoredPlan } from "./plans.ts";
import { completePlansArg, PLANS_WORDS, plansUsage, registerPlansCommand } from "./plans-command.ts";
import type { PlanReviewOptions, PlanReviewResult, PlanWebReview } from "./web.ts";

const PATH = "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md";

function plan(content = "- one"): StoredPlan {
	return {
		path: PATH,
		relativePath: "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md",
		content,
		bytes: content.length,
	};
}

const summaries: PlanSummary[] = [
	{
		path: "~/.pi/agent/plans/a1f9c02/2026-10-16-1030-add-rate-limiting.md",
		relativePath: "~/.pi/agent/plans/a1f9c02/2026-10-16-1030-add-rate-limiting.md",
		title: "Add rate limiting",
		modified: Date.UTC(2026, 9, 16, 10, 30),
		bytes: 512,
		steps: { done: 3, total: 7 },
	},
];

function fakeWeb(openPath?: string) {
	const started: StoredPlan[] = [];
	const starts: PlanReviewOptions[] = [];
	const closeCalls: number[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, candidate, options) => {
			started.push(candidate);
			starts.push(options ?? {});
			return {
				url: "http://127.0.0.1:1234/?token=tok",
				port: 1234,
				path: candidate.path,
				done: Promise.resolve({ status: "cancelled" } as PlanReviewResult),
				close: async () => {
					closeCalls.push(1);
				},
			};
		},
		// The tab a delete must not pull the file out from under; absent means nothing is open.
		current: () =>
			openPath === undefined
				? undefined
				: {
						url: "http://127.0.0.1:1234/?token=tok",
						port: 1234,
						path: openPath,
						done: Promise.resolve({ status: "cancelled" } as PlanReviewResult),
						close: async () => {},
					},
		share: async () => undefined,
		stopSharing: async () => undefined,
		shareState: () => undefined,
		closeAll: async () => {},
	};
	return { web, started, starts, closeCalls };
}

function setup(options: PlanCommandOptions = {}, openPath?: string) {
	const { runtime, readCalls, indexCalls, removeCalls } = fakePlanRuntime(options);
	const { web, started, starts } = fakeWeb(openPath);
	const pi = makePlanPi();
	registerPlansCommand(pi.pi, runtime, web);
	const { ctx, notifications } = planCtx({ cwd: "/repo" });
	const send = async (line: string, into = ctx): Promise<void> => {
		await pi.commands.get("plans")?.handler(line, into);
	};
	return { pi, ctx, notifications, runtime, readCalls, indexCalls, removeCalls, started, starts, send };
}

describe("the words", () => {
	test("the usage line, the completer and the parser read one table", () => {
		expect(plansUsage()).toBe("/plans [read <plan> | delete <plan> | prune [--dry-run] | path]");
		for (const row of PLANS_WORDS) {
			expect(plansUsage()).toContain(row.word);
			expect(completePlansArg(row.word.slice(0, 1))).toContainEqual({ value: row.word, label: row.word });
		}
		// A second word is a plan's name, which is data: the completer offers nothing for it.
		expect(completePlansArg("read ")).toBeNull();
		expect(completePlansArg("x")).toBeNull();
	});

	test("every word the table spells is a word the parser takes", async () => {
		await withAgentDir(async () => {
			for (const row of PLANS_WORDS) {
				const { notifications, send } = setup();
				await send(row.word);
				// Its own refusal, never the one for a word nothing takes.
				expect(notifications.at(-1), row.word).not.toContain("bare opens the list");
			}
		});
	});

	test("refuses a word the table does not spell, listing the ones it does", async () => {
		const { notifications, send, pi } = setup();

		await send("write the plan");

		expect(notifications.at(-1)).toBe("/plans takes read, delete, prune, or path; bare opens the list.");
		expect(pi.sentMessages).toEqual([]);
	});

	test("refuses an argument a word does not take, and a missing one it does", async () => {
		const { notifications, send } = setup();

		await send("path now");
		expect(notifications.at(-1)).toBe("/plans path takes no argument.");

		await send("delete");
		expect(notifications.at(-1)).toBe("/plans delete takes <plan>.");
	});
});

describe("the listing", () => {
	test("lists the plans directory as a notice outside the TUI", async () => {
		const { ctx, notifications, indexCalls, send } = setup({ summaries });

		await send("");

		expect(indexCalls).toEqual(["/repo"]);
		expect(notifications.at(-1)).toContain("Add rate limiting");
		expect(ctx.customCalls).toHaveLength(0);
	});

	test("opens the index in the TUI and reads the chosen plan", async () => {
		const { readCalls, started, starts, send } = setup({ file: plan(), summaries });
		const { ctx: tuiCtx, notifications } = planCtx({ mode: "tui", cwd: "/repo" });
		// The screen selects the first plan immediately, as Enter on a focused row does.
		tuiCtx.ui.custom = async (
			factory: (
				tui: unknown,
				theme: unknown,
				keys: unknown,
				done: () => void,
			) => {
				handleInput(data: string): void;
			},
		) => {
			const component = factory(
				{ requestRender: () => {}, terminal: { rows: 24, columns: 80 } },
				tuiCtx.ui.theme,
				{},
				() => {},
			);
			component.handleInput("\r");
			return undefined;
		};

		await send("", tuiCtx);

		expect(readCalls).toEqual([summaries[0]?.path]);
		expect({ started: started.length, mode: starts[0]?.mode }).toEqual({ started: 1, mode: "view" });
		expect(notifications.some((line) => line.includes("Plan view:"))).toBe(true);
	});

	test("hides the goal and todo rails while the index is open", async () => {
		const { pi, send } = setup({ summaries });
		const seen: unknown[] = [];
		pi.pi.events.on("my-pi-agent/rails-screen", (value: unknown) => seen.push(value));
		const { ctx: tuiCtx } = planCtx({ mode: "tui", cwd: "/repo" });
		tuiCtx.ui.custom = async () => undefined;

		await send("", tuiCtx);

		expect(seen).toEqual([true, false]);
	});
});

describe("read", () => {
	test("opens the plan's read-only page", async () => {
		const { notifications, started, starts, send } = setup({ file: plan() });

		await send(`read ${PATH}`);

		expect(started.map((entry) => entry.path)).toEqual([PATH]);
		expect(starts[0]?.mode).toBe("view");
		expect(notifications.at(-1)).toContain("Plan view: opened");
	});

	test("names the file on a remote turn, where there is no browser to drive", async () => {
		const { started, send } = setup({ file: plan() });
		const { ctx: remote, notifications } = remoteCtx({ cwd: "/repo" });

		await send(`read ${PATH}`, remote);

		expect(started).toEqual([]);
		expect(notifications.at(-1)).toContain("needs a browser on this machine");
		expect(notifications.at(-1)).toContain(PATH);
	});

	test("refuses a name the store does not hold, and says where the store is", async () => {
		const { notifications, send } = setup();

		await send("read 2026-13");

		expect(notifications.at(-1)).toBe('No plan named "2026-13" in ~/.pi/agent/plans/a1f9c02.');
	});
});

describe("delete", () => {
	test("removes the plan and counts the revisions that went with it", async () => {
		const { notifications, removeCalls, send } = setup({ file: plan(), revisions: 2 });

		await send(`delete ${PATH}`);

		expect(removeCalls).toEqual([PATH]);
		expect(notifications.at(-1)).toBe("Removed 2026-10-14-1600-demo.md and 2 revisions.");
	});

	test("refuses a plan a card records, naming the card", async () => {
		const root = tempDir("plans-delete-card-");
		const dir = join(root, "plans");
		mkdirSync(dir, { recursive: true });
		const file = plan();
		const card = billingCard({ planPath: basename(file.path) });
		mkdirSync(join(root, "board", "cards"), { recursive: true });
		writeFileSync(join(root, "board", "cards", "0004.json"), JSON.stringify({ ...card, v: CARD_VERSION }));
		const { notifications, removeCalls, send } = setup({ file, dir });

		await send(`delete ${PATH}`);

		expect(notifications.at(-1)).toContain(`card #${card.id}`);
		expect(removeCalls).toEqual([]);
	});

	test("refuses every plan when the board beside the store cannot be read", async () => {
		const root = tempDir("plans-delete-board-");
		const dir = join(root, "plans");
		mkdirSync(dir, { recursive: true });
		mkdirSync(join(root, "board", "cards"), { recursive: true });
		writeFileSync(join(root, "board", "cards", "0004.json"), "{ not json");
		const { notifications, removeCalls, send } = setup({ file: plan(), dir });

		await send(`delete ${PATH}`);

		expect(notifications.at(-1)).toContain("board beside the store could not be read");
		expect(removeCalls).toEqual([]);
	});

	test("refuses a plan whose review is open in a tab", async () => {
		const { notifications, removeCalls, send } = setup({ file: plan() }, PATH);

		await send(`delete ${PATH}`);

		expect(notifications.at(-1)).toContain("its review is open in a browser tab");
		expect(removeCalls).toEqual([]);
	});
});

describe("prune", () => {
	test("asks the sweep for a dry run, and says what it would remove", async () => {
		await withAgentDir(async () => {
			const { notifications, send } = setup();

			await send("prune --dry-run");

			expect(notifications.at(-1)).toContain("would remove");
		});
	});

	test("refuses a flag the sweep does not take", async () => {
		const { notifications, send } = setup();

		await send("prune --now");

		expect(notifications.at(-1)).toBe("/plans prune takes --dry-run and nothing else.");
	});
});

describe("path", () => {
	test("prints the store's directory", async () => {
		const { notifications, send } = setup();

		await send("path");

		expect(notifications.at(-1)).toBe("Plans live in ~/.pi/agent/plans/a1f9c02.");
	});
});
