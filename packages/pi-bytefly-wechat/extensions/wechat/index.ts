/**
 * wechat — a bridge between Pi and WeChat: one account, one conversation.
 *
 * The chat is this Pi session. An inbound message from the account's owner starts a
 * turn here (`sendUserMessage`), the run's deltas stream back to the phone, and the
 * run's settle ends it, so the phone and the terminal share one transcript, one
 * model, and one toolset. The bridge is bound to the session and started and stopped
 * by hand: `/wechat start` records the binding on the session branch and opens the
 * poller, `/wechat stop` closes it and records the stop, and a stored account alone
 * starts nothing. `/wechat` opens the control screen. See `README.md`.
 *
 * Load with:  pi --extension ./extensions/wechat
 */

import { type ExtensionAPI, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerPolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { GLYPHS, setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { BridgeState } from "./bridge.ts";
import { registerCommands, type CommandDeps } from "./commands/commands.ts";
import { migrateCredentials, saveAccount, storedAccount } from "./state/credentials.ts";
import { registerTools } from "./tools.ts";
import { WECHAT_POLICY } from "./contribution.ts";
import { createRuntime, type WechatDeps } from "./runtime.ts";

export type { WechatDeps } from "./runtime.ts";

/**
 * The chip text for a bridge state: a success chip while connected, and an error
 * chip that persists after a session expiry until the user reconnects or stops
 * the bridge. `stopped` publishes nothing.
 */
export function wechatChip(theme: Theme, state: BridgeState): string | undefined {
	switch (state) {
		case "running":
			return paint(theme, "ok", `${GLYPHS.bridge} wechat`);
		case "expired":
			return paint(theme, "bad", `${GLYPHS.bridge} wechat expired`);
		case "stopped":
			return undefined;
	}
}

export default function wechat(pi: ExtensionAPI, deps: WechatDeps = {}): void {
	if (!isExtensionEnabled("wechat")) return;
	// The pack's policy row and route exemption answer the base policy bus.
	registerPolicyContribution(pi, WECHAT_POLICY);

	const runtime = createRuntime({
		pi,
		deps,
		onStateChange: (state, ui) => {
			if (!ui) return;
			try {
				setChip(ui, STATUS_KEYS.bridge, wechatChip(ui.theme, state));
			} catch {
				// The chip is best-effort; a headless or themeless UI must not break open/close.
			}
		},
	});

	const commandDeps: CommandDeps = {
		getBridge: () => runtime.bridge(),
		startBridge: (ctx) => runtime.startBridge(ctx),
		stopBridge: () => runtime.stopBridge(),
		createLoginClient: (cwd) => runtime.createLoginClient(cwd),
		saveAccount,
		storedAccount,
		readHistory: (count) => runtime.readHistory(count),
		logout: () => runtime.logout(),
		now: () => Date.now(),
	};

	registerCommands(pi, commandDeps);
	// A tool call is the other reader that can arrive first: it joins a start the
	// session already began, and never begins one — the bridge is opened by hand.
	registerTools(pi, {
		getBridge: async () => {
			// A tool joins a start that is already happening — the frame's reconcile or a
			// hand start's build — and never begins one: the bridge is opened by hand.
			await runtime.settle();
			return runtime.bridge();
		},
	});

	pi.on("session_start", (_event, ctx: ExtensionContext) => {
		runtime.setContext(ctx);
		ensureDeferredToolSearch(pi);
		// One account per file: a file an older version wrote as a map is rewritten
		// once, so the accounts it listed beside the active one stop existing.
		try {
			migrateCredentials();
		} catch {
			// The rewrite is housekeeping; a read of a legacy file still works.
		}
		// A session that bound an account opens it again here, which is what makes
		// `/resume`, `/reload`, and the RPC double start land on one poller; a
		// session with no binding — a fresh `/new`, or one that never started it —
		// opens nothing.
		runtime.startDeferred(ctx);
	});
	// A tree jump lands on another branch, whose binding may be a different account
	// or none: the running poller is reconciled with what the branch now says.
	pi.on("session_tree", (_event, ctx: ExtensionContext) => {
		runtime.startDeferred(ctx);
	});

	pi.on("session_shutdown", () => {
		// Shutdown is emitted before the host resets the UI, so the chip is still ours to clear.
		const ui = runtime.context()?.ui;
		setChip(ui, STATUS_KEYS.bridge, undefined);
		runtime.shutdown((line) => {
			try {
				ui?.notify(line, "warning");
			} catch {
				// A host without a status line must not make a miss a crash.
			}
		});
	});
}
