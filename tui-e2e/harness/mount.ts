/**
 * The in-process answer to the session's `serve` mount bus.
 *
 * A page asks `HTTP_MOUNT_CHANNEL` for a prefix and is handed an origin, a port and a release; no
 * socket binds and no browser launches. The page's own handler is kept, so a case can read the
 * HTML it would have served and post to the same routes a tab uses.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	HTTP_MOUNT_CHANNEL,
	type HttpMount,
	type LoopbackHandler,
	type LoopbackRequest,
	type MountOutcome,
	type MountRequest,
	type MountSpec,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";

/** One request a case sends through a mounted page's handler. */
export interface PageRequest {
	method?: string;
	url: string;
	body?: unknown;
	headers?: Record<string, string>;
}

/** One mount the responder handed out, and the handler that serves its prefix. */
export interface MountCall {
	readonly index: number;
	readonly spec: MountSpec;
	readonly port: number;
	readonly origin: string;
	/** How many times the page released this mount. */
	released(): number;
	/** Release the mount, as the page's own close does. */
	release(): Promise<void>;
	/** Send one request through the page's captured handler, with loopback headers. */
	request(input: PageRequest): Promise<ServeResponse>;
}

export interface MountResponder {
	/** Every mount request this responder answered, in order. */
	readonly calls: MountCall[];
	/** The most recent mount, or a loud error when none was made. */
	latest(): MountCall;
	/** Stop answering the bus. */
	close(): void;
}

export interface MountOptions {
	port?: number;
	origin?: string;
}

/** Answer `HTTP_MOUNT_CHANNEL` in-process and keep each page's handler for a case to drive. */
export function answerMounts(pi: Pick<ExtensionAPI, "events">, options: MountOptions = {}): MountResponder {
	const port = options.port ?? 4781;
	const origin = options.origin ?? `http://127.0.0.1:${port}`;
	const calls: MountCall[] = [];

	const makeCall = (index: number, spec: MountSpec): MountCall => {
		let releases = 0;
		const request = async (input: PageRequest): Promise<ServeResponse> => {
			const method = (input.method ?? (input.body === undefined ? "GET" : "POST")).toUpperCase();
			const body = input.body === undefined ? "" : JSON.stringify(input.body);
			const headers: Record<string, string> = {
				host: `127.0.0.1:${port}`,
				...(method === "GET" || method === "HEAD" ? {} : { origin }),
				...(input.body === undefined ? {} : { "content-type": "application/json" }),
				...(input.headers ?? {}),
			};
			const loopback: LoopbackRequest = { method, url: input.url, headers, body };
			const handler: LoopbackHandler = spec.handler;
			const answered = await handler(loopback);
			return answered.result;
		};
		return {
			index,
			spec,
			port,
			origin,
			released: () => releases,
			request,
			release: async () => {
				releases += 1;
			},
		};
	};

	const off = pi.events.on(HTTP_MOUNT_CHANNEL, (data: unknown) => {
		if (typeof data !== "object" || data === null) return;
		const request = data as MountRequest;
		if (typeof request.respond !== "function" || typeof request.spec?.handler !== "function") return;
		const live = calls.find((call) => call.released() === 0 && call.spec.prefix === request.spec.prefix);
		if (live !== undefined) {
			request.respond({ kind: "refused", reason: `the prefix ${request.spec.prefix} is already mounted` });
			return;
		}
		const call = makeCall(calls.length, request.spec);
		calls.push(call);
		const mount: HttpMount = {
			base: request.spec.prefix === "" ? "/" : request.spec.prefix,
			origin,
			port,
			release: async () => {
				await call.release();
			},
		};
		const outcome: MountOutcome = { kind: "mounted", mount };
		request.respond(outcome);
	});

	return {
		calls,
		latest: () => {
			const call = calls.at(-1);
			if (call === undefined) throw new Error("no page was mounted");
			return call;
		},
		close: () => off(),
	};
}
