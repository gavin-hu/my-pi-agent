/**
 * Extraction: the worker client's answer/timeout/abort contract, the shared text helpers, and a
 * real PDF read through the shipped worker.
 */

import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Worker } from "node:worker_threads";
import { afterAll, describe, expect, test } from "bun:test";
import { normalizeBodyText, readFormatBytes } from "./file.ts";
import { extractInWorker, type WorkerInput } from "./worker-client.ts";

class FakeWorker extends EventEmitter {
	terminated = false;
	async terminate(): Promise<number> {
		this.terminated = true;
		return 0;
	}
}

function fakeWorker(): { worker: Worker; raw: FakeWorker } {
	const raw = new FakeWorker();
	return { worker: raw as unknown as Worker, raw };
}

const roots: string[] = [];

function tempDir(): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-file-read-extract-"));
	roots.push(root);
	return root;
}

afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("body text and file bytes", () => {
	test("normalizes line endings, blank runs and trailing spaces", () => {
		expect(normalizeBodyText("a\r\nb\rc")).toBe("a\nb\nc");
		expect(normalizeBodyText("a\n\n\n\nb")).toBe("a\n\nb");
		expect(normalizeBodyText("a  \nb\n\n")).toBe("a\nb");
	});

	test("reads the whole file and refuses to start once aborted", async () => {
		const root = tempDir();
		const path = join(root, "bytes.bin");
		writeFileSync(path, "hello");
		expect(await readFormatBytes({ path })).toEqual(new TextEncoder().encode("hello"));

		const controller = new AbortController();
		controller.abort();
		await expect(readFormatBytes({ path, signal: controller.signal })).rejects.toThrow();
	});
});

describe("extractInWorker", () => {
	test("returns the worker's text and terminates the worker", async () => {
		const { worker, raw } = fakeWorker();
		let input: WorkerInput | undefined;
		const pending = extractInWorker(
			"pdf",
			"/tmp/a.pdf",
			{ timeoutMs: 5_000, timeoutMessage: "slow" },
			{
				createWorker: (data) => {
					input = data;
					return worker;
				},
			},
		);
		raw.emit("message", { ok: true, text: "hello" });
		expect(await pending).toBe("hello");
		expect(input).toEqual({ formatId: "pdf", path: "/tmp/a.pdf" });
		expect(raw.terminated).toBe(true);
	});

	test("surfaces a worker error reply, event, or early exit", async () => {
		const reply = fakeWorker();
		const fromReply = extractInWorker(
			"docx",
			"/tmp/a.docx",
			{ timeoutMs: 5_000, timeoutMessage: "slow" },
			{ createWorker: () => reply.worker },
		);
		reply.raw.emit("message", { ok: false, error: "parse failed" });
		await expect(fromReply).rejects.toThrow("parse failed");
		expect(reply.raw.terminated).toBe(true);

		const errored = fakeWorker();
		const fromError = extractInWorker(
			"xlsx",
			"/tmp/a.xlsx",
			{ timeoutMs: 5_000, timeoutMessage: "slow" },
			{ createWorker: () => errored.worker },
		);
		errored.raw.emit("error", new Error("worker exploded"));
		await expect(fromError).rejects.toThrow("worker exploded");

		const exited = fakeWorker();
		const fromExit = extractInWorker(
			"pdf",
			"/tmp/a.pdf",
			{ timeoutMs: 5_000, timeoutMessage: "slow" },
			{ createWorker: () => exited.worker },
		);
		exited.raw.emit("exit", 2);
		await expect(fromExit).rejects.toThrow("Extraction worker exited with code 2.");

		const invalid = fakeWorker();
		const fromInvalid = extractInWorker(
			"pdf",
			"/tmp/a.pdf",
			{ timeoutMs: 5_000, timeoutMessage: "slow" },
			{ createWorker: () => invalid.worker },
		);
		invalid.raw.emit("message", { ok: true });
		await expect(fromInvalid).rejects.toThrow("invalid result");
	});

	test("a deadline stops the worker and reports the timeout message", async () => {
		jest.useFakeTimers();
		try {
			const { worker, raw } = fakeWorker();
			const pending = extractInWorker(
				"pdf",
				"/tmp/a.pdf",
				{ timeoutMs: 5_000, timeoutMessage: "Extraction timed out." },
				{ createWorker: () => worker },
			);
			jest.advanceTimersByTime(5_000);
			await expect(pending).rejects.toThrow("Extraction timed out.");
			expect(raw.terminated).toBe(true);
		} finally {
			jest.useRealTimers();
		}
	});

	test("a turn abort stops the worker and rejects with the abort reason", async () => {
		const { worker, raw } = fakeWorker();
		const controller = new AbortController();
		const pending = extractInWorker(
			"pdf",
			"/tmp/a.pdf",
			{ timeoutMs: 5_000, timeoutMessage: "slow", signal: controller.signal },
			{ createWorker: () => worker },
		);
		controller.abort(new Error("turn cancelled"));
		await expect(pending).rejects.toThrow("turn cancelled");
		expect(raw.terminated).toBe(true);
	});
});

function buildPdf(text: string): Uint8Array {
	const escaped = text.replace(/([\\()])/g, "\\$1");
	const stream = `BT /F1 24 Tf 72 720 Td (${escaped}) Tj ET`;
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	];
	let body = "%PDF-1.4\n";
	const offsets: number[] = [];
	objects.forEach((entry, index) => {
		offsets.push(body.length);
		body += `${index + 1} 0 obj\n${entry}\nendobj\n`;
	});
	const xref = body.length;
	body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
	body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(body);
}

describe("real worker", () => {
	test("extracts a one-page PDF through the shipped worker", async () => {
		const root = tempDir();
		const path = join(root, "hello.pdf");
		writeFileSync(path, buildPdf("Hello worker PDF"));
		const text = await extractInWorker("pdf", path, {
			timeoutMs: 20_000,
			timeoutMessage: "PDF extraction timed out.",
		});
		expect(text).toContain("Hello worker PDF");
	});
});
