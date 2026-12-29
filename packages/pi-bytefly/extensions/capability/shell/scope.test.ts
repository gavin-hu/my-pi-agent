/**
 * Where paths land: the workspace wins over the temp root it may sit under, sensitive home roots are
 * their own scope, and the session's own files stay workspace.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsIn, scopeOf, temporaryIn } from "./scope.ts";

const workspace = mkdtempSync(join(tmpdir(), "bytefly-scope-workspace-"));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

describe("path scope", () => {
	test("classifies workspace, temp, system, secret and outside paths", () => {
		const options = { root: workspace };
		expect(scopeOf(join(workspace, "src.ts"), options)).toBe("workspace");
		expect(scopeOf("/etc/hosts", options)).toBe("system");
		expect(scopeOf("~/.ssh/id_rsa", options)).toBe("secret");
		expect(scopeOf("/definitely/not/a/file", options)).toBe("outside");
		expect(scopeOf(join(tmpdir(), "outside-workspace-file"), options)).toBe("temp");
	});

	test("keeps a workspace under the temp root classified as workspace", () => {
		const options = { root: workspace };
		expect(scopeOf(".", options)).toBe("workspace");
		expect(scopeOf("./nested/file.ts", options)).toBe("workspace");
	});

	test("accepts a script in the workspace and temp but rejects a path outside it", () => {
		const file = join(workspace, "script.py");
		writeFileSync(file, "print(1)");
		expect(existsIn(workspace)("script.py")).toBe(true);
		expect(existsIn(workspace)("missing.py")).toBe(false);
		expect(existsIn(workspace)("../outside.py")).toBe(false);
		expect(temporaryIn(workspace)(join(tmpdir(), "out.log"))).toBe(true);
		expect(temporaryIn(workspace)("out.log")).toBe(false);
	});
});
