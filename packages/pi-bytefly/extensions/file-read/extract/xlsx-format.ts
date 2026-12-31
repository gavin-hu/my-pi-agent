/**
 * Excel number and date format rendering for XLSX cells.
 *
 * Supports the common subset the text reader needs: the 1900 date system in UTC (including the
 * serial-60 leap-year quirk), elapsed-time fields, percent, decimals, thousands grouping,
 * scientific notation, repeated sections for negatives and zero, and quoted/escaped literals and
 * currency brackets. Conditions, colours, locale codes, `?` alignment padding, and the 1904 date
 * system are not interpreted. A code with no digit placeholder returns the raw number string.
 * Pure.
 */

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Split a number format code on top-level `;` section separators. */
function formatSections(format: string): string[] {
	const sections: string[] = [];
	let current = "";
	let quoted = false;
	let brackets = 0;
	for (let i = 0; i < format.length; i++) {
		const ch = format[i];
		if (ch === '"') quoted = !quoted;
		if (quoted) {
			current += ch;
			continue;
		}
		if (ch === "\\") {
			current += ch;
			if (i + 1 < format.length) {
				current += format[i + 1];
				i++;
			}
			continue;
		}
		if (ch === "[") brackets++;
		else if (ch === "]" && brackets > 0) brackets--;
		if (ch === ";" && brackets === 0) {
			sections.push(current);
			current = "";
			continue;
		}
		current += ch;
	}
	sections.push(current);
	return sections;
}

type DateToken =
	| { kind: "literal"; text: string }
	| { kind: "field"; field: "y" | "m" | "d" | "h" | "s"; length: number }
	| { kind: "elapsed"; field: "h" | "m" | "s"; length: number }
	| { kind: "ampm"; text: string }
	| { kind: "fraction"; length: number };

/** Tokenize a date/time format section into literal and field tokens. */
function tokenizeDateFormat(section: string): DateToken[] {
	const tokens: DateToken[] = [];
	const pushLiteral = (text: string) => {
		if (text === "") return;
		const last = tokens[tokens.length - 1];
		if (last && last.kind === "literal") last.text += text;
		else tokens.push({ kind: "literal", text });
	};
	let i = 0;
	while (i < section.length) {
		const ch = section[i];
		if (ch === '"') {
			let j = i + 1;
			let text = "";
			while (j < section.length && section[j] !== '"') {
				text += section[j];
				j++;
			}
			pushLiteral(text);
			i = j + 1;
			continue;
		}
		if (ch === "\\") {
			if (i + 1 < section.length) pushLiteral(section[i + 1]);
			i += 2;
			continue;
		}
		if (ch === "_" || ch === "*") {
			i += 2;
			continue;
		}
		if (ch === "[") {
			const end = section.indexOf("]", i + 1);
			const content = end === -1 ? section.slice(i + 1) : section.slice(i + 1, end);
			if (/^[hms]+$/i.test(content)) {
				tokens.push({
					kind: "elapsed",
					field: content[0].toLowerCase() as "h" | "m" | "s",
					length: content.length,
				});
			}
			i = end === -1 ? section.length : end + 1;
			continue;
		}
		const rest = section.slice(i);
		const ampm = /^(AM\/PM|A\/P)/i.exec(rest);
		if (ampm) {
			tokens.push({ kind: "ampm", text: ampm[1] });
			i += ampm[1].length;
			continue;
		}
		const fraction = /^\.(0+)/.exec(rest);
		if (fraction) {
			tokens.push({ kind: "fraction", length: fraction[1].length });
			i += fraction[0].length;
			continue;
		}
		if (/[ymdhs]/i.test(ch)) {
			const lower = ch.toLowerCase();
			let j = i;
			while (j < section.length && section[j].toLowerCase() === lower) j++;
			tokens.push({ kind: "field", field: lower as "y" | "m" | "d" | "h" | "s", length: j - i });
			i = j;
			continue;
		}
		pushLiteral(ch);
		i++;
	}
	return tokens;
}

function isDateFormat(format: string): boolean {
	const tokens = tokenizeDateFormat(formatSections(format)[0] ?? "");
	return tokens.some((token) => token.kind === "field" || token.kind === "elapsed" || token.kind === "ampm");
}

interface SerialParts {
	year: number;
	month: number;
	day: number;
	weekday: number;
	hours: number;
	minutes: number;
	seconds: number;
	millis: number;
}

