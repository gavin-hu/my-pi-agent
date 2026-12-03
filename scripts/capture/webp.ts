/**
 * Webp encoding with the headless Chrome the capture pipeline already drives (dev tooling).
 *
 * Nothing on this platform writes webp without a browser: `sips` lists the format and can only read
 * it, and the package carries no encoder, so before this module the site's lighter hero was a hand
 * rebuild nobody could repeat — it printed 0.29.0 through two releases (#1034). Chrome can encode it
 * from a canvas, and `capture:screens` already requires a browser, so the derivative is written by
 * the command that captures the frame it is made from.
 *
 * Value-only apart from the launch itself: the caller supplies the source, the target, and the
 * width to draw at, and the height follows the source's proportions.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { browserBinary, launchOneBrowser } from "./launch.ts";

/** What an encode wrote: the size it was drawn at, and the file's size in bytes. */
export interface EncodedWebp {
	width: number;
	height: number;
	bytes: number;
}

/** The page script: draw the `data:` PNG at `width` and hand back the encoder's own answer. */
function webpScript(request: { data: string; width: number; quality: number }): string {
	return `(async function () {
	const request = ${JSON.stringify(request)};
	const image = new Image();
	image.src = "data:image/png;base64," + request.data;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = request.width;
	canvas.height = Math.round((image.height * request.width) / image.width);
	const context = canvas.getContext("2d");
	if (!context) throw new Error("canvas 2d context unavailable");
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return { url: canvas.toDataURL("image/webp", request.quality), width: canvas.width, height: canvas.height };
})()`;
}

/**
 * The bytes behind a `data:image/webp;base64,` answer.
 *
 * A Chrome built without webp support answers with a PNG instead of failing, and a PNG written to a
 * `.webp` name is a file every reader would trust and no browser would decode, so an unexpected type
 * is an error rather than a fallback.
 */
function webpBytes(url: unknown): Buffer {
	const prefix = "data:image/webp;base64,";
	if (typeof url !== "string" || !url.startsWith(prefix)) {
		const answered = typeof url === "string" ? url.slice(0, 24) : typeof url;
		throw new Error(`Chrome answered ${answered} instead of a webp; its build may have no webp encoder`);
	}
	return Buffer.from(url.slice(prefix.length), "base64");
}

/**
 * Write `target` as a webp drawn from `source` at `options.width` columns.
 *
 * `quality` is the canvas's one compression knob (0–1); the height keeps the source's proportions.
 * A missing browser fails through `browserBinary`, whose message names `PI_OBSCURA`.
 */
export async function encodeWebp(
	source: string,
	target: string,
	options: { width: number; quality: number },
): Promise<EncodedWebp> {
	const request = { data: readFileSync(source).toString("base64"), ...options };
	// The canvas is a page like any other: it goes through the one launcher, so the engine is
	// this package's business in one file and not in a second bare `chromium.launch`.
	const browser = await launchOneBrowser(browserBinary());
	try {
		const page = await browser.newPage();
		const drawn = await page.evaluate<{ url: unknown; width: number; height: number }>(webpScript(request));
		if (typeof drawn?.width !== "number" || typeof drawn.height !== "number") {
			throw new Error(`${source}: the canvas reported no size`);
		}
		const bytes = webpBytes(drawn.url);
		writeFileSync(target, bytes);
		return { width: drawn.width, height: drawn.height, bytes: bytes.byteLength };
	} finally {
		await browser.close();
	}
}
