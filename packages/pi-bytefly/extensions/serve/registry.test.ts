import { describe, expect, test } from "bun:test";
import type { MountOutcome, MountRequest, MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { createServeRegistry, createServeState, type ServeState } from "./registry.ts";

interface FakeState {
	opened: number;
	closed: number;
	mounts: Map<string, string[]>;
	attempts: number[][];
	busy: Set<number>;
	handlers: Map<string, MountSpec["handler"]>;
}

function fakeRuntime(state: FakeState): typeof import("./serve.ts") {
	return {
		async serveHttp(options: { ports: readonly number[] }) {
			state.attempts.push([...options.ports]);
			let port = 0;
			for (const wanted of options.ports) {
				const candidate = wanted === 0 ? 41000 + state.opened : wanted;
				if (!state.busy.has(candidate)) {
					port = candidate;
					break;
				}
			}
			if (port === 0) {
				throw Object.assign(new Error("port in use"), { code: "EADDRINUSE" });
			}
			state.opened += 1;
			state.busy.add(port);
			const prefixes = new Set<string>();
			state.mounts.set(`${port}`, [...prefixes]);
			let live = true;
			return {
				port,
				origin: `http://127.0.0.1:${port}`,
				mount(spec: { prefix: string; handler: MountSpec["handler"] }) {
					if (!live || prefixes.has(spec.prefix)) return undefined;
					prefixes.add(spec.prefix);
					state.mounts.set(`${port}`, [...prefixes]);
					const handlerKey = `${port}${spec.prefix}`;
					state.handlers.set(handlerKey, spec.handler);
					return {
						base: spec.prefix,
						port,
						origin: `http://127.0.0.1:${port}`,
						async release() {
							if (!prefixes.delete(spec.prefix)) return;
							state.mounts.set(`${port}`, [...prefixes]);
							if (prefixes.size === 0 && live) {
								live = false;
								state.busy.delete(port);
								state.closed += 1;
							}
						},
					};
				},
				async close() {
					if (!live) return;
					live = false;
					state.busy.delete(port);
					state.closed += 1;
				},
			};
		},
	} as unknown as typeof import("./serve.ts");
}

function mountedState(): { state: FakeState; shared: ServeState } {
	return {
		state: {
			opened: 0,
			closed: 0,
			mounts: new Map(),
			attempts: [],
			busy: new Set(),
			handlers: new Map(),
		},
		shared: createServeState(),
	};
}

function specs(): { handler: MountSpec["handler"] } {
	return {
		handler: async () => ({ result: { status: 200, headers: {}, body: "" } }),
	};
}

function registryFor(
	fake: FakeState,
	shared: ServeState,
	ports = 0,
	options: { pin?: number; pick?: () => number; onPort?: (session: string, port: number | undefined) => void } = {},
) {
	let next = ports;
	return createServeRegistry({
		state: shared,
		portFor: () => options.pin ?? 0,
		pickPort: () => {
			if (options.pick !== undefined) return options.pick();
			next += 1;
			return 4800 + next;
		},
		...(options.onPort === undefined ? {} : { onPort: options.onPort }),
		loadServe: async () => fakeRuntime(fake),
	});
}

function request(registry: ReturnType<typeof registryFor>, spec: Omit<MountSpec, "handler">): Promise<MountOutcome> {
	const { handler } = specs();
	const mount: MountRequest = { spec: { ...spec, handler }, respond: () => undefined };
	return new Promise((resolve) => {
		registry.handle({
			...mount,
			respond: (answer) => {
				void Promise.resolve(answer).then(resolve);
			},
		});
	});
}

describe("serve registry workspace scope", () => {
	test("a workspace server survives a session close and is shared by the replacement session", async () => {
		const { state, shared } = mountedState();
		const first = registryFor(state, shared);
		const firstMount = await request(first, {
			session: "s1",
			prefix: "/team",
			scope: "workspace",
			workspace: "/board",
			cwd: "/repo",
		});
		expect(firstMount.kind).toBe("mounted");
		if (firstMount.kind !== "mounted") return;

		await first.closeSession("s1");
		expect(state.closed).toBe(0);
		expect(state.opened).toBe(1);

		const replacement = registryFor(state, shared);
		const secondMount = await request(replacement, {
			session: "s2",
			prefix: "/code",
			scope: "workspace",
			workspace: "/board",
			cwd: "/repo",
		});
		expect(secondMount.kind).toBe("mounted");
		if (secondMount.kind !== "mounted") return;
		expect(secondMount.mount.port).toBe(firstMount.mount.port);
		expect(state.opened).toBe(1);

		await firstMount.mount.release();
		expect(state.closed).toBe(0);
		await secondMount.mount.release();
		expect(state.closed).toBe(1);
	});

	test("a session server still closes when its session ends", async () => {
		const { state, shared } = mountedState();
		const registry = registryFor(state, shared);
		const mounted = await request(registry, { session: "s1", prefix: "/code" });
		expect(mounted.kind).toBe("mounted");
		await registry.closeSession("s1");
		expect(state.closed).toBe(1);
	});

	test("a workspace mount requires a non-empty workspace key", async () => {
		const { state, shared } = mountedState();
		const registry = registryFor(state, shared);
		const mounted = await request(registry, { session: "s1", prefix: "/team", scope: "workspace" });
		expect(mounted.kind).toBe("refused");
		if (mounted.kind === "refused") expect(mounted.reason).toContain("workspace");
	});

	test("a released workspace mount rebinds its remembered port for the replacement runtime", async () => {
		const { state, shared } = mountedState();
		const registry = registryFor(state, shared);
		const mounted = await request(registry, { session: "s1", prefix: "/team", scope: "workspace", workspace: "/w" });
		expect(mounted.kind).toBe("mounted");
		if (mounted.kind !== "mounted") return;
		const port = mounted.mount.port;
		await mounted.mount.release();
		expect(state.closed).toBe(1);

		const replacement = registryFor(state, shared);
		const remounted = await request(replacement, {
			session: "s2",
			prefix: "/team",
			scope: "workspace",
			workspace: "/w",
			cwd: "/repo",
		});
		expect(remounted.kind).toBe("mounted");
		if (remounted.kind !== "mounted") return;
		expect(remounted.mount.port).toBe(port);
		expect(state.opened).toBe(2);
	});

	test("a workspace server claims the pinned port so a later session falls back", async () => {
		const { state, shared } = mountedState();
		const pinned = 4177;
		const registry = registryFor(state, shared, 0, { pin: pinned, pick: () => pinned });
		const workspace = await request(registry, {
			session: "s1",
			prefix: "/team",
			scope: "workspace",
			workspace: "/w",
		});
		expect(workspace.kind).toBe("mounted");
		if (workspace.kind !== "mounted") return;
		expect(workspace.mount.port).toBe(pinned);
		expect(shared.pinnedBy).toBe("workspace:/w");

		const session = await request(registry, { session: "s1", prefix: "/plan" });
		expect(session.kind).toBe("mounted");
		if (session.kind !== "mounted") return;
		expect(session.mount.port).not.toBe(pinned);
	});

	test("releasing a workspace server clears its port claim", async () => {
		const { state, shared } = mountedState();
		const pinned = 4178;
		const registry = registryFor(state, shared, 0, { pin: pinned, pick: () => pinned });
		const workspace = await request(registry, {
			session: "s1",
			prefix: "/team",
			scope: "workspace",
			workspace: "/w",
		});
		expect(workspace.kind).toBe("mounted");
		if (workspace.kind !== "mounted") return;
		await workspace.mount.release();
		expect(shared.pinnedBy).toBeUndefined();

		const session = await request(registry, { session: "s1", prefix: "/plan" });
		expect(session.kind).toBe("mounted");
		if (session.kind !== "mounted") return;
		expect(session.mount.port).toBe(pinned);
	});
});

describe("serve registry port chips", () => {
	test("attach adds a session's chip once and detach clears only that session's", async () => {
		const { state, shared } = mountedState();
		const events: Array<[string, number | undefined]> = [];
		const registry = registryFor(state, shared, 0, { onPort: (session, port) => events.push([session, port]) });
		const mounted = await request(registry, {
			session: "s1",
			prefix: "/team",
			scope: "workspace",
			workspace: "/w",
		});
		expect(mounted.kind).toBe("mounted");
		if (mounted.kind !== "mounted") return;
		const port = mounted.mount.port;
		expect(events).toEqual([["s1", port]]);

		events.length = 0;
		const detach = mounted.mount.attach("s2");
		expect(events).toEqual([["s2", port]]);
		detach();
		detach();
		expect(events).toEqual([
			["s2", port],
			["s2", undefined],
		]);
		// The opener's chip is still up while its session lives.
		expect(events.some(([session, value]) => session === "s1" && value === undefined)).toBe(false);
	});

	test("closing a session drops its workspace chip and leaves the server serving its opener", async () => {
		const { state, shared } = mountedState();
		const events: Array<[string, number | undefined]> = [];
		const registry = registryFor(state, shared, 0, { onPort: (session, port) => events.push([session, port]) });
		const mounted = await request(registry, {
			session: "s1",
			prefix: "/team",
			scope: "workspace",
			workspace: "/w",
		});
		expect(mounted.kind).toBe("mounted");
		if (mounted.kind !== "mounted") return;
		mounted.mount.attach("s2");
		events.length = 0;

		await registry.closeSession("s2");
		expect(events).toEqual([["s2", undefined]]);
		expect(state.closed).toBe(0);

		events.length = 0;
		await mounted.mount.release();
		expect(events).toEqual([["s1", undefined]]);
		expect(state.closed).toBe(1);
	});

	test("empty sessions and stale handles change nothing", async () => {
		const { state, shared } = mountedState();
		const events: Array<[string, number | undefined]> = [];
		const registry = registryFor(state, shared, 0, { onPort: (session, port) => events.push([session, port]) });
		const mounted = await request(registry, { session: "s1", prefix: "/team", scope: "workspace", workspace: "/w" });
		expect(mounted.kind).toBe("mounted");
		if (mounted.kind !== "mounted") return;
		events.length = 0;
		const empty = mounted.mount.attach("   ");
		empty();
		expect(events).toEqual([]);

		await mounted.mount.release();
		events.length = 0;
		const stale = mounted.mount.attach("s2");
		stale();
		expect(events).toEqual([]);
	});
});
