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

/** The two doors that put a session on the round: a label of its own, or the seat. */
export const JOIN_DOORS = `${JOIN_LABEL}, or \`/lead take\` to hold the seat`;

/**
 * What both round tools say about their visibility and the doors beyond solo work.
 *
 * `card` is active in every git repository, solo or joined, and `team` is offered once the session
 * joins; this names the solo board and the membership doors for mail, the seat and peer handoff.
 * One text for both tools, so a reader that met two wordings would not have to work out why.
 */
export const ROUND_SCOPE = `\`card\` works in every git repository: a solo board needs no join, and \`team\` is offered once joined; mail, the seat and peer handoff need ${JOIN_LABEL}.`;
