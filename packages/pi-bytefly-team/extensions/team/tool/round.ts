/**
 * The round's own words: the door a session joins by, and the scope both round tools state.
 *
 * One string, three readers. A refusal prints the doors; the turn line a session on no team reads
 * prints them; and both round tool descriptions print the scope. A copy per reader would drift, and
 * a drift sends half a reader at a door their build does not have — `team` off leaves `/board`, a
 * bus off leaves neither.
 *
 * It lives on the floor rather than beside `record/team/join.ts`, where the doors were first written,
 * because the third reader is a *tool description*: that text is registered before any store is
 * opened, so an entry that pulls the roster in to reach a sentence pays for the roster in every
 * session's static graph. A constant is what the floor may hold; a read is what it may not.
 */

/** The door a session types: a label of its own. */
export const JOIN_LABEL = "`/team join <label>`";

/** The one door that enters team mode: solo mode is the default until this command lands. */
export const JOIN_DOORS = JOIN_LABEL;

/**
 * What both round tools say about their visibility and the door into team mode.
 *
 * Both `card` and `team` belong to the team mode: neither is offered in solo, and both become active
 * after `/team join`; mail, the seat and peer handoff share the same boundary. One text for both
 * tools, so a reader that met two wordings would not have to work out why.
 */
export const ROUND_SCOPE = `\`card\` and \`team\` are team-mode tools: join with ${JOIN_LABEL} first, and \`/team leave\` returns this session to solo; mail, the seat and peer handoff share that boundary.`;
