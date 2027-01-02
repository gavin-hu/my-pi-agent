import { describe, expect, test } from "bun:test";
import type { MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { type BoardWire, withViewerSelf } from "../card/view.ts";
import { createBoardServer } from "./server.ts";

const flush = async (): Promise<void> => {
	for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

function wire(): BoardWire {
	return {
		sig: "base",
		teammates: [
			{ id: "s1", name: "one", label: "one", state: "live", seen: 1, mail: 0 },
			{ id: "s2", name: "two", label: "two", state: "live", seen: 1, mail: 0 },
			{ id: "s3", name: "three", label: "three", state: "gone", seen: 1, mail: 0 },
		],
		seat: { holder: "s1", authority: "keyboard" },
	} as unknown as BoardWire;
}

describe("the board server's per-tab viewer", () => {
	test("each stream and snapshot request resolves its own live viewer, and a gone viewer gets none", async () => {
		let mountedSpec: MountSpec | undefined;
		let tick: (() => void) | undefined;
		const base = wire();
		const view = async (viewer?: string) => withViewerSelf(base, viewer);
		const started = await createBoardServer({
			mount: async (spec) => {
				mountedSpec = spec;
				return {
					kind: "mounted",
					mount: {
						base: spec.prefix,
						origin: "http://127.0.0.1:4801",
						port: 4801,
						attach: () => () => {},
						release: async () => undefined,
					},
				};
			},
			session: "s1",
			workspace: "/board",
			token: "tok",
			page: async () => "<!doctype html>",
			script: "",
			css: "",
			deskScript: "",
			view,
			interval: (_ms, run) => {
				tick = run;
				return () => {};
			},
		});
		expect(started.kind).toBe("served");
		if (started.kind !== "served" || mountedSpec === undefined) return;
		const handler = mountedSpec.handler;

		const snapshot = await handler({
			method: "GET",
			url: "/api/board?token=tok&viewer=s1",
			headers: { host: "127.0.0.1:4801" },
			body: "",
		});
		if (snapshot.result.stream === true) throw new Error("snapshot must not stream");
		expect(JSON.parse(String(snapshot.result.body ?? "{}")).seat.self).toBe("s1");

		const generic = await handler({
			method: "GET",
			url: "/api/board?token=tok",
			headers: { host: "127.0.0.1:4801" },
			body: "",
		});
		if (generic.result.stream === true) throw new Error("snapshot must not stream");
		expect(JSON.parse(String(generic.result.body ?? "{}")).seat.self).toBeUndefined();

		const open = async (viewer: string) => {
			const reply = await handler({
				method: "GET",
				url: `/events?token=tok&viewer=${viewer}`,
				headers: { host: "127.0.0.1:4801" },
				body: "",
			});
			if (reply.openSink === undefined) throw new Error("events must open a sink");
			const frames: string[] = [];
			reply.openSink({ write: (frame) => frames.push(frame), end: () => {} });
			await flush();
			return frames;
		};

		const first = await open("s1");
		const second = await open("s2");
		const gone = await open("s3");
		expect(first.at(-1)).toContain('"self":"s1"');
		expect(second.at(-1)).toContain('"self":"s2"');
		expect(gone.at(-1)).not.toContain('"self"');

		base.sig = "base-2";
		tick?.();
		await flush();
		expect(first.at(-1)).toContain('"self":"s1"');
		expect(second.at(-1)).toContain('"self":"s2"');
		expect(gone.at(-1)).not.toContain('"self"');
	});
});
