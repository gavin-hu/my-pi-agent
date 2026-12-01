/**
 * The `/plans` door: the plan store as four words, and the listing each mode can use (one job).
 *
 * The mode is `/plan`'s (`commands.ts`); this is the objects — the files under
 * `~/.pi/agent/repos/<id>/plans/`. Bare opens the index in the TUI and prints the same facts as
 * one notice elsewhere, so a turn with no screen still has a door. One `PLANS_WORDS` table
 * carries each word's spelling, its argument, its sentence and its `run`, so the usage line in
 * the description, the completer and the parser cannot spell the vocabulary three ways.
 *
 * A plan is named the way the listing prints it: the file's stem, or a path inside the store —
 * `PlanStore.read` decides containment, so a name outside it reads as missing. A wrong name is
 * refused with the store's path and never guessed at, because two plans can share a stamp.
 *
 * A delete is refused by the three facts that make it a loss: a card records the plan, the board
 * beside the store cannot be read, or a browser tab is reviewing it. The card read is `prune`'s
 * own, so the verb and the sweep cannot disagree about which plan a card owns.
 */

import { basename } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isRemoteTurn } from "../../lib/interaction.ts";
import type { PlanStore, PlanSummary, StoredPlan } from "./plans.ts";
import type { PlanDeleteOutcome } from "./plan-index.ts";
import type { PlanRuntime } from "./runtime.ts";
import type { PlanWebReview } from "./web.ts";
import { createLazyPlanWebReview, NO_SERVER_DEPS } from "./web-lazy.ts";

/** What a word is handed: the extension's runtime, the browser seam, and this turn's context. */
export interface PlansDoor {
	pi: ExtensionAPI;
	runtime: PlanRuntime;
	web: PlanWebReview;
	ctx: ExtensionContext;
}

/** One word of `/plans`: how it is spelled, what it takes, what it does, and how it runs. */
export interface PlansWord {
	word: string;
	/** The argument the usage line shows; absent when the word takes none. */
	argument?: string;
	run(door: PlansDoor, argument: string): Promise<void>;
}

/** `read <plan> | delete <plan> | prune [--dry-run] | path`, and the usage line built from it. */
export const PLANS_WORDS: readonly PlansWord[] = [
	{ word: "read", argument: "<plan>", run: runRead },
	{ word: "delete", argument: "<plan>", run: runDelete },
	{ word: "prune", argument: "[--dry-run]", run: runPrune },
	{ word: "path", run: runPath },
];

/** The command's one-line usage, spelled from the table. */
export function plansUsage(): string {
	const words = PLANS_WORDS.map((row) => (row.argument === undefined ? row.word : `${row.word} ${row.argument}`));
	return `/plans [${words.join(" | ")}]`;
}

/** The first word only: an argument is a plan's name, which is data and refuses when it is wrong. */
export function completePlansArg(prefix: string): Array<{ value: string; label: string }> | null {
	const text = prefix.trimStart().toLowerCase();
	if (/\s/.test(text)) return null;
	const words = PLANS_WORDS.filter((row) => row.word.startsWith(text));
	return words.length > 0 ? words.map((row) => ({ value: row.word, label: row.word })) : null;
}

/** The words a refusal lists, so a mistyped line is corrected rather than sent as a plan name. */
function wordHelp(): string {
	const words = PLANS_WORDS.map((row) => row.word);
	return words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")}, or ${words[words.length - 1]}`;
}

/**
 * The store's directory as a sentence shows it, sanitized. `lib/format` loads here rather than with
 * the command, because registration must not pay for a refusal nobody typed.
 */
async function storeForSentence(plans: PlanStore, cwd: string): Promise<string> {
	const { sanitizeLine, shortenPath } = await import("../../lib/format.ts");
	return sanitizeLine(shortenPath(await plans.dirFor(cwd)));
}

