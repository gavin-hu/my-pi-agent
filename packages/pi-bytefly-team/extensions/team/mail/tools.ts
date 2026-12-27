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
import { ROUND_SCOPE } from "../round/round.ts";
import { TEAM_ACTIONS, TEAM_VERBS, VERBS, verbHelp } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { type NameAnswer, teamPatch } from "../roster/name.ts";
import { notDeliveredLine, sendOutcome } from "../session/client.ts";
import { askId, askText, DEFAULT_QUESTION, MAX_MESSAGE_TEXT, MESSAGE_KINDS } from "../inbox/mail.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { strayFieldOf } from "../stray.ts";
import {
	callLine,
	detailsOrLine,
	elapsedSuffix,
	isTailResult,
	reuseBuilding,
	reuseLines,
	startToolProgress,
	syncElapsedTimer,
	TailResult,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { SessionBus } from "./api.ts";
import { cursorNote, formatAsk, formatRead, formatSend, formatStatus, keptMailText } from "./format.ts";
import { watchModeOf } from "./mail-watch.ts";
import {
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
import { ESCALATION_REASONS } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { TeamOutput } from "./output.ts";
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
	action: StringEnum(TEAM_ACTIONS, { description: "One of the verbs the description lists." }),
	name: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description:
				"`join`/`name`: the word this session answers to; must be one of the team's stated names (omit on `join` to draw a free one).",
		}),
	),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: '`send`: an address/id, `*` (only with `kind: "event"`), or a role: `lead`, `reviewer`, `person`.',
		}),
	),
	text: Type.Optional(
		Type.String({
			maxLength: MAX_MESSAGE_TEXT,
			description: "`send`: required except for `ask`, which may omit it for the default question.",
		}),
	),
	kind: Type.Optional(
		StringEnum(MESSAGE_KINDS, {
			description:
				"Default: message. `ask` needs an armed watch and is answered with `replyTo`; `event` is the only kind a `*` broadcast accepts; `handoff` needs `about`.",
		}),
	),
	reason: Type.Optional(
		Type.String({
			description: `\`send\` to \`person\`: escalation reason (${ESCALATION_REASONS.join("|")}), required; refused for any other address.`,
		}),
	),
	key: Type.Optional(
		Type.String({
			description:
				"`send` for `message`/`event`/`handoff`: names the body; a resend folds in. `ask` mints its own key.",
			...REFERENCE_SCHEMA,
		}),
	),
	replyTo: Type.Optional(
		Type.String({ description: '`send` with `kind: "message"`: an ask you saw.', ...REFERENCE_SCHEMA }),
	),
	about: Type.Optional(
		Type.String({
			description: "`send`: a card or phrase; required for a `handoff`.",
			maxLength: MAX_REFERENCE,
		}),
	),
	paths: Type.Optional(
		Type.Array(Type.String(), {
			minItems: MIN_PATHS,
			maxItems: MAX_PATHS,
			description: "`send`/`claim`/`unclaim`: repo-relative paths; a `claim` locks them.",
		}),
	),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_LIMIT, description: "`read`: page size (20)." })),
	after: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: newer; not with `before`." })),
	before: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: older; not with `after`." })),
	id: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`withdraw`: the id `send` answered with." })),
	ids: Type.Optional(
		Type.Array(Type.String(), { maxItems: MAX_DISCARD, description: "`discard`: ids `status` or `read` printed." }),
	),
});

type SessionArgs = Static<typeof TeamParams>;

/**
 * The description is the round's sentence and the table, and nothing else.
 *
 * No summary clause: a sentence about the nouns restated four verbs the table prints beside it, and an
 * operator that reads as prose was the one line a reader could not check against the verbs. The
 * equality in `tools.test.ts` is the whole contract — free text cannot join the description without
 * becoming a verb's own doc.
 */
export const TEAM_DESCRIPTION = `${ROUND_SCOPE} ${verbHelp(TEAM_VERBS)}`;

/** The one line in the system prompt's tools list: the nouns, and no verb a reader has to check. */
export const TEAM_SNIPPET = "The round: people, paths, mail, and the seat's read.";

/**
 * What the round's tool cannot answer from the bus alone: the seat's read, a name, and what still holds
 * a session on the round.
 *
 * The cards half owns these — only it holds the store, the roster and the lease — so the entry hands
 * the functions in rather than this area importing a sibling's modules, which is the edge the areas
 * forbid. A build with the cards switched off answers each verb with the sentence it owes instead.
 */
