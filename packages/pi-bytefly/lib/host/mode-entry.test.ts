/**
 * The plan entry consent labels: three outcome-named answers in the turn's language.
 *
 * The dialog's words are the contract the `enter` tool matches on, so each answer
 * stays distinct and neither affirmative is a permission phrase for a read-only mode.
 */

import { describe, expect, test } from "bun:test";
import { INTERACTION_TURN_KEY, type InteractionChannel } from "./interaction.ts";
import { planEnterOptions } from "./mode-entry.ts";

function remoteCarrier(language: "zh" | "en") {
	const channel: InteractionChannel = {
		isActive: () => true,
		request: async () => ({ kind: "cancelled" }),
		post: async () => {},
		postFile: async () => true,
		language: () => language,
	};
	return { mode: "tui" as const, ui: { [INTERACTION_TURN_KEY]: channel } };
}

describe("plan entry consent labels", () => {
	test("offers enter once, enter for the session and an explicit no in English", () => {
		expect(planEnterOptions({ ui: undefined, mode: "tui" })).toEqual([
			"Enter plan mode",
			"Enter and don't ask again this session",
			"No, stay in normal mode",
		]);
	});

	test("answers in the remote channel's Chinese", () => {
		expect(planEnterOptions(remoteCarrier("zh"))).toEqual([
			"进入 plan 模式",
			"进入，且本会话不再询问",
			"否，留在普通模式",
		]);
	});

	test("keeps the three answers distinct so one label maps to one outcome", () => {
		expect(new Set(planEnterOptions(remoteCarrier("en"))).size).toBe(3);
		expect(new Set(planEnterOptions(remoteCarrier("zh"))).size).toBe(3);
	});
});
