/**
 * The model-facing text for the `/team` command: the four lines a join or a leave prints.
 *
 * The round itself is `round.ts`'s and the tool is gone: a handoff is `card hand`'s and its sentences
 * live with it in `lib/record/workflow/hand-text.ts`, because a card's text belongs to the card's surface
 * rather than to the command that no longer reaches one.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { teamPhrase } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";

/**
 * `/team join` landed: the name this session wears, whether mail will reach it, and what the bar will
 * draw for the name it just took.
 */
export function formatJoined(name: string, watching: { armed: boolean }, note?: string): string {
	const line = `team: ${teamPhrase({ name, listening: watching.armed })}.`;
	return note === undefined ? line : `${line} ${note}`;
}

/** `/team join` did not land, so nothing about this session changed. */
export function formatNotJoined(reason: string): string {
	return `team: not on the team — ${reason}`;
}

/**
 * What `/team leave` gave up: the name it was wearing.
 *
 * The name is said to be free, because that is the fact a session comes back for: it lived on the row
 * that just went, so nothing else on the bus holds it. The claims it freed are the leave's own
 * sentence, appended by the door that holds the facts (`leaveWord`), so `/lead`'s line says them the
 * same way.
 */
export function formatLeft(name: string): string {
	return `team: ${sanitizeLine(name)} is off the team — its record is gone and the name is free.`;
}

/** `/team leave` did not land, and the bus's own sentence says why. */
export function formatNotLeft(reason: string): string {
	return `team: still on the team — ${sanitizeLine(reason)}`;
}

/**
 * What the join line says after the name: where a bare join's name came from.
 *
 * Nothing when a typed label named the session, or when the draw had nothing to explain: the line
 * already names the session, and a second sentence would be about a choice the reader did not make.
 */
export function joinNote(picked: string | undefined): string | undefined {
	if (picked === undefined) return undefined;
	return "Team name from `team.teammates` — `/team join <label>` picks another.";
}

/**
 * What a bare join says when the team's list gave it no name to hold.
 *
 * The session is on the team and answers to its id's tail, so the line names the door that gives it a
 * name: nothing was drawn, and a reader who expected a name is owed the reason rather than a silence.
 */
export function unnamedNote(): string {
	return "No free name in `team.teammates` — `/team join <label>` picks one, and the id's tail stops being its name.";
}
