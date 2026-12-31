import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createMemoryRuntime, type MemoryRuntimeOptions } from "./runtime.ts";
import type { MemoryPaths } from "./store.ts";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");

let dir = "";

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-memory-runtime-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function pathsOf(root: string): MemoryPaths {
	return { project: join(root, "project.md"), global: join(root, "global.md") };
}

function runtimeOf(over: MemoryRuntimeOptions = {}) {
	return createMemoryRuntime({} as Pick<ExtensionAPI, "exec">, {
		now: () => NOW,
		resolvePaths: async () => pathsOf(dir),
		...over,
	});
}

describe("memory runtime loading", () => {
	test("a path-resolution failure returns a warning and leaves ready resolved", async () => {
		const runtime = runtimeOf({
			resolvePaths: async () => {
				throw new Error("no store root");
			},
		});

		const warning = await runtime.load("/repo", true);
		expect(warning).toContain("no store root");
		await expect(runtime.ready()).resolves.toBeUndefined();
		expect(runtime.entries()).toEqual({ project: [], global: [] });
		expect(runtime.paths()).toBeUndefined();
	});

	test("a failed read of one store keeps the other store's notes", async () => {
		const paths = pathsOf(dir);
		writeFileSync(paths.global, "- kept\n", "utf-8");
		writeFileSync(paths.project, "- secret\n", "utf-8");
		const runtime = runtimeOf();
		await runtime.load(dir, false);
		expect(runtime.entries()).toEqual({ project: [], global: [{ text: "kept" }] });
	});

	test("an over-cap note becomes a load warning naming its line and length", async () => {
		const paths = pathsOf(dir);
		writeFileSync(paths.project, `- ${"x".repeat(501)}\n`, "utf-8");
		const runtime = runtimeOf();
		const warning = await runtime.load(dir, true);
		expect(warning).toContain("project line 1 is 501 characters");
		expect(runtime.entries().project).toHaveLength(1);
	});
});

describe("memory runtime refresh", () => {
	test("entries reads the cache and refresh is the explicit disk read", async () => {
		const paths = pathsOf(dir);
		writeFileSync(paths.global, "- one\n", "utf-8");
		const runtime = runtimeOf();
		await runtime.load(dir, true);
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["one"]);

		writeFileSync(paths.global, "- one\n- two\n", "utf-8");
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["one"]);

		expect(runtime.refresh().changed).toEqual(["global"]);
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["one", "two"]);
		expect(runtime.refresh().changed).toEqual([]);
	});
});

describe("memory runtime actor", () => {
	test("the actor provider runs on the first write, not on load or reads", async () => {
		const paths = pathsOf(dir);
		writeFileSync(paths.global, "- stored\n", "utf-8");
		let asked = 0;
		const runtime = runtimeOf();
		runtime.setActor(() => {
			asked += 1;
			return "jack";
		});

		await runtime.load(dir, true);
		runtime.refresh();
		expect(runtime.entries().global.map((note) => note.text)).toEqual(["stored"]);
		expect(runtime.changedBeliefs()).toEqual([]);
		expect(asked).toBe(0);

		await runtime.add("global", { text: "written" });
		expect(asked).toBe(1);
		expect(runtime.entries().global.find((note) => note.text === "written")?.by).toBe("jack");

		await runtime.add("global", { text: "another" });
		expect(asked).toBe(1);
	});

	test("a failing actor provider still writes an unattributed note", async () => {
		const runtime = runtimeOf();
		runtime.setActor(async () => {
			throw new Error("roster unavailable");
		});
		await runtime.load(dir, true);
		await runtime.add("global", { text: "note" });
		const note = runtime.entries().global.find((entry) => entry.text === "note");
		expect(note?.by).toBeUndefined();
		expect(note?.at).toBe(new Date(NOW).toISOString());
	});
});