export interface TeamDoors {
	/** `state`: the seat's four sections, unfitted, or the refusal that says why there is none. */
	state(ctx: ExtensionContext): Promise<ToolResult<unknown> | ToolFailure<unknown>>;
	/**
	 * `leave`: what still holds this session on the round — the seat or an open card it owns — as the
	 * one refusal `/team leave` prints, or `undefined` when nothing does. Required, not optional: a
	 * door that forgot it would let the model leave from under a card in its hand.
	 */
	blockers(ctx: ExtensionContext): Promise<string | undefined>;
	/**
	 * `join`/`name`: which word this session is its to take, decided by the list the cards half holds.
	 *
	 * `team.names`, the names live records wear and the names a person retired are one store's
	 * three sets, and the rule over them is `extensions/team/roster/name.ts`'s — the same take `/team join`
	 * runs. The mail half cannot read the store, so the wiring hands this in (`doors.ts`) and the
	 * model's door passes `stated`, which is the one difference between it and a person's.
	 */
	name(ctx: ExtensionContext, wanted?: string): Promise<NameAnswer>;
	/** Runs after a successful send, so a debt dispatch pass can choose a target for a new ask. */
	afterSend?(ctx: ExtensionContext): Promise<void>;
}

/** When, in what order, and what never to put on the wire. */ export const TEAM_GUIDELINES = [
	"Mail waits for the peer's next turn.",
	"`event` for a change a peer needs; `ask` for an answer.",
	"Never put credentials or secrets in a bus message.",
	"A discarded message cannot be recovered.",
];

/**
 * The call line's subject: the verb, and what it acts on. `end` clipping keeps
 * the verb readable, because the paths that follow are the detail, not the
 * identity of the call.
 */
/** The non-empty strings an argument list carries, so a call line names only fields it was given. */
function stringsOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter((entry): entry is string => typeof entry === "string")
		.map((entry) => entry.trim())
		.filter((entry) => entry !== "");
}

