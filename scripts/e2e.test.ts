import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSteps, discoverFiles, PACKAGES, run, selectTargets, USAGE } from "./e2e.ts";

describe("selectTargets", () => {
	test("no argument selects both packages in order", () => {
		expect(selectTargets([])).toEqual({ ok: true, targets: ["web", "tui"] });
	});

	test("web and tui each narrow the run", () => {
		expect(selectTargets(["web"])).toEqual({ ok: true, targets: ["web"] });
		expect(selectTargets(["tui"])).toEqual({ ok: true, targets: ["tui"] });
	});

	test("an unknown argument names the usage line", () => {
		const answer = selectTargets(["mobile"]);
		expect(answer.ok).toBe(false);
		if (!answer.ok) expect(answer.message).toContain(USAGE);
	});

	test("two arguments are refused rather than ignored", () => {
		const answer = selectTargets(["web", "tui"]);
		expect(answer.ok).toBe(false);
		if (!answer.ok) expect(answer.message).toContain(USAGE);
	});
});

describe("buildSteps", () => {
	test("each selected package typechecks then runs its sorted files at its own budget", () => {
		const root = "/repo";
		const steps = buildSteps(["web", "tui"], {
			root,
			tsc: ["bun", "/repo/node_modules/typescript/bin/tsc"],
			files: {
				web: ["tests/board/card-flow.e2e.ts", "tests/board/board.e2e.ts"],
				tui: ["tests/board/board.e2e.ts"],
			},
		});
		expect(steps).toHaveLength(4);
		expect(steps[0]).toEqual({
			command: "bun",
			args: ["/repo/node_modules/typescript/bin/tsc", "--noEmit", "-p", "web-e2e/tsconfig.json"],
			cwd: root,
		});
		expect(steps[1]).toEqual({
			command: process.execPath,
			args: [
				"test",
				`--timeout=${PACKAGES.web.timeout}`,
				"./tests/board/board.e2e.ts",
				"./tests/board/card-flow.e2e.ts",
			],
			cwd: join(root, "web-e2e"),
		});
		expect(steps[2]).toEqual({
			command: "bun",
			args: ["/repo/node_modules/typescript/bin/tsc", "--noEmit", "-p", "tui-e2e/tsconfig.json"],
			cwd: root,
		});
		expect(steps[3]).toEqual({
			command: process.execPath,
			args: ["test", `--timeout=${PACKAGES.tui.timeout}`, "./tests/board/board.e2e.ts"],
			cwd: join(root, "tui-e2e"),
		});
	});

	test("a web-only run has exactly the web pair", () => {
		const steps = buildSteps(["web"], {
			root: "/repo",
			tsc: ["bun", "tsc"],
			files: { web: ["tests/board/board.e2e.ts"], tui: [] },
		});
		expect(steps).toHaveLength(2);
		expect(steps[1]?.args).toContain("--timeout=" + String(PACKAGES.web.timeout));
	});

	test("an unselected package is not run", () => {
		const steps = buildSteps(["tui"], {
			root: "/repo",
			tsc: ["bun", "tsc"],
			files: { web: ["tests/board/board.e2e.ts"], tui: ["tests/board/board.e2e.ts"] },
		});
		expect(steps).toHaveLength(2);
		expect(steps[0]?.args).toContain("tui-e2e/tsconfig.json");
	});
});

describe("discoverFiles", () => {
	test("finds only explicit e2e suites, sorted, package-relative", () => {
		const root = mkdtempSync(join(tmpdir(), "e2e-runner-"));
		try {
			mkdirSync(join(root, "tests", "board"), { recursive: true });
			writeFileSync(join(root, "tests", "board", "card-flow.e2e.ts"), "");
			writeFileSync(join(root, "tests", "board", "board.e2e.ts"), "");
			writeFileSync(join(root, "tests", "board", "helper.ts"), "");
			expect(discoverFiles(root)).toEqual(["tests/board/board.e2e.ts", "tests/board/card-flow.e2e.ts"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("run", () => {
	test("an unknown argument exits 2 and prints the usage line", () => {
		const lines: string[] = [];
		let executed = 0;
		const code = run(["nope"], {
			root: "/repo",
			stderr: (line) => lines.push(line),
			execute: () => {
				executed += 1;
				return 0;
			},
		});
		expect(code).toBe(2);
		expect(executed).toBe(0);
		expect(lines.join("\n")).toContain(USAGE);
	});

	test("the first failing step ends the run with its code", () => {
		const root = mkdtempSync(join(tmpdir(), "e2e-run-"));
		try {
			mkdirSync(join(root, "web-e2e", "tests", "board"), { recursive: true });
			writeFileSync(join(root, "web-e2e", "tests", "board", "board.e2e.ts"), "");
			const seen: string[] = [];
			const code = run(["web"], {
				root,
				execute: (step) => {
					seen.push(step.args.join(" "));
					return step.args.includes("--noEmit") ? 7 : 0;
				},
			});
			expect(code).toBe(7);
			expect(seen).toHaveLength(1);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("a package with no suites refuses instead of running an empty selection", () => {
		const root = mkdtempSync(join(tmpdir(), "e2e-run-"));
		try {
			mkdirSync(join(root, "tui-e2e", "tests", "board"), { recursive: true });
			const lines: string[] = [];
			let executed = 0;
			const code = run(["tui"], {
				root,
				stderr: (line) => lines.push(line),
				execute: () => {
					executed += 1;
					return 0;
				},
			});
			expect(code).toBe(1);
			expect(executed).toBe(0);
			expect(lines.join("\n")).toContain("no *.e2e.ts");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
