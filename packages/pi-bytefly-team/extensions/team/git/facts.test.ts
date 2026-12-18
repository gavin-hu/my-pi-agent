import { describe, expect, test } from "bun:test";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { behindBase } from "./facts.ts";

interface FakeResult {
	stdout?: string;
	stderr?: string;
	code?: number;
}

type Handler = (args: string[]) => FakeResult | undefined;

function fakeRunner(handler: Handler, calls: string[][] = []): RunGit {
	return async (args) => {
		calls.push(args);
		const answer = handler(args);
		if (answer === undefined) throw new Error(`unexpected git call: ${args.join(" ")}`);
		return { stdout: answer.stdout ?? "", stderr: answer.stderr ?? "", code: answer.code ?? 0 };
	};
}

const MAIN = "3".repeat(40);
const ORIGIN = "4".repeat(40);

describe("behindBase", () => {
	const originAhead: Handler = (args) => {
		const key = args.join(" ");
		if (key === "rev-parse --verify --quiet origin/main") return { stdout: `${ORIGIN}\n` };
		if (key === "merge-base --is-ancestor origin/main HEAD") return { code: 1 };
		if (key === "rev-parse origin/main") return { stdout: `${ORIGIN}\n` };
		return undefined;
	};

	test("auto prefers origin/<base> when it resolves", async () => {
		expect(await behindBase(fakeRunner(originAhead), "/repo", "main")).toEqual({
			base: "origin/main",
			sha: ORIGIN,
		});
	});

	test("auto falls back to the local base when origin/<base> does not resolve", async () => {
		const calls: string[][] = [];
		const run = fakeRunner((args) => {
			const key = args.join(" ");
			if (key === "rev-parse --verify --quiet origin/main") return { code: 1 };
			if (key === "merge-base --is-ancestor main HEAD") return { code: 1 };
			if (key === "rev-parse main") return { stdout: `${MAIN}\n` };
			return undefined;
		}, calls);
		expect(await behindBase(run, "/repo", "main")).toEqual({ base: "main", sha: MAIN });
		expect(calls.some((args) => args.join(" ") === "rev-parse origin/main")).toBe(false);
	});

	test("explicit local reads the local base even when origin/<base> resolves", async () => {
		const calls: string[][] = [];
		const run = fakeRunner((args) => {
			const key = args.join(" ");
			if (key === "merge-base --is-ancestor main HEAD") return { code: 1 };
			if (key === "rev-parse main") return { stdout: `${MAIN}\n` };
			if (key === "merge-base --is-ancestor origin/main HEAD") return { code: 1 };
			if (key === "rev-parse origin/main") return { stdout: `${ORIGIN}\n` };
			if (key === "rev-parse --verify --quiet origin/main") return { stdout: `${ORIGIN}\n` };
			return undefined;
		}, calls);
		expect(await behindBase(run, "/repo", "main", "local")).toEqual({ base: "main", sha: MAIN });
		expect(calls.some((args) => args.join(" ").includes("origin/main"))).toBe(false);
	});

	test("explicit remote reads origin/<base> without falling back to the local branch", async () => {
		const calls: string[][] = [];
		const run = fakeRunner((args) => {
			const key = args.join(" ");
			if (key === "merge-base --is-ancestor origin/main HEAD") return { code: 1 };
			if (key === "rev-parse origin/main") return { stdout: `${ORIGIN}\n` };
			if (key === "rev-parse main") return { stdout: `${MAIN}\n` };
			if (key === "rev-parse --verify --quiet origin/main") return { code: 1 };
			return undefined;
		}, calls);
		expect(await behindBase(run, "/repo", "main", "remote")).toEqual({ base: "origin/main", sha: ORIGIN });
		expect(calls.some((args) => args.join(" ") === "rev-parse main")).toBe(false);
	});
});
