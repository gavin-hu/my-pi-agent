/**
 * Extraction worker entry, loaded as plain JS so it can run both runtimes Pi supports.
 *
 * Node 22 refuses native type stripping for files under `node_modules`, where an npm-installed
 * package's `.ts` sources live; on Node this bootstrap registers a load hook that strips types
 * before importing the TypeScript format table. Bun imports `.ts` natively.
 */

import { parentPort, workerData } from "node:worker_threads";

if (typeof process.versions.bun === "undefined") {
	const { registerHooks, stripTypeScriptTypes } = await import("node:module");
	const { readFileSync } = await import("node:fs");
	registerHooks({
		load(url, context, nextLoad) {
			if (!url.startsWith("file:") || !url.endsWith(".ts")) return nextLoad(url, context);
			const source = readFileSync(new URL(url), "utf8");
			return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(source, { mode: "strip" }) };
		},
	});
}

const { FORMATS } = await import(new URL("../formats.ts", import.meta.url).href);

const data = workerData ?? {};
const format = FORMATS.find((entry) => entry.id === data.formatId);

if (format && typeof data.path === "string") {
	try {
		const text = await format.extract({ path: data.path });
		parentPort?.postMessage({ ok: true, text });
	} catch (error) {
		parentPort?.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
	}
} else {
	parentPort?.postMessage({ ok: false, error: `Unknown extraction request for format ${String(data.formatId)}.` });
}
parentPort?.close();
