/**
 * The `ask` tier's gate: one dialog per call, answers that outlive a turn only when a person says so,
 * and a refusal when there is nobody to ask.
 *
 * Four rules, and each is a way this tier could quietly become an `allow` or a silent refusal:
 *
 * - **A no is not re-asked in the same turn.** The answer is remembered per key for the turn and dropped
 *   when it ends, so a model that calls the same tool twice in one turn is answered once.
 * - **A session answer lives on the branch**, as a custom entry, allow or deny. Nothing here holds it in a
 *   map that would survive a `/tree` onto a branch nobody answered on — the gate reads the entries of the
 *   line the session is actually on, last entry wins, and a revocation clears either answer.
 * - **A repository answer persists only when the caller says it did.** Its callback answers false when no
 *   rule could be stored, and the call stays declined rather than silently allowed or denied.
 * - **No UI is a no.** An unanswered question fails closed, and says so, because a print-mode run or a
 *   dismissed dialog must not be a silent yes.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Verdict } from "./mode-stack.ts";

/** The custom entry a session-scoped yes is recorded in when the caller names none. */
export const ASK_ENTRY = "policy-ask";

/** The answers a keyed dialog offers, in the order it offers them. */
export const ASK_CHOICES = ["Allow this turn", "Allow for this session", "No"] as const;

/** The answers a call nobody has classified can have: a session-wide answer needs a name to file. */
export const ASK_ONCE_CHOICES = ["Allow once", "No"] as const;

/** The answer that remembers a yes for the whole repository, when the caller offers it. */
export const ASK_REPO_CHOICE = "Allow for this repository";

/** The answer that refuses a call for the whole session. */
export const ASK_DENY_SESSION_CHOICE = "Deny for this session";

/** The answer that refuses a call for the whole repository, when the caller offers it. */
export const ASK_DENY_REPO_CHOICE = "Deny for this repository";

/** What a declined call and an unanswerable one say, so a model does not retry either. */
export function declinedReason(why: string): string {
	return `${why} The human declined. Do not retry: ask them with \`question\` if you need it.`;
}

/** The sentence a call with nobody to ask earns. */
export function unanswerableReason(why: string): string {
	return `${why} Nobody could be asked: this session has no UI.`;
}

type BranchDecision = "allow" | "deny";

/** Replay a branch's ask entries: a later decision overrides an earlier one, revocation removes it. */
function replayBranchDecisions(entries: readonly unknown[], entryType: string): Map<string, BranchDecision> {
	const decisions = new Map<string, BranchDecision>();
	for (const raw of entries) {
		const entry = raw as { type?: string; customType?: string; data?: unknown };
		if (entry.type !== "custom" || entry.customType !== entryType) continue;
		const data = entry.data as { key?: unknown; revoked?: unknown; decision?: unknown } | undefined;
		const key = data?.key;
		if (typeof key !== "string" || key === "") continue;
		if (data?.revoked === true) {
			decisions.delete(key);
			continue;
		}
		if (data?.decision === "deny") decisions.set(key, "deny");
		else if (data?.decision === undefined || data?.decision === "allow") decisions.set(key, "allow");
	}
	return decisions;
}

/** The keys a branch carries: every session-scoped yes on the line this session is on, last entry wins. */
export function allowedKeys(entries: readonly unknown[], entryType: string = ASK_ENTRY): Set<string> {
	const keys = new Set<string>();
	for (const [key, decision] of replayBranchDecisions(entries, entryType)) {
		if (decision === "allow") keys.add(key);
	}
	return keys;
}

/** The keys a branch refuses: every session-scoped deny on the line this session is on, last entry wins. */
export function deniedKeys(entries: readonly unknown[], entryType: string = ASK_ENTRY): Set<string> {
	const keys = new Set<string>();
	for (const [key, decision] of replayBranchDecisions(entries, entryType)) {
		if (decision === "deny") keys.add(key);
	}
	return keys;
}

export interface AskGate {
	/**
	 * Ask whether a call may run, and answer `undefined` when it may or the sentence that refuses it.
	 *
	 * A call the mode did not put at `ask` is not this gate's question and passes through, so a caller can
	 * hand it every call.
	 */
	allow(ctx: ExtensionContext, call: string, verdict: Verdict): Promise<string | undefined>;
	/** Forget this turn's answers: called when the mode leaves, or the turn ends. */
	clear(): void;
}

/** What one gate files its session answers under, and how its dialog is titled. */
export interface AskGateOptions {
	/** The custom entry type a session-wide yes is recorded in; defaults to {@link ASK_ENTRY}. */
	entry?: string;
	/** The dialog title; defaults to naming the call. */
	title?: (call: string, verdict: Verdict) => string;
	/** Offer repository-wide answers for a call whose verdict names a selector; false declines without persisting. */
	repository?: {
		label?: string | ((verdict: Verdict) => string);
		allow: (verdict: Verdict, ctx: ExtensionContext) => Promise<boolean | void> | boolean | void;
		/** Offer a repository-wide deny beside the allow, when present. */
		deny?: (verdict: Verdict, ctx: ExtensionContext) => Promise<boolean | void> | boolean | void;
	};
}