/** Break an Excel 1900-system serial number into UTC calendar parts. */
function serialParts(serial: number): SerialParts {
	const totalMs = Math.round(serial * 86_400_000);
	const days = Math.floor(totalMs / 86_400_000);
	const msOfDay = totalMs - days * 86_400_000;
	const hours = Math.floor(msOfDay / 3_600_000);
	const minutes = Math.floor((msOfDay % 3_600_000) / 60_000);
	const seconds = Math.floor((msOfDay % 60_000) / 1000);
	const millis = msOfDay % 1000;
	// Excel's 1900 date system treats 1900 as a leap year: serial 1 is
	// 1900-01-01 and serial 60 is the nonexistent 1900-02-29, so serials past it
	// sit one day ahead of the 1899-12-30 epoch.
	if (days === 60) {
		return { year: 1900, month: 2, day: 29, weekday: 4, hours, minutes, seconds, millis };
	}
	const epoch = days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
	const date = new Date(epoch + days * 86_400_000);
	return {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		weekday: date.getUTCDay(),
		hours,
		minutes,
		seconds,
		millis,
	};
}

function pad(value: number, width: number): string {
	return String(value).padStart(width, "0");
}

function formatSerialDate(serial: number, format: string): string {
	const tokens = tokenizeDateFormat(formatSections(format)[0] ?? "");
	const parts = serialParts(serial);
	const hasAmPm = tokens.some((token) => token.kind === "ampm");

	const previousField: Array<string | undefined> = [];
	let previous: string | undefined;
	for (const token of tokens) {
		previousField.push(previous);
		if (token.kind === "field" || token.kind === "elapsed") previous = token.field;
	}
	const nextField: Array<string | undefined> = [];
	let next: string | undefined;
	for (let i = tokens.length - 1; i >= 0; i--) {
		nextField[i] = next;
		const token = tokens[i];
		if (token.kind === "field" || token.kind === "elapsed") next = token.field;
	}

	let out = "";
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind === "literal") {
			out += token.text;
			continue;
		}
		if (token.kind === "fraction") {
			const digits = `${pad(parts.millis, 3)}000000`;
			out += `.${digits.slice(0, token.length)}`;
			continue;
		}
		if (token.kind === "ampm") {
			const lower = token.text === token.text.toLowerCase();
			const am = parts.hours < 12;
			const short = token.text.length <= 3;
			const text = short ? (am ? "A" : "P") : am ? "AM" : "PM";
			out += lower ? text.toLowerCase() : text;
			continue;
		}
		if (token.kind === "elapsed") {
			const total =
				token.field === "h"
					? Math.floor(serial * 24)
					: token.field === "m"
						? Math.floor(serial * 1440)
						: Math.floor(serial * 86_400);
			out += pad(total, token.length);
			continue;
		}
		const { field, length } = token;
		if (field === "y") {
			out += length <= 2 ? pad(parts.year % 100, 2) : pad(parts.year, 4);
		} else if (field === "m") {
			const minute = previousField[i] === "h" || nextField[i] === "s";
			if (minute) {
				out += length >= 2 ? pad(parts.minutes, 2) : String(parts.minutes);
			} else if (length === 1) out += String(parts.month);
			else if (length === 2) out += pad(parts.month, 2);
			else if (length === 3) out += MONTHS[parts.month - 1].slice(0, 3);
			else out += MONTHS[parts.month - 1];
		} else if (field === "d") {
			if (length === 1) out += String(parts.day);
			else if (length === 2) out += pad(parts.day, 2);
			else if (length === 3) out += WEEKDAYS[parts.weekday].slice(0, 3);
			else out += WEEKDAYS[parts.weekday];
		} else if (field === "h") {
			const hour = hasAmPm ? parts.hours % 12 || 12 : parts.hours;
			out += length >= 2 ? pad(hour, 2) : String(hour);
		} else {
			out += length >= 2 ? pad(parts.seconds, 2) : String(parts.seconds);
		}
	}
	return out;
}

interface FormatPiece {
	literal: boolean;
	text: string;
}

