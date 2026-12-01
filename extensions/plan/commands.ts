/**
 * The `/plan` command: the act, and nothing else (one job).
 *
 * A bare `/plan` toggles the mode; everything after it is a task, so there is no reserved word
 * and nothing to complete — the store it used to list and prune is `/plans`'
 * (`plans-command.ts`). A task always means "plan this": a branch that refuses the entry says
 * why and sends nothing, because a task sent into a mode that never came on would run with
 * write access.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { PlanRuntime } from "./runtime.ts";

// One line each way: the mode is already on the composer border and in the footer
// chip, and the read-only guarantee is the `enter` consent question's job (the tool
// result and `docs/extensions/plan.md` restate it), so a toggle does not scroll it.
const ENABLED_NOTICE = "Plan mode enabled — read-only until you approve or leave.";
const DISABLED_NOTICE = "Plan mode disabled — full access restored.";

/** Notice text for the current mode; shared by `/plan` and the toggle request. */
export function planModeNotice(enabled: boolean): string {
	return enabled ? ENABLED_NOTICE : DISABLED_NOTICE;
}

/**
 * Enter plan mode when needed, with the same notice `/plan <task>` shows, and answer whether the mode
 * is on afterwards.
 *
 * A branch that refuses the entry has already been told why by the runtime — the sentence is its own —
 * so this adds nothing to it. What the answer is for is the caller: a task sent into a mode that never
 * came on runs with write access, which is the door this returns `false` to close.
 */
function ensurePlanMode(runtime: PlanRuntime, ctx: ExtensionContext): boolean {
	if (runtime.isEnabled()) return true;
	if (runtime.enable(ctx) !== undefined) return false;
	ctx.ui.notify(ENABLED_NOTICE, "info");
	return true;
}

export function registerCommands(pi: ExtensionAPI, runtime: PlanRuntime): void {
	pi.registerCommand("plan", {
		description: "Take write access away and review a plan before it lands",
		handler: async (args, ctx) => {
			const prompt = args.trim();

			// No task: toggle, exactly like Shift+Tab. A refusal has already spoken, so the door
			// says nothing more — "disabled" after a refused entry would claim a change nobody made.
			if (!prompt) {
				const before = runtime.isEnabled();
				const after = runtime.toggle(ctx);
				if (after !== before) ctx.ui.notify(planModeNotice(after), "info");
				return;
			}

			if (!ensurePlanMode(runtime, ctx)) return;
			if (ctx.isIdle()) await pi.sendUserMessage(prompt);
			else await pi.sendUserMessage(prompt, { deliverAs: "followUp" });
		},
	});
}