export function createAskGate(pi: ExtensionAPI, options: AskGateOptions = {}): AskGate {
	const entryType = options.entry ?? ASK_ENTRY;
	/** This turn's answers, by key: a yes and a no both hold until the turn ends. */
	const turn = new Map<string, boolean>();
	/** The ask in flight per key, so a batch of parallel calls of one kind gets one dialog. */
	const inflight = new Map<string, Promise<string | undefined>>();
	/** Bumped by clear/turn_end, so a dialog that outlives its turn cannot answer into the next one. */
	let epoch = 0;
	const title = options.title ?? ((call: string): string => `Allow ${call}?`);

	const clear = (): void => {
		epoch += 1;
		turn.clear();
		inflight.clear();
	};

	/** One dialog, and the answers it can become. */
	const dialog = async (ctx: ExtensionContext, call: string, verdict: Verdict, key: string | undefined) => {
		if (!ctx.hasUI) return unanswerableReason(verdict.why);
		const mine = epoch;
		const repo = options.repository;
		const repoLabel = typeof repo?.label === "function" ? repo.label(verdict) : (repo?.label ?? ASK_REPO_CHOICE);
		const offersRepo = key !== undefined && repo !== undefined && verdict.selector !== undefined;
		const offersRepoDeny = offersRepo && repo?.deny !== undefined;
		const onceChoice = key === undefined ? ASK_ONCE_CHOICES[0] : ASK_CHOICES[0];
		const choices = [
			onceChoice,
			...(key === undefined
				? []
				: [
						ASK_CHOICES[1],
						...(offersRepo ? [repoLabel] : []),
						ASK_DENY_SESSION_CHOICE,
						...(offersRepoDeny ? [ASK_DENY_REPO_CHOICE] : []),
					]),
			ASK_CHOICES[2],
		];
		const answer = await ctx.ui.select(title(call, verdict), choices);
		// The turn that asked (or the mode that owned the gate) ended while the dialog was open:
		// neither its yes nor its no may leak into the next turn.
		if (mine !== epoch) return declinedReason(verdict.why);
		if (answer === onceChoice) {
			if (key !== undefined) turn.set(key, true);
			return undefined;
		}
		if (answer === ASK_CHOICES[1] && key !== undefined) {
			// The one answer that outlives the turn, recorded where a `/resume` will find it again.
			turn.set(key, true);
			pi.appendEntry(entryType, { key });
			return undefined;
		}
		if (answer === repoLabel && offersRepo && repo !== undefined) {
			let allowed: boolean | void = true;
			try {
				allowed = await repo.allow(verdict, ctx);
			} catch {
				allowed = false;
			}
			if (mine !== epoch) return declinedReason(verdict.why);
			if (allowed === false) {
				if (key !== undefined) turn.set(key, false);
				return declinedReason(verdict.why);
			}
			turn.set(key, true);
			return undefined;
		}
		if (answer === ASK_DENY_SESSION_CHOICE && key !== undefined) {
			turn.set(key, false);
			pi.appendEntry(entryType, { key, decision: "deny" });
			return declinedReason(verdict.why);
		}
		if (
			answer === ASK_DENY_REPO_CHOICE &&
			offersRepoDeny &&
			repo !== undefined &&
			repo.deny !== undefined &&
			key !== undefined
		) {
			let denied: boolean | void = true;
			try {
				denied = await repo.deny(verdict, ctx);
			} catch {
				denied = false;
			}
			if (denied === false) return declinedReason(verdict.why);
			turn.set(key, false);
			return declinedReason(verdict.why);
		}
		if (key !== undefined) turn.set(key, false);
		return declinedReason(verdict.why);
	};

	const allow = async (ctx: ExtensionContext, call: string, verdict: Verdict): Promise<string | undefined> => {
		if (verdict.tier !== "ask") return undefined;
		const key = verdict.key;
		if (key !== undefined) {
			const answered = turn.get(key);
			if (answered === true) return undefined;
			if (answered === false) return declinedReason(verdict.why);
			const remembered = replayBranchDecisions(ctx.sessionManager.getBranch(), entryType).get(key);
			if (remembered === "allow") return undefined;
			if (remembered === "deny") return declinedReason(verdict.why);
			const pending = inflight.get(key);
			if (pending !== undefined) return pending;
		}
		const asking = dialog(ctx, call, verdict, key);
		if (key === undefined) return asking;
		inflight.set(key, asking);
		try {
			return await asking;
		} finally {
			if (inflight.get(key) === asking) inflight.delete(key);
		}
	};

	// A turn's answers are its own: the next one asks again unless the person said "for this session".
	pi.on("turn_end", async () => {
		clear();
	});

	return { allow, clear };
}
