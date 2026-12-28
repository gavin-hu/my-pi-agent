/**
 * The `session` tool's transcript block: the expanded rows one section per entity
 * group, and the one collapsed line a reader sees without expanding.
 *
 * The row grammar and the sanitization live in `rows.ts`; this module only decides
 * which rows an action shows and how the failed ones read.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { cells as fitCells } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { SEPARATORS, expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { TailResultInput, TailSection } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { keptMailText } from "./format.ts";
import { type BusRow, busRowLine, sessionRows, summaryCells } from "./rows.ts";
import type { TeamToolDetails } from "./types.ts";

/** One section of the expanded result. */
function section(rows: BusRow[], label?: string, more = 0): TailSection<BusRow> {
	return { label, rows, more, rowLine: busRowLine };
}

/** One result row per label, all in the caller's tone. */
function resultRows(labels: readonly string[], tone: "ok" | "warn"): BusRow[] {
	return labels.map((label) => ({ kind: "result" as const, label, tone }));
}

/**
 * The expanded result rows for one action, in the order a reader expects: the
 * board, the consumed mail, a conflict before the claim, released before
 * not-owned. Returns `undefined` when the action has nothing to list.
 */
export function resultSections(details: TeamToolDetails): TailResultInput<BusRow> | undefined {
	switch (details.action) {
		case "status": {
			const board = sessionRows(details.status);
			const claims = board.flatMap((row) => row.claims);
			const unaccounted = details.status?.unaccounted;
			const sections: TailSection<BusRow>[] = [];
			if (board.length > 0) sections.push(section(board.map((row) => ({ kind: "session", row }))));
			// Mail no record holds has no session row to sit under, so it is its own section: the id and
			// the body are what a person decides on, and the board's Unaccounted tab is where they act.
			if (unaccounted && unaccounted.count > 0) {
				sections.push(
					section(
						unaccounted.messages.map((mail) => ({ kind: "orphan", mail })),
						`Unaccounted (${unaccounted.count})`,
						// The number counts files nobody holds; these rows are the ones a build can name.
						unaccounted.count - unaccounted.messages.length,
					),
				);
			}
			const human = details.status?.human ?? [];
			if (human.length > 0) {
				sections.push(
					section(
						human.map((entry) => ({ kind: "orphan" as const, mail: entry })),
						`Needs you (${human.length})`,
					),
				);
			}
			const roles = details.status?.roles ?? [];
			if (roles.length > 0) {
				sections.push(
					section(
						roles.map((role) => ({ kind: "result" as const, label: role.text, tone: "ok" as const })),
						"Roles",
					),
				);
			}
			if (claims.length > 0) {
				sections.push(
					section(
						claims.map((claim) => ({ kind: "claim", claim })),
						"Claims",
					),
				);
			}
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "leave": {
			const released = details.released ?? [];
			return released.length === 0
				? undefined
				: { kind: "sections", sections: [section(resultRows(released, "ok"), "Released")] };
		}
		case "claim": {
			const claimed = details.claimed ?? [];
			const held = details.held ?? [];
			const sections: TailSection<BusRow>[] = [];
			if (claimed.length > 0) sections.push(section(resultRows(claimed, "ok"), "Claimed"));
			if (held.length > 0) sections.push(section(resultRows(held, "warn"), "Held elsewhere"));
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "unclaim": {
			const released = details.released ?? [];
			const notOwned = details.notOwned ?? [];
			const sections: TailSection<BusRow>[] = [];
			if (released.length > 0) sections.push(section(resultRows(released, "ok"), "Released"));
			if (notOwned.length > 0) sections.push(section(resultRows(notOwned, "warn"), "Not ours"));
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "discard": {
			const discarded = details.discarded ?? [];
			const kept = (details.kept ?? []).map(keptMailText);
			const sections: TailSection<BusRow>[] = [];
			if (discarded.length > 0) sections.push(section(resultRows(discarded, "ok"), "Discarded"));
			if (kept.length > 0) sections.push(section(resultRows(kept, "warn"), "Kept"));
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "withdraw": {
			const discarded = details.discarded ?? [];
			const kept = (details.kept ?? []).map(keptMailText);
			const sections: TailSection<BusRow>[] = [];
			if (discarded.length > 0) sections.push(section(resultRows(discarded, "ok"), "Withdrawn"));
			if (kept.length > 0) sections.push(section(resultRows(kept, "warn"), "Kept"));
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "read": {
			const messages = details.messages ?? [];
			const unreadable = details.unreadable ?? [];
			const sections: TailSection<BusRow>[] = [];
			if (messages.length > 0) {
				sections.push(section(messages.map((message) => ({ kind: "message", message }))));
			}
			// A file this build cannot read is left on disk, so it is named rather than
			// passed off as inbox space: the section is drawn even when no message was
			// consumed, which is the state a reader most needs to be told about.
			if (unreadable.length > 0) {
				sections.push(
					section(
						unreadable.map((file) => ({ kind: "result", label: file, tone: "warn" })),
						"Unreadable mail",
					),
				);
			}
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
		case "send": {
			const delivered = details.delivered ?? [];
			const failed = details.failed ?? [];
			const sections: TailSection<BusRow>[] = [];
			if (delivered.length > 0) {
				sections.push(
					section(
						delivered.map((label) => ({ kind: "result", label, tone: "ok" })),
						"Delivered",
					),
				);
			}
			if (failed.length > 0) {
				sections.push(
					section(
						failed.map((entry) => ({ kind: "result", label: `${entry.label} \u2014 ${entry.error}`, tone: "warn" })),
						"Not delivered",
					),
				);
			}
			return sections.length > 0 ? { kind: "sections", sections } : undefined;
		}
	}
}

/**
 * The collapsed result line: the one thing the user needs without expanding.
 *
 * A conflict or a path this session does not own is worth the warning role; a
 * successful claim, release, or send is routine, so those stay calm.
 */
export function collapsedMailLine(
	theme: Theme,
	details: TeamToolDetails,
	width = Number.POSITIVE_INFINITY,
	hinted = false,
): string {
	const sep = SEPARATORS.item;
	// The line is a cell list, so a narrow terminal drops a whole cell rather than cutting one in
	// half — and the width it drops at is the one it is drawn at, not an eighty chosen at build.
	const line = (parts: readonly string[]): string =>
		parts.length === 0
			? ""
			: fitCells(hinted ? [...parts, expandHint(theme)] : [...parts], width, {
					align: "drop",
					separator: paint(theme, "faint", sep),
				});
	switch (details.action) {
		case "join": {
			// The record's own word, when the session gave one; a join that gave none says only that it
			// joined, which is all the record then holds.
			const named = details.name === undefined ? "" : sanitizeLine(details.name);
			return line([paint(theme, "ok", named === "" ? "Joined" : `Joined as ${named}`)]);
		}
		case "leave": {
			const released = details.released ?? [];
			return line([
				paint(theme, "ok", "Left the round"),
				...(released.length === 0 ? [] : [paint(theme, "meta", `${plural(released.length, "claim")} released`)]),
			]);
		}
		case "name": {
			return line([paint(theme, "ok", `Named ${sanitizeLine(details.name ?? "")}`)]);
		}
		case "claim": {
			const claimed = details.claimed ?? [];
			const held = details.held ?? [];
			return line([
				claimed.length === 0
					? paint(theme, "meta", "Claimed nothing")
					: paint(theme, "ok", `Claimed ${plural(claimed.length, "path")}`),
				...(held.length === 0 ? [] : [paint(theme, "warn", `${plural(held.length, "path")} held elsewhere`)]),
			]);
		}
		case "unclaim": {
			const released = details.released ?? [];
			const notOwned = details.notOwned ?? [];
			return line([
				released.length === 0
					? paint(theme, "meta", "Released nothing")
					: paint(theme, "ok", `Released ${plural(released.length, "path")}`),
				...(notOwned.length === 0 ? [] : [paint(theme, "warn", `${plural(notOwned.length, "path")} not ours`)]),
			]);
		}
		case "status": {
			// The cells are the board's, so a gone session and a reader that has not joined
			// read the same on the bar as on `/mails` — and the summary stays one line,
			// where a sentence spelling out what to do next would wrap it.
			const cells = summaryCells(
				theme,
				sessionRows(details.status),
				details.status?.watching,
				details.status?.onBus !== false,
				details.status?.unaccounted?.count ?? 0,
			);
			return line(cells);
		}
		case "state": {
			// The seat's read answers the cards half's `me` and nothing else this line can draw: who is
			// serving, and whether they hold the pen. The four sections are the text the model reads.
			const me = details.me;
			if (me === undefined) return line([paint(theme, "meta", "No seat")]);
			return line([paint(theme, "label", sanitizeLine(me.label)), paint(theme, "faint", me.seat ?? "no seat")]);
		}
		case "send": {
			const delivered = details.delivered ?? [];
			const failed = details.failed ?? [];
			const resolved = details.resolved;
			if (resolved !== undefined) {
				const address = sanitizeLine(resolved.address);
				if (resolved.outcome === "unheld") {
					return line([paint(theme, "warn", `Parked in Unheld \u2014 ${address} is vacant`)]);
				}
				const who = sanitizeLine(delivered[0] ?? resolved.recipients[0] ?? resolved.address);
				const destination =
					resolved.outcome === "human" ? "human queue (NEEDS YOU)" : who === address ? "session" : who;
				return line([paint(theme, "ok", `Delivered to ${who} \u2014 ${address} → ${destination}`)]);
			}
			if (delivered.length === 0) return line([paint(theme, "meta", "Delivered to nobody")]);
			const deliveredLine = paint(
				theme,
				"ok",
				`Delivered to ${delivered.map((label) => sanitizeLine(label)).join(", ")}`,
			);
			// A recipient the message could not be written for is the one fact the delivered list
			// leaves out, so it is drawn rather than left to the expanded section.
			return failed.length === 0
				? line([deliveredLine])
				: line([deliveredLine, paint(theme, "warn", `${failed.length} not delivered`)]);
		}
		case "read": {
			const messages = details.messages ?? [];
			const unreadable = details.unreadable ?? [];
			const cells: string[] = [];
			if (messages.length > 0) {
				const senders = [...new Set(messages.map((message) => sanitizeLine(message.fromLabel)))];
				cells.push(paint(theme, "meta", `${plural(messages.length, "message")}${sep}${senders.join(", ")}`));
			}
			// A refused file is not an empty inbox: it is the one fact the call leaves out,
			// so the count is drawn here and the names are the expanded section's.
			if (unreadable.length > 0) cells.push(paint(theme, "warn", plural(unreadable.length, "unreadable file")));
			if (cells.length > 0) return line(cells);
			return line([paint(theme, "meta", details.action === "read" ? "Nothing to read" : "Inbox empty")]);
		}
		case "withdraw": {
			// The line the call already answered with: this surface adds no second sentence for a verb whose
			// whole promise is that nothing was taken from a peer.
			return line([paint(theme, "ok", "Withdrawn")]);
		}
		case "discard": {
			// Counted, not named: the ids are the answer's own words, and a bar that listed them would push
			// the one number a caller acts on off the line.
			const discarded = details.discarded ?? [];
			if (discarded.length === 0) return line([paint(theme, "meta", "Nothing discarded")]);
			return line([paint(theme, "ok", `Discarded ${discarded.length}`)]);
		}
		default:
			// A verb this build does not draw says its own name rather than nothing: this switch is over
			// details a record may hold, so the type is a promise and not a guard.
			return line([paint(theme, "meta", details.action)]);
	}
}
