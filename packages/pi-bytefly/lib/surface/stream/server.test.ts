/**
 * The kit's server-side event streams: who is listening, what they are told, and the closed-tab
 * grace a page may ask for.
 *
 * The registry lived in `extensions/plan/web-streams.ts` until every consumer had to reach into
 * plan for it; the plan's own cases still drive a real review over a socket (`web-stream.test.ts`),
 * so what was missing was the other half — unit cases over a hand-driven timer and a recording
 * sink. Those are the four grace scenarios the plan's browser suites already assert (a reload
 * inside the grace is not a departure, a page that is not the lifetime arms nothing, a reconnect
 * leaves the grace pending, a settled page is silent), reproduced here without a socket.
 *
 * Held apart from `web.test.ts`, which is at its size bar, and beside `live-stream.test.ts`, which
 * holds the client half of the same idea.
 */

import { describe, expect, test } from "bun:test";
import { graceTimer } from "../../../../../test/helpers/fixtures/http.ts";
import { settle } from "../../../../../test/helpers/process.ts";
import type { RepeatTimer } from "../../host/timer.ts";
import type { EventSink } from "../http/index.ts";
import { createStreams, eventFrame, type StreamRegistry } from "./server.ts";

/** A page: the frames it was sent, the frames it was ended with, and how often it was closed. */
function page(): { sink: EventSink; frames: string[]; ended: string[]; closed: { count: number } } {
	const frames: string[] = [];
	const ended: string[] = [];
	const closed = { count: 0 };
	return {
		frames,
		ended,
		closed,
		sink: {
			write: (written) => {
				frames.push(written);
			},
			end: (last) => {
				closed.count += 1;
				if (last !== undefined) ended.push(last);
			},
		},
	};
}

/** A review-shaped registry: the owner page is the lifetime, with a grace a case fires by hand. */
function review(): { streams: StreamRegistry; timer: ReturnType<typeof graceTimer>; abandoned: number[] } {
	const timer = graceTimer();
	const abandoned: number[] = [];
	const streams = createStreams({
		lifetime: (record) => record.key === "owner",
		onAbandoned: () => abandoned.push(1),
		graceMs: 5_000,
		schedule: timer.timer,
		settled: () => false,
	});
	return { streams, timer, abandoned };
}

/** A ticker that fires only when the case says so, and counts the arms and the parks. */
function tickTimer(): { timer: RepeatTimer; fire(): Promise<void>; arms: number; stops: number } {
	let pending: (() => void) | undefined;
	const state = {
		arms: 0,
		stops: 0,
		timer: ((_ms: number, tick: () => void) => {
			state.arms += 1;
			pending = tick;
			return () => {
				pending = undefined;
				state.stops += 1;
			};
		}) as RepeatTimer,
		fire: async () => {
			pending?.();
			await settle();
		},
	};
	return state;
}

/** A registry shaped like the browse page's: a cadence, and nothing else asked of it. */
function cadence(frame: () => Promise<string>, event?: string) {
	const timer = tickTimer();
	const streams = createStreams({ tick: { intervalMs: 3_000, event, frame, timer: timer.timer } });
	return { streams, timer };
}

