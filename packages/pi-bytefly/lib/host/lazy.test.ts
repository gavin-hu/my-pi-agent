/**
 * The lazy seam: one load, shared by concurrent callers, and a failure that can
 * be retried — plus the guard that reads a module's deferrals back against the
 * tree it is sitting in, and the key a second evaluation is imported under.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
	assertDeferredPresent,
	loadOrRepair,
	deferredSpecifiers,
	digestOfFiles,
	keyedSpecifier,
	lazy,
	lazySeam,
	moduleGone,
} from "./lazy.ts";

/**
 * One entry, run by a real runtime, printing whether two imports were one module.
 *
 * A subprocess because the specifier is resolved by the module that writes the
 * `import()`: a probe inside this file would key a module relative to this file.
 * The second mode keys both imports the same, which is what proves the probe can
 * report "one instance" at all — without it, a green first case proves nothing.
 */
const PROBE = [
	"const { keyedSpecifier } = await import(process.argv[3]);",
	'const key = process.argv[2] === "constant" ? (specifier) => `${specifier}?v=same` : keyedSpecifier;',
	'const one = await import(key("./x.mjs", "one"));',
	'const two = await import(key("./x.mjs", "two"));',
	'console.log(one.at === two.at ? "one instance" : "two instances");',
	"",
].join("\n");

/** What a runtime printed, or a failure naming the runtime and what it said. */
function runProbe(runtime: string, args: readonly string[]): string {
	const result = Bun.spawnSync({ cmd: [runtime, ...args], stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) {
		throw new Error(`${runtime} could not run the probe: ${new TextDecoder().decode(result.stderr).trim()}`);
	}
	return new TextDecoder().decode(result.stdout).trim();
}

describe("lazy", () => {
	test("loads once for concurrent and later callers", async () => {
		let loads = 0;
		const value = lazy(async () => {
			loads += 1;
			await Promise.resolve();
			return { id: loads };
		});
		const [first, second] = await Promise.all([value.get(), value.get()]);
		const third = await value.get();
		expect(loads).toBe(1);
		expect(first).toBe(second);
		expect(third).toBe(first);
	});

	test("peek answers undefined until the value is loaded", async () => {
		const value = lazy(async () => "loaded");
		expect(value.peek()).toBeUndefined();
		await value.get();
		expect(value.peek()).toBe("loaded");
	});

	test("a rejected load is forgotten, so the next call retries", async () => {
		let attempts = 0;
		const value = lazy(async () => {
			attempts += 1;
			if (attempts === 1) throw new Error("first attempt failed");
			return "loaded";
		});
		await expect(value.get()).rejects.toThrow("first attempt failed");
		expect(value.peek()).toBeUndefined();
		expect(await value.get()).toBe("loaded");
		expect(attempts).toBe(2);
	});
});

describe("lazy seam", () => {
	test("states every member, and only the member that asks for a load loads", async () => {
		// What the mapped spec holds that a hand-written proxy cannot: `ask` and `waiting` are both
		// required here, so a seam that grows a member fails to compile until the spec names it —
		// which is the half a proxy written by hand got wrong. The load discipline is the spec's.
		let loads = 0;
		const value = lazy(async () => {
			loads += 1;
			return {
				ask: async (question: string): Promise<string> => `answer: ${question}`,
				waiting: (): boolean => true,
			};
		});
		const seam = lazySeam(value, {
			ask: (load) => async (question) => (await load.get()).ask(question),
			waiting: (load) => () => load.peek()?.waiting() ?? false,
		});
		expect(Object.keys(seam).sort()).toEqual(["ask", "waiting"]);
		// A caller may ask this one before any load, and its answer is the truth: nothing is here.
		expect(seam.waiting()).toBe(false);
		expect(loads).toBe(0);
		expect(await seam.ask("why")).toBe("answer: why");
		expect(loads).toBe(1);
		expect(seam.waiting()).toBe(true);
	});
});

describe("deferred modules", () => {
	let dir = "";
	let base = "";

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-lazy-"));
		base = pathToFileURL(join(dir, "entry.ts")).href;
		writeFileSync(join(dir, "here.ts"), "export const here = true;\n");
		writeFileSync(join(dir, "entry.ts"), 'await import("./here.ts");\n');
		writeFileSync(join(dir, "gone.ts"), 'await import("./missing.ts");\n');
		writeFileSync(join(dir, "twice.ts"), 'await import("./missing.ts");\nawait import("../elsewhere.ts");\n');
		writeFileSync(join(dir, "built.ts"), 'const specifier = "./missing.ts";\nawait import(specifier);\n');
	});

	afterAll(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("reads a written specifier and skips one built from a variable", () => {
		expect(deferredSpecifiers('await import("./a.ts");\nawait import("../b.ts");')).toEqual(["./a.ts", "../b.ts"]);
		expect(deferredSpecifiers('const name = "./a.ts";\nawait import(name);')).toEqual([]);
		expect(deferredSpecifiers('await import("only-a-package");')).toEqual([]);
	});

	test("is silent when every deferred module is where the source says", () => {
		expect(() => assertDeferredPresent(base, ["entry.ts", "here.ts"])).not.toThrow();
	});

	test("names the file and the specifier it cannot find", () => {
		expect(() => assertDeferredPresent(base, ["gone.ts"])).toThrow(
			/deferred module missing: gone\.ts names \.\/missing\.ts\n {2}absent from .*pi-lazy-/,
		);
		expect(() => assertDeferredPresent(base, ["gone.ts"])).toThrow(/\/reload, or start a new session/);
	});

	test("reports every miss, including one in another file", () => {
		let message = "";
		try {
			assertDeferredPresent(base, ["gone.ts", "twice.ts"]);
		} catch (error) {
			message = (error as Error).message;
		}
		expect(message).toContain("gone.ts names ./missing.ts");
		expect(message).toContain("twice.ts names ../elsewhere.ts");
	});

	test("does not guess at a specifier its source never wrote", () => {
		expect(() => assertDeferredPresent(base, ["built.ts"])).not.toThrow();
	});

	test("digests the files in the order given, and refuses one it cannot read", () => {
		const here = join(dir, "here.ts");
		expect(digestOfFiles([here])).toMatch(/^[0-9a-f]{64}$/);
		expect(digestOfFiles([here, here])).not.toBe(digestOfFiles([here]));
		expect(digestOfFiles([join(dir, "missing.ts")])).toBeUndefined();
	});
});

