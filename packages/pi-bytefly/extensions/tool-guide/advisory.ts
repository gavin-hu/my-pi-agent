/**
 * The tool-guide advisory policy: the session's guideline set and the reminders for one bash result.
 *
 * Value-only: session tools and command text in, guideline or reminder data out.
 */

import { type RouteToolsInfo, routeReminder, routeRules } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { CODEMODE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { inlineInterpreterOfCommand, routedCommandOf } from "./command.ts";

/** The session-level advisory rule against inline interpreter code in the shell. */
export const INLINE_CODE_GUIDELINE =
	"Do not run inline code with `python`, `node` or another interpreter in `bash`; use the session's declared tools instead.";

/** The inline-code rule while `codemode` is active: code runs in its sandbox instead of the shell. */
export const CODEMODE_INLINE_CODE_GUIDELINE =
	"Do not run inline code with `python`, `node` or another interpreter in `bash`; use `codemode` for scripts and the session's declared tools for everything else.";

/** The reminder appended when a bash result ran inline interpreter code while `codemode` is active. */
export const INLINE_CODE_NUDGE =
	"Use the `codemode` tool for inline scripts instead of running an interpreter in `bash`.";

/** One reminder and the session key that keeps it to once per session. */
export interface Reminder {
	key: string;
	text: string;
}

/** Whether `codemode` is offered, active and not hidden in the session. */
function codemodeActiveIn(info: RouteToolsInfo): boolean {
	const offered = info.all.find((tool) => tool.name === CODEMODE_TOOL);
	if (offered === undefined || offered.exposure === "hidden") return false;
	if ((info.hidden ?? []).includes(CODEMODE_TOOL)) return false;
	return info.active.includes(CODEMODE_TOOL);
}

/** The complete ordered guideline set the session prompt is missing right now. */
export function sessionGuidelines(info: RouteToolsInfo): string[] {
	const inline = codemodeActiveIn(info) ? CODEMODE_INLINE_CODE_GUIDELINE : INLINE_CODE_GUIDELINE;
	return [...routeRules(info), inline];
}

/**
 * The reminders for one finished bash command, in order: the inline-code reminder while `codemode`
 * is active, then the route reminder when the session can reach the route tool. `seen` is read, not
 * mutated; each returned reminder carries the key the hook records.
 */
export function remindersOf(command: string, seen: ReadonlySet<string>, info: RouteToolsInfo): Reminder[] {
	const reminders: Reminder[] = [];
	if (!seen.has(CODEMODE_TOOL) && codemodeActiveIn(info) && inlineInterpreterOfCommand(command) !== undefined) {
		reminders.push({ key: CODEMODE_TOOL, text: INLINE_CODE_NUDGE });
	}
	const match = routedCommandOf(command);
	if (match !== undefined && !seen.has(match.route.tool)) {
		const text = routeReminder(match, info);
		if (text !== undefined) reminders.push({ key: match.route.tool, text });
	}
	return reminders;
}
