/**
 * The footer slot and contribution contract: registration and collection over `pi.events`, the
 * neutral refresh signal, cell collection, and the shared ladder's fixed rungs.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	collectFooterCells,
	collectFooterContributions,
	emitFooterRefresh,
	FOOTER_CONTRIBUTION_CHANNEL,
	FOOTER_LADDER,
	type FooterContribution,
	onFooterRefresh,
	registerFooterContribution,
} from "./footer-slot.ts";

/** A minimal event bus: the one shape the contract reads. */
function eventHub(): {
	pi: Pick<ExtensionAPI, "events">;
	handlers: Map<string, Array<(data: unknown) => void>>;
	emit(channel: string, data: unknown): void;
} {
	const handlers = new Map<string, Array<(data: unknown) => void>>();
	const pi = {
		events: {
			on: (channel: string, handler: (data: unknown) => void) => {
				const list = handlers.get(channel) ?? [];
				list.push(handler);
				handlers.set(channel, list);
				return () => {
					const current = handlers.get(channel) ?? [];
					handlers.set(
						channel,
						current.filter((candidate) => candidate !== handler),
					);
				};
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of handlers.get(channel) ?? []) handler(data);
			},
		},
	} as unknown as Pick<ExtensionAPI, "events">;
	return {
		pi,
		handlers,
		emit: (channel, data) => {
			for (const handler of handlers.get(channel) ?? []) handler(data);
		},
	};
}

function contribution(id: string, cells: FooterContribution["cells"] = () => []): FooterContribution {
	return { id, cells };
}

describe("the footer contribution contract", () => {
	test("collects nothing when no extension answers", () => {
		expect(collectFooterContributions(eventHub().pi)).toEqual([]);
	});

	test("collects a registered contribution and drops it on unsubscribe", () => {
		const hub = eventHub();
		const one = contribution("one");
		const off = registerFooterContribution(hub.pi, one);
		expect(collectFooterContributions(hub.pi)).toEqual([one]);
		off();
		expect(collectFooterContributions(hub.pi)).toEqual([]);
	});

	test("register ignores a malformed collect payload", () => {
		const hub = eventHub();
		const one = contribution("one");
		registerFooterContribution(hub.pi, one);
		hub.emit(FOOTER_CONTRIBUTION_CHANNEL, null);
		hub.emit(FOOTER_CONTRIBUTION_CHANNEL, { add: "not a function" });
		expect(collectFooterContributions(hub.pi)).toEqual([one]);
	});

	test("the refresh signal reaches a subscriber until unsubscribed", () => {
		const hub = eventHub();
		let calls = 0;
		const off = onFooterRefresh(hub.pi, () => {
			calls += 1;
		});
		emitFooterRefresh(hub.pi);
		expect(calls).toBe(1);
		off();
		emitFooterRefresh(hub.pi);
		expect(calls).toBe(1);
	});

	test("collects cells in contribution order and skips a throwing contribution", () => {
		const cellsOf = (): FooterContribution["cells"] => () => [
			{ slot: { line: 1, zone: "left", before: "cwd" }, segment: null, order: 0 },
			{ slot: { line: 1, zone: "left", before: "cwd" }, segment: null, order: 1 },
		];
		const cells = collectFooterCells(
			[
				contribution("one", cellsOf()),
				{
					id: "broken",
					cells: () => {
						throw new Error("no cells");
					},
				},
				contribution("two", cellsOf()),
			],
			{ theme: {} as never, statuses: new Map() },
		);
		expect(cells).toHaveLength(4);
	});
});

describe("the shared footer ladder", () => {
	test("keeps the established rungs the cells rank against", () => {
		expect(FOOTER_LADDER.gaugeBlocks).toBe(7);
		expect(FOOTER_LADDER.badgeSpace).toBe(4);
		expect(FOOTER_LADDER.leadingCell).toBe(2);
		expect(FOOTER_LADDER.branchCell).toBe(1);
	});
});
