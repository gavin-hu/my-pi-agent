/**
 * The `team` tool.
 *
 * One action-shaped tool keeps the prompt surface small: the round's people, its mail and the seat.
 * The runtime owns file I/O and lifecycle; this module only validates the action, calls the runtime,
 * and hands the result to the shared presentation module — one collapsed line, or the board's rows on
 * expand.
 *
 * It was the `session` tool until #1607: the same five mail verbs, and `join`, `leave`, `name`, `claim`
 * and `unclaim` beside them, because the bus, the cards and the membership are one extension and one
 * noun now. `card take` still claims a card's paths; `claim` is the path lock a session takes on its own.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ToolFailure, ToolResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { type Static, Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { ROUND_CLOSED } from "@gavin-hu/pi-bytefly/lib/base/round.ts";
import { verbHelp, TEAM_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { teamPatch } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { notDeliveredLine, sendOutcome } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import {
	askId,
	askText,
	DEFAULT_QUESTION,
	MAX_MESSAGE_TEXT,
	MESSAGE_KINDS,
} from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { strayFieldOf } from "../stray.ts";
import {
	callLine,
	detailsOrLine,
	isTailResult,
	reuseBuilding,
	reuseText,
	TailResult,
	toolDetails,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { SessionBus } from "./api.ts";
import { cursorNote, formatAsk, formatRead, formatSend, formatStatus } from "./format.ts";
import {
	ACTION_FIELDS,
	MAX_CURSOR,
	MAX_DISCARD,
	MAX_LABEL,
	MAX_LIMIT,
	MAX_PATHS,
	MAX_REFERENCE,
	MIN_PATHS,
	NOT_ON_BUS,
	normalizeAction,
	normalizeCursor,
	normalizeLimit,
	REFERENCE_PATTERN,
	settleReadCursor,
	TOOL_NAME,
} from "./protocol.ts";
import { collapsedLine, resultSections } from "./result.ts";
import type { BusRow } from "./rows.ts";
import type { DiscardResult, SessionDetails } from "./types.ts";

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

export const TeamParams = Type.Object({
	action: StringEnum(
		["join", "leave", "name", "claim", "unclaim", "status", "state", "send", "read", "withdraw", "discard"] as const,
		{ description: "One of the verbs the description lists." },
	),
	name: Type.Optional(
		Type.String({ maxLength: MAX_LABEL, description: "`join`/`name`: the word this session answers to." }),
	),
	to: Type.Optional(Type.String({ maxLength: MAX_LABEL, description: "`send`: an address/id, or `*`." })),
	text: Type.Optional(Type.String({ maxLength: MAX_MESSAGE_TEXT, description: "`send`: required." })),
	kind: Type.Optional(
		StringEnum(MESSAGE_KINDS, {
			description: "Default: message.",
		}),
	),
	key: Type.Optional(Type.String({ description: "`send`: names the body; a resend folds in.", ...REFERENCE_SCHEMA })),
	replyTo: Type.Optional(Type.String({ description: "`send`: an ask you saw.", ...REFERENCE_SCHEMA })),
	about: Type.Optional(
		Type.String({
			description: "`send`: a card or phrase.",
			maxLength: MAX_REFERENCE,
		}),
	),
	paths: Type.Optional(
		Type.Array(Type.String(), {
			minItems: MIN_PATHS,
			maxItems: MAX_PATHS,
			description: "`send`/`claim`/`unclaim`: repo-relative paths.",
		}),
	),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_LIMIT, description: "`read`: page size (20)." })),
	after: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: newer." })),
	before: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: older." })),
	id: Type.Optional(Type.String({ maxLength: MAX_CURSOR })),
	ids: Type.Optional(Type.Array(Type.String(), { maxItems: MAX_DISCARD })),
});

type SessionArgs = Static<typeof TeamParams>;

/** What the tool is and what it guarantees: the round's people, its mail, and the door it does not open. */
export const TEAM_DESCRIPTION = `${ROUND_CLOSED} The round: join it, claim paths, and send or read mail. ${verbHelp(TEAM_VERBS)}`;

/** The one line in the system prompt's tools list, not a copy of the description. */
export const TEAM_SNIPPET = "The round: join, claim, send, read, discard, withdraw, status, state.";

/**
 * What the round's tool cannot answer from the bus alone: the seat's read.
 *
 * The cards half owns it — only it holds the store, the roster and the lease — so the entry hands the
 * function in rather than this area importing a sibling's modules, which is the edge the areas forbid.
 * A build with the cards switched off answers this verb with the sentence it owes instead.
 */
export interface TeamDoors {
	/** `state`: the seat's four sections, unfitted, or the refusal that says why there is none. */
	state(ctx: ExtensionContext): Promise<ToolResult<unknown> | ToolFailure<unknown>>;
}

