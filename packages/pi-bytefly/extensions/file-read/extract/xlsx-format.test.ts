/**
 * Excel number/date format rendering: the supported subset and the raw-number rule for codes with
 * no digit placeholders.
 */

import { describe, expect, test } from "bun:test";
import { formatXlsxValue } from "./xlsx-format.ts";

describe("number formats", () => {
	test("renders integers, negatives, sections, grouping and optional decimals", () => {
		expect(formatXlsxValue(42, "0")).toBe("42");
		expect(formatXlsxValue(-42, "0")).toBe("-42");
		expect(formatXlsxValue(-42, "0;(0)")).toBe("(42)");
		expect(formatXlsxValue(1_234_567.891, "#,##0.00")).toBe("1,234,567.89");
		expect(formatXlsxValue(12.5, "0.##")).toBe("12.5");
		expect(formatXlsxValue(12, "0.##")).toBe("12");
	});

	test("renders percent, scientific, currency and quoted literals", () => {
		expect(formatXlsxValue(0.5, "0%")).toBe("50%");
		expect(formatXlsxValue(0.1234, "0.00%")).toBe("12.34%");
		expect(formatXlsxValue(1_234, "0.00E+00")).toBe("1.23E+03");
		expect(formatXlsxValue(12.5, "$#,##0.00")).toBe("$12.50");
		expect(formatXlsxValue(12.5, '0.00" kg"')).toBe("12.50 kg");
		expect(formatXlsxValue(12.5, "[$€-407]#,##0.00")).toBe("€12.50");
	});

	test("codes with no digit placeholder return the raw number", () => {
		expect(formatXlsxValue(12, "General")).toBe("12");
		expect(formatXlsxValue(12, "@")).toBe("12");
		expect(formatXlsxValue(-3.5, "@")).toBe("-3.5");
		expect(formatXlsxValue(12, '"N/A"')).toBe("12");
		expect(formatXlsxValue(Number.NaN, "0.00")).toBe("NaN");
		expect(formatXlsxValue(Number.POSITIVE_INFINITY, "0.00")).toBe("Infinity");
	});
});

describe("date and time formats", () => {
	test("renders the 1900 date system including the serial-60 quirk", () => {
		expect(formatXlsxValue(1, "yyyy-mm-dd")).toBe("1900-01-01");
		expect(formatXlsxValue(60, "yyyy-mm-dd")).toBe("1900-02-29");
		expect(formatXlsxValue(61, "yyyy-mm-dd")).toBe("1900-03-01");
	});

	test("renders clock time with AM/PM and elapsed hours", () => {
		expect(formatXlsxValue(0.5, "h:mm AM/PM")).toBe("12:00 PM");
		expect(formatXlsxValue(1.5, "[h]:mm:ss")).toBe("36:00:00");
	});
});
