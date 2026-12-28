/**
 * Model-facing registration for the `send_wechat` tool.
 *
 * The bridge replies to inbound messages automatically; this tool is for the
 * agent to message the owner proactively. It is deliberately owner-only: the
 * model cannot choose a recipient, so untrusted generated text cannot be aimed at
 * an arbitrary WeChat account. It carries one text, one local image, or one local
 * file: an image arrives as a picture and a file as a document, because the field
 * names the shape rather than the bytes.
 */

import { homedir } from "node:os";
import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { displayPath, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { elapsedSuffix, startToolProgress, syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import {
	callLine,
	detailsOrLine,
	rejectionLine,
	reuseLines,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { Bridge, OwnerMessage } from "./bridge.ts";

export const TOOL_NAME = "send_wechat";

/**
 * How many of `text`, `image`, and `file` one call carries.
 *
 * The rule is "exactly one", so it is a bound at both ends: the schema publishes it as
 * `minProperties`/`maxProperties`, which Pi refuses before `execute`, and {@link ownerMessage}
 * holds the same number for a programmatic caller such as `codemode`, which bypasses the schema.
 * One constant, so the two cannot disagree about what "one message" means.
 */
export const MESSAGE_FIELDS = 1;

/**
 * The message a person is sent, in characters.
 *
 * Published because the host refuses it before `execute`: a cap a caller can count belongs in the
 * schema, so a message past it is refused rather than truncated into something nobody wrote.
 */
export const MAX_TEXT = 4000;

/** The path of the image or file sent instead of text: one number for both media fields. */
export const MAX_MEDIA_PATH = 4096;

export const WechatSendParams = Type.Object(
	{
		text: Type.Optional(
			Type.String({
				minLength: 1,
				maxLength: MAX_TEXT,
				description: "The message to send to the WeChat owner. Plain text.",
			}),
		),
		image: Type.Optional(
			Type.String({
				minLength: 1,
				maxLength: MAX_MEDIA_PATH,
				description: "Path to a local image to send instead, as a picture. One of text, image, or file.",
			}),
		),
		file: Type.Optional(
			Type.String({
				minLength: 1,
				maxLength: MAX_MEDIA_PATH,
				description:
					"Path to a local file to send instead, as a document. One of text, image, or file; a file that is an image still arrives as a document.",
			}),
		),
	},
	{
		minProperties: MESSAGE_FIELDS,
		maxProperties: MESSAGE_FIELDS,
	},
);
type WechatSendArgs = Static<typeof WechatSendParams>;

const WechatSendResult = Type.Object({
	sent: Type.Boolean({ description: "Whether the message was delivered to the WeChat backend." }),
	error: Type.Optional(Type.String({ description: "Why the send failed, when sent is false." })),
	detail: Type.Optional(
		Type.String({ description: "What was sent: the shape, and a media file's path, when sent is true." }),
	),
});

export interface ToolDeps {
	/**
	 * The bridge, or a promise of it: a start is deferred off `session_start`, so the
	 * first turn can arrive while it is still opening, and this reader joins it. A
	 * tool never begins a start — the bridge is opened by hand.
	 */
	getBridge: () => Bridge | undefined | Promise<Bridge | undefined>;
}

function sendResult(sent: boolean, error?: string, detail?: string) {
	const details = {
		sent,
		...(error === undefined ? {} : { error }),
		...(detail === undefined ? {} : { detail }),
	};
	const structuredContent: Record<string, JsonValue> = { sent };
	if (error !== undefined) structuredContent.error = error;
	if (detail !== undefined) structuredContent.detail = detail;
	const text = sent ? "Sent to the WeChat owner." : `WeChat send failed: ${error ?? "unknown error"}`;
	return sent ? textResult(text, details, structuredContent) : failedResult(text, details, structuredContent);
}

/** What a delivered message carries on its success row: the shape and, for media, its display path. */
function sendDetail(message: OwnerMessage, cwd: string): string {
	if ("file" in message) return `file ${sanitizeLine(displayPath(message.file, cwd, homedir()))}`;
	if ("image" in message) return `image ${sanitizeLine(displayPath(message.image, cwd, homedir()))}`;
	return "text";
}

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line }));
}