describe("a load the tree no longer has", () => {
	/** The runtime's own answer to a specifier whose file is gone, on the two fields it varies. */
	function missing(path: string, code = "ERR_MODULE_NOT_FOUND"): Error {
		return Object.assign(new Error(`Cannot find module '${path}' imported from /pane/bus.ts`), { code });
	}

	test("is told apart from a module that has a file and a reason of its own", () => {
		expect(moduleGone(missing("lib/a.ts"))).toBe(true);
		expect(moduleGone(Object.assign(new Error("x"), { code: "MODULE_NOT_FOUND" }))).toBe(true);
		expect(moduleGone(Object.assign(new Error("x"), { code: "ENOENT" }))).toBe(false);
		expect(moduleGone(new Error("the module threw on its own first line"))).toBe(false);
		expect(moduleGone("not a failure at all")).toBe(false);
	});

	test("keeps the specifier and adds the word that repairs the pane", async () => {
		// The pane holds the path, not the file: nothing on this side can put it back, so the sentence
		// has to name the one thing the reader can do — and still name what went missing.
		await expect(loadOrRepair(Promise.reject(missing("lib/record/session/temps.ts")))).rejects.toThrow(
			/run \/reload, then this call again — Cannot find module 'lib\/record\/session\/temps\.ts'/,
		);
	});

	test("passes every other failure through as it came", async () => {
		const thrown = new Error("the module threw on its own first line");
		await expect(loadOrRepair(Promise.reject(thrown))).rejects.toThrow(thrown);
		expect(await loadOrRepair(Promise.resolve("loaded"))).toBe("loaded");
	});

	test("stands a substitute in for the caller whose load is maintenance", async () => {
		// The bus's sweep is the caller: every mail action prunes first, so a pane that lost the sweep's
		// module must still answer its mail (#1728).
		expect(await loadOrRepair(Promise.reject(missing("lib/a/sweep.ts")), "nothing to sweep")).toBe("nothing to sweep");
		// And only for a gone module: a substitute must not swallow a module's own throw.
		const thrown = new Error("the sweep threw on its own first line");
		await expect(loadOrRepair(Promise.reject(thrown), "nothing to sweep")).rejects.toThrow(thrown);
	});
});

describe("keyed specifier", () => {
	test("carries the digest in the query and leaves the specifier relative", () => {
		expect(keyedSpecifier("./land.ts", "abc123")).toBe("./land.ts?v=abc123");
		expect(keyedSpecifier("../floor/x.ts", "abc123")).toBe("../floor/x.ts?v=abc123");
	});

	test("refuses a form a runtime dedupes, or one that already names a query", () => {
		for (const specifier of ["file:///tmp/x.ts", "/tmp/x.ts", "a-package"]) {
			expect(() => keyedSpecifier(specifier, "abc")).toThrow(/must be relative to the module that imports it/);
		}
		expect(() => keyedSpecifier("./x.ts?v=one", "two")).toThrow(/already carry a query or a fragment/);
		expect(() => keyedSpecifier("./x.ts#frag", "two")).toThrow(/already carry a query or a fragment/);
	});
});

describe("a keyed load", () => {
	let dir = "";
	let lazyUrl = "";

	beforeAll(() => {
		// Bun starts a script in macOS's per-user temp dir (/var/folders/…/T) ~4.9 s slower than one
		// under /tmp (~10 ms); this entry is the one fixture handed to a spawned runtime.
		const root = tmpdir().includes("/var/folders/") ? "/tmp" : tmpdir();
		dir = mkdtempSync(join(root, "pi-keyed-"));
		lazyUrl = new URL("./lazy.ts", import.meta.url).href;
		writeFileSync(join(dir, "x.mjs"), "export const at = import.meta.url;\n");
		writeFileSync(join(dir, "entry.mjs"), PROBE);
	});

	afterAll(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("re-evaluates a module on bun and on node", () => {
		for (const runtime of ["bun", "node"]) {
			expect(runProbe(runtime, [join(dir, "entry.mjs"), "keyed", lazyUrl])).toBe("two instances");
		}
	});

	test("sees one instance when the key does not change, so the probe can tell", () => {
		for (const runtime of ["bun", "node"]) {
			expect(runProbe(runtime, [join(dir, "entry.mjs"), "constant", lazyUrl])).toBe("one instance");
		}
	});
});
