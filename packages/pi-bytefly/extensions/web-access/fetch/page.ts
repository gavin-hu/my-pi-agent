/**
 * Fetch a URL and turn it into readable text.
 *
 * Validates the target and every redirect hop (SSRF guard), performs a
 * native-fetch request with an optional method/body/headers, and routes by
 * content type: HTML through the readable extractor, PDFs through the optional
 * text extractor, other textual types as-is, and binary types as a short note.
 * The HTTP runner and the PDF extractor are injectable through `FetchDeps`, so
 * no module-level state is needed.
 *
 * Time is the call budget's, not this pipeline's: every await is a stage of it
 * (`resolve`, `read`, `extract`), so a hop, a lookup, or a PDF parse that never
 * answers ends the call with the stage named instead of parking the session.
 */

import type { Budget } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import type { WebFetchConfig } from "./config.ts";
import { extractReadable } from "./extract.ts";
import { renderStructured } from "./structured.ts";
import { extractPdfText, type PdfExtractor } from "@gavin-hu/pi-bytefly/lib/host/pdf.ts";
import { createFetchRunner, type HttpRunner, type HttpResponse } from "../http.ts";
import { decodeHtml } from "../charset.ts";
import { assertAllowedUrl, type LookupImpl } from "./ssrf.ts";
import type { FetchRequest } from "./types.ts";

export class WebFetchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WebFetchError";
	}
}

/** Credentials that must not follow a cross-origin redirect (Fetch-spec behavior). */
const SENSITIVE_REDIRECT_HEADERS = new Set(["authorization", "cookie", "proxy-authorization"]);

/** Drop sensitive headers when a redirect leaves the original origin. */
function redirectHeaders(current: string, origin: string, headers: Record<string, string>): Record<string, string> {
	if (new URL(current).origin === origin) return headers;
	const filtered: Record<string, string> = {};
	for (const [name, value] of Object.entries(headers)) {
		if (!SENSITIVE_REDIRECT_HEADERS.has(name.toLowerCase())) filtered[name] = value;
	}
	return filtered;
}

export interface FetchDeps {
	http?: HttpRunner;
	pdf?: PdfExtractor;
	/** The DNS lookup the SSRF guard resolves with; tests replace it to answer for a name. */
	lookup?: LookupImpl;
}

export interface PageResult {
	url: string;
	finalUrl: string;
	title: string;
	status: number;
	contentType: string;
	text: string;
}

function isHtmlType(contentType: string): boolean {
	return /html|xhtml/i.test(contentType);
}

function isTextualType(contentType: string): boolean {
	if (!contentType) return true;
	if (/^text\//i.test(contentType)) return true;
	return /(json|xml|javascript|ecmascript|x-ndjson)/i.test(contentType);
}

function isPdfType(contentType: string): boolean {
	return /pdf/i.test(contentType);
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/**
 * Fetch `target`, following redirects manually so every hop is re-validated by
 * the SSRF guard. The budget bounds the whole loop, so redirects cannot multiply
 * it. 301/302/303 switch a POST to a bodyless GET, as the Fetch spec does.
 */
async function fetchWithRedirects(
	target: URL,
	request: FetchRequest,
	config: WebFetchConfig,
	http: HttpRunner,
	budget: Budget,
	lookupImpl?: LookupImpl,
): Promise<HttpResponse> {
	const origin = target.origin;
	let current = target.toString();
	let method: "GET" | "POST" = request.method;
	let body = request.body;

	for (let hop = 0; hop <= config.maxRedirects; hop++) {
		budget.stage("read");
		const response = await budget.race(
			http(
				{
					url: current,
					method,
					headers: redirectHeaders(current, origin, request.headers),
					body,
					redirect: "manual",
					maxBytes: config.maxBytes,
				},
				budget.signal,
			),
		);

		if (!REDIRECT_STATUS.has(response.status) || !response.location) return response;

		const next = await assertAllowedUrl(
			new URL(response.location, current).toString(),
			config.allowPrivateHosts,
			budget,
			lookupImpl,
		);
		current = next.toString();

		if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
			method = "GET";
			body = undefined;
		}
	}

	throw new WebFetchError(`Too many redirects (more than ${config.maxRedirects}).`);
}

/** Fetch `url` and return its extracted text. Throws `WebFetchError`/`SsrfError`/`Http*Error`/`BudgetExpired`. */
export async function runFetch(
	url: string,
	request: FetchRequest,
	config: WebFetchConfig,
	budget: Budget,
	deps: FetchDeps = {},
): Promise<PageResult> {
	const target = await assertAllowedUrl(url, config.allowPrivateHosts, budget, deps.lookup);
	const http = deps.http ?? createFetchRunner();

	const headers: Record<string, string> = {
		"User-Agent": config.userAgent,
		Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
		"Accept-Language": config.acceptLanguage,
		...request.headers,
	};

	const response = await fetchWithRedirects(target, { ...request, headers }, config, http, budget, deps.lookup);

	budget.check();
	if (response.status >= 400) {
		throw new WebFetchError(`HTTP ${response.status} for ${response.finalUrl}.`);
	}

	let title = "";
	let text: string;
	if (isPdfType(response.contentType) && config.pdfEnabled) {
		budget.stage("extract");
		try {
			text = await budget.race(extractPdfText(response.bytes ?? new Uint8Array(), deps.pdf));
		} catch (error) {
			// A spent budget is the reason there is no text, and its sentence says which stage.
			budget.check();
			const reason = error instanceof Error ? error.message : String(error);
			text = `(binary content: ${response.contentType || "application/pdf"}, ${response.sizeBytes} bytes; PDF text extraction failed: ${reason})`;
		}
	} else {
		// Extraction is synchronous for every other type, so it cannot be raced. It is
		// bounded instead: the HTML pass spends one step budget derived from the body it
		// was handed and truncates its text with a sentence when it runs out, so a hostile
		// page cannot hold the main thread (#1199). The call budget still checks the stage
		// before the pass starts.
		budget.stage("extract");
		if (isHtmlType(response.contentType)) {
			// `bytes` carries the raw body, so a page that declares GBK in a `<meta>` tag
			// but not in the header is still decoded correctly.
			const html = response.bytes ? decodeHtml(response.bytes, response.contentType) : response.body;
			const page = extractReadable(html, response.finalUrl);
			title = page.title;
			text = page.text;
		} else if (isTextualType(response.contentType)) {
			// Rendered here, once per fetch, because the result is what the cache stores:
			// paging and `find` then read one stable string instead of a fresh rendering.
			text = renderStructured(response.body, response.contentType) ?? response.body;
		} else {
			text = `(binary content: ${response.contentType || "unknown"}, ${response.sizeBytes} bytes; web_fetch returns text only)`;
		}
	}

	budget.check();

	return {
		url: target.toString(),
		finalUrl: response.finalUrl,
		title,
		status: response.status,
		contentType: response.contentType,
		text,
	};
}
