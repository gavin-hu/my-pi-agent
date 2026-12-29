/**
 * The event-channel gate: production broadcasts name a typed channel object, not a raw string,
 * and two channel definitions never claim the same bus name.
 *
 * A raw `pi.events.emit("...")` skips the decoder every listener's channel owns, so a malformed
 * payload reaches a listener as an unchecked cast. This scan flags a string-literal first argument
 * to any `events.on`/`events.emit` call in shipped source, and checks the names `defineChannel`
 * gives when they resolve to a literal constant in the same file.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";

const REPO = join(import.meta.dir, "..");
const PACKAGES_ROOT = join(REPO, "packages");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every shipped `.ts` file under the packs, skipping suites and `node_modules`. */
function shippedFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
			found.push(full);
		}
	};
	walk(root);
	return found.sort();
}

interface ChannelScan {
	rawCalls: string[];
	duplicateNames: string[];
}

/** A literal first argument to a bus `on`/`emit` call, or a duplicate channel definition name. */
function channelFaults(packagesRoot: string): ChannelScan {
	const repoRoot = dirname(packagesRoot);
	const rawCalls: string[] = [];
	const definitions = new Map<string, string[]>();
	for (const file of shippedFiles(packagesRoot)) {
		const rel = relative(repoRoot, file).split(sep).join("/");
		const source = readFileSync(file, "utf8");
		const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
		const stringConstants = new Map<string, string>();
		for (const statement of parsed.statements) {
			if (!ts.isVariableStatement(statement)) continue;
			for (const declaration of statement.declarationList.declarations) {
				if (
					ts.isIdentifier(declaration.name) &&
					declaration.initializer !== undefined &&
					ts.isStringLiteral(declaration.initializer)
				) {
					stringConstants.set(declaration.name.text, declaration.initializer.text);
				}
			}
		}
		const visit = (node: ts.Node): void => {
			if (ts.isCallExpression(node)) {
				const callee = node.expression;
				const first = node.arguments[0];
				if (first !== undefined) {
					const propertyName = ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
					const calleeName = ts.isIdentifier(callee) ? callee.text : propertyName;
					if (ts.isPropertyAccessExpression(callee) && (propertyName === "on" || propertyName === "emit")) {
						const receiver = callee.expression.getText(parsed);
						const isEvents = receiver === "events" || receiver.endsWith(".events");
						if (isEvents && ts.isStringLiteralLike(first)) rawCalls.push(`${rel} -> ${first.text}`);
					}
					if (calleeName === "defineChannel") {
						let nameText: string | undefined;
						if (ts.isStringLiteralLike(first)) nameText = first.text;
						else if (ts.isIdentifier(first)) nameText = stringConstants.get(first.text);
						if (nameText !== undefined) {
							const list = definitions.get(nameText) ?? [];
							list.push(rel);
							definitions.set(nameText, list);
						}
					}
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(parsed);
	}
	const duplicateNames: string[] = [];
	for (const [name, files] of definitions) {
		if (files.length > 1) duplicateNames.push(`${name} -> ${[...files].sort().join(", ")}`);
	}
	return { rawCalls: rawCalls.sort(), duplicateNames: duplicateNames.sort() };
}

function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-event-channels-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, "packages", path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return join(root, "packages");
}

describe("event channels", () => {
	test("production on/emit calls use channel objects with unique names", () => {
		expect(channelFaults(PACKAGES_ROOT)).toEqual({ rawCalls: [], duplicateNames: [] });
	});

	test("flags a raw literal event call and a duplicate channel name, while allowing variables", () => {
		const packages = syntheticPackages({
			"pack-a/extensions/a/one.ts": [
				'const NAME = "my-pi-agent/duplicated";',
				'export const bad = (pi: any) => pi.events.emit("my-pi-agent/raw", { ok: true });',
				"export const good = (pi: any) => pi.events.emit(NAME, { ok: true });",
				"export const channel = defineChannel(NAME, decodeVoid);",
			].join("\n"),
			"pack-a/extensions/a/two.ts": [
				'const NAME = "my-pi-agent/duplicated";',
				"export const channel = defineChannel(NAME, decodeVoid);",
				"export const alsoGood = (events: any) => events.on(topic, () => undefined);",
			].join("\n"),
		});
		expect(channelFaults(packages)).toEqual({
			rawCalls: ["packages/pack-a/extensions/a/one.ts -> my-pi-agent/raw"],
			duplicateNames: [
				"my-pi-agent/duplicated -> packages/pack-a/extensions/a/one.ts, packages/pack-a/extensions/a/two.ts",
			],
		});
	});
});
