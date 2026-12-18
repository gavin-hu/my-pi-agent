/**
 * The loopback mount source an e2e fixture serves the shipped pages from.
 *
 * Rebuilt from the product's own `serveHttp` and `MountSource`: the server binds on the first
 * request and one mount source lives for a whole Playwright worker. Mounts are released per test;
 * the socket closes with its last mount, matching `serve`'s own registry.
 */

import { type HttpMount, type MountSource, type MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { type ServedServer, serveHttp } from "@gavin-hu/pi-bytefly/extensions/serve/serve.ts";

/** One worker's mount source, and the close that ends its socket. */
export interface MountHost {
	mount: MountSource;
	close(): Promise<void>;
}

/** A mount source backed by one lazily-bound loopback listener per active set of mounts. */
export function createMountSource(): MountHost {
	let server: Promise<ServedServer> | undefined;
	/** Prefixes the current socket holds; its last release closes it, as serve's registry owns. */
	let active = 0;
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
			if (active === 0) server = undefined;
			return { kind: "refused", reason: `${spec.prefix} is already served` };
		}
		active += 1;
		let released = false;
		const handle: HttpMount = {
			base: mounted.base,
			origin: mounted.origin,
			port: mounted.port,
			release: async () => {
				if (released) return;
				released = true;
				try {
					await mounted.release();
				} finally {
					active -= 1;
					if (active === 0) server = undefined;
				}
			},
		};
		return { kind: "mounted", mount: handle };
	};
	return {
		mount,
		async close() {
			const pending = server;
			server = undefined;
			active = 0;
			if (pending === undefined) return;
			const bound = await pending.catch(() => undefined);
			await bound?.close().catch(() => undefined);
		},
	};
}