/** The non-empty string an argument carries, or `""` when it was omitted or blank. */
function stringOf(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function callSubject(action: string, args: Record<string, unknown>): string {
	if (action === "send") {
		const to = stringOf(args.to);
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
	if (action === "claim" || action === "unclaim") {
		const paths = stringsOf(args.paths);
		return paths.length === 0 ? action : `${action} ${paths.join(", ")}`;
	}
	if (action === "withdraw") {
		const id = stringOf(args.id);
		return id === "" ? action : `${action} ${id}`;
	}
	if (action === "discard") {
		const ids = stringsOf(args.ids);
		return ids.length === 0 ? action : `${action} ${ids.join(", ")}`;
	}
	if (action === "read") {
		const parts = ["read"];
		const after = stringOf(args.after);
		const before = stringOf(args.before);
		if (after !== "") parts.push(`after ${after}`);
		if (before !== "") parts.push(`before ${before}`);
		return parts.join(" ");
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
	const kept = result.kept.map(keptMailText);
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

/**
 * The other tools' tables, asked before a stray field is refused.
 *
 * Since #1607 the two tools are one noun to a model, so a field this verb does not read is often the
 * other tool's: `lane` is `card list`'s, `contract` is `card contract`'s. A refusal that answered
 * "belongs to no action" would send a caller looking for a bug in its own arguments, so the tables
 * come with the question — the list `card/call.ts:176` builds from the other side.
 */
const SIBLINGS = VERBS.filter((table) => table.tool !== TEAM_VERBS.tool).map((table) => ({
	tool: table.tool,
	fields: table.fields,
}));

/** Why a name cannot be decided here: the list and the retirements are the cards half's records. */
const NAMES_OFF =
	"the cards are off in this build — a name comes from `team.names`, which they hold. Turn the `team` extension on with `pi config`.";

/** What a door with nobody to ask says: the act is a person's, and the typed door is theirs. */
const NEEDS_PERSON = (verb: string, door: string): string =>
	`${verb} asks a person first, and none is here — \`${door}\`, typed, is that door.`;

/** When the list has no free name: the draw answers nothing rather than inventing a word. */
const UNNAMED = "no name in `team.names` is free — `/team join <label>`, typed by a person, names one.";

/** One row per line of a multi-line string, split before the width kit wraps it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line, fold: "wrap" }));
}

export function registerTools(
	pi: ExtensionAPI,
	bus: SessionBus,
	doors?: TeamDoors,
	activate?: (ctx: ExtensionContext) => Promise<void>,
): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Team",
		// Registered inactive: the member tools reconcile `team` into the active list in every git
		// repository (#1869); mail and seat verbs still require membership.
		defaultActive: false,
		description: TEAM_DESCRIPTION,
		promptSnippet: TEAM_SNIPPET,
		promptGuidelines: TEAM_GUIDELINES,
		parameters: TeamParams,
		outputSchema: TeamOutput,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, onUpdate, ctx) {
			startToolProgress(onUpdate);
			const { errorResult, textResult, mirrorResult } = await import("@gavin-hu/pi-bytefly/lib/host/tool-result.ts");
			const result = await (async () => {
				const args = params as SessionArgs;
				const action = normalizeAction(args.action);
				if (!action) return errorResult("status", `unknown action "${String(args.action)}".`);
				// The round is a git repository's: every verb, before the join or any record read, says so.
				const { teamGitRefusal } = await import("@gavin-hu/pi-bytefly/lib/record/team/open.ts");
				const refused = await teamGitRefusal(pi, ctx.cwd);
				if (refused !== undefined) return errorResult(action, refused);
				// Before the join and before any mailbox read: a refused call has touched nothing, and a
				// field that reaches an action which never reads it would otherwise be dropped in silence.
				const stray = await strayFieldOf(action, args, TEAM_VERBS.fields, SIBLINGS);
				if (stray !== undefined) return errorResult(action, stray);
				try {
					await bus.start(ctx);
					switch (action) {
						case "join": {
							// A join is the record's, and the name is the team's: the cards half answers which word is
							// this session's to take, because the list a name comes from and the record a retirement lives
							// in are both the store's. The person answers the last question — a join writes a word peers
							// address and arms the mail that starts turns — so a door with nobody to ask joins nothing
							// and names the one a person types.
							if (doors === undefined) return errorResult(action, NAMES_OFF);
							const wanted = typeof args.name === "string" ? args.name.trim() : "";
							if (!ctx.hasUI)
								return errorResult(
									action,
									NEEDS_PERSON("joining", wanted === "" ? "/team join <label>" : `/team join ${wanted}`),
								);
							const answer = await doors.name(ctx, wanted === "" ? undefined : wanted);
							if (answer.kind === "refused") return errorResult(action, answer.error);
							const picked = "name" in answer ? answer.name : undefined;
							const asked =
								picked === undefined ? "Join the round without a name?" : `Join the round as \`${picked}\`?`;
							const sure = await ctx.ui.confirm(
								asked,
								"`card` and `git`'s writes open to this session, and mail wakes it between turns.",
							);
							if (!sure) return textResult("Joined nothing: the round is as it was.", { action });
							const record = await bus.register({
								wake: true,
								...(picked === undefined ? {} : { details: teamPatch(picked) }),
							});
							// The record has landed: the member's tools enter the active list before the answer returns.
							await activate?.(ctx).catch(() => undefined);
							const word = picked ?? record.label ?? record.id.slice(-6);
							const why = picked === undefined ? `${SEPARATORS.item}no free name in \`team.names\`` : "";
							// The join is the first door a new member passes; an unborn or detached tree is named here
							// rather than left for `card take` or the review to refuse.
							const { repoStateNoteFor } = await import("@gavin-hu/pi-bytefly/lib/record/workflow/tree.ts");
							const stateNote = await repoStateNoteFor(pi, ctx.cwd);
							const joined = `Joined as \`${word}\`${why}${SEPARATORS.item}mail wakes this session.`;
							return textResult(stateNote === undefined ? joined : `${joined}\n${stateNote}`, {
								action,
								name: record.label,
							});
						}
						case "leave": {
							// A leave is the join's inverse: it closes the row peers address and takes the watch that wakes
							// this session, so it takes the join's rule too. The round's own facts come first — a session
							// holding the seat or an open card is refused even by a person's yes, and a refusal that cannot
							// change must not ask a question. Then the person answers, and a door with nobody to ask leaves
							// nothing and names the door a person types.
							const blocked = await doors?.blockers(ctx);
							if (blocked !== undefined) return errorResult(action, blocked);
							if (!ctx.hasUI) return errorResult(action, NEEDS_PERSON("leaving", "/team leave"));
							const sure = await ctx.ui.confirm(
								"Leave the round?",
								"Its claims go back and mail stops waking this session; the id a card is owned by stays.",
							);
							if (!sure) return textResult("Left nothing: the round is as it was.", { action });
							const left = await bus.unregister();
							return textResult(
								`Left the round${left.released.length === 0 ? "." : `, releasing ${left.released.length} claim(s).`}`,
								{ action, released: left.released },
							);
						}
						case "name": {
							const wanted = typeof args.name === "string" ? args.name.trim() : "";
							if (wanted === "") return errorResult(action, "name takes a word: `name` is what peers address.");
							// `name` is `join`'s rename half, so it takes the same two rules: the team's list decides which
							// word it may wear, and the person answers the rename. A door left open here would be the way
							// around both.
							if (doors === undefined) return errorResult(action, NAMES_OFF);
							if (!ctx.hasUI) return errorResult(action, NEEDS_PERSON("renaming", `/team join ${wanted}`));
							const answer = await doors.name(ctx, wanted);
							if (answer.kind === "refused") return errorResult(action, answer.error);
							if (answer.kind === "unnamed") return errorResult(action, UNNAMED);
							const sure = await ctx.ui.confirm(
								`Rename this session to \`${answer.name}\`?`,
								"Peers address a session by this word, and every card it owns prints it.",
							);
							if (!sure) return textResult("Named nothing: the session keeps the name it had.", { action });
							// A rename keeps the watch it had: off stays off, on stays on and wake stays wake.
							const mode = watchModeOf((await bus.status()).watching);
							await bus.register({
								...(mode === "off" ? { listen: false } : { listen: true, wake: mode === "wake" }),
								details: teamPatch(answer.name),
							});
							return textResult(`Named \`${answer.name}\`.`, { action, name: answer.name });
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
									`the cards are off in this build — \`state\` reads them. Turn the \`team\` extension on with \`pi config\`.`,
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
									reason: args.reason,
									paths: args.paths,
								});
								const outcome = sendOutcome(result);
								if (!outcome.ok) return errorResult(action, outcome.error);
								await doors?.afterSend?.(ctx).catch(() => undefined);
								const line = notDeliveredLine(result.failed);
								const said =
									result.resolved === undefined
										? formatAsk(ask, result.delivered)
										: formatSend(result.delivered, result.messageId, result.resolved);
								return textResult([said, line].filter(Boolean).join("\n"), {
									action,
									askId: ask,
									delivered: result.delivered,
									messageId: result.messageId,
									...(result.resolved === undefined ? {} : { resolved: result.resolved }),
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
								reason: args.reason,
								paths: args.paths,
							});
							// What the send is worth is the protocol's answer, so a command's request reports it in
							// the same words; the line either way is one helper's, so it cannot differ from `team`'s.
							const outcome = sendOutcome(result);
							if (!outcome.ok) return errorResult(action, outcome.error);
							await doors?.afterSend?.(ctx).catch(() => undefined);
							const line = notDeliveredLine(result.failed);
							return textResult(
								[formatSend(result.delivered, result.messageId, result.resolved), line].filter(Boolean).join("\n"),
								{
									action,
									delivered: result.delivered,
									...(result.resolved === undefined ? {} : { resolved: result.resolved }),
									...(result.failed.length === 0 ? {} : { failed: result.failed }),
									messageId: result.messageId,
								},
							);
						}
						case "withdraw": {
							// The bus ends the ask and refuses one this session did not send: nothing is removed until
							// the file's own `from` says it is ours, which is why the refusal needs no separate read here.
							const id = typeof args.id === "string" ? normalizeCursor(args.id) : undefined;
							if (id === undefined)
								return errorResult(action, "withdraw names one ask: `id` is what `send` answered with.");
							const result = await bus.withdraw(id);
							return textResult(withdrawLine(result), {
								action,
								discarded: result.discarded,
								kept: result.kept,
							});
						}
						case "discard": {
							// The ids come from `status` or `read`; the store, never this door, decides whether a copy is
							// somebody's, so a mistaken id costs a sentence instead of a peer's mail.
							const named = Array.isArray(args.ids) ? args.ids : [];
							const ids = named.map((entry) => normalizeCursor(entry));
							if (ids.length === 0 || ids.some((id) => id === undefined))
								return errorResult(
									action,
									"discard names the ids `status` or `read` printed: `ids` is a list of them.",
								);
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
			})();
			return mirrorResult(result);
		},

		renderCall(args, theme, context) {
			const action = typeof args.action === "string" ? args.action : "session";
			return callLine(
				theme,
				context.lastComponent,
				TOOL_NAME,
				callSubject(action, args as Record<string, unknown>),
				"end",
				context.argsComplete,
			);
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial === true, context);
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				return reuseLines(context?.lastComponent, [{ text: paint(theme, "warn", "Working…") + elapsed }]);
			}
			const details = toolDetails<SessionDetails>(result.details);
			const outcome = detailsOrLine(theme, result, options.expanded, details);
			if ("line" in outcome) return reuseLines(context?.lastComponent, textRows(outcome.line));
			const value = outcome.details;
			const full = resultSections(value);
			const sections = options.expanded ? full : undefined;
			if (!sections) {
				// The summary is a cell list, so it is built at the width it is drawn at: a line handed
				// to Text wraps, and a second row without the rail reads as part of the body.
				return reuseBuilding(context?.lastComponent, (width) => [
					{ text: collapsedLine(theme, value, width, !options.expanded && full !== undefined) },
				]);
			}
			const previous = context?.lastComponent;
			const view = isTailResult<BusRow>(previous) ? previous : new TailResult<BusRow>(sections, theme);
			view.setInput(sections, theme);
			return view;
		},
	});
}
