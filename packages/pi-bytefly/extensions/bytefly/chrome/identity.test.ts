/**
 * The identity ladder and the update marker: which rung each identity cell takes, and how a
 * newer version re-installs the header. The shared setup comes from
 * `test/helpers/fixtures/bytefly-chrome.ts`.
 */
import { describe, expect, test } from "bun:test";
import { emit, fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { bootHeader, renderLast, useAppKeybindings } from "../../../../../test/helpers/fixtures/bytefly-chrome.ts";
import { HEADER_CONFIG } from "../header/config.ts";
import { identityCells, type IdentityInput } from "../header/identity.ts";

describe("header identity ladder", () => {
	useAppKeybindings();
	const input = (overrides: Partial<IdentityInput> = {}): IdentityInput => ({
		halfBlocks: true,
		showVersion: true,
		version: "1.2.0",
		...overrides,
	});

	test("puts the marker on the chrome row first, then sheds it", () => {
		const pairs = identityCells(input({ latest: "0.12.0" }), fakeTheme);

		expect(pairs[0]?.[1]).toContain("↑0.12.0");
		expect(pairs[1]?.[1]).not.toContain("↑");
	});

	test("names a rung only when it is narrower than the one before", () => {
		expect(identityCells(input(), fakeTheme)).toHaveLength(4);
		expect(identityCells(input({ latest: "0.12.0" }), fakeTheme)).toHaveLength(5);
	});

	test("ends by giving up both rows", () => {
		expect(identityCells(input({ latest: "0.12.0" }), fakeTheme).at(-1)).toEqual(["", ""]);
	});

	test("keeps only the version on the agent row where the mark spells the name", () => {
		const [pair] = identityCells(input({ halfBlocks: false }), fakeTheme);

		expect(pair?.[0]).toBe("v1.2.0");
	});
});

describe("header update marker", () => {
	useAppKeybindings();
	test("renders no marker until a newer version is known", async () => {
		const { pi, ctx, headers } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);

		expect(renderLast(headers)[2]).not.toContain("↑");
	});

	test("re-installs the header with the marker once the store holds a version", async () => {
		const { pi, ctx, headers, updates, handle } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);

		updates.set("0.12.0");
		handle.refresh();

		expect(headers).toHaveLength(2);
		expect(renderLast(headers)[2]).toContain("↑0.12.0");
	});

	test("does nothing on refresh before a session started or after shutdown", async () => {
		const before = bootHeader({ quietStartup: true });
		before.handle.refresh();
		expect(before.headers).toEqual([]);

		const after = bootHeader({ quietStartup: true });
		await emit(after.pi, "session_start", {}, after.ctx);
		await emit(after.pi, "session_shutdown", {}, after.ctx);
		const installed = after.headers.length;

		after.updates.set("0.12.0");
		after.handle.refresh();
		expect(after.headers).toHaveLength(installed);
	});

	test("marks Pi's own row with the newer Pi version", async () => {
		const { pi, ctx, headers, piUpdates, handle } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);

		piUpdates.set("1.4.0");
		handle.refresh();

		expect(renderLast(headers)[1]).toContain("↑1.4.0");
	});

	test("sheds the chrome marker before Pi's own", async () => {
		const { pi, ctx, headers, updates, piUpdates, handle } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);
		updates.set("0.99.0");
		piUpdates.set("1.4.0");
		handle.refresh();

		const rows = renderLast(headers, undefined, 40);

		expect(rows[1]).toContain("↑1.4.0");
		expect(rows[2]).not.toContain("↑");
	});

	test("sheds Pi's own marker last, with the agent row", async () => {
		const { pi, ctx, headers, piUpdates, handle } = bootHeader({ quietStartup: true });
		await emit(pi, "session_start", {}, ctx);
		piUpdates.set("1.4.0");
		handle.refresh();

		const rows = renderLast(headers, undefined, 20);

		expect(rows[1]).toContain(HEADER_CONFIG.appName);
		expect(rows[1]).not.toContain("↑");
	});
});
