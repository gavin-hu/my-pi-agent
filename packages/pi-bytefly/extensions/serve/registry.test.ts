/**
 * The session's servers, driven through the mount contract.
 *
 * Every case binds real sockets on `127.0.0.1`, because the facts under test are a
 * port that exists once, a second session that must not share it, and a socket that
 * closes with its last page. Nothing leaves the host.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type {
	LoopbackHandler,
	MountOutcome,
	MountRequest,
	MountSpec,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { textResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { freePort } from "../../../../test/helpers/serve.ts";
import { createServeRegistry, type ServeRegistry, type ServeRegistryDeps } from "./registry.ts";

/** One registry under test, and the sessions it was asked to serve. */
const registries: Array<{ registry: ServeRegistry; sessions: Set<string> }> = [];
const blockers: Server[] = [];

afterEach(async () => {
	// The extension closes one session at a time, because a peer's shutdown must not
	// reach the host's socket; the teardown takes the same path.
	for (const { registry, sessions } of registries.splice(0)) {
		for (const session of sessions) await registry.closeSession(session);
	}
	for (const blocker of blockers.splice(0)) blocker.close();
});

/** A registry under test, remembered for teardown. */
function registryWith(deps: Partial<ServeRegistryDeps> = {}): ServeRegistry {
	const registry = createServeRegistry({
		portFor: () => 0,
		pickPort: () => 0,
		...deps,
	});
	registries.push({ registry, sessions: new Set() });
	return registry;
}

/** A page that says which prefix it was reached on. */
const handler: LoopbackHandler = async (request) => ({ result: textResponse(200, `served ${request.url}`) });

/** Ask for one prefix and settle with the answer, which is what a page does. */
function ask(
	registry: ServeRegistry,
	spec: Omit<MountSpec, "handler"> & { handler?: LoopbackHandler },
): Promise<MountOutcome> {
	const request: MountSpec = { handler, ...spec };
	// Teardown closes the sessions the case actually opened, which is how the extension
	// shuts down: one session's socket at a time.
	registries.find((entry) => entry.registry === registry)?.sessions.add(request.session);
	return new Promise<MountOutcome>((resolve) => {
		const mountRequest: MountRequest = {
			spec: request,
			// The answer may be the outcome itself or a bind still running, so settle on either.
			respond: (answer) => void Promise.resolve(answer).then(resolve),
		};
		registry.handle(mountRequest);
	});
}

/** Mount one prefix or fail the test: a case that cannot mount has nothing to assert. */
async function mounted(registry: ServeRegistry, spec: Omit<MountSpec, "handler">) {
	const outcome = await ask(registry, spec);
	if (outcome.kind !== "mounted") throw new Error(`expected a mount, got: ${outcome.reason}`);
	return outcome.mount;
}