/** When, in what order, and what never to put on the wire. */
export const TEAM_GUIDELINES = [
	"Mail waits for the peer's next turn.",
	"`event` for a change a peer needs; `ask` when you need an answer.",
	"Never put credentials or secrets in a session-bus message.",
	"A discarded message cannot be recovered.",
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

/**
 * What a withdraw answers with: the copy it took, and the peers still holding one.
 *
 * A live holder is named rather than counted — that is the whole promise, that a peer's mail is
 * somebody's and the door says whose — and nothing is taken is its own sentence rather than a
 * count of nothing.
 */
function withdrawLine(result: DiscardResult): string {
	const taken = result.discarded.length === 0 ? "no copy to take" : `withdrew ${result.discarded.join(", ")}`;
	const held = result.kept.flatMap((entry) => (entry.reason === "held" ? [entry.holder] : []));
	return held.length === 0 ? taken : `${taken}${SEPARATORS.item}left ${held.join(", ")} (live)`;
}

/**
 * What a discard answers with: how many it ended, and every id it kept with the reason it stayed.
 *
 * The kept side is per id, because the reason is per file — a copy a live peer holds and a stale id
 * are two different sentences, and one count would collapse them. What it ended is a count: those
 * ids are the caller's own words, and a page of them is not an answer anyone reads.
 */
function discardLine(result: DiscardResult): string {
	if (result.kept.length === 0) return `Discarded ${result.discarded.length}.`;
	const kept = result.kept.map((entry) =>
		entry.reason === "held" ? `${entry.id} held by ${entry.holder} (live)` : `${entry.id} not on this bus`,
	);
	return `Discarded ${result.discarded.length}${SEPARATORS.item}kept ${result.kept.length}: ${kept.join(", ")}`;
}

/**
 * The seat's read, as this block draws it.
 *
 * The door answers `unknown`, because the cards half owns that shape and the areas may not import
 * each other; the one field a line prints is read here — checked, not asserted. Asserting the whole
 * shape is what let `state` reach the collapsed line carrying a details no case answered, and
 * `undefined` is what the frame then tried to clip.
 */
function seatDetails(raw: unknown): SessionDetails {
	const me = seatOf(raw);
	return me === undefined ? { action: "state" } : { action: "state", me };
}

/** The serving session out of the door's `{ me }`, when it is the pair a line prints. */
function seatOf(raw: unknown): Actor | undefined {
	if (typeof raw !== "object" || raw === null) return undefined;
	const me = (raw as { me?: unknown }).me;
	if (typeof me !== "object" || me === null) return undefined;
	const field = me as { id?: unknown; label?: unknown; seat?: unknown };
	if (typeof field.label !== "string") return undefined;
	return {
		...(typeof field.id === "string" ? { id: field.id } : {}),
		label: field.label,
		...(field.seat === "held" ? { seat: field.seat } : {}),
	};
}

export function registerTools(pi: ExtensionAPI, bus: SessionBus, doors?: TeamDoors): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Team",
		description: TEAM_DESCRIPTION,
		promptSnippet: TEAM_SNIPPET,
		promptGuidelines: TEAM_GUIDELINES,
		parameters: TeamParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const { errorResult, textResult } = await import("@gavin-hu/pi-bytefly/lib/host/tool-result.ts");
			const args = params as SessionArgs;
			const action = normalizeAction(args.action);
			if (!action) return errorResult("status", `unknown action "${String(args.action)}".`);
			// Before the join and before any mailbox read: a refused call has touched nothing, and a
			// field that reaches an action which never reads it would otherwise be dropped in silence.
			const stray = await strayFieldOf(action, args, ACTION_FIELDS);
			if (stray !== undefined) return errorResult(action, stray);
			try {
				await bus.start(ctx);
				switch (action) {
					case "join": {
						// A join is the record's: the name goes on the session's own block, and `wake` arms the mail that
						// makes an idle teammate answer. The command door (`/team join`) adds the take and the clause; this
						// one is the model's, and it says only what the record now holds.
						const name = typeof args.name === "string" ? args.name.trim() : "";
						const record = await bus.register({
							wake: true,
							...(name === "" ? {} : { details: teamPatch(name) }),
						});
						return textResult(
							name === ""
								? `Joined as ${record.label ? `\`${record.label}\`` : `\`${record.id.slice(-6)}\``}${SEPARATORS.item}mail wakes this session.`
								: `Joined as \`${name}\`${SEPARATORS.item}mail wakes this session.`,
							{ action, name: record.label },
						);
					}
					case "leave": {
						const left = await bus.unregister();
						return textResult(
							`Left the round${left.released.length === 0 ? "." : `, releasing ${left.released.length} claim(s).`}`,
							{ action, released: left.released },
						);
					}
					case "name": {
						const name = typeof args.name === "string" ? args.name.trim() : "";
						if (name === "") return errorResult(action, "name takes a word: `name` is what peers address.");
						await bus.register({ listen: true, details: teamPatch(name) });
						return textResult(`Named \`${name}\`.`, { action, name });
					}
					case "claim": {
						const claimed = await bus.claim(args.paths ?? []);
						const held = claimed.conflicts.map((conflict) => `${conflict.path} by ${conflict.ownerLabel}`);
						return textResult(
							[
								claimed.claimed.length === 0 ? "Claimed nothing." : `Claimed ${claimed.claimed.join(", ")}.`,
								held.length === 0 ? "" : `Held elsewhere: ${held.join("; ")}`,
							]
								.filter(Boolean)
								.join("\n"),
							{ action, claimed: claimed.claimed, held },
						);
					}
					case "unclaim": {
						const released = await bus.release(args.paths ?? []);
						return textResult(
							[
								released.released.length === 0 ? "Released nothing." : `Released ${released.released.join(", ")}.`,
								released.notOwned.length === 0 ? "" : `Not ours: ${released.notOwned.join(", ")}`,
							]
								.filter(Boolean)
								.join("\n"),
							{ action, released: released.released, notOwned: released.notOwned },
						);
					}
					case "status": {
						const status = await bus.status();
						// The clock the unaccounted ages are read with: passed rather than reached for inside.
						return textResult(formatStatus(status, Date.now()), { action, status });
					}
					case "state": {
						// The seat's read, from the cards half: a build with the cards off still publishes this verb,
						// and the sentence it answers with is the one a reader can act on.
						if (doors === undefined) {
							return errorResult(
								action,
								`the cards are off in this build — \`state\` reads them. Turn the \`team\` extension on in \`/bytefly\`.`,
							);
						}
						const read = await doors.state(ctx);
						return { ...read, details: seatDetails(read.details) };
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
					case "withdraw": {
						// The bus ends the ask and refuses one this session did not send: nothing is removed until
						// the file's own `from` says it is ours, which is why the refusal needs no separate read here.
						const id = typeof args.id === "string" ? normalizeCursor(args.id) : undefined;
						if (id === undefined)
							return errorResult(action, "withdraw names one ask: `id` is what `send` answered with.");
						return textResult(withdrawLine(await bus.withdraw(id)), { action });
					}
					case "discard": {
						// The ids come from `status` or `read`; the store, never this door, decides whether a copy is
						// somebody's, so a mistaken id costs a sentence instead of a peer's mail.
						const named = Array.isArray(args.ids) ? args.ids : [];
						const ids = named.map((entry) => normalizeCursor(entry));
						if (ids.length === 0 || ids.some((id) => id === undefined))
							return errorResult(action, "discard names the ids `status` or `read` printed: `ids` is a list of them.");
						const result = await bus.discard(ids as string[]);
						return textResult(discardLine(result), { action, discarded: result.discarded, kept: result.kept });
					}
					case "read": {
						// Marks what it shows as told, so the count falls and no notice repeats it — and keeps every
						// file unless the section clears on read, which is the call for a burst the notice only
						// previewed. A bare read is the newest
						// page, which is what the pending line asks a session to answer: an inbox is mostly the
						// session's own history, so a page that started at the front spent its calls on what a landing
						// had already answered. `after` walks newer and `before` walks older, each naming the row past
						// the one it printed, so the whole inbox is reachable from either end.
						//
						// A cursor the page cannot use is not a refusal. The runtime continues from the position this
						// session's own last page printed, then from the newest page, and the note says which value was
						// refused and where the page started — the one place a model learns that an id it sent names
						// its peer's copy and reads after nothing here.
						const settled = settleReadCursor({ after: args.after, before: args.before });
						if ("error" in settled) return errorResult(action, settled.error);
						const page = await bus.read(normalizeLimit(args.limit), args.after, args.before);
						const field = args.before === undefined ? "after" : "before";
						const asked = field === "after" ? args.after : args.before;
						const note =
							asked === undefined
								? undefined
								: cursorNote({ asked, field, wellFormed: normalizeCursor(asked) !== undefined, cursor: page.cursor });
						// An inbox with nothing in it has no direction to speak of: the page says `Inbox empty.`,
						// not `Nothing older.`, which would answer a question nobody asked.
						const direction = page.unread.size === 0 ? "newer" : page.direction;
						// A row the section cleared is a file this call ended, so the tail walks from the last row that
						// is still there: a cursor into a cleared page would name mail nobody can read again.
						const kept =
							page.cleared === undefined
								? page.mail
								: page.mail.filter((message) => !page.cleared?.includes(message.id));
						const read = formatRead(
							page.mail,
							page.remaining,
							page.unreadable,
							kept.at(-1)?.id,
							note,
							direction,
							page.cleared,
						);
						// The position is the last row this session *showed*: the printed cursor when the byte budget
						// cut the page, and the last row loaded otherwise.
						bus.rememberPage(read.cursor);
						return textResult(read.text, {
							action,
							messages: page.mail,
							...(read.cursor === undefined ? {} : { [read.cursor.field]: read.cursor.id }),
							...(page.unreadable.length === 0 ? {} : { unreadable: page.unreadable }),
							...(page.cleared === undefined ? {} : { cleared: page.cleared }),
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
				// The summary is a cell list, so it is built at the width it is drawn at: a line handed
				// to Text wraps, and a second row without the rail reads as part of the body.
				return reuseBuilding(context?.lastComponent, (width) => [{ text: collapsedLine(theme, value, width) }]);
			}
			const previous = context?.lastComponent;
			const view = isTailResult<BusRow>(previous) ? previous : new TailResult<BusRow>(sections, theme);
			view.setInput(sections, theme);
			return view;
		},
	});
}
