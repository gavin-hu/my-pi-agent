/**
 * What a store verb does to the store, and the sentences its refusals are made of (one job).
 *
 * The screen owns the keyboard and the command owns the door; neither opens a file. So the three
 * things a person does to a store — opening a plan (on the terminal's reader, or its page), removing
 * one, and sweeping — live here, and both callers hand in the same `StoreDoor`: the screen's `d` and
 * `s` are these, and a typed verb cannot refuse a different plan from the one a key would.
 *
 * The store keeps no board fact: the reachability set a sweep owes is read by `prune.ts` from the
 * board beside the store, so this file passes on only the one fact it holds itself — a review still
 * open on a plan in a browser tab, which a delete refuses and a sweep now spares.
 */

import { basename } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { dialogLanguage, isRemoteTurn } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import type { PlanViewAction } from "./render/tui.ts";
import type { StoredPlan } from "./plans.ts";
import type { SweepScope } from "./prune.ts";
import type { PlanRuntime } from "./runtime.ts";
import type { PlanStart, PlanWebReview } from "./web/server.ts";

/** What a verb is handed: the extension's runtime, the browser seam, and this turn's context. */
export interface StoreDoor {
	pi: ExtensionAPI;
	runtime: PlanRuntime;
	web: PlanWebReview;
	ctx: ExtensionContext;
}

/**
 * What one sweep answers.
 *
 * A scope with something to take asks first — the question carries the counts the dry pass
 * decided, and `run` is that same pass acting — and a scope with nothing to take reports instead,
 * because a question whose only honest answer is `n` is noise.
 */
export type SweepAnswer = { question: string; run: () => Promise<string> } | { report: string };

/** What removing one plan did: how many files it took, or why it refused. */
export type PlanDeleteOutcome = { removed: number } | { refused: string };

/** Open one plan's read-only page; a remote turn has no browser, so it names the file instead. */
export async function viewPlan(door: StoreDoor, plan: StoredPlan): Promise<void> {
	const { ctx, web } = door;
	if (isRemoteTurn(ctx)) {
		ctx.ui.notify(`The plan view needs a browser on this machine; the file is ${plan.relativePath}.`, "warning");
		return;
	}
	let started: PlanStart;
	try {
		started = await web.start(ctx.cwd, plan, {
			mode: "view",
			language: dialogLanguage(ctx),
			// A view is still a page in a browser: the reason a tab did not come is the one fact
			// the opened notice cannot carry, so it is said where the person is waiting.
			onOpenFailure: (reason, url) =>
				ctx.ui.notify(`Plan view: could not open the browser (${reason}) — open ${url}`, "warning"),
		});
	} catch (error) {
		// A loader failure is a throw by nature and not a refusal, so it answers here rather than
		// through the refusal arm below.
		ctx.ui.notify(`Plan view: the browser server did not start (${messageOf(error)}).`, "error");
		return;
	}
	if (started.kind === "refused") {
		ctx.ui.notify(`Plan view: the browser server did not start (${started.reason}).`, "error");
		return;
	}
	ctx.ui.notify(`Plan view: opened ${started.session.url}`, "info");
}

/**
 * Open one plan on the terminal's own reader — the review screen with no key that signs.
 *
 * A read writes nothing, so it hands back no decision: the caller re-draws the list it came from and
 * the reader is where they were. The two ways out are the screen's, and one of them is the page this
 * function used to open unconditionally — `w` asks for it, so the browser stays a door and stops
 * being the only one. A session with no terminal gets the page, which is the reader it always had.
 */
