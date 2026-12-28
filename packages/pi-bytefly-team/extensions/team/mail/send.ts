/**
 * One ordinary send: settle the words, resolve the role or people it reaches, and write one file
 * per recipient inbox. The runtime loads this module with the call, as `roles-send.ts` and
 * `remove.ts` are loaded, so the send's protocol and roster reads stay off the entry graph.
 */

import { messageId, type ShownAsk } from "../inbox/mail.ts";
import { peerRowOf } from "../roster/who.ts";
import { type RosterSeams, type RosterState, recordFacts } from "../session/roster.ts";
import type { SessionBus } from "./bus-types.ts";
import { MAX_LIMIT, resolveRecipients, settleSend, unaskedReply } from "./protocol.ts";
import type { BusStore } from "./store/bus.ts";
import type { SessionRecord } from "./types.ts";

/** The runtime seams the send reads. */
export interface SendSeams {
	store(): BusStore | undefined;
	host(): string | undefined;
	rosterSeams: RosterSeams;
	now(): number;
	member(): Promise<SessionRecord>;
	storedPaths(me: SessionRecord, raw: unknown): Promise<string[]>;
	stateOf(session: SessionRecord): RosterState;
	shownFor(id: string): ShownAsk[];
}

export async function sendMessage(
	input: Parameters<SessionBus["send"]>[0],
	seams: SendSeams,
): Promise<Awaited<ReturnType<SessionBus["send"]>>> {
	const me = await seams.member();
	const store = seams.store();
	if (store === undefined) throw new Error("session bus is not started.");
	// The send's own words are the protocol's: settled in one place, so the refusals keep their
	// order and their sentences whatever door the send came through.
	const settled = settleSend(input);
	if ("error" in settled) throw new Error(settled.error);
	const { text, kind, key, replyTo, about } = settled.fields;
	// A reply is answered by the mail it answers, so that question is asked of the replier's own
	// inbox, read without consuming it: a refused send leaves every cursor where it was.
	if (replyTo !== undefined) {
		const mine = await store.peek(me.id, { limit: MAX_LIMIT });
		const refused = unaskedReply(mine.mail, replyTo, seams.shownFor(me.id));
		if (refused !== undefined) throw new Error(refused);
	}
	// Role words resolve before name lookup, never falling back to a session with that label.
	const { roleAddressOf } = await import("../role/role-address.ts");
	const address = roleAddressOf(input.to);
	if (address === undefined && settled.fields.reason !== undefined) {
		throw new Error("`reason` is only for a send addressed to `person`.");
	}
	if (address !== undefined) {
		let paths: string[] | undefined;
		if (input.paths !== undefined) paths = await seams.storedPaths(me, input.paths);
		return (await import("./role-send.ts")).sendRole({
			address,
			store,
			sender: { id: me.id, label: me.label },
			fields: { kind, text, key, replyTo, about, ...(paths === undefined ? {} : { paths }) },
			...(settled.fields.reason === undefined ? {} : { reason: settled.fields.reason }),
			stateOf: seams.stateOf,
			now: seams.now,
			...(input.exclude === undefined ? {} : { exclude: input.exclude }),
		});
	}
	// Which records mail reaches is `resolveRecipients`'s rule, over rows carrying their own
	// state: the gone exclusion and the sender's own record are read there, once, rather than
	// pre-filtered here and read again beside the wording.
	const at = seams.now();
	const rows = (await store.sessions()).map((session) =>
		peerRowOf(recordFacts(session, seams.host()), at, seams.rosterSeams),
	);
	const resolved = resolveRecipients(rows, input.to, me.id);
	if ("error" in resolved) throw new Error(resolved.error);
	let paths: string[] | undefined;
	if (input.paths !== undefined) paths = await seams.storedPaths(me, input.paths);
	const id = messageId(seams.now());
	// One file per inbox, so the peers written before a failure keep the message: the store
	// answers with both lists and the caller decides what a partial delivery means.
	const { delivered, failed } = await store.writeTo(resolved.recipients, {
		id,
		from: me.id,
		fromLabel: me.label,
		kind,
		text,
		...(key === undefined ? {} : { key }),
		...(replyTo === undefined ? {} : { replyTo }),
		...(about === undefined ? {} : { about }),
		...(paths ? { paths } : {}),
		at: seams.now(),
	});
	return { delivered, failed, messageId: id };
}
