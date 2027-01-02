/**
 * The loopback mount source an e2e fixture serves the shipped pages from.
 *
 * Rebuilt from the product's own `serveHttp` and `MountSource`: one mount source lives for a
 * whole Playwright worker and its socket stays bound until the worker ends. Surface fixtures
 * hold their prefix for the worker's whole life; only the worker fixture closes the host.
 */

import type { HttpMount, MountSource, MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { type ServedServer, serveHttp } from "@gavin-hu/pi-bytefly/extensions/serve/serve.ts";

/** One worker's mount source, and the close that ends its socket. */
export interface MountHost {
	mount: MountSource;
	close(): Promise<void>;
}

/** A mount source backed by one loopback listener that lives until the worker closes it. */
export function createMountSource(): MountHost {
	let server: Promise<ServedServer> | undefined;
	const mount: MountSource = async (spec: MountSpec) => {
		server ??= serveHttp({ ports: [0] });
		const bound = await server;
		const mounted = bound.mount({
			prefix: spec.prefix,
			handler: spec.handler,
			...(spec.maxBodyBytes === undefined ? {} : { maxBodyBytes: spec.maxBodyBytes }),
			...(spec.idle === undefined ? {} : { idle: spec.idle }),
			...(spec.timer === undefined ? {} : { timer: spec.timer }),
			...(spec.retryMs === undefined ? {} : { retryMs: spec.retryMs }),
		});
		if (mounted === undefined) {
			return { kind: "refused", reason: `${spec.prefix} is already served` };
		}
		let released = false;
		const handle: HttpMount = {
			base: mounted.base,
			origin: mounted.origin,
			port: mounted.port,
			replaceHandler: (handler, options) => (released ? false : mounted.replace(handler, options)),
			release: async () => {
				if (released) return;
				released = true;
				await mounted.release();
			},
		};
		return { kind: "mounted", mount: handle };
	};
	return {
		mount,
		async close() {
			const pending = server;
			server = undefined;
			if (pending === undefined) return;
			const bound = await pending.catch(() => undefined);
			await bound?.close().catch(() => undefined);
		},
	};
}