export async function viewPlanInTerminal(door: StoreDoor, plan: StoredPlan): Promise<void> {
	const { ctx } = door;
	// A remote turn is a terminal session with nobody at it, and a session without a terminal has no
	// screen to draw: both get the page, which is the reader they always had.
	if (ctx.mode !== "tui" || isRemoteTurn(ctx)) {
		await viewPlan(door, plan);
		return;
	}
	// Both the renderer and the overlay options load with the read rather than with this module: a
	// session that only lists its plans pays for neither. Same reason the store's own verbs defer.
	const [{ PlanViewComponent }, { reviewModel }, { FULL_SCREEN_OVERLAY }] = await Promise.all([
		import("./render/tui.ts"),
		import("./review/model.ts"),
		import("@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts"),
	]);
	let chosen: PlanViewAction | undefined;
	await ctx.ui.custom<PlanViewAction | undefined>((tui, theme, _keybindings, done) => {
		chosen = undefined;
		return new PlanViewComponent({
			plan,
			theme,
			mode: "view",
			// No approval and no baseline: a store read is not a review, and it compares itself to
			// nothing — the change marks belong to the screen the plan was presented on.
			model: reviewModel({ content: plan.content }),
			onClose: (action) => {
				chosen = action;
				done(action);
			},
			requestRender: () => tui.requestRender(),
			// A full-screen overlay owns the terminal, so it takes the rows it draws in.
			viewportRows: () => tui.terminal?.rows,
		});
	}, FULL_SCREEN_OVERLAY);
	if (chosen === "browser") await viewPlan(door, plan);
}

/**
 * Why this plan may not be deleted, or undefined when it may.
 *
 * A review open on the plan is the one live thing a delete could leave stranded: the tab would
 * keep reading a file that is gone. Anything else the store can answer for itself.
 */
export function deleteRefusal(door: StoreDoor, plan: StoredPlan, name: string): string | undefined {
	if (door.web.openPaths().has(plan.path)) return `${name} stays: its review is open in a browser tab.`;
	return undefined;
}

/**
 * The store's own removal, with the questions both a typed `delete` and the screen's `d` owe it.
 *
 * One body, so the two doors cannot refuse different plans: the open review decides here, and the
 * answers below are the sentences a person reads.
 */
export async function removePlan(door: StoreDoor, plan: StoredPlan): Promise<PlanDeleteOutcome> {
	const name = basename(plan.path);
	const refused = deleteRefusal(door, plan, name);
	if (refused !== undefined) return { refused };
	const removed = await door.runtime.plans.remove(door.ctx.cwd, plan.path);
	return removed === undefined ? { refused: `${name} was already gone.` } : { removed: removed.revisions };
}

/**
 * Sweep, asked the way the screen asks: a dry pass answers the question, and `run` is the same
 * pass acting, so the counts a person read and the removal are one decision.
 *
 * One clock for both passes, or an age that fell between them would report a plan the second pass
 * no longer names.
 */
export async function sweepAnswer(door: StoreDoor, scope: SweepScope): Promise<SweepAnswer> {
	const nowMs = Date.now();
	// Every plan a tab is serving is spared the same way a delete spares it: a sweep and a `d` owe
	// the same open pages the same answering, and one set covers both passes of the question.
	const reviews = door.web.openPaths();
	const { pruneAll, pruneText, sweepOne, sweepQuestion } = await door.runtime.deferred.prune.get();
	if (scope === "machine") {
		const planned = await pruneAll(door.pi, door.ctx.cwd, { dryRun: true, nowMs, reviews });
		if (planned.removed === 0 && planned.orphanStores === 0) return { report: pruneText(planned, true) };
		return {
			question: sweepQuestion(planned, scope),
			run: async () => pruneText(await pruneAll(door.pi, door.ctx.cwd, { nowMs, reviews }), false),
		};
	}
	const { loadPlanConfig } = await door.runtime.deferred.planConfig.get();
	const config = loadPlanConfig(door.ctx.cwd);
	const dir = await door.runtime.plans.dirFor(door.ctx.cwd);
	const planned = await sweepOne(dir, { config, dryRun: true, nowMs, reviews, pi: door.pi });
	if (planned.removed === 0 && planned.orphanStores === 0) return { report: pruneText(planned, true) };
	return {
		question: sweepQuestion(planned, scope),
		run: async () => pruneText(await sweepOne(dir, { config, nowMs, reviews, pi: door.pi }), false),
	};
}
