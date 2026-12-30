/**
 * Gather the data the status bar renders.
 *
 * `createSnapshotReader` memoizes the two scans the bar would otherwise repeat
 * on every frame: the pricing walk over the session entries, and the host's
 * context-usage estimate (which rebuilds the session projection). A session can
 * hold thousands of entries and the footer renders on every frame. The config is
 * captured when the reader is built, so re-reading the file means building a new
 * reader (which is what installing the footer does).
 *
 * The child-run ledger's version joins the memo key: a finished subagent invalidates
 * the same way an appended entry does, so the roll-up appears on the next frame
 * without re-pricing every frame.
 */

import { homedir } from "node:os";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { DelegationLedger } from "../delegation.ts";
import { createPricer } from "../price/price.ts";
import type { ByteflyConfig } from "../price/types.ts";
import { zeroUsage } from "@gavin-hu/pi-bytefly/lib/host/usage.ts";
import type { ContextInfo, DelegationTotals, FooterData, StatusSnapshot, UsageTotals } from "../types.ts";
import { usageRecords } from "./entries.ts";

/**
 * The reader that memoizes both scans by branch leaf and model.
 *
 * Every append moves the session's leaf, and the context estimate depends on the
 * active model's window, so `sessionId:leafId:model` is enough to know the totals
 * are stale; this avoids copying the full entry list and rebuilding the session
 * projection per frame. Pi's own footer memoizes its stats on the same idea.
 */
export type SnapshotReader = (ctx: ExtensionContext, footerData: FooterData) => StatusSnapshot;

export function createSnapshotReader(
	config: ByteflyConfig,
	delegation: DelegationLedger,
	resolveHome: () => string | undefined = homedir,
	resolveTracking: () => StatusSnapshot["tracking"] = () => null,
): SnapshotReader {
	const price = createPricer(config);
	// Asked once, when the reader is built: a home directory does not move inside a session, and
	// `os.homedir()` may reach the password database — which a frame must not do.
	const home = resolveHome();
	let key: string | null = null;
	let usage: UsageTotals = zeroUsage();
	let delegationTotals: DelegationTotals = { runs: 0, usage: zeroUsage() };
	let cacheHitRate: number | null = null;
	let context: ContextInfo = { tokens: null, contextWindow: 0, percent: null };

	return (ctx: ExtensionContext, footerData: FooterData): StatusSnapshot => {
		const session = ctx.sessionManager;
		const current = ctx.model;
		const nextKey = `${session.getSessionId()}:${session.getLeafId() ?? ""}:${current?.provider ?? ""}/${current?.id ?? ""}:${delegation.version()}`;
		if (nextKey !== key) {
			const active = current ? { provider: current.provider, model: current.id } : undefined;
			const scanned = usageRecords(session.getEntries(), active);
			usage = price(scanned.records);
			cacheHitRate = scanned.cacheHitRate;
			// The child runs are priced by the same pricer, so a currency or rate
			// change moves both numbers together — and neither is folded into the other.
			delegationTotals = { runs: delegation.runs(), usage: price(delegation.records()) };

			const usageInfo = ctx.getContextUsage();
			context = {
				tokens: usageInfo?.tokens ?? null,
				contextWindow: usageInfo?.contextWindow ?? current?.contextWindow ?? 0,
				percent: usageInfo?.percent ?? null,
			};
			key = nextKey;
		}

		const model = current
			? { id: current.id, provider: current.provider, reasoning: current.reasoning === true }
			: null;

		return {
			// The session checkout, and the home it shortens against: neither is a read, so a frame asks
			// the context and gets an answer. Isolation is carried by the worktree status chip.
			cwd: ctx.cwd,
			home,
			// The counts are held for the same reason: the read behind them is a process, and a frame asks
			// the resolver rather than git.
			tracking: resolveTracking(),
			branch: footerData.getGitBranch(),
			statuses: footerData.getExtensionStatuses(),
			model,
			thinkingLevel: ctx.thinkingLevel ?? null,
			context,
			usage,
			currency: config.currency,
			cacheHitRate,
			providerCount: footerData.getAvailableProviderCount(),
			delegation: delegationTotals,
		};
	};
}