/** The one shape this call carries, or undefined when it names none or several. */
function ownerMessage(args: WechatSendArgs): OwnerMessage | undefined {
	const given = [args.text, args.image, args.file].filter((value) => value !== undefined);
	if (given.length !== MESSAGE_FIELDS) return undefined;
	if (args.file !== undefined) return { file: args.file };
	if (args.image !== undefined) return { image: args.image };
	return args.text === undefined ? undefined : { text: args.text };
}

export function registerTools(pi: ExtensionAPI, deps: ToolDeps): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "WeChat send",
		description: [
			"Send a WeChat message — plain text, one local image as a picture, or one local file as a document — to the account owner from the running bridge (start it with /wechat start).",
			"The recipient is always the owner and cannot be chosen.",
		].join(" "),
		promptSnippet: "Send a WeChat text, image, or file to the account owner.",
		promptGuidelines: [
			"Use send_wechat only to message the owner proactively, not to answer an inbound WeChat message (the bridge replies automatically).",
			"Give exactly one of text, image, or file: a plot or screenshot goes as an image path and arrives as a picture, while any other file goes as a file path and arrives as a document.",
			"Keep messages concise and do not include secrets unless the user asked for them.",
		],
		parameters: WechatSendParams,
		outputSchema: WechatSendResult,
		exposure: "deferred",
		annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, onUpdate, ctx) {
			const args = params as WechatSendArgs;
			const message = ownerMessage(args);
			if (message === undefined) {
				return sendResult(false, "Give exactly one of text, image, or file.");
			}
			// After the argument refusal and before every wait, the bridge's own open included: what
			// is left to do here is a network send, so the row says it is working rather than nothing.
			startToolProgress(onUpdate);
			const bridge = await deps.getBridge();
			if (!bridge) {
				return sendResult(false, "WeChat bridge is not started. Run /wechat start first.");
			}
			const outcome = await bridge.sendToOwner(message);
			return sendResult(
				outcome.ok,
				outcome.error,
				outcome.ok ? sendDetail(message, ctx?.cwd ?? process.cwd()) : undefined,
			);
		},

		renderCall(args, theme, context) {
			const { text, image, file } = args as { text?: unknown; image?: unknown; file?: unknown };
			const path = typeof file === "string" ? file : typeof image === "string" ? image : undefined;
			const cwd = context?.cwd ?? process.cwd();
			const subject = path !== undefined ? displayPath(path, cwd, homedir()) : typeof text === "string" ? text : "";
			// A path's tail names the file and its directories separate two same-named files.
			return callLine(
				theme,
				context.lastComponent,
				TOOL_NAME,
				subject,
				path === undefined ? "end" : "middle",
				context.argsComplete,
			);
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial, context);
			const details = toolDetails<{ sent?: boolean; error?: string; detail?: string }>(result.details);
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				return reuseLines(context.lastComponent, [{ text: paint(theme, "warn", "Sending…") + elapsed }]);
			}
			const outcome = detailsOrLine(theme, result, options.expanded, details);
			if ("line" in outcome) return reuseLines(context.lastComponent, textRows(outcome.line));
			const sent = outcome.details;
			if (!sent.sent) {
				return reuseLines(context.lastComponent, textRows(rejectionLine(theme, result, options.expanded)));
			}
			const detail =
				sent.detail === undefined
					? ""
					: `${paint(theme, "faint", SEPARATORS.item)}${paint(theme, "meta", sanitizeLine(sent.detail))}`;
			const line = `${paint(theme, "ok", "Sent to WeChat owner")}${detail}${elapsedSuffix(theme, context.durationMs)}`;
			return reuseLines(context.lastComponent, [{ text: line }]);
		},
	});
}
