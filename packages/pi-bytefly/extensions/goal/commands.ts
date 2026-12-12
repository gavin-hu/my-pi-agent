/**
 * `/goal` — the person's door to the session's one objective.
 *
 * Three reserved words and a sentence: `/goal <text>` records an objective and starts work,
 * `done` and `clear` finish or erase it, and `help` lists them. No verb opens a dialog and
 * none asks before recording — the rail shows the words, and typing them again is how a goal
 * is changed. Because no verb takes an argument, the grammar is one rule: a reserved word
 * matches only where it stands alone, so `/goal done the cache` is still an objective.
 *
 * The command does not produce a tool result, so a goal it records is persisted as a `goal`
 * custom entry (`pi.appendEntry`) and follows the session branch.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatGoalNotice, formatGoalText, GOAL_HELP } from "./format.ts";
import { openTodoCount } from "./open-todos.ts";
import { recordGoal } from "./record.ts";
import type { GoalRuntime } from "./runtime.ts";
import { normalizeGoal } from "./schema.ts";
import type { Goal } from "./types.ts";

/**
 * One reserved `/goal` word. None takes an argument: a word followed by anything is the
 * start of an objective, not a malformed verb.
 */
export interface GoalVerb {
	word: string;
	kind: "usage" | "clear" | "done";
}

/**
 * The single list behind the parser, the completions, and the help text, so a new verb
 * cannot land in one of them and be missing from another.
 */
export const GOAL_VERBS: readonly GoalVerb[] = [
	{ word: "done", kind: "done" },
	{ word: "clear", kind: "clear" },
	{ word: "help", kind: "usage" },
];

/** Completion values: one word each, so a completion never needs a trailing space. */
const GOAL_COMPLETIONS = GOAL_VERBS.map((verb) => ({ value: verb.word, label: verb.word }));

/** One parsed `/goal` invocation. */
export type GoalCommand =
	| { kind: "show" } // no argument: show the goal, or the usage
	| { kind: "usage" } // `help`
	| { kind: "clear" }
	| { kind: "done" }
	| { kind: "prompt"; text: string }; // anything else: the objective, which runs

/**
 * Parse `/goal`'s argument into one command.
 *
 * Only a whole-line keyword is a verb, so `done the cache` and `clear the cache` are
 * objectives and not commands, and case does not matter for the keyword itself.
 */
export function parseGoalCommand(input: string): GoalCommand {
	const text = input.trim();
	if (!text) return { kind: "show" };
	const head = text.split(/\s+/, 1)[0] ?? "";
	const verb = GOAL_VERBS.find((candidate) => candidate.word === head.toLowerCase());
	if (verb === undefined || text.length !== head.length) return { kind: "prompt", text };
	return { kind: verb.kind };
}

/**
 * Complete the leading keyword only. `/goal <prompt>` is free-form, so a prefix
 * that matches no keyword yields nothing rather than a misleading suggestion;
 * once the prefix contains a space the argument is left to the user.
 */
export function completeGoalArg(prefix: string): Array<{ value: string; label: string }> | null {
	const text = prefix.trimStart();
	if (text.includes(" ")) return null;
	// The parser lowercases the first word, so a completion must too: `/goal D`
	// has to offer `done` rather than nothing.
	const lower = text.toLowerCase();
	const items = GOAL_COMPLETIONS.filter((item) => item.label.startsWith(lower));
	return items.length > 0 ? items : null;
}

export function registerCommands(pi: ExtensionAPI, runtime: GoalRuntime): void {
	pi.registerCommand("goal", {
		description:
			"Set the session goal and start working on it, or show/finish/clear it: " +
			"/goal [<objective> | done | clear | help]",
		getArgumentCompletions: completeGoalArg,
		handler: async (args, ctx) => {
			const command = parseGoalCommand(args);

			if (command.kind === "show") {
				const goal = runtime.getGoal();
				ctx.ui.notify(goal ? formatGoalNotice(goal) : GOAL_HELP, "info");
				return;
			}
			if (command.kind === "usage") {
				ctx.ui.notify(GOAL_HELP, "info");
				return;
			}
			if (command.kind === "clear") {
				if (!runtime.getGoal()) {
					ctx.ui.notify("No goal set.", "info");
					return;
				}
				recordGoal(pi, runtime, null, ctx);
				ctx.ui.notify("Goal cleared.", "info");
				return;
			}
			if (command.kind === "done") {
				const current = runtime.getGoal();
				if (!current) {
					ctx.ui.notify("No goal set.", "warning");
					return;
				}
				if (current.status === "done") {
					ctx.ui.notify(`Goal already done: ${current.objective}`, "info");
					return;
				}
				const done: Goal = { objective: current.objective, status: "done" };
				recordGoal(pi, runtime, done, ctx);
				// The same text the tool returns, so finishing the *what* points at the
				// list's open *how* on both paths.
				ctx.ui.notify(formatGoalText(done, await openTodoCount(ctx.sessionManager.getBranch())), "info");
				return;
			}

			try {
				const goal = normalizeGoal({ objective: command.text });
				if (goal === null) {
					ctx.ui.notify("No goal set.", "info");
					return;
				}
				recordGoal(pi, runtime, goal, ctx);
				ctx.ui.notify(formatGoalNotice(goal), "info");
				// Set the goal before the turn so the reminder it injects carries it.
				// `expandPromptTemplates` stays off: the goal is literal text.
				if (ctx.isIdle()) await pi.sendUserMessage(goal.objective);
				else await pi.sendUserMessage(goal.objective, { deliverAs: "followUp" });
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				ctx.ui.notify(`Goal not set: ${message}`, "warning");
			}
		},
	});
}
