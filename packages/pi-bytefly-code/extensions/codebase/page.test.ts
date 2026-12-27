/**
 * The page's root across a reroot: one request reads one root, even when a reroot lands while the
 * request is in flight.
 */

import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type {
	LoopbackHandler,
	LoopbackReply,
	LoopbackRequest,
	MountOutcome,
	MountSpec,
	ServeResponse,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { DEFAULT_CONFIG } from "./config/browse.ts";
import { openPage } from "./page.ts";

const LOCAL = { host: "127.0.0.1:4781" };

function request(method: string, url: string): LoopbackRequest {
	return { method, url, headers: LOCAL, body: "" };
}

function fakeMount(): { source: (spec: MountSpec) => Promise<MountOutcome>; handler: () => LoopbackHandler } {
	let mounted: LoopbackHandler | undefined;
	return {
		source: async (spec) => {
			mounted = spec.handler;
			return {
				kind: "mounted",
				mount: {
					base: spec.prefix,
					origin: "http://127.0.0.1:9",
					port: 9,
					release: async () => undefined,
				},
			};
		},
		handler: () => {
			if (mounted === undefined) throw new Error("the page mounted nothing");
			return mounted;
		},
	};
}

async function asked(handler: LoopbackHandler, req: LoopbackRequest): Promise<ServeResponse> {
	return ((await handler(req)) as LoopbackReply).result;
}

describe("the page's root across a reroot", () => {
	test("a request in flight keeps the root it started on, and the next request reads the new root", async () => {
		const oldRoot = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-page-old-")));
		const newRoot = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-page-new-")));
		try {
			writeFileSync(join(oldRoot, "old.txt"), "from old root\n");
			writeFileSync(join(newRoot, "new.txt"), "from new root\n");
			const mount = fakeMount();
			const started = await openPage({
				root: oldRoot,
				config: { ...DEFAULT_CONFIG, live: false },
				session: "s1",
				mount: mount.source,
			});
			if (started.kind !== "served") throw new Error(started.reason);
			const page = started.page;

			const inFlight = mount.handler()(request("GET", "/view/old.txt"));
			page.reroot(newRoot);
			const during = (await inFlight) as LoopbackReply;
			expect(during.result.status).toBe(200);
			expect(during.result.body).toContain("from old root");
			expect(during.result.body).not.toContain("from new root");

			const after = await asked(mount.handler(), request("GET", "/view/new.txt"));
			expect(after.status).toBe(200);
			expect(after.body).toContain("from new root");
			expect(after.body).not.toContain("from old root");

			await page.close();
		} finally {
			rmSync(oldRoot, { recursive: true, force: true });
			rmSync(newRoot, { recursive: true, force: true });
		}
	});
});
