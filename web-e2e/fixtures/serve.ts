/**
 * The loopback mount source an e2e fixture serves the shipped pages from.
 *
 * Rebuilt from the product's own `serveHttp` and `MountSource`: the server binds on the first
 * request, one mount strips its prefix and the socket closes with its last release — the same
 * shape `serve` runs in a session, with the case owning the close.
 */

import { type HttpMount, type MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { type ServedServer, serveHttp } from "@gavin-hu/pi-bytefly/extensions/serve/serve.ts";

/** A mount source for one page under test. */
export function testMountSource(): MountSource {
	let server: Promise<ServedServer> | undefined;
	/** Prefixes the current socket holds; its last release closes it, as serve's registry owns. */
	let active = 0;
	return async (spec) => {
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
		if (mounted === undefined) return { kind: "refused", reason: `${spec.prefix} is already served` };
		active += 1;
		let released = false;
		const mount: HttpMount = {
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
		return { kind: "mounted", mount };
	};
}
