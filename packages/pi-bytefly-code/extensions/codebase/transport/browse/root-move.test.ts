/**
 * The root moving under a served page: what the server says, and what the page does.
 *
 * A worktree switch changes the session's effective cwd, and a page still serving the
 * checkout the session left is worse than no page. `file-browse` re-roots its mount in
 * place — the prefix and port are the session's, not the root's — and tells every attached
 * stream that the root moved. The frame and the listener are one contract, so this suite
 * proves both ends of it: the frame the server writes, and the reply the client script
 * gives it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { CLIENT_JS } from "../../view/browse/client.ts";
import type { Page as FileServer } from "../../page.ts";
import { makeFixture, servePage, treeBase, type Fixture } from "../../../../../../test/helpers/fixtures/file-browse.ts";

let fixture: Fixture | undefined;
let server: FileServer | undefined;

/** The one verb this case needs from a stream: the next chunk. */
interface ChunkReader {
	read(): Promise<{ done: boolean; value?: Uint8Array }>;
}

/**
 * The stream read to the frame that says the root moved.
 *
 * Every page that attaches is sent a status frame, fanned out to all of them, so the second
 * page's attach writes one more status frame to the first. Which of that and the announcement
 * arrives first is socket timing, not the contract this case states, so the frame is read to
 * rather than assumed to be next.
 */
async function movedFrame(reader: ChunkReader | undefined): Promise<string> {
	if (reader === undefined) throw new Error("the events stream had no body");
	const decoder = new TextDecoder();
	const seen: string[] = [];
	let pending = "";
	// A handful of chunks: an attach frame per page, a status tick, and the announcement.
	for (let chunk = 0; chunk < 8; chunk++) {
		const { value } = await reader.read();
		pending += decoder.decode(value, { stream: true });
		let end = pending.indexOf("\n\n");
		while (end !== -1) {
			const frame = pending.slice(0, end + 2);
			pending = pending.slice(end + 2);
			seen.push(frame);
			if (frame.includes("event: moved")) return frame;
			end = pending.indexOf("\n\n");
		}
	}
	throw new Error(`the stream never announced the move; it sent ${JSON.stringify(seen)}`);
}

afterEach(async () => {
	await server?.close();
	server = undefined;
	fixture?.remove();
	fixture = undefined;
});

describe("the served root moving", () => {
	test("serves the new root from the same URL, and tells every open page", async () => {
		fixture = makeFixture();
		const started = await servePage(fixture.root, DEFAULT_CONFIG);
		server = started;
		expect(await (await fetch(started.url)).text()).toContain("a.txt");

		const streams = [await fetch(`${treeBase(started)}events`), await fetch(`${treeBase(started)}events`)];
		const readers = streams.map((reply) => reply.body?.getReader());

		started.reroot(join(fixture.root, "sub"), { git: async () => ({ branch: "feature" }) });

		// One announcement reaches every attached page: the channel fans out, the page
		// reloads, and it is the only page that moves.
		// Not a status frame: the served root is what changed, and no page renders another
		// tree's listing into the document it already drew. The bytes are the page's own
		// contract, so they are spelled out rather than rebuilt from the expression that sends
		// them.
		const expected = `event: moved\ndata: ${JSON.stringify({ root: join(fixture.root, "sub") })}\n\n`;
		for (const reader of readers) {
			expect(await movedFrame(reader)).toContain(expected);
		}

		expect(started.root).toBe(join(fixture.root, "sub"));
		expect(new URL(started.url).port).toBe(String(started.port));
		const page = await (await fetch(started.url)).text();
		expect(page).toContain("b.md");
		expect(page).not.toContain("a.txt");
		expect((await fetch(`${treeBase(started)}view/b.md`)).status).toBe(200);
	});

	test("leaves the page on its root when the new one cannot be served", async () => {
		fixture = makeFixture();
		server = await servePage(fixture.root, DEFAULT_CONFIG);

		// A root that is gone — a worktree removed under the page — is refused before
		// anything is swapped, so the page keeps answering rather than failing.
		expect(() => server?.reroot(join(fixture!.root, "gone"))).toThrow();
		expect(server.root).toBe(fixture.root);
		expect(await (await fetch(server.url)).text()).toContain("a.txt");
	});

	test("the page's own script reloads on that frame, and draws its chips from the status one", () => {
		// The one stream client names both events a page wants, and the page reloads on the one
		// it cannot paint rather than drawing a document of the tree it has left.
		expect(CLIENT_JS).toContain('events: ["status", "moved"]');
		expect(CLIENT_JS).toContain('if (event.type === "moved") {');
		expect(CLIENT_JS).toContain("window.location.reload()");
	});
});
