/**
 * One debt dispatch pass: under the board lock, wake one idle session per new debt or put it in the
 * person's NEEDS YOU queue, then persist what was done in `<team>/dispatch.json`.
 *
 * Event-driven: the round calls this after a card write, after a team send and on a session's own
 * start/settle edge. There is no timer and no process: a pass that finds no debt writes nothing and
 * sends nothing.
 */

import { join } from "node:path";
import { readJsonResult, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { Card } from "../board/card.ts";
import { lockBoard } from "../board/lock.ts";
import { recordEscalation } from "../escalation/ledger.ts";
import { type WaitingMail, readMailLedger } from "../session/ledger.ts";
import { messageId } from "../inbox/mail.ts";
import type { RosterSession } from "../session/roster.ts";
import { readSeat } from "../member/seat.ts";
import { discardHuman, writeHumanMessage } from "../human/human-queue.ts";
import type { RoleAddress } from "../role/role-address.ts";
import { DISPATCH_FILE } from "../board/root.ts";
import { refileParkedAsk, type RefileAskInput } from "./role-ask.ts";
import {
	type CandidateFacts,
	type Debt,
	type DispatchChannel,
	type DispatchEntry,
	type DispatchFile,
	chooseTarget,
	debtsOf,
	emptyDispatch,
	entryVerdict,
	escalationText,
	parseDispatchDocument,
	pruneResolved,
	wakeText,
} from "./dispatch-rules.ts";

export { dispatchFacts, debtsOf, parseDispatchFile, pruneResolved } from "./dispatch-rules.ts";

/** Where the dispatch ledger lives for one round root. */
export function dispatchPathOf(teamDir: string): string {
	return join(teamDir, DISPATCH_FILE);
}

/** What reading the dispatch ledger found: absent, usable, or a document left where it is. */
export type DispatchLedgerRead =
	| { state: "absent" | "ok"; file: DispatchFile }
	| { state: "refused"; file: DispatchFile; error: string };

/** Read the dispatch ledger, telling an absent file from one this build cannot safely rewrite. */
export async function readDispatchLedgerState(teamDir: string): Promise<DispatchLedgerRead> {
	const result = readJsonResult(dispatchPathOf(teamDir));
	if (result.state === "absent") return { state: "absent", file: emptyDispatch() };
	if (result.state === "error") return { state: "refused", file: emptyDispatch(), error: result.error };
	const parsed = parseDispatchDocument(result.value);
	return parsed.refused === undefined
		? { state: "ok", file: parsed.file }
		: { state: "refused", file: parsed.file, error: parsed.refused };
}

/** Read the dispatch ledger for display; an absent or refused file reads as the entries it could show. */
export async function readDispatchLedger(teamDir: string): Promise<DispatchFile> {
	return (await readDispatchLedgerState(teamDir)).file;
}

/** The round's two stores a pass writes through. */
export interface DispatchStore {
	dir: string;
	lockDir(): string;
	/** `team.wip.perOwner`, read from the board's config by the wiring; absent reads as one. */
	perOwner?: number;
}

/** One wake notice a pass asks its wiring to send. */
export interface DispatchSend {
	to: string;
	text: string;
	key: string;
	about?: string;
}

/** What one pass needs, all of it injected so this area reaches no sibling. */
export interface DispatchInput {
	store(): Promise<DispatchStore>;
	cards(): Promise<readonly Card[]>;
	roster(): Promise<readonly RosterSession[] | undefined>;
	who(): Promise<{ id?: string; label: string }>;
	now(): number;
	/** The round's ready and unreviewed cards, read by the board area that owns the rule. */
	roundOf(cards: readonly Card[], now: number): { ready: readonly Card[]; unreviewed: readonly Card[] };
	/** Send one keyed event to a chosen session; false is a delivery failure the pass retries later. */
	send(input: DispatchSend): Promise<boolean>;
	/** True on a write/send trigger; false on the session's own start/settle edge. */
	actingBusy: boolean;
	/** The acting session id, when the caller already read it. */
	actingId?: string;
	/** A gate the wiring hands in: only a team member on a loaded bus dispatches. */
	enabled?: () => Promise<boolean>;
	/** Test seam: the parked-role re-file, defaulting to the mail helper. */
	refileAsk?: (input: RefileAskInput) => Promise<boolean>;
}

/** What one pass did, for a caller or a suite. */
export interface DispatchOutcome {
	woken: string[];
	escalated: string[];
	pruned: string[];
	changed: boolean;
}

/** One direct ask's replies judge, from the ledger messages a pass already read. */
function asksOf(messages: readonly WaitingMail[]): WaitingMail[] {
	return messages.filter((message) => message.kind === "ask");
}

/** Put one debt in the person queue and record its escalation reason. */
async function escalate(input: {
	dir: string;
	debt: Debt;
	at: number;
	me: { id?: string; label: string };
}): Promise<string> {
	const id = messageId(input.at);
	const text = escalationText(input.debt);
	await writeHumanMessage(input.dir, {
		id,
		from: input.me.id ?? "dispatch",
		fromLabel: input.me.label,
		to: "person",
		toLabel: "human queue",
		toRole: "person",
		kind: "event",
		text,
		key: `dispatch:${input.debt.key}`,
		...(input.debt.cardId === undefined ? {} : { about: `#${input.debt.cardId}` }),
		at: input.at,
	});
	await recordEscalation(input.dir, {
		id,
		trigger: "decision",
		reason: "context",
		why: text,
		by: input.me.label,
		at: input.at,
		...(input.debt.cardId === undefined ? {} : { card: input.debt.cardId }),
	}).catch(() => undefined);
	return id;
}

/**
 * Run one dispatch pass. Returns nothing when the lock could not be taken or the caller is disabled;
 * individual send failures leave their debt unrecorded so a later event retries it.
 */
export async function runDispatch(input: DispatchInput): Promise<DispatchOutcome | undefined> {
	if (input.enabled !== undefined && !(await input.enabled().catch(() => false))) return undefined;
	const clock = input.now;
	const now = clock();
	const store = await input.store();
	const rows = (await input.roster().catch(() => undefined)) ?? [];
	const cards = await input.cards();
	const round = input.roundOf(cards, now);
	const mail = await readMailLedger(
		store.dir,
		rows.map((row) => ({ id: row.id, label: row.label, told: [] })),
	);
	const debts = debtsOf({
		ready: round.ready,
		unreviewed: round.unreviewed,
		asks: asksOf(mail.messages),
		replies: mail.replies,
	});
	const me = await input.who();
	const actingId = input.actingId ?? me.id;
	const lock = await lockBoard(store.lockDir());
	if (lock === undefined) return undefined;
	const outcome: DispatchOutcome = { woken: [], escalated: [], pruned: [], changed: false };
	try {
		const ledger = await readDispatchLedgerState(store.dir);
		if (ledger.state === "refused") {
			throw new Error(
				`the dispatch ledger at ${dispatchPathOf(store.dir)} cannot be read (${ledger.error}); the file was left where it is.`,
			);
		}
		const file = ledger.file;
		const activeKeys = new Set(debts.map((debt) => debt.key));
		const { kept, dropped } = pruneResolved(file.entries, activeKeys);
		const entries: Record<string, DispatchEntry> = {};
		for (const entry of kept) entries[entry.key] = entry;
		outcome.changed = kept.length !== Object.keys(file.entries).length;
		for (const entry of dropped) {
			outcome.pruned.push(entry.key);
			if (entry.humanId !== undefined) {
				await discardHuman(store.dir, [entry.humanId]).catch(() => []);
			}
		}
		const seatRead = await readSeat(store.dir).catch(() => undefined);
		const seatHolder =
			seatRead?.kind === "lease" && now < seatRead.lease.leaseUntil ? seatRead.lease.holder.id : undefined;
		const facts: CandidateFacts = {
			rows,
			cards,
			now,
			actingId,
			actingBusy: input.actingBusy,
			...(seatHolder === undefined ? {} : { seatHolder }),
			...(store.perOwner === undefined ? {} : { perOwner: store.perOwner }),
		};
		const refile = input.refileAsk ?? refileParkedAsk;

		/** Every target already spent on this entry, including the current one. */
		const triedOf = (entry: DispatchEntry): Set<string> => {
			const tried = new Set<string>(entry.tried ?? []);
			if (entry.target !== undefined) tried.add(entry.target);
			return tried;
		};

		const escalateDebt = async (debt: Debt): Promise<void> => {
			const at = clock();
			const humanId = await escalate({ dir: store.dir, debt, at, me });
			entries[debt.key] = {
				key: debt.key,
				kind: debt.kind,
				ref: debt.ref,
				at,
				channel: "person",
				humanId,
				humanAt: at,
			};
			outcome.escalated.push(debt.key);
			outcome.changed = true;
		};

		/** Deliver one chosen target; false is a send that can be tried again later. */
		const dispatchTo = async (debt: Debt, target: { id: string; channel: DispatchChannel }, tried: Set<string>) => {
			if (target.channel === "inbox") {
				entries[debt.key] = {
					key: debt.key,
					kind: debt.kind,
					ref: debt.ref,
					at: clock(),
					channel: "inbox",
					target: target.id,
					tried: [...tried, target.id],
				};
				outcome.woken.push(debt.key);
				outcome.changed = true;
				return true;
			}
			if (target.channel === "ask") {
				const role = debt.askRole;
				if (role !== "lead" && role !== "reviewer") return false;
				const row = rows.find((candidate) => candidate.id === target.id);
				const previous = entries[debt.key];
				const moved = await refile({
					dir: store.dir,
					role: role as RoleAddress,
					messageId: debt.askId ?? debt.ref,
					target: target.id,
					targetLabel: row?.label ?? target.id,
					...(previous?.channel === "ask" && previous.target !== undefined ? { fromTarget: previous.target } : {}),
				}).catch(() => false);
				if (!moved) {
					await escalateDebt(debt);
					return true;
				}
				entries[debt.key] = {
					key: debt.key,
					kind: debt.kind,
					ref: debt.ref,
					at: clock(),
					channel: "ask",
					target: target.id,
					tried: [...tried, target.id],
				};
				outcome.woken.push(debt.key);
				outcome.changed = true;
				return true;
			}
			const text = wakeText(debt);
			if (text === undefined) return false;
			const sent = await input.send({
				to: target.id,
				text,
				key: `dispatch:${debt.key}`,
				...(debt.cardId === undefined ? {} : { about: `#${debt.cardId}` }),
			});
			if (!sent) return false;
			entries[debt.key] = {
				key: debt.key,
				kind: debt.kind,
				ref: debt.ref,
				at: clock(),
				channel: "wake",
				target: target.id,
				tried: [...tried, target.id],
			};
			outcome.woken.push(debt.key);
			outcome.changed = true;
			return true;
		};

		for (const debt of debts) {
			const existing = entries[debt.key];
			if (existing !== undefined) {
				if (entryVerdict(existing, debt, facts) === "keep") continue;
				const tried = triedOf(existing);
				const target = chooseTarget(debt, facts, tried);
				if (target === undefined) {
					await escalateDebt(debt);
					continue;
				}
				await dispatchTo(debt, target, tried);
				continue;
			}
			const target = chooseTarget(debt, facts);
			if (target === undefined) {
				await escalateDebt(debt);
				continue;
			}
			await dispatchTo(debt, target, new Set());
		}
		if (outcome.changed) {
			await writeJsonAtomic(dispatchPathOf(store.dir), { v: 1, entries } satisfies DispatchFile);
		}
		return outcome;
	} finally {
		await lock.release();
	}
}
