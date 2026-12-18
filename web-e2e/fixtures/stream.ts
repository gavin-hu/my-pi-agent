/**
 * The served pages' stream, stood in for: one init-script `EventSource` that opens nothing and
 * takes its frames directly from a case, plus the helpers a fixture pushes a frame through.
 *
 * Every page a fixture opens gets the stub before navigation, so no browser suite depends on a
 * per-test socket delivery, a watcher or a server ticker. A frame is one `send` into the stub and
 * every open stream on that page hears it; a drop is the stub's own error path, so the page's
 * live chip walks the same state machine the browser would give it.
 */

import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** The stub's own bookkeeping for one stream, as the page exposes it. */
interface StreamHandle {
	url: string;
	opened: boolean;
	closed: boolean;
	dropped: boolean;
	tracked: boolean;
	send(name: string, data: string): void;
	drop(): void;
}

interface StreamGlobal {
	__e2eStreams?: StreamHandle[];
	__e2ePendingFrames?: Array<{ name: string; data: string }>;
}

/**
 * The stub, as an init script. Installed per page before its first navigation; with `track` it
 * also opens the page's real `/events` connection so a page whose lifetime the server owns
 * (the review's abandonment grace) still registers a sink without any frame travelling over it.
 */
export function streamStubScript(track = false): string {
	return `(() => {
  const streams = [];
  const pendingKey = "__e2ePendingFrames";
  globalThis.__e2eStreams = streams;
  function drain(stream) {
    const queued = globalThis[pendingKey];
    if (!queued || queued.length === 0) return;
    globalThis[pendingKey] = [];
    for (const item of queued) stream.send(item.name, item.data);
  }
  function EventSource(url) {
    const listeners = [];
    const self = this;
    this.url = String(url);
    this.onopen = null;
    this.onerror = null;
    this.onmessage = null;
    this.closed = false;
    this.opened = false;
    this.dropped = false;
    this.tracked = false;
    this.addEventListener = (name, run) => {
      listeners.push({ name, run });
    };
    this.removeEventListener = (name, run) => {
      const at = listeners.findIndex((entry) => entry.name === name && entry.run === run);
      if (at >= 0) listeners.splice(at, 1);
    };
    this.close = () => {
      this.closed = true;
      if (this.__abort) this.__abort.abort();
    };
    this.open = () => {
      if (this.closed || this.opened) return;
      this.opened = true;
      if (this.onopen) this.onopen({ type: "open" });
      drain(self);
    };
    this.send = (name, data) => {
      if (this.closed) return;
      const payload = typeof data === "string" ? data : JSON.stringify(data);
      const event = { type: name, data: payload };
      if (name === "message" && this.onmessage) this.onmessage(event);
      for (const entry of listeners.slice()) if (entry.name === name) entry.run(event);
    };
    this.push = (data) => this.send("message", data);
    this.drop = () => {
      if (this.closed || this.dropped) return;
      this.dropped = true;
      this.closed = true;
      if (this.__abort) this.__abort.abort();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (this.onerror) this.onerror({ type: "error" });
      }
    };
    streams.push(this);
    if (${track ? "true" : "false"}) {
      try {
        const controller = new AbortController();
        this.__abort = controller;
        fetch(this.url, { signal: controller.signal, headers: { Accept: "text/event-stream" } })
          .then(() => {
            if (!self.closed) self.tracked = true;
          })
          .catch(() => {});
      } catch (error) {
        // A stream with no network is still a stub a case can drive.
      }
    }
    queueMicrotask(() => this.open());
  }
  globalThis.EventSource = EventSource;
})();`;
}

/** The init script a page without server-owned lifetime uses: the stub, opening nothing. */
export const STREAM_STUB_INIT = streamStubScript(false);

/** The init script the review fixture uses: the stub plus the server's own sink registration. */
export const TRACKED_STREAM_STUB_INIT = streamStubScript(true);

/** Hand one frame to every open stream on `page`; a page whose stream has not opened yet queues it. */
export async function pushFrame(page: Page, frame: unknown, event = "message"): Promise<void> {
	if (page.isClosed()) return;
	const data = typeof frame === "string" ? frame : JSON.stringify(frame);
	await page
		.evaluate(
			([name, payload]) => {
				const global = globalThis as unknown as {
					__e2eStreams?: StreamHandle[];
					__e2ePendingFrames?: Array<{ name: string; data: string }>;
				};
				const streams = (global.__e2eStreams ?? []).filter((stream) => stream.opened && !stream.closed);
				if (streams.length === 0) {
					(global.__e2ePendingFrames ??= []).push({ name, data: payload });
					return;
				}
				for (const stream of streams) stream.send(name, payload);
			},
			[event, data] as const,
		)
		.catch((error: unknown) => {
			if (!page.isClosed()) throw error;
		});
}

/** Hand one frame to every tracked page of a slot, in order. */
export async function pushToPages(pages: Iterable<Page>, frame: unknown, event = "message"): Promise<void> {
	for (const page of [...pages]) await pushFrame(page, frame, event);
}

/** Drop every stream on `page`, as a server going away would. */
export async function dropStreams(page: Page): Promise<void> {
	if (page.isClosed()) return;
	await page
		.evaluate(() => {
			const global = globalThis as unknown as StreamGlobal;
			for (const stream of [...(global.__e2eStreams ?? [])]) if (!stream.closed) stream.drop();
		})
		.catch((error: unknown) => {
			if (!page.isClosed()) throw error;
		});
}

/** The URLs the page's stub streams were constructed with, in open order. */
export async function streamUrls(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const global = globalThis as unknown as StreamGlobal;
		return (global.__e2eStreams ?? []).map((stream) => stream.url);
	});
}

/** Wait until the tracked stub stream has attached its server sink. */
export async function awaitTrackedStream(page: Page): Promise<void> {
	await expect
		.poll(
			async () =>
				page.evaluate(() => {
					const global = globalThis as unknown as StreamGlobal;
					return (global.__e2eStreams ?? []).some((stream) => stream.tracked);
				}),
			{ timeout: 10_000 },
		)
		.toBe(true);
}