/** Resolve quotes, escapes, and spacing directives in a number format section. */
function formatPieces(section: string): FormatPiece[] {
	const pieces: FormatPiece[] = [];
	const pushLiteral = (text: string) => {
		if (text === "") return;
		const last = pieces[pieces.length - 1];
		if (last && last.literal) last.text += text;
		else pieces.push({ literal: true, text });
	};
	let i = 0;
	while (i < section.length) {
		const ch = section[i];
		if (ch === '"') {
			let j = i + 1;
			let text = "";
			while (j < section.length && section[j] !== '"') {
				text += section[j];
				j++;
			}
			pushLiteral(text);
			i = j + 1;
			continue;
		}
		if (ch === "\\") {
			if (i + 1 < section.length) pushLiteral(section[i + 1]);
			i += 2;
			continue;
		}
		if (ch === "_") {
			pushLiteral(" ");
			i += 2;
			continue;
		}
		if (ch === "*") {
			i += 2;
			continue;
		}
		if (ch === "[") {
			const end = section.indexOf("]", i + 1);
			const content = end === -1 ? section.slice(i + 1) : section.slice(i + 1, end);
			// `[$€-407]` carries a currency symbol; other brackets are colors/conditions.
			if (content.startsWith("$")) pushLiteral(content.slice(1).split("-")[0]);
			i = end === -1 ? section.length : end + 1;
			continue;
		}
		pieces.push({ literal: false, text: ch });
		i++;
	}
	return pieces;
}

interface NumberPattern {
	prefix: string;
	pattern: string;
	suffix: string;
}

function parseNumberPattern(section: string): NumberPattern {
	const pieces = formatPieces(section);
	const isPlaceholder = (piece: FormatPiece) =>
		!piece.literal && (piece.text === "0" || piece.text === "#" || piece.text === "?");
	let first = -1;
	let last = -1;
	for (let i = 0; i < pieces.length; i++) {
		if (!isPlaceholder(pieces[i])) continue;
		if (first === -1) first = i;
		last = i;
	}
	if (first === -1) {
		return { prefix: pieces.map((piece) => piece.text).join(""), pattern: "", suffix: "" };
	}
	return {
		prefix: pieces
			.slice(0, first)
			.map((piece) => piece.text)
			.join(""),
		pattern: pieces
			.slice(first, last + 1)
			.map((piece) => piece.text)
			.join(""),
		suffix: pieces
			.slice(last + 1)
			.map((piece) => piece.text)
			.join(""),
	};
}

function formatNumberValue(value: number, format: string): string {
	const sections = formatSections(format);
	const hasNegativeSection = sections.length > 1 && sections[1] !== "";
	const hasZeroSection = sections.length > 2 && sections[2] !== "";
	const negative = value < 0;
	let section = sections[0] ?? format;
	let magnitude = negative ? -value : value;
	let sign = "";
	if (value === 0 && hasZeroSection) {
		section = sections[2];
	} else if (negative) {
		if (hasNegativeSection) section = sections[1];
		else sign = "-";
	}
	const { prefix, pattern, suffix } = parseNumberPattern(section);
	if (!pattern) return String(value);

	const percent = (prefix + pattern + suffix).includes("%");
	if (percent) magnitude *= 100;

	const scientific = /^([0#?,]*(?:\.[0#?]*)?)[Ee]([+-])([0#]+)$/.exec(pattern);
	if (scientific) {
		const decimals = ((scientific[1].split(".")[1] ?? "").match(/[0#?]/g) ?? []).length;
		const expDigits = scientific[3].length;
		const [mantissa, exponent] = magnitude.toExponential(decimals).split("e");
		const exp = Number(exponent);
		const expSign = exp < 0 ? "-" : scientific[2] === "+" ? "+" : "";
		const expText = pad(Math.abs(exp), expDigits);
		const marker = pattern.includes("E") ? "E" : "e";
		return `${sign}${prefix}${mantissa}${marker}${expSign}${expText}${suffix}`;
	}

	const [intPattern = "", fracPattern = ""] = pattern.split(".");
	const minDecimals = (fracPattern.match(/0/g) ?? []).length;
	const maxDecimals = (fracPattern.match(/[0#?]/g) ?? []).length;
	const grouping = intPattern.includes(",");
	const fixed = magnitude.toFixed(maxDecimals);
	let [intPart, fracPart = ""] = fixed.split(".");
	if (maxDecimals > minDecimals) {
		let trimmed = fracPart.replace(/0+$/, "");
		if (trimmed.length < minDecimals) trimmed = fracPart.slice(0, minDecimals);
		fracPart = trimmed;
	}
	if (grouping) intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	const numberText = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
	return `${sign}${prefix}${numberText}${suffix}`;
}

/** Render one numeric cell by its Excel number format code. */
export function formatXlsxValue(value: number, format: string): string {
	if (!Number.isFinite(value)) return String(value);
	if (isDateFormat(format)) return formatSerialDate(value, format);
	return formatNumberValue(value, format);
}
