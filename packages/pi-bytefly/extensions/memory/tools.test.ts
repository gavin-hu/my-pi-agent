import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createMemoryRuntime } from "./runtime.ts";
import { registerTools, TOOL_NAME } from "./tools.ts";
import type { MemoryDetails } from "./schema.ts";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");

interface ToolResult {
	isError?: boolean;
	details: MemoryDetails;
	content: { text: string }[];
}

interface ToolLike {
	name: string;
	execute(
		toolCallId: string,
		params: Record<string, unknown>,
		signal?: unknown,
		onUpdate?: unknown,
	): Promise<ToolResult>;
}

let dir = "";

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-memory-tools-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function harness(seed = "") {
	const paths = { project: join(dir, "project.md"), global: join(dir, "global.md") };
	if (seed !== "") writeFileSync(paths.project, seed, "utf-8");
	const runtime = createMemoryRuntime({} as Pick<ExtensionAPI, "exec">, {
		now: () => NOW,
		resolvePaths: async () => paths,
	});
	runtime.setActor(() => "tester");
	const registered = new Map<string, ToolLike>();
	const pi = {
		registerTool(tool: ToolLike) {
			registered.set(tool.name, tool);
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, runtime);
	return {
		runtime,
		paths,
		load: () => runtime.load(dir, true),
		async call(args: Record<string, unknown>): Promise<ToolResult> {
			const tool = registered.get(TOOL_NAME);
			if (tool === undefined) throw new Error("the memory tool was not registered");
			return tool.execute("call", args, undefined, undefined);
		},
	};
}

describe("memory update validation", () => {
	test("an update with the same text but a new kind changes the record", async () => {
		const h = harness("- a fact <!-- id: 1a2b3c kind: fact at: 2026-12-01T00:00:00.000Z -->\n");
		await h.load();
		const result = await h.call({ action: "update", text: "a fact", to: "a fact", kind: "status" });
		expect(result.isError).toBeUndefined();
		expect(result.details.changed).toBe(true);
		expect(result.details.kind).toBe("status");
		expect(result.details.expires).toBe("2027-01-03T12:00:00.000Z");
	});

	test("an update with the same text but a new ttl renews the status expiry", async () => {
		const h = harness(
			"- live <!-- id: 1a2b3c kind: status expires: 2027-03-04T12:00:00.000Z at: 2026-12-01T00:00:00.000Z -->\n",
		);
		await h.load();
		const result = await h.call({ action: "update", text: "live", to: "live", ttl: 7 });
		expect(result.isError).toBeUndefined();
		expect(result.details.changed).toBe(true);
		expect(result.details.expires).toBe("2026-12-11T12:00:00.000Z");
	});

	test("an update with the same text and no field change reports already set", async () => {
		const h = harness("- steady <!-- id: 1a2b3c kind: fact -->\n");
		await h.load();
		const result = await h.call({ action: "update", text: "steady", to: "steady" });
		expect(result.isError).toBeUndefined();
		expect(result.details.changed).toBe(false);
		expect(result.content[0]?.text).toContain("Already set in project memory");
	});

	test("an update refuses a ttl on a note that is not a status", async () => {
		const h = harness("- a fact <!-- id: 1a2b3c kind: fact -->\n");
		await h.load();
		const result = await h.call({ action: "update", text: "a fact", to: "a fact", ttl: 7 });
		expect(result.isError).toBe(true);
		expect(result.details.error).toContain('ttl applies only to a "status"');
	});
});

describe("memory merge aliases", () => {
	test("refuses two selectors that resolve to the same note and leaves it stored", async () => {
		const seed = "- one <!-- id: a1b2c3 key: k -->\n- two <!-- id: d4e5f6 -->\n";
		const h = harness(seed);
		await h.load();
		const result = await h.call({ action: "merge", first: "a1b2c3", second: "k", merged: "merged" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("name the same note");
		h.runtime.refresh();
		expect(h.runtime.entries().project.map((note) => note.text)).toEqual(["one", "two"]);
	});
});
