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
import { TEAM_VERBS } from "../tool/verbs.ts";
import { notDeliveredLine, sendOutcome } from "../session/client.ts";
import { askId, askText, DEFAULT_QUESTION } from "../inbox/mail.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { strayFieldOf } from "../tool/stray.ts";
import { elapsedSuffix, startToolProgress, syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import {
	callLine,
	detailsOrLine,
	isTailResult,
	reuseBuilding,
	reuseLines,
	TailResult,
	textRows,
	toolDetails,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { SessionBus, TeamDoors } from "./bus-types.ts";
import { cursorNote, formatAsk, formatRead, formatSend, formatStatus, keptMailText } from "./format.ts";
import {
	NOT_ON_BUS,
	normalizeAction,
	normalizeCursor,
	normalizeLimit,
	settleReadCursor,
	TOOL_NAME,
} from "./protocol.ts";
import { type SessionArgs, TEAM_DESCRIPTION, TEAM_GUIDELINES, TEAM_SNIPPET, TeamParams } from "./params.ts";
import { TeamOutput } from "./output.ts";
import { collapsedMailLine, resultSections } from "./result.ts";
import type { BusRow } from "./rows.ts";
import type { DiscardResult, TeamToolDetails } from "./types.ts";

export { TOOL_NAME };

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

export function registerTools(pi: ExtensionAPI, bus: SessionBus, doors?: TeamDoors): void {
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
				const { teamGitRefusal } = await import("../board/open.ts");
				const refused = await teamGitRefusal(pi, ctx.cwd);
				if (refused !== undefined) return errorResult(action, refused);
				// Before the join and before any mailbox read: a refused call has touched nothing, and a
				// field that reaches an action which never reads it would otherwise be dropped in silence.
				const stray = await strayFieldOf(action, args, TEAM_VERBS.fields);
				if (stray !== undefined) return errorResult(action, stray);
				try {
					await bus.start(ctx);
					switch (action) {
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
							return await doors.state(ctx);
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
			const details = toolDetails<TeamToolDetails>(result.details);
			const outcome = detailsOrLine(theme, result, options.expanded, details);
			if ("line" in outcome) return reuseLines(context?.lastComponent, textRows(outcome.line, "wrap"));
			const value = outcome.details;
			const full = resultSections(value);
			const sections = options.expanded ? full : undefined;
			if (!sections) {
				// The summary is a cell list, so it is built at the width it is drawn at: a line handed
				// to Text wraps, and a second row without the rail reads as part of the body.
				return reuseBuilding(context?.lastComponent, (width) => [
					{ text: collapsedMailLine(theme, value, width, !options.expanded && full !== undefined) },
				]);
			}
			const previous = context?.lastComponent;
			const view = isTailResult<BusRow>(previous) ? previous : new TailResult<BusRow>(sections, theme);
			view.setInput(sections, theme);
			return view;
		},
	});
}
