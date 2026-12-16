/**
 * Builders for real, minimal document files.
 *
 * The document extractors are tested against genuine bytes rather than a stubbed
 * library, so these helpers emit the smallest valid file for each format:
 * a one-page PDF, a ZIP-backed DOCX, a ZIP-backed ODT, and a genuine OOXML
 * workbook. RTF is plain text.
 *
 * Legacy `.doc` is the exception: a Word 97 file needs a compound-file container,
 * a FIB, and a piece table, so hand-building one would test the builder as much
 * as the parser. `files/legacy.doc` is a real 9 KiB document (two paragraphs:
 * "Legacy Word fixture." and "Second paragraph.") generated once with
 * `soffice --headless --convert-to doc` — or `textutil -convert doc` on macOS —
 * and committed. CI only reads the bytes.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";

/** A one-page PDF whose content stream draws `text` in Helvetica. */
export function buildPdf(text: string): Uint8Array {
	const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
	];
	let pdf = "%PDF-1.4\n";
	const offsets: number[] = [];
	objects.forEach((body, index) => {
		offsets.push(pdf.length);
		pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
	});
	const xref = pdf.length;
	pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
	pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return strToU8(pdf);
}

/** The committed legacy Word 97 `.doc` fixture (see the module header). */
export function legacyDocBytes(): Uint8Array {
	return new Uint8Array(readFileSync(join(import.meta.dir, "files", "legacy.doc")));
}

/** A DOCX whose body is the given paragraphs, one per `<w:p>`. */
export function buildDocx(paragraphs: string[]): Uint8Array {
	const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
	const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
	const body = paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join("");
	const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
	return zipSync({
		"[Content_Types].xml": strToU8(contentTypes),
		"_rels/.rels": strToU8(rels),
		"word/document.xml": strToU8(document),
	});
}