describe("the stream registry", () => {
	test("tells every open page, and only the ones a filter names", () => {
		const { streams } = review();
		const owner = page();
		const reader = page();
		streams.add(owner.sink, { key: "owner" });
		streams.add(reader.sink, { key: "reviewer", token: "r1" });

		streams.broadcast("comment");
		expect(owner.frames).toEqual(["data: comment\n\n"]);
		expect(reader.frames).toEqual(["data: comment\n\n"]);

		streams.broadcast("comment", { key: "owner" });
		expect(owner.frames).toHaveLength(2);
		expect(reader.frames).toHaveLength(1);

		streams.broadcast("comment", { token: "r1" });
		expect(owner.frames).toHaveLength(2);
		expect(reader.frames).toHaveLength(2);
	});

	test("ends a stream with the frame it was last told", () => {
		const { streams } = review();
		const owner = page();
		streams.add(owner.sink, { key: "owner" });

		streams.end("closed");

		expect(owner.ended).toEqual(["data: closed\n\n"]);
		expect(owner.frames).toEqual([]);
	});

	test("a frameless end closes the stream and writes nothing, which is what a teardown wants", () => {
		const { streams } = review();
		const owner = page();
		streams.add(owner.sink, { key: "owner" });

		streams.end();

		expect(owner.closed.count).toBe(1);
		expect(owner.ended).toEqual([]);
		expect(owner.frames).toEqual([]);
	});

	test("counts every stream, while pageOpen counts only the lifetime's", () => {
		const { streams } = review();
		// A reader is a stream and not a page: one count notices it, the other must not.
		const reader = page();
		const owner = page();
		streams.add(reader.sink, { key: "reviewer", token: "r1" });
		streams.add(owner.sink, { key: "owner" });

		expect(streams.size()).toBe(2);
		expect(streams.pageOpen()).toBe(1);

		streams.remove(reader.sink);
		expect(streams.size()).toBe(1);
		expect(streams.pageOpen()).toBe(1);
	});

	test("arms the grace when the lifetime's last page closes, and stands it down on a reconnect", () => {
		const { streams, timer, abandoned } = review();
		const first = page();
		streams.add(first.sink, { key: "owner" });
		expect(streams.pageOpen()).toBe(1);

		streams.remove(first.sink);
		expect(timer.armed).toBe(1);
		expect(streams.pageOpen()).toBe(0);

		// A reload inside the grace: the timer is cancelled, and firing the armed callback would be
		// a departure that did not happen, so the case proves the cancel by firing nothing.
		const second = page();
		streams.add(second.sink, { key: "owner" });
		expect(timer.cancelled).toBe(1);
		timer.fire();
		expect(abandoned).toEqual([]);
	});

	test("reports the departure only when the grace runs out with no page open", () => {
		const { streams, timer, abandoned } = review();
		const only = page();
		streams.add(only.sink, { key: "owner" });
		streams.remove(only.sink);

		timer.fire();

		expect(abandoned).toEqual([1]);
	});

	test("a page that is not the lifetime arms nothing, and its reconnect cancels nothing", () => {
		const { streams, timer, abandoned } = review();
		const reader = page();
		streams.add(reader.sink, { key: "reviewer", token: "r1" });
		streams.remove(reader.sink);

		expect(timer.armed).toBe(0);
		expect(streams.pageOpen()).toBe(0);
		timer.fire();
		expect(abandoned).toEqual([]);
	});

	test("a settled page arms nothing, so a teardown close is silent", () => {
		const timer = graceTimer();
		const abandoned: number[] = [];
		let settled = false;
		const streams = createStreams({
			lifetime: (record) => record.key === "owner",
			onAbandoned: () => abandoned.push(1),
			graceMs: 5_000,
			schedule: timer.timer,
			settled: () => settled,
		});
		const only = page();
		streams.add(only.sink, { key: "owner" });
		settled = true;
		streams.remove(only.sink);

		expect(timer.armed).toBe(0);
		expect(abandoned).toEqual([]);
	});

	test("a plain fan-out — no lifetime — broadcasts and ends, and never arms a timer", () => {
		const timer = graceTimer();
		const streams = createStreams({ schedule: timer.timer });
		const one = page();
		const two = page();
		streams.add(one.sink, { key: "card" });
		streams.add(two.sink, { key: "card" });

		streams.broadcast("changed");
		streams.remove(one.sink);
		streams.remove(two.sink);

		expect(one.frames).toEqual(["data: changed\n\n"]);
		expect(two.frames).toEqual(["data: changed\n\n"]);
		// Nothing to report to and nothing to count: a fan-out has no page whose leaving decides it.
		expect(timer.armed).toBe(0);
		expect(streams.pageOpen()).toBe(0);
	});

	test("cancelDrop stands a pending grace down, and clear drops the map", () => {
		const { streams, timer, abandoned } = review();
		const only = page();
		streams.add(only.sink, { key: "owner" });
		streams.remove(only.sink);
		expect(timer.armed).toBe(1);

		streams.cancelDrop();
		expect(timer.cancelled).toBe(1);
		timer.fire();
		expect(abandoned).toEqual([]);

		streams.add(page().sink, { key: "owner" });
		expect(streams.pageOpen()).toBe(1);
		streams.clear();
		expect(streams.pageOpen()).toBe(0);
	});
});

