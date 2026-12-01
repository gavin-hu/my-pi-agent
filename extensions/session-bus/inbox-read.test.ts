/**
 * What one `read` costs the model's context.
 *
 * `format.test.ts` pins the text a burst renders; this suite pins the other half, through the
 * tool: a read shows a bounded page, marks what it showed as told, and keeps every file — so the
 * mail behind the `… N more` line is still there for the next call, and so is the page it just
 * showed. The count falls; nothing is eaten.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { scratchDir } from "../../test/helpers/env.ts";
import { fakeTheme } from "../../test/helpers/fakes.ts";
import { joinBusSession as joins, busToolSession as session } from "../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";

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
		expect(text).toContain(`0 ${body}`);
		expect(text).toContain(`… ${20 - 1} more in the inbox — run \`read\` again.`);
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
		// The default limit is the whole page a burst of twenty arrives as; the tail counts the mail
		// past the *text's* own ceiling, which is where the twenty did not fit.
		expect(shown).toBe(20);
		expect(first.content[0]?.text).toContain(`… ${60 - 20} more in the inbox — run \`read\` again.`);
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
		expect(first.content[0]?.text).toContain("… 3 more in the inbox — run `read` again.");

		// A bounded read names what it left, and the next read — unbounded — shows all five, because nothing
		// was consumed: five files, five rows.
		const again = await backend.tool.execute("call", { action: "read" }, undefined, undefined, backend.ctx);
		expect(again.details.messages).toHaveLength(5);
		await frontend.bus.stop();
		await backend.bus.stop();
	});
});