describe("the session's server", () => {
	test("serves two pages of one session on one port", async () => {
		const registry = registryWith();
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		const files = await mounted(registry, { session: "s1", prefix: "/files" });
		expect(files.port).toBe(board.port);
		expect(await (await fetch(`${board.origin}/board/?token=t`)).text()).toBe("served /?token=t");
		expect(await (await fetch(`${files.origin}/files/view/a.txt`)).text()).toBe("served /view/a.txt");
	});

	test("gives a second session its own server and its own port", async () => {
		const registry = registryWith();
		const first = await mounted(registry, { session: "s1", prefix: "/board" });
		const second = await mounted(registry, { session: "s2", prefix: "/board" });
		expect(second.port).not.toBe(first.port);
		// The same prefix on two sessions is two pages, not a collision.
		expect((await fetch(`${first.origin}/board/`)).status).toBe(200);
		expect((await fetch(`${second.origin}/board/`)).status).toBe(200);
	});

	test("refuses a prefix the session is already serving", async () => {
		const registry = registryWith();
		await mounted(registry, { session: "s1", prefix: "/board" });
		const second = await ask(registry, { session: "s1", prefix: "/board" });
		expect(second.kind).toBe("refused");
		expect(second.kind === "refused" ? second.reason : "").toContain("/board is already served");
	});

	test("closes the socket with its last page, and reopens on the same port", async () => {
		const seen: Array<[string, number | undefined]> = [];
		const registry = registryWith({ onPort: (session, port) => seen.push([session, port]) });
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		const files = await mounted(registry, { session: "s1", prefix: "/files" });
		const port = board.port;

		await board.release();
		// One page leaving is not the session going away: the other page still answers.
		expect((await fetch(`${files.origin}/files/`)).status).toBe(200);
		await files.release();
		await expect(fetch(`${files.origin}/files/`)).rejects.toThrow();

		const again = await mounted(registry, { session: "s1", prefix: "/board" });
		expect(again.port).toBe(port);
		expect(seen).toEqual([
			["s1", port],
			["s1", undefined],
			["s1", port],
		]);
	});

	test("closes a session's socket on shutdown, so nothing outlives it", async () => {
		const registry = registryWith();
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		await registry.closeSession("s1");
		await expect(fetch(`${board.origin}/board/`)).rejects.toThrow();
	});

	test("a stale release handle cannot remove a new generation's mount", async () => {
		const registry = registryWith();
		const first = await mounted(registry, { session: "s1", prefix: "/board" });
		await first.release();
		const second = await mounted(registry, { session: "s1", prefix: "/board" });
		// The closed page's handle is stale: the session it belonged to now has a new server.
		await first.release();
		expect((await fetch(`${second.origin}/board/`)).status).toBe(200);
		await second.release();
	});

	test("a mount arriving during the last release waits and reopens on the remembered port", async () => {
		let raced: Promise<MountOutcome> | undefined;
		let closedOnce = false;
		let registry: ServeRegistry;
		registry = registryWith({
			onPort: (session, port) => {
				if (port !== undefined || closedOnce) return;
				closedOnce = true;
				// Ask for the same prefix while the previous generation is still closing.
				raced = ask(registry, { session, prefix: "/board" });
			},
		});
		const first = await mounted(registry, { session: "s1", prefix: "/board" });
		await first.release();
		if (raced === undefined) throw new Error("expected the racing mount to start");
		const outcome = await raced;
		if (outcome.kind !== "mounted") throw new Error(`expected a mount, got: ${outcome.reason}`);
		expect(outcome.mount.port).toBe(first.port);
		expect((await fetch(`${outcome.mount.origin}/board/`)).status).toBe(200);
		await outcome.mount.release();
	});

	test("closeSession during a page release waits, closes once, and leaves late handles no-ops", async () => {
		let closing: Promise<void> | undefined;
		let registry: ServeRegistry;
		registry = registryWith({
			onPort: (_session, port) => {
				if (port !== undefined) return;
				closing = registry.closeSession("s1");
			},
		});
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		await board.release();
		await closing;
		await board.release();
		await expect(fetch(`${board.origin}/board/`)).rejects.toThrow();
	});

	test("refuses a mount that names no session", async () => {
		const registry = registryWith();
		const outcome = await ask(registry, { session: "   ", prefix: "/board" });
		expect(outcome.kind).toBe("refused");
		expect(outcome.kind === "refused" ? outcome.reason : "").toContain("session");
	});
});

describe("the project's port", () => {
	test("is where a session's first bind lands", async () => {
		// The number is the kernel's, not the case's: a literal is only free until something
		// else on the machine takes it, and Linux draws ephemeral ports from the range the
		// literal used to sit in.
		const project = await freePort();
		const registry = registryWith({ pickPort: () => project });
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		expect(board.port).toBe(project);
	});

	test("falls back to an OS-chosen port when another listener holds it", async () => {
		const blocker = createServer(() => {});
		blockers.push(blocker);
		const held = await new Promise<number>((resolve) => {
			blocker.listen(0, "127.0.0.1", () => {
				const address = blocker.address();
				resolve(typeof address === "object" && address ? address.port : 0);
			});
		});
		const registry = registryWith({ pickPort: () => held });
		// The default is a guess, not a reservation: a bookmark must not cost the session
		// its server the way a refused pin does.
		const board = await mounted(registry, { session: "s1", prefix: "/board" });
		expect(board.port).not.toBe(held);
	});
});

describe("the pinned port", () => {
	test("belongs to the first session that binds, so a peer still gets a port", async () => {
		const pinned = 47917;
		const registry = registryWith({ portFor: () => pinned });
		const host = await mounted(registry, { session: "host", prefix: "/board" });
		const peer = await mounted(registry, { session: "peer", prefix: "/board" });
		expect(host.port).toBe(pinned);
		expect(peer.port).not.toBe(pinned);
	});

	test("frees the pin when its session shuts down, so the next session takes it", async () => {
		const pinned = await freePort();
		const registry = registryWith({ portFor: () => pinned });
		const host = await mounted(registry, { session: "host", prefix: "/board" });
		expect(host.port).toBe(pinned);
		await registry.closeSession("host");
		const next = await mounted(registry, { session: "next", prefix: "/board" });
		expect(next.port).toBe(pinned);
		await next.release();
	});

	test("names the setting when the pinned port is taken", async () => {
		const blocker = createServer(() => {});
		blockers.push(blocker);
		const taken = await new Promise<number>((resolve) => {
			blocker.listen(0, "127.0.0.1", () => {
				const address = blocker.address();
				resolve(typeof address === "object" && address ? address.port : 0);
			});
		});
		const registry = registryWith({ portFor: () => taken });
		const outcome = await ask(registry, { session: "s1", prefix: "/board" });
		expect(outcome.kind).toBe("refused");
		// A bookmark must not move silently: the refusal names the key that chose the port.
		expect(outcome.kind === "refused" ? outcome.reason : "").toContain('"port" in the bytefly.json serve section');
	});
});
