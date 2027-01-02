import { describe, expect, test } from "bun:test";
import type { ServerResponse } from "node:http";
import type { ArmTimer, RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { createSinks } from "./sink.ts";

function timer() {
	const jobs: Array<{ run: () => void; cancelled: boolean }> = [];
	const armed: number[] = [];
	let cancelled = 0;
	const arm: ArmTimer = (ms, run) => {
		armed.push(ms);
		const job = { run, cancelled: false };
		jobs.push(job);
		return () => {
			job.cancelled = true;
			cancelled += 1;
		};
	};
	return {
		armed,
		cancelled: () => cancelled,
		arm,
		fire: () => {
			while (jobs.length > 0) {
				const job = jobs.shift();
				if (job !== undefined && !job.cancelled) {
					job.run();
					return;
				}
			}
		},
	};
}

function quietBeat(): RepeatTimer {
	return () => () => {};
}

function response(): ServerResponse {
	let closed = false;
	return {
		writeHead: () => undefined,
		write: () => undefined,
		end: () => {
			closed = true;
		},
		destroy: () => {
			closed = true;
		},
		get destroyed() {
			return closed;
		},
		get writableEnded() {
			return closed;
		},
		get writableLength() {
			return 0;
		},
	} as unknown as ServerResponse;
}

describe("a mount's idle grace", () => {
	test("an in-flight request holds the mount open, and its end arms the grace", () => {
		const clock = timer();
		const idle: string[] = [];
		const sinks = createSinks({
			idle: { ms: 100, onIdle: (reason) => idle.push(reason) },
			timer: clock.arm,
			interval: quietBeat(),
		});
		const stream = sinks.attach(response(), { status: 200, headers: {} });
		const endRequest = sinks.beginRequest();
		stream.end();
		// The stream's departure finds a request still being answered, so no grace is armed.
		expect(clock.armed).toEqual([]);
		clock.fire();
		expect(idle).toEqual([]);

		endRequest();
		expect(clock.armed).toEqual([100]);
		clock.fire();
		expect(idle).toEqual(["last"]);
	});

	test("a request that begins inside the grace cancels it and re-arms on finish", () => {
		const clock = timer();
		const idle: string[] = [];
		const sinks = createSinks({
			idle: { ms: 100, onIdle: (reason) => idle.push(reason) },
			timer: clock.arm,
			interval: quietBeat(),
		});
		const stream = sinks.attach(response(), { status: 200, headers: {} });
		stream.end();
		expect(clock.armed).toEqual([100]);

		const endRequest = sinks.beginRequest();
		expect(clock.cancelled()).toBe(1);
		clock.fire();
		expect(idle).toEqual([]);

		endRequest();
		expect(clock.armed).toEqual([100, 100]);
		clock.fire();
		expect(idle).toEqual(["last"]);
	});

	test("disconnect ends streams but leaves the mount able to accept reconnects", () => {
		const clock = timer();
		const idle: string[] = [];
		const sinks = createSinks({
			idle: { ms: 100, onIdle: (reason) => idle.push(reason) },
			timer: clock.arm,
			interval: quietBeat(),
		});
		const first = sinks.attach(response(), { status: 200, headers: {} });
		sinks.disconnect();
		expect(sinks.size()).toBe(0);
		expect(clock.armed).toEqual([100]);
		const second = sinks.attach(response(), { status: 200, headers: {} });
		expect(sinks.size()).toBe(1);
		expect(clock.cancelled()).toBe(1);
		first.write("ignored");
		second.end();
		clock.fire();
		expect(idle).toEqual(["last"]);
	});

	test("setIdle replaces the grace callback and cancels the old timer", () => {
		const clock = timer();
		const first: string[] = [];
		const second: string[] = [];
		const sinks = createSinks({
			idle: { ms: 100, firstMs: 300, onIdle: (reason) => first.push(reason) },
			timer: clock.arm,
			interval: quietBeat(),
		});
		sinks.start();
		expect(clock.armed).toEqual([300]);
		sinks.setIdle({ ms: 100, firstMs: 200, onIdle: (reason) => second.push(reason) });
		expect(clock.cancelled()).toBe(1);
		expect(clock.armed).toEqual([300, 200]);
		clock.fire();
		expect(first).toEqual([]);
		expect(second).toEqual(["first"]);
	});

	test("a request before the first stream leaves the first grace in charge", () => {
		const clock = timer();
		const idle: string[] = [];
		const sinks = createSinks({
			idle: { ms: 100, firstMs: 300, onIdle: (reason) => idle.push(reason) },
			timer: clock.arm,
			interval: quietBeat(),
		});
		sinks.start();
		expect(clock.armed).toEqual([300]);
		const endRequest = sinks.beginRequest();
		expect(clock.cancelled()).toBe(1);
		endRequest();
		expect(clock.armed).toEqual([300, 300]);
		clock.fire();
		expect(idle).toEqual(["first"]);
	});
});
