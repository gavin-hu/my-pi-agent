/**
 * Extraction: the worker client's answer/timeout/abort contract, the shared text helpers, and a
 * real PDF read through the shipped worker.
 */

import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Worker } from "node:worker_threads";
import { afterAll, describe, expect, jest, test } from "bun:test";
import { extractDocxText } from "./docx.ts";
import { normalizeBodyText, readFormatBytes } from "./file.ts";
import { extractPdfDocument } from "./pdf.ts";
import { extractInWorker, type WorkerInput } from "./worker-client.ts";
import { cellToText, extractXlsxText, sheetsToText } from "./xlsx.ts";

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

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let value = i;
		for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		table[i] = value >>> 0;
	}
	return table;
})();

function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** Build a store-only ZIP archive for the minimal DOCX/XLSX fixtures. */
function zipStore(files: Record<string, string>): Uint8Array {
	const encoder = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	const push = (bytes: Uint8Array): void => {
		chunks.push(bytes);
		offset += bytes.length;
	};
	for (const [name, content] of Object.entries(files)) {
		const nameBytes = encoder.encode(name);
		const data = encoder.encode(content);
		const checksum = crc32(data);
		const localOffset = offset;

		const local = new Uint8Array(30 + nameBytes.length + data.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true);
		lv.setUint16(6, 0x0800, true);
		lv.setUint16(8, 0, true);
		lv.setUint16(10, 0, true);
		lv.setUint16(12, 0x0021, true);
		lv.setUint32(14, checksum, true);
		lv.setUint32(18, data.length, true);
		lv.setUint32(22, data.length, true);
		lv.setUint16(26, nameBytes.length, true);
		lv.setUint16(28, 0, true);
		local.set(nameBytes, 30);
		local.set(data, 30 + nameBytes.length);
		push(local);

		const entry = new Uint8Array(46 + nameBytes.length);
		const cv = new DataView(entry.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true);
		cv.setUint16(6, 20, true);
		cv.setUint16(8, 0x0800, true);
		cv.setUint16(10, 0, true);
		cv.setUint16(12, 0, true);
		cv.setUint16(14, 0x0021, true);
		cv.setUint32(16, checksum, true);
		cv.setUint32(20, data.length, true);
		cv.setUint32(24, data.length, true);
		cv.setUint16(28, nameBytes.length, true);
		cv.setUint16(30, 0, true);
		cv.setUint16(32, 0, true);
		cv.setUint16(34, 0, true);
		cv.setUint16(36, 0, true);
		cv.setUint32(38, 0, true);
		cv.setUint32(42, localOffset, true);
		entry.set(nameBytes, 46);
		central.push(entry);
	}
	const centralStart = offset;
	for (const entry of central) push(entry);
	const centralSize = central.reduce((total, entry) => total + entry.length, 0);
	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(4, 0, true);
	ev.setUint16(6, 0, true);
	ev.setUint16(8, central.length, true);
	ev.setUint16(10, central.length, true);
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, centralStart, true);
	ev.setUint16(20, 0, true);
	push(eocd);
	const archive = new Uint8Array(offset);
	let cursor = 0;
	for (const chunk of chunks) {
		archive.set(chunk, cursor);
		cursor += chunk.length;
	}
	return archive;
}

function buildDocx(text: string): Uint8Array {
	return zipStore({
		"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
		"_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
		"word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>
</w:document>`,
	});
}

function buildXlsx(): Uint8Array {
	return zipStore({
		"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`,
		"_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
		"xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
		"xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`,
		"xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">
<si><t>Name</t></si><si><t>Percent</t></si>
</sst>`,
		"xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="0.00&quot; kg&quot;"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0"/>
</cellXfs>
</styleSheet>`,
		"xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row>
<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><v>0.5</v></c><c r="C2" s="2"><v>1</v></c><c r="D2" s="3"><v>12.5</v></c><c r="E2" s="4"><v>7</v></c></row>
</sheetData>
</worksheet>`,
	});
}

describe("extractors", () => {
	test("extracts minimal DOCX and PDF fixtures", async () => {
		const root = tempDir();
		const docx = join(root, "hello.docx");
		writeFileSync(docx, buildDocx("Hello DOCX"));
		expect(await extractDocxText({ path: docx })).toBe("Hello DOCX");

		const pdf = join(root, "hello.pdf");
		writeFileSync(pdf, buildPdf("Hello PDF"));
		expect(await extractPdfDocument({ path: pdf })).toContain("Hello PDF");
	});

	test("extracts cells and number formats from a minimal XLSX fixture", async () => {
		const root = tempDir();
		const path = join(root, "sheet.xlsx");
		writeFileSync(path, buildXlsx());
		const text = await extractXlsxText({ path });
		expect(text).toContain("[Data]");
		expect(text).toContain("Name\t42");
		expect(text).toContain("Percent\t50%\t1900-01-01\t12.50 kg\t7");
	});

	test("cell and sheet text builders drop empties and protect row layout", () => {
		expect(cellToText(null)).toBe("");
		expect(cellToText(undefined)).toBe("");
		expect(cellToText(42)).toBe("42");
		expect(cellToText(" a\tb\nc ")).toBe("a b c");
		expect(sheetsToText("not sheets")).toBe("");
		expect(
			sheetsToText([
				{
					sheet: "Data",
					data: [
						["a", 1, "", ""],
						["", "", ""],
						["b", "c"],
					],
				},
				{ sheet: "Empty", data: [["", ""]] },
				{ sheet: "Next", data: [["d"]] },
			]),
		).toBe("[Data]\na\t1\nb\tc\n\n[Next]\nd");
	});
});
