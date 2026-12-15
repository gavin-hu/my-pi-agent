/**
 * A role-addressed send: resolve `lead`, `reviewer` or `person` against the seat and roster, then
 * write the session inbox, the synthetic vacant inbox, or the shared human queue.
 *
 * Kept out of `runtime.ts` so that module stays under its line bar; `runtime.send` loads this module
 * only when the address is a role word, so an ordinary name send pays nothing for it.
 */

import { messageId, type MessageKind } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import {
	askReason,
	type EscalationReason,
	recordEscalation,
} from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { writeHumanMessage } from "@gavin-hu/pi-bytefly/lib/record/team/human-queue.ts";
import { resolveRoleAddress, type RoleAddress } from "@gavin-hu/pi-bytefly/lib/record/team/role-address.ts";
import { readSeat } from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";
import type { BusStore } from "./store.ts";
import type { DeliveryFailure, RoleSendResolution, SessionRecord } from "./types.ts";

export { roleAddressOf } from "@gavin-hu/pi-bytefly/lib/record/team/role-address.ts";

/** The settled fields a role send writes, already normalized and with paths resolved. */
export interface RoleSendFields {
	kind: MessageKind;
	text: string;
	key?: string;
	replyTo?: string;
	about?: string;
	paths?: string[];
}

/** What one role send needs from the runtime that owns the store and the record. */
export interface RoleSendInput {
	address: RoleAddress;
	store: BusStore;
	sender: { id: string; label: string };
	fields: RoleSendFields;
	reason?: EscalationReason;
	stateOf(session: SessionRecord, at: number): RosterState;
	now(): number;
	exclude?: readonly string[];
}

/** What a role send answers: the destination the caller prints, and the resolution that decided it. */
export interface RoleSendResult {
	delivered: string[];
	failed: DeliveryFailure[];
	messageId: string;
	resolved: RoleSendResolution;
}

/** Send one message to a resolved role word. */
export async function sendRole(input: RoleSendInput): Promise<RoleSendResult> {
	const { address, store, sender, fields, reason, stateOf, now } = input;
	if (address === "person") {
		const checked = askReason(reason);
		if ("error" in checked) throw new Error(checked.error);
	} else if (reason !== undefined) {
		throw new Error("`reason` is only for a send addressed to `person`.");
	}
	const at = now();
	const sessions = await store.sessions();
	const peers = sessions.map((session) => ({
		id: session.id,
		label: session.label,
		state: stateOf(session, at),
		startedAt: session.startedAt,
		...(session.turnAt === undefined ? {} : { turnAt: session.turnAt }),
	}));
	const seatRead = await readSeat(store.dir).catch(() => undefined);
	const seat =
		seatRead?.kind === "lease"
			? { holder: seatRead.lease.holder.id, leaseUntil: seatRead.lease.leaseUntil }
			: undefined;
	const exclude = Array.isArray(input.exclude)
		? input.exclude.filter((entry): entry is string => typeof entry === "string")
		: undefined;
	const resolution = resolveRoleAddress({
		address,
		peers,
		sender: sender.id,
		now: at,
		...(seat === undefined ? {} : { seat }),
		...(exclude === undefined ? {} : { exclude }),
	});
	const id = messageId(now());
	const body = {
		id,
		from: sender.id,
		fromLabel: sender.label,
		toRole: address,
		kind: fields.kind,
		text: fields.text,
		...(fields.key === undefined ? {} : { key: fields.key }),
		...(fields.replyTo === undefined ? {} : { replyTo: fields.replyTo }),
		...(fields.about === undefined ? {} : { about: fields.about }),
		...(fields.paths === undefined ? {} : { paths: fields.paths }),
		at: now(),
	};
	const resolved: RoleSendResolution = {
		address,
		outcome: resolution.outcome,
		recipients: [...resolution.recipients],
	};
	if (resolution.outcome === "human") {
		try {
			await writeHumanMessage(store.dir, {
				...body,
				to: resolution.recipients[0] ?? "person",
				toLabel: resolution.labels[0] ?? "human queue",
			});
			if (reason !== undefined) {
				await recordEscalation(store.dir, {
					id,
					trigger: "ask",
					reason,
					why: fields.text,
					by: sender.label,
					at: body.at,
				});
			}
			return { delivered: ["person"], failed: [], messageId: id, resolved };
		} catch (error) {
			return {
				delivered: [],
				failed: [{ label: "person", error: error instanceof Error ? error.message : String(error) }],
				messageId: id,
				resolved,
			};
		}
	}
	const recipients = resolution.recipients.map((recipientId, index) => ({
		id: recipientId,
		label: resolution.labels[index] ?? recipientId,
	}));
	const wrote = await store.writeTo(recipients, body);
	return {
		delivered: resolution.outcome === "unheld" ? [] : wrote.delivered,
		failed: wrote.failed,
		messageId: id,
		resolved,
	};
}
