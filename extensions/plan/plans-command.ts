/**
 * The `/plans` door: the list, and nothing else (one job).
 *
 * The command takes no words — a bare `/plans` opens the store screen in the TUI and prints the
 * same facts as one notice elsewhere — so every verb a person has is a key on that screen:
 * `Enter` reads a plan, `d` deletes one, and `s`/`S` sweep. A typed word is refused rather than
 * guessed at, because a word is data the screen owns and the command would only spell it twice.
 *
 * The screen takes the dock to itself while it is open, like the other list screens, because it
 * shares the editor slot with the goal and todo rails. A view opened from it runs after the
 * screen closes, so the input focus is free again.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { PlanIndexComponent } from "./plan-index.ts";
import type { PlanSummary } from "./plans.ts";
import type { PlanRuntime } from "./runtime.ts";
import type { StoreDoor } from "./store-actions.ts";
import type { PlanWebReview } from "./web.ts";
import { createLazyPlanWebReview, NO_SERVER_DEPS } from "./web/web-lazy.ts";

/** The one sentence a typed word gets: where the verb it wanted actually lives. */
const NO_WORDS = "/plans takes no words — the list is the screen.";

/**
 * `/plans`: the index screen in the TUI, and the same facts as one notice elsewhere.
 */
async function openStore(door: StoreDoor): Promise<void> {
	const { pi, runtime, ctx } = door;
	const dir = await runtime.plans.dirFor(ctx.cwd);
	// A store an older version kept in the checkout was just moved in; the list is where a
	// person notices their plans are somewhere else.
	const moved = runtime.plans.takeNotice();
	if (moved) ctx.ui.notify(moved, "info");
	const summarise = (): Promise<PlanSummary[]> => runtime.plans.index(ctx.cwd);
	const summaries = await summarise();

	if (ctx.mode !== "tui") {
		const { formatPlanIndex } = await import("./plan-index.ts");
		ctx.ui.notify(formatPlanIndex(summaries, dir), "info");
		return;
	}

	let selected: PlanSummary | undefined;
	const { withRailsSuppressed } = await import("../../lib/kernel/host/rails.ts");
	const { PlanIndexComponent: Screen } = await import("./plan-index.ts");
	// What a key does to the store loads with the screen, not with the command: a registration that
	// carried the sweep would pay for a surface this session may never open.
	const { removePlan, sweepAnswer, viewPlan } = await import("./store-actions.ts");
	// The slot, resolved where the screen is mounted: the registration graph pays for nothing.
	const { dockSlot } = await import("../../lib/surface/tui/frame.ts");
	await withRailsSuppressed(pi, () =>
		ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
			const component: PlanIndexComponent = new Screen({
				summaries,
				dir,
				theme,
				onDelete: async (summary) => {
					const plan = await runtime.plans.read(ctx.cwd, summary.path);
					if (!plan) {
						const { sanitizeLine } = await import("../../lib/kernel/core/text.ts");
						return { refused: `No plan at ${sanitizeLine(summary.relativePath)}; it moved since the list.` };
					}
					return removePlan(door, plan);
				},
				onSweep: (scope) => sweepAnswer(door, scope),
				onSelect: (summary) => {
					selected = summary;
					done();
				},
				onClose: () => done(),
				reload: summarise,
				requestRender: () => tui.requestRender(),
				viewportRows: () => dockSlot(tui.terminal?.rows),
			});
			return component;
		}),
	);
	if (!selected) return;
	const plan = await runtime.plans.read(ctx.cwd, selected.path);
	if (!plan) {
		const { sanitizeLine } = await import("../../lib/kernel/core/text.ts");
		ctx.ui.notify(`No plan at ${sanitizeLine(selected.relativePath)}; it moved since the list.`, "warning");
		return;
	}
	await viewPlan(door, plan);
}

export function registerPlansCommand(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	web: PlanWebReview = createLazyPlanWebReview(runtime.plans, NO_SERVER_DEPS),
): void {
	pi.registerCommand("plans", {
		description: "Manage the stored plans: /plans opens the list.",
		handler: async (args: string, ctx: ExtensionContext) => {
			if (args.trim() !== "") {
				ctx.ui.notify(NO_WORDS, "warning");
				return;
			}
			await openStore({ pi, runtime, web, ctx });
		},
	});
}
