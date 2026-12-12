/**
 * The WeChat status screen: a stored account, an open bridge serving three peers,
 * one of them mid-turn, and the view built from the two.
 */

import type { BridgeStatus } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/bridge.ts";
import { statusView } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/text/status.ts";
import type { BotCredentials } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/types.ts";
import { now } from "./shared.ts";

/** A stored account and an open bridge serving three peers, one of them mid-turn. */
export const WECHAT_ACCOUNT: BotCredentials = {
	botToken: "token",
	ilinkUserId: "owner@im.wechat",
	ilinkBotId: "bot-id",
	baseUrl: "https://ilink.example.invalid",
	botAgent: "pi",
	createdAt: now - 9 * 24 * 60 * 60_000,
};
export const WECHAT_BRIDGE: BridgeStatus = {
	state: "running",
	turnsRunning: true,
	owner: "owner@im.wechat",
	queued: 2,
	turn: { status: "running", queued: 2, runningMs: 48_000, sessionAgeMs: 60 * 60_000 },
	refused: 1,
	refusedPeers: ["stranger@im.wechat"],
	mediaDropped: 0,
	promptPending: true,
	// One conversation, so one question can be waiting on it.
	prompts: [
		{ peer: "owner@im.wechat", kind: "select", title: "Which migration should run first?", startedAt: now - 90_000 },
	],
	startedAt: now - 3 * 60 * 60_000,
	lastPollAt: now - 2_000,
};
export const WECHAT_VIEW = statusView(WECHAT_ACCOUNT, WECHAT_BRIDGE, now);
