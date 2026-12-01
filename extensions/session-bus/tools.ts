/**
 * The `session` tool.
 *
 * One action-shaped tool keeps the prompt surface small: status, send, read.
 * The runtime owns file I/O and lifecycle; this
 * module only validates the action, calls the runtime, and hands the result to
 * the shared presentation module — one collapsed line, or the board's rows on
 * expand.
 *
 * Membership and claims are not here. The bus's `join`/`leave` live on its member half and its
 * `claim`/`release` on its claims half, neither of which this module is handed — so a tool call
 * cannot name the label peers address, decide whether its own turn is raised, or take a path no
 * card names. `/team join` and `card take` are the doors, and the description says so once.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { askId, askText, DEFAULT_QUESTION, MAX_MESSAGE_TEXT, MESSAGE_KINDS } from "../../lib/session/mail.ts";
import { notDeliveredLine, sendOutcome } from "../../lib/session/client.ts";
import { errorResult, textResult } from "../../lib/tool-result.ts";
import { StringEnum } from "../../lib/tool-schema.ts";
import { reuseText, toolDetails } from "../../lib/tui/chrome.ts";
import { SEPARATORS } from "../../lib/tui/glyphs.ts";
import { callLine, detailsOrLine, isTailResult, TailResult } from "../../lib/tui/tool.ts";
import { formatAsk, formatRead, formatSend, formatStatus } from "./format.ts";
import {
	ACTION_FIELDS,
	MAX_LABEL,
	MAX_PATHS,
	MAX_REFERENCE,
	MIN_PATHS,
	normalizeAction,
	normalizeLimit,
	NOT_ON_BUS,
	REFERENCE_PATTERN,
	TOOL_NAME,
} from "./protocol.ts";
import { collapsedLine, resultSections } from "./result.ts";
import type { BusRow } from "./rows.ts";
import type { SessionChannel } from "./api.ts";
import type { SessionDetails } from "./types.ts";

export { TOOL_NAME };

/**
 * The reference rules, as the schema states them.
 *
 * A schema is not decoration: Pi validates a tool call's arguments against it before `execute`,
 * so `key` and `replyTo` are refused here — before any record is touched — with the same pattern
 * `normalizeKey`/`normalizeReplyTo` hold. `about` gets the length and nothing else, because its
 * alphabet belongs to whatever built the id.
 */
const REFERENCE_SCHEMA = { maxLength: MAX_REFERENCE, pattern: REFERENCE_PATTERN.source } as const;

export const SessionParams = Type.Object({
	action: StringEnum(["status", "send", "inbox", "read"] as const, {
		description: "`status` joins nothing; `inbox` consumes, `read` keeps.",
	}),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`send`: required. Target address/id, or `*`.",
		}),
	),
	text: Type.Optional(Type.String({ maxLength: MAX_MESSAGE_TEXT, description: "`send`: required. Plain text." })),
	kind: Type.Optional(
		StringEnum(MESSAGE_KINDS, {
			description: "Defaults to message.",
		}),
	),
	key: Type.Optional(
		Type.String({
			description: "With `send`: a name for the body — a resend folds into the copy still waiting.",
			...REFERENCE_SCHEMA,
		}),
	),
	replyTo: Type.Optional(Type.String({ description: "With send: the id this answers.", ...REFERENCE_SCHEMA })),
	about: Type.Optional(
		Type.String({
			description: "With `send`: the card, branch, or phrase.",
			maxLength: MAX_REFERENCE,
		}),
	),
	paths: Type.Optional(
		Type.Array(Type.String(), {
			minItems: MIN_PATHS,
			maxItems: MAX_PATHS,
			description: "`send`: the paths it concerns. Repo-relative.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({ minimum: 1, maximum: 50, description: "Messages shown or consumed; default 20." }),
	),
});

type SessionArgs = Static<typeof SessionParams>;

/** What the tool is and what it guarantees: the verbs and their objects, and the door it does not open. */
export const SESSION_DESCRIPTION =
	"Coordinate parallel Pi sessions: `status` (sessions, unread, claims), " +
	"`send` (a label/id, `*` for every live session, or `kind: \"ask\"` for a question with a reply route), " +
	"`read` (the mail, marked told). Joining the bus is a person's command (`/team join`), and a path is " +
	"claimed by the card that names it.";

/** The one line in the system prompt's tools list, not a copy of the description. */
export const SESSION_SNIPPET = "Coordinate parallel sessions: status, send, read.";

/** When, in what order, and what never to put on the wire. */
export const SESSION_GUIDELINES = [
	"Mail waits in an inbox until its session runs, so end the turn after a send — a `sleep` holds the very turn that would report it.",
	'Send `kind: "event"` for contract, build, or test changes another session needs; `kind: "ask"` when you need an answer, and reply to one with `replyTo`.',
	"Never put credentials or secrets in a session-bus message.",
];

/**
 * The call line's subject: the verb, and what it acts on. `end` clipping keeps
 * the verb readable, because the paths that follow are the detail, not the
 * identity of the call.
 */
