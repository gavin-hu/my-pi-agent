/**
 * What one `read` costs the model's context.
 *
 * `format.test.ts` pins the text a burst renders; this suite pins the other half, through the
 * tool: a read shows a bounded page, marks what it showed as told, and keeps every file — so the
 * mail behind the `… N more` line is still there for the next call, and so is the page it just
 * showed. The count falls; nothing is eaten.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { listMessages } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import {
	joinBusSession as joins,
	busToolSession as session,
} from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createBusStore } from "./store.ts";
import { idOfFile } from "./mail-store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("an inbox read", () => {
	test("send and inbox travel between sessions", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);

		const sent = await frontend.tool.execute(
			"call",
			{ action: "send", to: "backend", text: "contract v2", kind: "event", paths: ["src/api"] },
			undefined,
			undefined,
			frontend.ctx,
		);
		expect(sent.details.delivered).toEqual(["backend"]);
		const inbox = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(inbox.details.messages).toHaveLength(1);
		expect(inbox.content[0]?.text).toContain("contract v2");
		// Kept, and told: the same message comes back, and the row stops counting it.
		const again = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(again.details.messages.map((mail: { id: string }) => mail.id)).toEqual(
			inbox.details.messages.map((mail: { id: string }) => mail.id),
		);
		expect(again.content[0]?.text).toContain("Marked told; every file is kept");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a body past the old clip is read whole, and kept", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		// 400 characters is where the read used to stop printing and start deleting.
		const text = "head ".repeat(200).trim();
		await frontend.bus.send({ to: "backend", text });

		const read = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(read.details.messages).toHaveLength(1);
		expect(read.content[0]?.text).toContain(text);
		expect(read.content[0]?.text).not.toContain("…");

		// Kept whole: the second read shows the body again rather than an empty inbox.
		const again = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(again.content[0]?.text).toContain(text);
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("an expanded read lists the mail it showed", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		await frontend.bus.send({ to: "backend", text: "contract v2" });
		const read = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		const text = backend.tool.renderResult(read, { expanded: true }, fakeTheme).render(80).join("\n");
		expect(text).toContain("contract v2");
		expect(text).toContain("frontend");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a burst is bounded, and a read keeps what it showed", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		const body = "x".repeat(3_990);
		for (let index = 0; index < 20; index += 1) {
			await frontend.bus.send({ to: "backend", text: `${index} ${body}` });
		}

		const first = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		const text = first.content[0]?.text ?? "";
		// One full-length body, not twenty times four thousand characters: the ceiling takes whole
		// messages, so a burst of long ones costs one call each rather than twenty slivers.
		expect(text.length).toBeLessThan(5_000);
		expect(text).toContain(`19 ${body}`);
		expect(text).toContain(
			`… ${20 - 1} older in the inbox — run \`read\` again with \`before: "${first.details.before}".`,
		);
		// The details are what the rows render from, so they keep every body the text had to fold.
		expect(first.details.messages).toHaveLength(20);
		expect(first.details.messages[0]?.text).toContain(body);

		// Every file is still there: the second read sees the same twenty rather than a shrinking inbox.
		const next = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(next.details.messages.map((mail: { id: string }) => mail.id)).toEqual(
			first.details.messages.map((mail: { id: string }) => mail.id),
		);
		expect(next.content[0]?.text).toContain("Marked told; every file is kept");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("counts the mail past the peek's own cap, so the tail cannot saturate", async () => {
		// `peek` reads at most `MAX_LIMIT` of them, so a count taken from the window it
		// returned would stop there: 60 unread at the default limit read as 30 more.
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		for (let index = 0; index < 60; index += 1) {
			await frontend.bus.send({ to: "backend", text: `message ${index}` });
		}

		const first = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		const shown = first.details.messages.length;
		// The newest twenty are the page; the tail counts the history behind it, which the peek's own
		// cap never covered.
		expect(shown).toBe(20);
		expect(first.details.messages[0]?.text).toBe("message 59");
		expect(first.content[0]?.text).toContain(
			`… ${60 - 20} older in the inbox — run \`read\` again with \`before: "${first.details.before}".`,
		);
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a limit still bounds the read, and the rest is named, not eaten", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		for (let index = 0; index < 5; index += 1) {
			await frontend.bus.send({ to: "backend", text: `message ${index}` });
		}

		const first = await backend.tool.execute("call", { action: "read", limit: 2 }, undefined, undefined, backend.ctx);
		expect(first.details.messages).toHaveLength(2);
		expect(first.details.messages[0]?.text).toBe("message 4");
		expect(first.content[0]?.text).toContain(
			`… 3 older in the inbox — run \`read\` again with \`before: "${first.details.before}".`,
		);

		// A bounded read names what it left, and the next read — unbounded — shows all five, because nothing
		// was consumed: five files, five rows.
		const again = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(again.details.messages).toHaveLength(5);
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a busy inbox is walked back to its first message by following its own advice", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		for (let index = 0; index < 60; index += 1) {
			await frontend.bus.send({ to: "backend", text: `message ${index}` });
		}
		// The inbox's own arrival order, which is the page's order: mtime, the name breaking a tie.
		const me = (await backend.bus.status()).me.id;
		const arrival = (await listMessages(busPaths(dir).inboxOf(me))).map(idOfFile);
		expect(arrival).toHaveLength(60);

		const pages: Array<{ ids: string[]; before?: string; text: string }> = [];
		let before: string | undefined;
		for (;;) {
			const read = await backend.tool.execute(
				"call",
				before === undefined ? { action: "read" } : { action: "read", before },
				undefined,
				undefined,
				backend.ctx,
			);
			expect(read.isError).toBeFalsy();
			const text: string = read.content[0]?.text ?? "";
			pages.push({
				ids: read.details.messages.map((mail: { id: string }) => mail.id),
				before: read.details.before,
				text,
			});
			// The walk is driven by the tail, so a page that repeated itself would never end: ten calls is
			// already more than the six a 60-message inbox takes at the default limit.
			expect(pages.length).toBeLessThanOrEqual(10);
			before = read.details.before;
			if (!text.includes("older in the inbox")) break;
		}

		// More than one page, every id exactly once, newest first — nothing skipped, nothing shown
		// twice, and no id the inbox does not hold.
		expect(pages.length).toBeGreaterThan(1);
		const seen = pages.flatMap((page) => page.ids);
		expect(seen).toEqual([...arrival].reverse());
		expect(new Set(seen).size).toBe(seen.length);
		for (const [index, page] of pages.slice(0, -1).entries()) {
			const left = pages.slice(index + 1).flatMap((rest) => rest.ids);
			// The cursor is the last row printed, and the tail's number is exactly what the calls after it
			// reach: 40, then 20, then nothing.
			expect(page.before).toBe(page.ids.at(-1));
			expect(page.text).toContain(
				`… ${left.length} older in the inbox — run \`read\` again with \`before: "${page.before}".`,
			);
		}
		// The last page names no way on, because there is none.
		expect(pages.at(-1)?.before).toBeUndefined();
		expect(pages.at(-1)?.text).not.toContain("older in the inbox");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a page the byte budget cuts names the row it stopped at", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		await frontend.bus.send({ to: "backend", text: `first ${"x".repeat(3_990)}` });
		await frontend.bus.send({ to: "backend", text: "second" });
		await frontend.bus.send({ to: "backend", text: "third" });

		const me = (await backend.bus.status()).me.id;
		const held = (await listMessages(busPaths(dir).inboxOf(me))).map(idOfFile);
		const first = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		const [third, second, oldest] = first.details.messages.map((mail: { id: string }) => mail.id);
		// The limit took all three, and the budget cut the text to the two short ones: the long row is
		// what the tail promises, so the cursor names the row it printed rather than the last one it
		// loaded.
		expect(first.details.messages).toHaveLength(3);
		const headText: string = first.content[0]?.text ?? "";
		expect(headText).toContain("third");
		expect(headText).toContain("second");
		expect(headText).not.toContain("first ");
		expect(first.details.before).toBe(second);
		expect(headText).toContain(`… 1 older in the inbox — run \`read\` again with \`before: "${second}".`);

		const next = await backend.tool.execute(
			"call",
			{ action: "read", before: first.details.before },
			undefined,
			undefined,
			backend.ctx,
		);
		// The number the tail promised is the page the next call returns, and nothing between the two
		// pages is lost: the cursor named the last row printed, so the page behind it starts there.
		const rest = next.details.messages.map((mail: { id: string }) => mail.id);
		expect(rest).toEqual([oldest]);
		expect([...rest, second, third]).toEqual(held);
		expect(new Set([...rest, third, second]).size).toBe(held.length);
		expect(next.content[0]?.text).not.toContain("older in the inbox");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a page whose mail is all known holds nothing and still counts what follows", async () => {
		// The one shape where a page returns nothing over a non-empty inbox: the watcher asks with every id
		// it has already told, so the walk skips them all. `remaining` is still the files from the cursor —
		// the arithmetic the `last < 0` branch carried, which the walk's own start position now states.
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		for (let index = 0; index < 3; index += 1) {
			await frontend.bus.send({ to: "backend", text: `message ${index}` });
		}
		const me = (await backend.bus.status()).me.id;
		const held = (await listMessages(busPaths(dir).inboxOf(me))).map(idOfFile);
		expect(held).toHaveLength(3);
		const [first = ""] = held;
		const store = createBusStore({ dir });

		// No cursor: the page holds nothing, and nothing is left that a later call could show either.
		const all = await store.peek(me, { limit: 20, known: new Set(held) });
		expect(all.mail).toEqual([]);
		expect(all.remaining).toBe(0);
		expect(all.cursor).toBe("newest");

		// A cursor with every file past it known: nothing returns, and nothing is left to promise.
		const after = await store.peek(me, { limit: 20, known: new Set(held), cursor: { field: "after", id: first } });
		expect(after.mail).toEqual([]);
		expect(after.remaining).toBe(0);
		expect(after.cursor).toBe("after");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("counts only the mail a later call can still show", async () => {
		// The probe on the card: three files, the third already told, and a page of two. The tail promised
		// one more, and a second call carrying the same `known` could not return it.
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		for (let index = 0; index < 3; index += 1) {
			await frontend.bus.send({ to: "backend", text: `message ${index}` });
		}
		const me = (await backend.bus.status()).me.id;
		const held = (await listMessages(busPaths(dir).inboxOf(me))).map(idOfFile);
		const [a = "", b = "", c = ""] = held;
		const store = createBusStore({ dir });

		const told = await store.peek(me, { limit: 2, known: new Set([c]) });
		expect(told.mail.map((mail) => mail.id)).toEqual([b, a]);
		expect(told.remaining).toBe(0);

		// The line the fix must not cross: a file behind the page the walk never reached still counts,
		// because whether it can be read is only knowable by opening it.
		const unreached = await store.peek(me, { limit: 2 });
		expect(unreached.mail.map((mail) => mail.id)).toEqual([c, b]);
		expect(unreached.remaining).toBe(1);
		await frontend.bus.stop();
		await backend.bus.stop();
	});
});