/**
 * The plan a word's argument names, with the store's path in the refusal.
 *
 * `PlanStore.read` is the containment rule: a stem, a store-relative name, a `~/…` form and an
 * absolute path inside the store all resolve, and anything else reads as missing.
 */
async function planNamed(plans: PlanStore, ctx: ExtensionContext, argument: string): Promise<StoredPlan | undefined> {
	const plan = await plans.read(ctx.cwd, argument);
	if (plan) return plan;
	const { sanitizeLine } = await import("../../lib/format.ts");
	ctx.ui.notify(`No plan named "${sanitizeLine(argument)}" in ${await storeForSentence(plans, ctx.cwd)}.`, "warning");
	return undefined;
}

/** Open one plan's read-only page; a remote turn has no browser, so it names the file instead. */
async function viewPlan(door: PlansDoor, plan: StoredPlan): Promise<void> {
	const { ctx, web } = door;
	if (isRemoteTurn(ctx)) {
		ctx.ui.notify(`The plan view needs a browser on this machine; the file is ${plan.relativePath}.`, "warning");
		return;
	}
	const session = await web
		.start(ctx.cwd, plan, {
			mode: "view",
			// A view is still a page in a browser: the reason a tab did not come is the one fact
			// the opened notice cannot carry, so it is said where the person is waiting.
			onOpenFailure: (reason, url) =>
				ctx.ui.notify(`Plan view: could not open the browser (${reason}) — open ${url}`, "warning"),
		})
		.catch(() => undefined);
	if (!session) {
		ctx.ui.notify("Plan view: could not start the browser server.", "error");
		return;
	}
	ctx.ui.notify(`Plan view: opened ${session.url}`, "info");
}

async function runRead(door: PlansDoor, argument: string): Promise<void> {
	const plan = await planNamed(door.runtime.plans, door.ctx, argument);
	if (!plan) return;
	await viewPlan(door, plan);
}

/**
 * Why this plan may not be deleted, or undefined when it may.
 *
 * A card's plan is the artifact its card executes against, and `prune` already refuses to remove
 * one — this asks the same read rather than a second rule. A board it cannot read is the same
 * answer for the same reason: a protection set that quietly shrank is how a live plan is lost.
 */
async function deleteRefusal(door: PlansDoor, plan: StoredPlan, name: string): Promise<string | undefined> {
	const dir = await door.runtime.plans.dirFor(door.ctx.cwd);
	const { cardRecordedPlans } = await import("./prune.ts");
	const recorded = await cardRecordedPlans(dir);
	if (recorded === undefined) return `${name} stays: the board beside the store could not be read.`;
	const card = recorded.get(name);
	if (card !== undefined) return `${name} is recorded on card #${card}; edit the card before deleting its plan.`;
	if (door.web.current()?.path === plan.path) return `${name} stays: its review is open in a browser tab.`;
	return undefined;
}

/**
 * The store's own removal, with the questions both a typed `delete` and the screen's `d` owe it.
 *
 * One body, so the two doors cannot refuse different plans: the card, the unreadable board and
 * the open review are decided here, and the answers are the sentences a person reads.
 */
async function removePlan(door: PlansDoor, plan: StoredPlan): Promise<PlanDeleteOutcome> {
	const name = basename(plan.path);
	const refused = await deleteRefusal(door, plan, name);
	if (refused !== undefined) return { refused };
	const removed = await door.runtime.plans.remove(door.ctx.cwd, plan.path);
	return removed === undefined ? { refused: `${name} was already gone.` } : { removed: removed.revisions };
}

async function runDelete(door: PlansDoor, argument: string): Promise<void> {
	const { ctx, runtime } = door;
	const plan = await planNamed(runtime.plans, ctx, argument);
	if (!plan) return;
	const outcome = await removePlan(door, plan);
	if ("refused" in outcome) {
		ctx.ui.notify(outcome.refused, "warning");
		return;
	}
	const name = basename(plan.path);
	if (outcome.removed === 0) {
		ctx.ui.notify(`Removed ${name}.`, "info");
		return;
	}
	const revisions = outcome.removed === 1 ? "1 revision" : `${outcome.removed} revisions`;
	ctx.ui.notify(`Removed ${name} and ${revisions}.`, "info");
}

