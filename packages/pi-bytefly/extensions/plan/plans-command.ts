/**
 * The `/plans` door: the list, and nothing else (one job).
 *
 * The command takes no words — a bare `/plans` opens the store screen in the TUI and prints the
 * same facts as one notice elsewhere — so every verb a person has is a key on that screen:
 * `Enter` reads a plan, `d` deletes one, and `s`/`S` sweep. A typed word is refused rather than
 * guessed at, because a word is data the screen owns and the command would only spell it twice.
 *
 * The screen takes the dock to itself while it is open, like the other list screens, because it
 * shares the editor slot with the goal and todo rails. A read opened from it runs after the screen
 * closes — so the input focus is free again — and it returns to the list on the lane and row it was
 * opened from, because the list is where a reader compares plans rather than a door they leave by.
 * Enter asks for the read surface once per session (terminal or browser page), remembers it, and `v`
 * asks again; a dismissal takes the terminal the reader is already in.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { PlanState } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { PlanIndexComponent } from "./plan-index.ts";
import type { PlanSummary } from "./plans.ts";
import type { PlanRuntime } from "./runtime.ts";
import type { StoreDoor } from "./store-actions.ts";
import type { PlanWebReview } from "./web/server.ts";
import { askViewSurface } from "./surface-choice.ts";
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
	const moved = runtime.takeNotice();
	if (moved) ctx.ui.notify(moved, "info");
	const summarise = (): Promise<PlanSummary[]> => runtime.plans.index(ctx.cwd);
	// The loop's copy of the walk: `r` on the screen replaces it, so a list re-mounted after a read
	// draws the rows the reader last saw rather than the ones the command started with.
	let summaries = await summarise();

	if (ctx.mode !== "tui") {
		const { formatPlanIndex } = await import("./plan-index.ts");
		ctx.ui.notify(formatPlanIndex(summaries, dir), "info");
		return;
	}

	const { withRailsSuppressed } = await import("@gavin-hu/pi-bytefly/lib/host/rails.ts");
	const { PlanIndexComponent: Screen } = await import("./plan-index.ts");
	// What a key does to the store loads with the screen, not with the command: a registration that
	// carried the sweep would pay for a surface this session may never open.
	const { removePlan, sweepAnswer, viewPlan, viewPlanInTerminal } = await import("./store-actions.ts");
	// The slot, resolved where the screen is mounted: the registration graph pays for nothing.
	const { dockSlot } = await import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");

	// One plan open at a time, and the list is what a read returns to: its lane and its row are
	// carried back into the next mount, so returning is returning rather than landing on row one.
	let lane: PlanState | undefined;
	let startAt: string | undefined;
	for (;;) {
		let selected: PlanSummary | undefined;
		let chooseView = false;
		await withRailsSuppressed(pi, () =>
			ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
				const component: PlanIndexComponent = new Screen({
					summaries,
					dir,
					...(lane === undefined ? {} : { lane }),
					...(startAt === undefined ? {} : { startAt }),
					viewSurface: runtime.viewSurface() ?? "terminal",
					theme,
					onDelete: async (summary) => {
						const plan = await runtime.plans.read(ctx.cwd, summary.path);
						if (!plan) {
							const { sanitizeLine } = await import("@gavin-hu/pi-bytefly/lib/base/text.ts");
							return { refused: `No plan at ${sanitizeLine(summary.relativePath)}; it moved since the list.` };
						}
						return removePlan(door, plan);
					},
					onSweep: (scope) => sweepAnswer(door, scope),
					onChooseView: () => {
						chooseView = true;
						done();
					},
					onSelect: (summary) => {
						selected = summary;
						done();
					},
					onClose: () => done(),
					reload: async () => {
						summaries = await summarise();
						return summaries;
					},
					requestRender: () => tui.requestRender(),
					viewportRows: () => dockSlot(tui.terminal?.rows),
				});
				return component;
			}),
		);
		if (chooseView) {
			runtime.rememberViewSurface(await askViewSurface(ctx));
			continue;
		}
		if (!selected) return;
		lane = selected.state;
		startAt = selected.relativePath;
		const plan = await runtime.plans.read(ctx.cwd, selected.path);
		if (!plan) {
			const { sanitizeLine } = await import("@gavin-hu/pi-bytefly/lib/base/text.ts");
			ctx.ui.notify(`No plan at ${sanitizeLine(selected.relativePath)}; it moved since the list.`, "warning");
			continue;
		}
		let surface = runtime.viewSurface();
		if (surface === undefined) {
			surface = await askViewSurface(ctx);
			runtime.rememberViewSurface(surface);
		}
		if (surface === "browser") await viewPlan(door, plan);
		else await viewPlanInTerminal(door, plan);
	}
}

export function registerPlansCommand(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	web: PlanWebReview = createLazyPlanWebReview(
		{ read: runtime.plans.read, saveFeedback: runtime.ledger.saveFeedback },
		NO_SERVER_DEPS,
	),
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
