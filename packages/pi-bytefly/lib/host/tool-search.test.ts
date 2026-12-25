import { describe, expect, test } from "bun:test";
import { ensureDeferredToolSearch, type ToolDiscoveryHost } from "./tool-search.ts";

interface FakeTool {
	name: string;
	exposure?: string;
}

function hostWith(tools: FakeTool[], active: string[]) {
	let current = [...active];
	const writes: string[][] = [];
	const host = {
		getAllTools: () => tools as unknown as ReturnType<ToolDiscoveryHost["getAllTools"]>,
		getActiveTools: () => [...current],
		setActiveTools: (names: string[]) => {
			current = [...names];
			writes.push([...names]);
		},
	} satisfies ToolDiscoveryHost;
	return { host, writes, active: () => current };
}

describe("ensureDeferredToolSearch", () => {
	test("leaves a session with no deferred tool alone", () => {
		const run = hostWith(
			[
				{ name: "read" },
				{ name: "tool_search", exposure: "model-only" },
			],
			["read"],
		);
		ensureDeferredToolSearch(run.host);
		expect(run.writes).toEqual([]);
	});

	test("activates tool_search when a deferred tool is registered", () => {
		const run = hostWith(
			[
				{ name: "read" },
				{ name: "tool_search", exposure: "model-only" },
				{ name: "job", exposure: "deferred" },
			],
			["read"],
		);
		ensureDeferredToolSearch(run.host);
		expect(run.writes).toEqual([["read", "tool_search"]]);
		expect(run.active()).toEqual(["read", "tool_search"]);
	});

	test("writes nothing when tool_search is already active", () => {
		const run = hostWith(
			[
				{ name: "read" },
				{ name: "tool_search", exposure: "model-only" },
				{ name: "job", exposure: "deferred" },
			],
			["read", "tool_search"],
		);
		ensureDeferredToolSearch(run.host);
		expect(run.writes).toEqual([]);
	});

	test("activates deferred tools directly when the host has no tool_search", () => {
		const run = hostWith(
			[
				{ name: "read" },
				{ name: "job", exposure: "deferred" },
				{ name: "read_doc", exposure: "deferred" },
			],
			["read"],
		);
		ensureDeferredToolSearch(run.host);
		expect(run.writes).toEqual([["read", "job", "read_doc"]]);
	});

	test("writes nothing when the fallback tools are already active", () => {
		const run = hostWith(
			[
				{ name: "read" },
				{ name: "job", exposure: "deferred" },
			],
			["read", "job"],
		);
		ensureDeferredToolSearch(run.host);
		expect(run.writes).toEqual([]);
	});
});
