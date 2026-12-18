/**
 * The round's own words: the door a session joins by, and the sentence a surface answers with while
 * it is on no team.
 *
 * One string, three readers. A refusal prints the doors; the turn line a session on no team reads
 * prints them; and the description of a tool that exists but is closed prints them. A copy per reader
 * would drift, and a drift sends half a reader at a door their build does not have — `team` off leaves
 * `/board`, a bus off leaves neither.
 *
 * It lives on the floor rather than beside `record/team/join.ts`, where the doors were first written,
 * because the third reader is a *tool description*: that text is registered before any store is
 * opened, so an entry that pulls the roster in to reach a sentence pays for the roster in every
 * session's static graph. A constant is what the floor may hold; a read is what it may not.
 */

/** The door a session types: a label of its own. */
export const JOIN_LABEL = "`/team join <label>`";

/** The two doors that put a session on the round: a label of its own, or the seat. */
export const JOIN_DOORS = `${JOIN_LABEL}, or \`/lead take\` to hold the seat`;

/**
 * What a surface says while this session is outside the team: the boundary and the door.
 *
 * On a loaded bus the tools stay out of the model's list until membership lands (#1869), so this is
 * the stale call's refusal and the text a member reads; it names the typed door and not the seat's,
 * which the refusal adds: a description is read on every request by every member, and the short way in
 * is the one a model that has never joined needs. One text for `card` and `team`, since they are
 * halves of one surface and a reader that met two wordings would have to work out why.
 */
export const ROUND_CLOSED = `On a loaded bus, \`card\` and \`team\` stay hidden until this session joins — ${JOIN_LABEL}; a solo board stays open.`;
