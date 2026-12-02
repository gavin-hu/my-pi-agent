/**
 * The seat's record, as one mode over the effect table.
 *
 * Split from `runtime.ts` so the record can be built where no host, store or session exists: this
 * module reaches no extension surface, and the runtime imports it. The sentences below are the ones
 * the seat prints, so they live beside the grants that admit a call rather than beside the door.
 */

import { isReadCall, type Judge, type Mode } from "../../lib/host/policy.ts";
import { BASH_TOOL, SUBAGENT_TOOL } from "../../lib/host/tool-names.ts";
import { BOARD_VERBS, CARD_VERBS, type Verbs, writeRefusal } from "../../lib/workflow/actions.ts";
import { seatCannot } from "../../lib/workflow/answer.ts";

/**
 * The three names the seat's board grant would admit and the round does not keep.
 *
 * Written here because the table's rows are the tool names and these three extensions register them:
 * the memory store, the user's editor, and the review page — none of them the round's.
 */
const SEAT_DENY = ["memory", "open_path", "code_review"] as const;

/**
 * The shell's refusal, as the seat has always printed it: the reader it does hold, and the door that
 * gives the tools back. A judge's reason is the mode's own, so this sentence is not prefixed again.
 */
const SHELL_REFUSAL =
	"The seat is coordination: `git` reads the repository; `/lead drop` gives the tools back before running a shell.";

/**
 * One of the board's two tools, judged by its verb: a read verb passes, and a write verb is refused in
 * the board's own words — the sentence beside the table, not a second copy of which verbs write.
 *
 * A call whose `action` the table does not name is neither: it is not a write this record can describe,
 * and the tool's own normalization refuses it. Only the verbs are the board's to judge.
 */
function verbJudge(verbs: Verbs<string>): Judge {
	return {
		tools: [verbs.tool],
		clause: "",
		admit: (input) => {
			const action = (input as { action?: unknown } | undefined)?.action;
			if (isReadCall(verbs, input)) return undefined;
			if (!(verbs.actions as readonly unknown[]).includes(action)) return undefined;
			// The board's sentence ends where its guidance would start, so the record appends nothing twice.
			return writeRefusal(verbs, action, "").trimEnd();
		},
	};
}

/**
 * The seat as one record over the effect table: the classes its role grants (`none`, `session`,
 * `board`), the three names it declines, the four calls a class cannot read (`subagent` pinned,
 * the shell, and the board's two verb tables), no annotation door, and no appended hatch.
 *
 * `annotations: false` is the difference from plan mode, and the reason this is a role and not a
 * read-only tool gate: `readOnlyHint` is the extension's or the MCP server's testimony about itself,
 * and an admission cannot rest on the subject's word. No `tools` lookup is handed to `stack` for the
 * same reason — with the door shut there is nothing to resolve.
 *
 * The hatch is empty because every sentence this seat prints carries `/lead drop` as a clause:
 * `seatCannot` builds the line whole, and the shell's judge states its own. An appended hatch would
 * name the door twice in one refusal.
 *
 * The child's pin is handed in rather than looked up here, so the record can be built where no host
 * exists: `stack`'s `allows` is a name-level question and never runs a judge's `admit`.
 */
export function seatMode(pin: (input: unknown) => string | undefined): Mode {
	return {
		name: "seat",
		grants: ["none", "session", "board"],
		deny: SEAT_DENY,
		annotations: false,
		hatch: "",
		judges: [
			{
				tools: [SUBAGENT_TOOL],
				clause: "",
				admit: (input) => {
					const why = pin(input);
					return why === undefined
						? undefined
						: seatCannot(`delegating with a "${SUBAGENT_TOOL}" that cannot run read-only`);
				},
			},
			{ tools: [BASH_TOOL], clause: "", admit: () => SHELL_REFUSAL },
			verbJudge(BOARD_VERBS),
			verbJudge(CARD_VERBS),
		],
	};
}
