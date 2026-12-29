/**
 * ANSI-aware edits for a rendered tool call line.
 *
 * The frame must keep the tool name as the block's only accent, demote the subject to
 * one role, shorten a path, and strip the accent from a wrapped tail — while keeping
 * the host's OSC 8 hyperlinks and any escape it wrote. Raw string swaps cannot do that:
 * a combined SGR (`1;38;2;…`) has no matching opening to replace, and a tool name or path
 * may occur inside an OSC payload. This module tokenizes a line into visible text, SGR,
 * OSC and other escapes, and edits only the visible text or the SGR colour spec.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { boldClose, paint, paintPrefix, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { Theme } from "@earendil-works/pi-coding-agent";

/** One piece of a rendered line: visible text or an escape sequence. */
export type AnsiToken =
	| { kind: "text"; text: string }
	| { kind: "sgr"; raw: string }
	| { kind: "osc"; raw: string }
	| { kind: "other"; raw: string };

/** One CSI, OSC or two-character escape sequence. */
const SEQUENCE = /\u001b\[[0-9:;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
/** An SGR sequence, as opposed to another CSI escape. */
const SGR = /^\u001b\[([0-9:;]*)m$/;
/** The host shell prompt before the tool name takes its place. */
const SHELL_PROMPT = /^(\s*)(?:PS>|[$>]) /;
/** A character that continues a path token, so a prefix of a longer path is not spelled. */
const PATH_CHAR = /[A-Za-z0-9._~/-]/;

/** Split a rendered line into visible text and the escapes between it. */
export function tokenizeAnsi(line: string): AnsiToken[] {
	const tokens: AnsiToken[] = [];
	let last = 0;
	for (const match of line.matchAll(SEQUENCE)) {
		const index = match.index ?? 0;
		if (index > last) tokens.push({ kind: "text", text: line.slice(last, index) });
		const raw = match[0];
		if (raw.startsWith("\u001b[")) {
			tokens.push(SGR.test(raw) ? { kind: "sgr", raw } : { kind: "other", raw });
		} else if (raw.startsWith("\u001b]")) {
			tokens.push({ kind: "osc", raw });
		} else {
			tokens.push({ kind: "other", raw });
		}
		last = index + raw.length;
	}
	if (last < line.length) tokens.push({ kind: "text", text: line.slice(last) });
	return tokens;
}

/** Join tokens back into one rendered line. */
export function serializeAnsi(tokens: readonly AnsiToken[]): string {
	return tokens.map((token) => (token.kind === "text" ? token.text : token.raw)).join("");
}

/** The visible, unstyled text of a token run. */
export function visibleTextOf(tokens: readonly AnsiToken[]): string {
	return tokens.map((token) => (token.kind === "text" ? token.text : "")).join("");
}

/** Append a text token, merging with the previous text token when adjacent. */
function pushText(tokens: AnsiToken[], text: string): void {
	if (text === "") return;
	const last = tokens[tokens.length - 1];
	if (last?.kind === "text") last.text += text;
	else tokens.push({ kind: "text", text });
}

/** Replace visible-code-unit range `[start, end)` while preserving every escape. */
export function replaceVisible(
	tokens: readonly AnsiToken[],
	start: number,
	end: number,
	replacement: string,
): AnsiToken[] {
	const visible = visibleTextOf(tokens);
	const nextVisible = `${visible.slice(0, start)}${replacement}${visible.slice(end)}`;
	const delta = replacement.length - (end - start);
	const escapes: Array<{ at: number; token: AnsiToken }> = [];
	let pos = 0;
	for (const token of tokens) {
		if (token.kind === "text") {
			pos += token.text.length;
			continue;
		}
		let at = pos;
		if (pos >= end) at = pos + delta;
		else if (pos > start) at = start;
		escapes.push({ at, token });
	}
	const out: AnsiToken[] = [];
	let cursor = 0;
	let escapeIndex = 0;
	while (escapeIndex < escapes.length) {
		const at = escapes[escapeIndex]?.at ?? nextVisible.length;
		const position = Math.max(cursor, Math.min(nextVisible.length, at));
		if (position > cursor) {
			pushText(out, nextVisible.slice(cursor, position));
			cursor = position;
		}
		while (escapeIndex < escapes.length && (escapes[escapeIndex]?.at ?? 0) <= position) {
			const token = escapes[escapeIndex]?.token;
			if (token !== undefined) out.push(token);
			escapeIndex++;
		}
	}
	if (cursor < nextVisible.length) pushText(out, nextVisible.slice(cursor));
	return out;
}

/** An SGR colour specification, as its semicolon-separated parameters. */
type ColorSpec = readonly string[];

/** Parse one SGR token's parameters, or undefined for a non-SGR token. */
function sgrParams(raw: string): string[] | undefined {
	const match = SGR.exec(raw);
	if (match === null) return undefined;
	const body = match[1] ?? "";
	return body === "" ? [] : body.split(";");
}

/** The foreground colour part of an SGR parameter list, or undefined for none. */
function foregroundSpec(params: readonly string[]): ColorSpec | undefined {
	for (let index = 0; index < params.length; index++) {
		const code = params[index] ?? "";
		const number = Number(code);
		if (code.startsWith("38:")) return [code];
		if ((number >= 30 && number <= 37) || (number >= 90 && number <= 97)) return [code];
		if (number === 38) {
			const mode = params[index + 1];
			if (mode === "5" && params[index + 2] !== undefined) return params.slice(index, index + 3);
			if (mode === "2" && params[index + 4] !== undefined) return params.slice(index, index + 5);
		}
	}
	return undefined;
}

/** The foreground colour spec of a role's opening sequence. */
function roleColor(theme: Theme, role: TuiRole): ColorSpec | undefined {
	const params = sgrParams(paintPrefix(theme, role));
	return params === undefined ? undefined : foregroundSpec(params);
}

/** Replace every `spec` in `params` with `next`, returning new params or undefined. */
function replaceColor(
	params: readonly string[],
	specs: readonly ColorSpec[],
	next: ColorSpec | undefined,
): string[] | undefined {
	if (next === undefined || specs.length === 0) return undefined;
	const out: string[] = [];
	let changed = false;
	let index = 0;
	while (index < params.length) {
		const spec = specs.find((candidate) => candidate.every((part, offset) => params[index + offset] === part));
		if (spec !== undefined) {
			out.push(...next);
			index += spec.length;
			changed = true;
			continue;
		}
		out.push(params[index] ?? "");
		index++;
	}
	return changed ? out : undefined;
}

/** Track the bold attribute through one SGR token. */
function nextBold(params: readonly string[], bold: boolean): boolean {
	let active = bold;
	for (const param of params) {
		const code = Number(param);
		if (param === "" || code === 0) active = false;
		else if (code === 1) active = true;
		else if (code === 22) active = false;
	}
	return active;
}

/** Drop bold opens from a subject's SGR parameters. */
function withoutBold(params: readonly string[]): string[] {
	return params.filter((param) => {
		const code = Number(param);
		return code !== 1;
	});
}

/** A combined SGR token with its call-accent colour demoted to the subject role. */
function demoteSgr(
	raw: string,
	specs: readonly ColorSpec[],
	subject: ColorSpec | undefined,
): string | "drop" | undefined {
	const params = sgrParams(raw);
	if (params === undefined) return undefined;
	const recolored = replaceColor(params, specs, subject) ?? [...params];
	const next = withoutBold(recolored);
	if (next.length === params.length && next.every((param, index) => param === params[index])) return undefined;
	return next.length === 0 ? "drop" : `\u001b[${next.join(";")}m`;
}

/** Insert the subject's style at `subjectStart`, closing bold if it was active. */
function subjectMark(theme: Theme, subjectRole: TuiRole, bold: boolean): AnsiToken[] {
	const tokens: AnsiToken[] = [];
	const close = boldClose(theme);
	if (bold && close !== "") tokens.push({ kind: "sgr", raw: close });
	const open = paintPrefix(theme, subjectRole);
	if (open !== "") tokens.push({ kind: "sgr", raw: open });
	return tokens;
}

/**
 * Repaint one headline so the tool name is its only accent.
 *
 * Returns undefined when the visible line does not start with the tool name, so the
 * caller leaves it untouched. A shell prompt is rewritten to the tool name first.
 */
function retypeHeadline(
	line: string,
	name: string,
	theme: Theme | undefined,
	subjectRole: TuiRole,
	callRoles: readonly TuiRole[],
): string | undefined {
	let tokens = tokenizeAnsi(line);
	let visible = visibleTextOf(tokens);
	const prompt = SHELL_PROMPT.exec(visible);
	if (prompt !== null) {
		const leading = prompt[1]?.length ?? 0;
		tokens = replaceVisible(tokens, leading, prompt[0].length, `${name} `);
		visible = visibleTextOf(tokens);
	}
	const start = visible.search(/\S/);
	if (start === -1) return undefined;
	if (!visible.startsWith(name, start)) return undefined;
	const end = start + name.length;
	const after = visible[end];
	if (after !== undefined && !/\s/.test(after)) return undefined;
	if (theme === undefined) return serializeAnsi(tokens);
	const subjectStart = end + (after === " " ? 1 : 0);
	if (subjectStart >= visible.length) return serializeAnsi(tokens);
	const specs = callRoles.map((role) => roleColor(theme, role)).filter((spec): spec is ColorSpec => spec !== undefined);
	const subject = roleColor(theme, subjectRole);
	let bold = false;
	let pos = 0;
	for (const token of tokens) {
		if (token.kind === "text") {
			if (pos + token.text.length > subjectStart) break;
			pos += token.text.length;
			continue;
		}
		if (pos >= subjectStart) break;
		if (token.kind === "sgr") {
			const params = sgrParams(token.raw);
			if (params !== undefined) bold = nextBold(params, bold);
		}
	}
	const mark = subjectMark(theme, subjectRole, bold);
	const out: AnsiToken[] = [];
	let inserted = false;
	pos = 0;
	for (const token of tokens) {
		if (token.kind === "text") {
			const startPos = pos;
			const endPos = pos + token.text.length;
			pos = endPos;
			if (endPos <= subjectStart) {
				pushText(out, token.text);
				continue;
			}
			if (startPos < subjectStart) {
				pushText(out, token.text.slice(0, subjectStart - startPos));
				out.push(...mark);
				inserted = true;
				pushText(out, token.text.slice(subjectStart - startPos));
				continue;
			}
			if (!inserted && startPos === subjectStart) {
				out.push(...mark);
				inserted = true;
			}
			pushText(out, token.text);
			continue;
		}
		if (!inserted && pos === subjectStart) {
			out.push(...mark);
			inserted = true;
		}
		if (pos >= subjectStart && token.kind === "sgr") {
			const demoted = demoteSgr(token.raw, specs, subject);
			if (demoted === undefined) out.push(token);
			else if (demoted !== "drop") out.push({ kind: "sgr", raw: demoted });
			continue;
		}
		out.push(token);
	}
	if (!inserted) out.push(...mark);
	return serializeAnsi(out);
}

/** A wrapped call tail, painted whole in the subject role while keeping its links. */
function subjectTail(line: string, theme: Theme, subjectRole: TuiRole): string {
	const out: AnsiToken[] = [];
	for (const token of tokenizeAnsi(line)) {
		if (token.kind === "sgr") continue;
		if (token.kind === "text") {
			pushText(out, token.text.trim() === "" ? token.text : paint(theme, subjectRole, token.text));
			continue;
		}
		out.push(token);
	}
	return serializeAnsi(out);
}

/**
 * Retype a call's lines: the tool name keeps its title ink, the subject becomes one
 * role, and a wrapped tail is all subject. A line that does not start with the tool name
 * is left untouched.
 */
export function retypeAnsiCall(
	lines: readonly string[],
	toolName: string | undefined,
	theme: Theme | undefined,
	subjectRole: TuiRole,
	callRoles: readonly TuiRole[],
): string[] {
	if (lines.length === 0) return [];
	const name = sanitizeLine(toolName ?? "");
	if (name === "") return [...lines];
	const head = retypeHeadline(lines[0] ?? "", name, theme, subjectRole, callRoles);
	if (head === undefined) return [...lines];
	if (theme === undefined) return [head, ...lines.slice(1)];
	return [head, ...lines.slice(1).map((line) => subjectTail(line, theme, subjectRole))];
}

/** Whether `text` has a path character adjoining the occurrence at `[start, end)`. */
function isPathBoundary(text: string, start: number, end: number): boolean {
	const before = start > 0 ? text[start - 1] : undefined;
	const after = end < text.length ? text[end] : undefined;
	return !(before !== undefined && PATH_CHAR.test(before)) && !(after !== undefined && PATH_CHAR.test(after));
}

/**
 * Replace a whole path token in a line's visible text, preserving every escape and
 * leaving OSC payloads, longer paths and other occurrences untouched.
 */
export function respellAnsiLine(line: string, from: string, to: string): string {
	if (from === "" || from === to || !line.includes(from)) return line;
	let tokens = tokenizeAnsi(line);
	const visible = visibleTextOf(tokens);
	const ranges: Array<[number, number]> = [];
	let at = 0;
	while (at < visible.length) {
		const hit = visible.indexOf(from, at);
		if (hit === -1) break;
		const end = hit + from.length;
		if (isPathBoundary(visible, hit, end)) ranges.push([hit, end]);
		at = end;
	}
	for (let index = ranges.length - 1; index >= 0; index--) {
		const range = ranges[index];
		if (range !== undefined) tokens = replaceVisible(tokens, range[0], range[1], to);
	}
	return ranges.length === 0 ? line : serializeAnsi(tokens);
}
