import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { registerCommands } from "./commands.ts";
import { createMemoryRuntime } from "./runtime.ts";

let dir = "";

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-memory-commands-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function harness() {
	const paths = { project: join(dir, "project.md"), global: join(dir, "global.md") };
	writeFileSync(paths.global, "- one\n", "utf-8");
	const runtime = createMemoryRuntime({} as Pick<ExtensionAPI, "exec">, {
		now: () => Date.parse("2026-12-04T12:00:00.000Z"),
		resolvePaths: async () => paths,
	});
	const registered = new Map<string, { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> }>();
	const pi = {
		registerCommand(name: string, command: { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> }) {
			registered.set(name, command);
		},
	} as unknown as ExtensionAPI;
	registerCommands(pi, runtime);
	const notices: Array<{ message: string; kind: string | undefined }> = [];
	const ctx = {
		mode: "print",
		ui: {
			notify: (message: string, kind?: string) => {
				notices.push({ message, kind });
			},
		},
	} as unknown as ExtensionCommandContext;
	return {
		load: () => runtime.load(dir, true),
		notices,
		async run(args: string): Promise<void> {
			const command = registered.get("memory");
			if (command === undefined) throw new Error("the /memory command was not registered");
			await command.handler(args, ctx);
		},
	};
}

describe("memory command", () => {
	test("/memory prints the listing outside the TUI", async () => {
		const h = harness();
		await h.load();
		await h.run("");
		const last = h.notices.at(-1)?.message ?? "";
		expect(last).toContain("Memory");
		expect(last).toContain("one");
	});

	test("/memory refuses typed arguments instead of ignoring them", async () => {
		const h = harness();
		await h.load();
		await h.run("list");
		const last = h.notices.at(-1);
		expect(last?.kind).toBe("warning");
		expect(last?.message).toContain("takes no arguments");
	});
});
