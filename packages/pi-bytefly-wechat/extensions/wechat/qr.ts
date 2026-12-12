/**
 * A QR code as terminal lines.
 *
 * Uses the `qrcode` package only for the module matrix, then draws Unicode
 * half-blocks. The package loads on the first QR, not when an extension
 * registers: a session that never shows one pays nothing for it. No ANSI is
 * emitted; the caller decides colours, and the width is the matrix width plus a
 * quiet zone.
 *
 * `wechat` is the only surface that shows a QR: its login draws one a teammate scans, so the module
 * lives beside that login rather than in the shared library (#1696).
 */

interface QrModules {
	size: number;
	get(row: number, col: number): boolean;
}

/** QR error-correction level, one setting for both surfaces. */
const ERROR_CORRECTION = "M" as const;

/** Build the module matrix for `text`, loading `qrcode` on first use. */
export async function qrMatrix(text: string): Promise<QrModules> {
	const { default: QRCode } = await import("qrcode");
	const qr = QRCode.create(text, { errorCorrectionLevel: ERROR_CORRECTION });
	return qr.modules as unknown as QrModules;
}

/**
 * The QR as terminal lines. Each string is exactly `matrix.size + 2 * quiet`
 * columns wide (half-block characters are single width), so a caller can test
 * `qrLines(text)[0].length` against the terminal width.
 */
export async function qrLines(text: string, options: { quiet?: number } = {}): Promise<string[]> {
	const quiet = Math.max(0, options.quiet ?? 2);
	const matrix = await qrMatrix(text);
	const size = matrix.size;
	const isDark = (row: number, col: number): boolean =>
		row >= 0 && col >= 0 && row < size && col < size && matrix.get(row, col);

	const lines: string[] = [];
	for (let y = -quiet; y < size + quiet; y += 2) {
		let line = "";
		for (let x = -quiet; x < size + quiet; x += 1) {
			const top = isDark(y, x);
			const bottom = isDark(y + 1, x);
			line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
		}
		lines.push(line);
	}
	return lines;
}
