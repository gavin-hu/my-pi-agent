import { createServer } from "node:net";
import { describe, expect, test } from "bun:test";
import type {
	LoopbackHandler,
	MountOutcome,
	MountRequest,
	MountSpec,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { createServeRegistry, createServeState, type ServeState } from "./registry.ts";

async function freePort(): Promise<number> {
	return await new Promise<number>((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			server.close((error) => (error === undefined ? resolve(port) : reject(error)));
		});
	});
}

const text =
	(body: string): LoopbackHandler =>
	async () => ({
		result: { status: 200, headers: { "Content-Type": "text/plain" }, body },
	});

function request(
	registry: ReturnType<typeof createServeRegistry>,
	spec: Omit<MountSpec, "handler">,
	handler: LoopbackHandler = text("ok"),
): Promise<MountOutcome> {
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

function registryWith(shared: ServeState, pinned: number) {
	return createServeRegistry({
		state: shared,
		portFor: () => pinned,
		pickPort: () => pinned,
	});
}

async function bodyOf(url: string): Promise<string> {
	const response = await fetch(url);
	expect(response.status).toBe(200);
	return await response.text();
}

describe("serve registry over real loopback sockets", () => {
	test("a workspace server can take the pinned port first and the session falls back", async () => {
		const pinned = await freePort();
		const shared = createServeState();
		const registry = registryWith(shared, pinned);
		const workspace = await request(registry, {
			session: "s1",
			scope: "workspace",
			workspace: "/w",
			prefix: "/team",
		});
		expect(workspace.kind).toBe("mounted");
		if (workspace.kind !== "mounted") return;
		expect(workspace.mount.port).toBe(pinned);

		const session = await request(registry, { session: "s1", prefix: "/plan" });
		expect(session.kind).toBe("mounted");
		if (session.kind !== "mounted") return;
		expect(session.mount.port).not.toBe(pinned);
		expect(await bodyOf(`${workspace.mount.origin}/team/`)).toBe("ok");
		expect(await bodyOf(`${session.mount.origin}/plan/`)).toBe("ok");

		await session.mount.release();
		await workspace.mount.release();
		expect(shared.pinnedBy).toBeUndefined();
	});

	test("a session server can take the pinned port first and the workspace falls back", async () => {
		const pinned = await freePort();
		const shared = createServeState();
		const registry = registryWith(shared, pinned);
		const session = await request(registry, { session: "s1", prefix: "/plan" });
		expect(session.kind).toBe("mounted");
		if (session.kind !== "mounted") return;
		expect(session.mount.port).toBe(pinned);

		const workspace = await request(registry, {
			session: "s1",
			scope: "workspace",
			workspace: "/w",
			prefix: "/team",
		});
		expect(workspace.kind).toBe("mounted");
		if (workspace.kind !== "mounted") return;
		expect(workspace.mount.port).not.toBe(pinned);
		expect(await bodyOf(`${session.mount.origin}/plan/`)).toBe("ok");
		expect(await bodyOf(`${workspace.mount.origin}/team/`)).toBe("ok");

		await workspace.mount.release();
		await session.mount.release();
	});

	test("a controlled restart releases the old workspace mount and rebinds the same port", async () => {
		const shared = createServeState();
		const registry = createServeRegistry({
			state: shared,
			portFor: () => 0,
			pickPort: () => 0,
		});
		const first = await request(
			registry,
			{ session: "s1", scope: "workspace", workspace: "/w", prefix: "/team" },
			text("one"),
		);
		expect(first.kind).toBe("mounted");
		if (first.kind !== "mounted") return;
		const url = `${first.mount.origin}/team/`;
		const port = first.mount.port;
		expect(await bodyOf(url)).toBe("one");

		await first.mount.release();
		await expect(fetch(url)).rejects.toThrow();
		const second = await request(
			registry,
			{ session: "s2", scope: "workspace", workspace: "/w", prefix: "/team" },
			text("two"),
		);
		expect(second.kind).toBe("mounted");
		if (second.kind !== "mounted") return;
		expect(second.mount.port).toBe(port);
		expect(await bodyOf(url)).toBe("two");
		await second.mount.release();
	});

	test("concurrent session pages stay separate from each other and the shared workspace page", async () => {
		const shared = createServeState();
		const registry = createServeRegistry({
			state: shared,
			portFor: () => 0,
			pickPort: () => 0,
		});
		const tree = await request(
			registry,
			{ session: "s1", scope: "workspace", workspace: "/w", prefix: "/code" },
			text("tree"),
		);
		const first = await request(registry, { session: "s1", prefix: "/code" }, text("first"));
		const second = await request(registry, { session: "s2", prefix: "/code" }, text("second"));
		expect(tree.kind).toBe("mounted");
		expect(first.kind).toBe("mounted");
		expect(second.kind).toBe("mounted");
		if (tree.kind !== "mounted" || first.kind !== "mounted" || second.kind !== "mounted") return;
		expect(new Set([tree.mount.port, first.mount.port, second.mount.port]).size).toBe(3);
		expect(await bodyOf(`${tree.mount.origin}/code/`)).toBe("tree");
		expect(await bodyOf(`${first.mount.origin}/code/`)).toBe("first");
		expect(await bodyOf(`${second.mount.origin}/code/`)).toBe("second");

		await registry.closeSession("s1");
		expect(await bodyOf(`${tree.mount.origin}/code/`)).toBe("tree");
		expect(await bodyOf(`${second.mount.origin}/code/`)).toBe("second");
		await expect(fetch(`${first.mount.origin}/code/`)).rejects.toThrow();

		await registry.closeSession("s2");
		await tree.mount.release();
	});
});