/**
 * The cadence a page keeps on its own: the one thing the registry is told to say rather than
 * asked to relay. Its four cases are what the browse page's channel owned before this seam had a
 * tick — armed on the first page, parked on the last, one snapshot per tick however many pages,
 * and never two ticks in flight.
 */
describe("a registry's own cadence", () => {
	test("arms with the first page and parks with the last, and a new page arms it again", () => {
		const { streams, timer } = cadence(async () => "tick");
		const first = page();
		const second = page();
		streams.add(first.sink, { key: "page" });
		expect(timer.arms).toBe(1);
		streams.add(second.sink, { key: "page" });
		expect(timer.arms).toBe(1);

		streams.remove(first.sink);
		expect(timer.stops).toBe(0);
		streams.remove(second.sink);
		expect(timer.stops).toBe(1);

		streams.add(page().sink, { key: "page" });
		expect(timer.arms).toBe(2);
	});

	test("asks for one frame per tick, and sends it to every page", async () => {
		let reads = 0;
		const { streams, timer } = cadence(async () => {
			reads += 1;
			return `{"read":${reads}}`;
		});
		const first = page();
		const second = page();
		streams.add(first.sink, { key: "page" });
		streams.add(second.sink, { key: "page" });

		await timer.fire();

		expect(reads).toBe(1);
		expect(first.frames).toEqual(['data: {"read":1}\n\n']);
		expect(second.frames).toEqual(first.frames);
	});

	test("names the frame when the tick carries an event", async () => {
		const { streams, timer } = cadence(async () => "{}", "status");
		const only = page();
		streams.add(only.sink, { key: "page" });

		await timer.fire();

		expect(only.frames).toEqual(["event: status\ndata: {}\n\n"]);
	});

	test("does not start a second read while one is still in flight", async () => {
		let reads = 0;
		let release: (payload: string) => void = () => {};
		const { streams, timer } = cadence(() => {
			reads += 1;
			return new Promise<string>((resolve) => {
				release = resolve;
			});
		});
		streams.add(page().sink, { key: "page" });

		await timer.fire();
		await timer.fire();
		expect(reads).toBe(1);

		release("late");
		await settle();
		await timer.fire();
		expect(reads).toBe(2);
	});

	test("a tick that cannot read writes nothing, and the next one still runs", async () => {
		let reads = 0;
		const { streams, timer } = cadence(async () => {
			reads += 1;
			if (reads === 1) throw new Error("git is not here");
			return "ok";
		});
		const only = page();
		streams.add(only.sink, { key: "page" });

		await timer.fire();
		expect(only.frames).toEqual([]);

		await timer.fire();
		expect(only.frames).toEqual(["data: ok\n\n"]);
	});

	test("clear parks the tick, so a teardown leaves no interval behind", () => {
		const { streams, timer } = cadence(async () => "tick");
		streams.add(page().sink, { key: "page" });

		streams.clear();

		expect(timer.stops).toBe(1);
	});
});

/**
 * The bytes, against hand-typed literals rather than against the helper twice.
 *
 * Every case here is written out in full — a space after the colon, no space before the blank line —
 * because these are what an `EventSource` parses, and a case that compares `eventFrame(x)` with `eventFrame(x)`
 * or with a template built from the same expression proves nothing about them (#846).
 */
describe("a frame's bytes", () => {
	test("an unnamed frame is one data line and a blank line", () => {
		expect(eventFrame("tick")).toBe("data: tick\n\n");
	});

	test("a named frame puts the event line first", () => {
		expect(eventFrame("{}", "status")).toBe("event: status\ndata: {}\n\n");
	});

	test("a payload whose text holds a newline is still one data line", () => {
		// JSON.stringify escapes it, which is the shape every page sends: the helper neither splits
		// the payload nor escapes it, so the spec's per-line `data:` prefix is deliberately not
		// what this writes.
		expect(eventFrame(JSON.stringify({ text: "a\nb" }))).toBe('data: {"text":"a\\nb"}\n\n');
	});
});