async function runPrune(door: PlansDoor, argument: string): Promise<void> {
	const words = argument.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.some((word) => word !== "--dry-run")) {
		door.ctx.ui.notify("/plans prune takes --dry-run and nothing else.", "warning");
		return;
	}
	const dryRun = words.includes("--dry-run");
	const { pruneAll, pruneText } = await import("./prune.ts");
	const report = await pruneAll(door.pi, door.ctx.cwd, { dryRun });
	door.ctx.ui.notify(pruneText(report, dryRun), "info");
}

async function runPath(door: PlansDoor): Promise<void> {
	const dir = await door.runtime.plans.dirFor(door.ctx.cwd);
	const { sanitizeLine, shortenPath } = await import("../../lib/format.ts");
	door.ctx.ui.notify(`Plans live in ${sanitizeLine(shortenPath(dir))}.`, "info");
}

/**
 * Bare `/plans`: the index screen in the TUI, and the same facts as one notice elsewhere.
 *
 * The screen takes the dock to itself while it is open, like the other list screens, because it
 * shares the editor slot with the goal and todo rails. A view opened from it runs after the
 * screen closes, so the input focus is free again.
 */
async function openStore(door: PlansDoor): Promise<void> {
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
	const { withRailsSuppressed } = await import("../../lib/rails.ts");
	const { PlanIndexComponent } = await import("./plan-index.ts");
	// The card that records a plan is why `d` refuses it, so the row says so before the key is
	// pressed. `undefined` is a board that could not be read: the row marks nothing, and the
	// delete still refuses it through `removePlan`'s own read.
	const { cardRecordedPlans } = await import("./prune.ts");
	const cards = await cardRecordedPlans(dir).catch(() => undefined);
	await withRailsSuppressed(pi, () =>
		ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
			const component = new PlanIndexComponent({
				summaries,
				dir,
				cards,
				theme,
				onDelete: async (summary) => {
					const plan = await runtime.plans.read(ctx.cwd, summary.path);
					if (!plan) {
						const { sanitizeLine } = await import("../../lib/format.ts");
						return { refused: `No plan at ${sanitizeLine(summary.relativePath)}; it moved since the list.` };
					}
					return removePlan(door, plan);
				},
				onSelect: (summary) => {
					selected = summary;
					done();
				},
				onClose: () => done(),
				reload: summarise,
				requestRender: () => tui.requestRender(),
				viewportRows: () => tui.terminal?.rows,
			});
			return component;
		}),
	);
	if (!selected) return;
	const plan = await runtime.plans.read(ctx.cwd, selected.path);
	if (!plan) {
		const { sanitizeLine } = await import("../../lib/format.ts");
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
		description: `Manage the stored plans: ${plansUsage()}`,
		getArgumentCompletions: (prefix) => completePlansArg(prefix),
		handler: async (args, ctx) => {
			const door: PlansDoor = { pi, runtime, web, ctx };
			const prompt = args.trim();
			if (!prompt) {
				await openStore(door);
				return;
			}
			const [first = "", ...rest] = prompt.split(/\s+/);
			const argument = rest.join(" ");
			const entry = PLANS_WORDS.find((row) => row.word === first.toLowerCase());
			if (!entry) {
				ctx.ui.notify(`/plans takes ${wordHelp()}; bare opens the list.`, "warning");
				return;
			}
			if (entry.argument === undefined && argument !== "") {
				ctx.ui.notify(`/plans ${entry.word} takes no argument.`, "warning");
				return;
			}
			if (entry.argument !== undefined && argument === "") {
				ctx.ui.notify(`/plans ${entry.word} takes ${entry.argument}.`, "warning");
				return;
			}
			await entry.run(door, argument);
		},
	});
}