/** An ODT whose `content.xml` body is `bodyXml` (e.g. `<text:p>…</text:p>`). */
export function buildOdt(bodyXml: string): Uint8Array {
	const document = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0">
<office:body><office:text>${bodyXml}</office:text></office:body></office:document-content>`;
	return zipSync({
		mimetype: strToU8("application/vnd.oasis.opendocument.text"),
		"content.xml": strToU8(document),
	});
}

/** An RTF document whose body is the given paragraphs. */
export function buildRtf(paragraphs: string[]): string {
	const body = paragraphs.map((p) => `${p}\\par`).join(" ");
	return `{\\rtf1\\ansi\\deff0 {\\fonttbl{\\f0 Times New Roman;}} \\f0 ${body}}`;
}

/** One XLSX cell: a shorthand value, or explicit storage/formula/format options. */
interface XlsxCellSpec {
	/** Raw value written to `<v>` or a string table. */
	value?: string | number | boolean | null;
	/** Formula text (without `=`) written to `<f>`. */
	formula?: string;
	/** Excel's cached formula result written to `<v>`; TabularJS shows the formula text instead. */
	cached?: string | number | boolean;
	/** Store a string as an inline `<is><t>` rather than a shared string. */
	inline?: boolean;
	/** Number format code applied through `styles.xml`. */
	format?: string;
}

type XlsxCell = string | number | boolean | null | undefined | XlsxCellSpec;

/** Built-in Excel number format codes the fixture maps to their fixed ids. */
const XLSX_BUILT_IN_FORMATS: Readonly<Record<string, number>> = {
	"0": 1,
	"0.00": 2,
	"#,##0": 3,
	"#,##0.00": 4,
	"0%": 9,
	"0.00%": 10,
	"0.00E+00": 11,
	"mm-dd-yy": 14,
	"d-mmm-yy": 15,
	"d-mmm": 16,
	"mmm-yy": 17,
	"h:mm AM/PM": 18,
	"h:mm:ss AM/PM": 19,
	"h:mm": 20,
	"h:mm:ss": 21,
	"m/d/yy h:mm": 22,
	"@": 49,
};

function xmlEscape(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function xlsxColumn(index: number): string {
	let letters = "";
	let n = index + 1;
	while (n > 0) {
		letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
		n = Math.floor((n - 1) / 26);
	}
	return letters;
}

/**
 * A genuine OOXML `.xlsx` workbook built with `fflate.zipSync`.
 *
 * Emits shared strings, inline strings, numbers, booleans, a formula with its
 * cached `<v>`, and styled date/numeric cells through `xl/styles.xml`.
 */
export function buildXlsx(sheets: Record<string, ReadonlyArray<ReadonlyArray<XlsxCell>>>): Uint8Array {
	const files: Record<string, Uint8Array> = {};
	const sharedStrings: string[] = [];
	const sharedIndex = new Map<string, number>();
	const styleIndex = new Map<string, number>();
	const customFormats: Array<{ id: number; code: string }> = [];
	const cellXfs: number[] = [0];
	let nextCustomFormatId = 164;

	const sharedFor = (text: string): number => {
		const existing = sharedIndex.get(text);
		if (existing !== undefined) return existing;
		const index = sharedStrings.length;
		sharedStrings.push(text);
		sharedIndex.set(text, index);
		return index;
	};

	const styleFor = (format: string): number => {
		const existing = styleIndex.get(format);
		if (existing !== undefined) return existing;
		let numFmtId = XLSX_BUILT_IN_FORMATS[format];
		if (numFmtId === undefined) {
			numFmtId = nextCustomFormatId++;
			customFormats.push({ id: numFmtId, code: format });
		}
		cellXfs.push(numFmtId);
		const index = cellXfs.length - 1;
		styleIndex.set(format, index);
		return index;
	};

	const cellXml = (ref: string, cell: XlsxCell): string => {
		if (cell === null || cell === undefined) return "";
		const spec: XlsxCellSpec = typeof cell === "object" ? cell : { value: cell };
		const style = spec.format ? ` s="${styleFor(spec.format)}"` : "";
		if (spec.formula !== undefined) {
			const cached = spec.cached;
			const type = typeof cached === "string" ? ' t="str"' : typeof cached === "boolean" ? ' t="b"' : "";
			const cachedXml =
				cached === undefined
					? ""
					: `<v>${typeof cached === "boolean" ? (cached ? 1 : 0) : xmlEscape(String(cached))}</v>`;
			return `<c r="${ref}"${style}${type}><f>${xmlEscape(spec.formula)}</f>${cachedXml}</c>`;
		}
		const value = spec.value;
		if (value === null || value === undefined) return "";
		if (typeof value === "string") {
			if (spec.inline) return `<c r="${ref}"${style} t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
			return `<c r="${ref}"${style} t="s"><v>${sharedFor(value)}</v></c>`;
		}
		if (typeof value === "boolean") return `<c r="${ref}"${style} t="b"><v>${value ? 1 : 0}</v></c>`;
		return `<c r="${ref}"${style}><v>${value}</v></c>`;
	};

	const sheetNames = Object.keys(sheets);
	for (const [sheetIndex, name] of sheetNames.entries()) {
		const rows = sheets[name];
		const rowXml = rows
			.map((row, rowIndex) => {
				const cells = row.map((cell, colIndex) => cellXml(`${xlsxColumn(colIndex)}${rowIndex + 1}`, cell)).join("");
				return cells === "" ? "" : `<row r="${rowIndex + 1}">${cells}</row>`;
			})
			.join("");
		const columns = rows.reduce((max, row) => Math.max(max, row.length), 1);
		const dimension = rows.length > 0 ? `A1:${xlsxColumn(columns - 1)}${rows.length}` : "A1";
		const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${dimension}"/><sheetData>${rowXml}</sheetData></worksheet>`;
		files[`xl/worksheets/sheet${sheetIndex + 1}.xml`] = strToU8(sheetXml);
	}

	const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames
		.map((name, index) => `<sheet name="${xmlEscape(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
		.join("")}</sheets></workbook>`;
	files["xl/workbook.xml"] = strToU8(workbookXml);

	const hasSharedStrings = sharedStrings.length > 0;
	const relationships = sheetNames.map(
		(_, index) =>
			`<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
	);
	let nextRelationship = sheetNames.length + 1;
	relationships.push(
		`<Relationship Id="rId${nextRelationship++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
	);
	if (hasSharedStrings) {
		relationships.push(
			`<Relationship Id="rId${nextRelationship++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
		);
	}
	files["xl/_rels/workbook.xml.rels"] = strToU8(
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships.join("")}</Relationships>`,
	);

	const numFmtXml = customFormats
		.map((format) => `<numFmt numFmtId="${format.id}" formatCode="${xmlEscape(format.code)}"/>`)
		.join("");
	const xfXml = cellXfs
		.map(
			(id) => `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0"${id ? ' applyNumberFormat="1"' : ""}/>`,
		)
		.join("");
	files["xl/styles.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${customFormats.length > 0 ? `<numFmts count="${customFormats.length}">${numFmtXml}</numFmts>` : ""}<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${cellXfs.length}">${xfXml}</cellXfs></styleSheet>`);

	if (hasSharedStrings) {
		const items = sharedStrings.map((text) => `<si><t>${xmlEscape(text)}</t></si>`).join("");
		files["xl/sharedStrings.xml"] = strToU8(
			`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${items}</sst>`,
		);
	}

	const overrides = [
		`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
		...sheetNames.map(
			(_, index) =>
				`<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
		),
		`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`,
		...(hasSharedStrings
			? [
					`<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`,
				]
			: []),
	].join("");
	files["[Content_Types].xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`);
	files["_rels/.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);

	return zipSync(files);
}