function callSubject(action: string, args: Record<string, unknown>): string {
	if (action === "send") {
		const to = typeof args.to === "string" ? args.to.trim() : "";
		// The envelope rides the call line, because a reference is the one field a retry changes: two
		// sends that differ only in `about` used to render as the same call, one refused and one not.
		const parts = [to === "" ? "send" : `send ${to}`];
		for (const [field, raw] of [
			["about", args.about],
			["re", args.replyTo],
			["key", args.key],
		] as const) {
			if (typeof raw === "string" && raw.trim() !== "") parts.push(`${field}: ${raw.trim()}`);
		}
		return parts.join(` ${SEPARATORS.item} `);
	}
	return action;
}

export function registerTools(pi: ExtensionAPI, bus: SessionChannel): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Session bus",
		description: SESSION_DESCRIPTION,
		promptSnippet: SESSION_SNIPPET,
		promptGuidelines: SESSION_GUIDELINES,
		parameters: SessionParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const args = params as SessionArgs;
			const action = normalizeAction(args.action);
			if (!action) return errorResult("status", `unknown action "${String(args.action)}".`);
			// Before the join and before any mailbox read: a refused call has touched nothing, and a
			// field that reaches an action which never reads it would otherwise be dropped in silence.
			const { strayField } = await import("../../lib/stray-fields.ts");
			const stray = strayField(action, args, ACTION_FIELDS);
			if (stray !== undefined) return errorResult(action, stray);
			try {
				await bus.start(ctx);
				switch (action) {
					case "status": {
						const status = await bus.status();
						// The clock the unaccounted ages are read with: passed rather than reached for inside.
						return textResult(formatStatus(status, Date.now()), { action, status });
					}
					case "send": {
						// An ask is a send with a name and a way back: the bus's `ask` kind carries no protocol of its
						// own, so the id the answer quotes and the sentence that says where it goes are added here.
						// A peer's answer arrives as mail, so the asker has to be on the bus and listening — a
						// question from a session nobody can answer is worse than a refusal.
						if (args.kind === "ask") {
							const status = await bus.status();
							if (!status.onBus || status.watching?.armed !== true) {
								return errorResult(
									action,
									`${NOT_ON_BUS} An ask is answered by mail, so the asker has to be watching: \`/team join\` arms it.`,
								);
							}
							const to = typeof args.to === "string" ? args.to : "";
							const asked =
								typeof args.text === "string" && args.text.trim() !== "" ? args.text.trim() : DEFAULT_QUESTION;
							const ask = askId();
							const result = await bus.send({
								to,
								text: askText(asked, ask, { to: status.me.id }),
								kind: "ask",
								key: ask,
								about: args.about,
								paths: args.paths,
							});
							const outcome = sendOutcome(result);
							if (!outcome.ok) return errorResult(action, outcome.error);
							const line = notDeliveredLine(result.failed);
							return textResult([formatAsk(ask, result.delivered), line].filter(Boolean).join("\n"), {
								action,
								askId: ask,
								delivered: result.delivered,
								...(result.failed.length === 0 ? {} : { failed: result.failed }),
							});
						}
						const result = await bus.send({
							to: typeof args.to === "string" ? args.to : "",
							text: typeof args.text === "string" ? args.text : "",
							kind: args.kind,
							key: args.key,
							replyTo: args.replyTo,
							about: args.about,
							paths: args.paths,
						});
						// What the send is worth is the protocol's answer, so a command's request reports it in
						// the same words; the line either way is one helper's, so it cannot differ from `team`'s.
						const outcome = sendOutcome(result);
						if (!outcome.ok) return errorResult(action, outcome.error);
						const line = notDeliveredLine(result.failed);
						return textResult([formatSend(result.delivered, result.messageId), line].filter(Boolean).join("\n"), {
							action,
							delivered: result.delivered,
							...(result.failed.length === 0 ? {} : { failed: result.failed }),
							messageId: result.messageId,
						});
					}
					case "read": {
						// Marks what it shows as told, so the count falls and no notice repeats it — and keeps every
						// file, so this is the call for a burst the notice only previewed. It is the one read of the
						// mail there is: `inbox` consumed, `read` records, and the two differed only in that side
						// effect — a difference a caller had to remember for nothing.
						const page = await bus.read(normalizeLimit(args.limit));
						const text = formatRead(page.mail, Math.max(0, page.unread.size - page.mail.length), page.unreadable);
						return textResult(text, {
							action,
							messages: page.mail,
							...(page.unreadable.length === 0 ? {} : { unreadable: page.unreadable }),
						});
					}
				}
			} catch (error) {
				return errorResult(action, error instanceof Error ? error.message : String(error));
			}
		},

		renderCall(args, theme, context) {
			const action = typeof args.action === "string" ? args.action : "session";
			return callLine(theme, context.lastComponent, TOOL_NAME, callSubject(action, args as Record<string, unknown>));
		},

		renderResult(result, options, theme, context) {
			const text = reuseText(context?.lastComponent);
			const details = toolDetails<SessionDetails>(result.details);
			const outcome = detailsOrLine(theme, result, options.expanded, details);
			if ("line" in outcome) {
				text.setText(outcome.line);
				return text;
			}
			const value = outcome.details;
			const sections = options.expanded ? resultSections(value) : undefined;
			if (!sections) {
				text.setText(collapsedLine(theme, value));
				return text;
			}
			const previous = context?.lastComponent;
			const view = isTailResult<BusRow>(previous) ? previous : new TailResult<BusRow>(sections, theme);
			view.setInput(sections, theme);
			return view;
		},
	});
}
