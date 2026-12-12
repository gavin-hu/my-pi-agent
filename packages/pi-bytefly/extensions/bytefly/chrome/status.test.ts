/**
 * The status suites: the turn separator's line and component, the renderer that appends it,
 * the user-message nameplate, and the transformer that draws it. The shared setup comes from
 * `test/helpers/fixtures/bytefly-chrome.ts`.
 */
import { describe, expect, test } from "bun:test";
import { Markdown, visibleWidth } from "@earendil-works/pi-tui";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { coloringTheme, createFakePi, emit, fakeMarkdownTheme, fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { nameplate, styleUserMessage } from "../message/format.ts";
import { registerUserMessage } from "../message/register.ts";
import { createPadStore } from "../pad.ts";
import { SeparatorComponent } from "../separator/component.ts";
import { receiptLabel, separatorLine } from "../separator/format.ts";
import { registerTurnSeparator } from "../separator/register.ts";

describe("separatorLine", () => {
	test("renders one line of exactly the requested width", () => {
		for (const target of [0, 1, 5, 8, 9, 20, 40, 100]) {
			const lines = separatorLine({ turn: 3 }, target, fakeTheme);
			expect(lines).toHaveLength(1);
			expect(visibleWidth(lines[0] ?? "")).toBe(Math.max(1, target));
		}
	});

	test("centers the label and names the turn", () => {
		const line = separatorLine({ turn: 3 }, 41, fakeTheme)[0] ?? "";
		const label = " turn 3 ";
		const left = line.indexOf(label);
		const right = visibleWidth(line) - left - visibleWidth(label);
		expect(left).toBeGreaterThan(0);
		expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
	});

	test("degrades to a plain dashed rule when the label does not fit", () => {
		const line = separatorLine({ turn: 12 }, 5, fakeTheme)[0] ?? "";
		expect(line).not.toContain("turn");
		expect(line).toMatch(/^╌+$/);
	});

	test("paints the dashes and the label from their design roles", () => {
		const line = separatorLine({ turn: 2 }, 12, coloringTheme)[0] ?? "";
		expect(line).toContain("[border]");
		expect(line).toContain("[muted] turn 2 ");
	});

	test("insets the rule symmetrically by Pi's output pad", () => {
		const line = separatorLine({ turn: 3 }, 41, fakeTheme, 2)[0] ?? "";
		expect(line.startsWith("  ")).toBe(true);
		expect(line).toContain("turn 3");
		// Two columns on the left, the rule fills the middle, two remain on the right.
		expect(visibleWidth(line)).toBe(39);
	});

	test("a pad never collapses or overflows a narrow line", () => {
		for (const width of [1, 2, 3, 5, 20]) {
			const line = separatorLine({ turn: 3 }, width, fakeTheme, 8)[0] ?? "";
			expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			expect(visibleWidth(line)).toBeGreaterThan(0);
		}
	});

	test("adds the duration and the top-level tool count", () => {
		const line = separatorLine({ turn: 4, durationMs: 72_000, tools: 7 }, 80, fakeTheme)[0] ?? "";
		expect(line).toContain("turn 4 · 1m12s · 7 tools");
	});

	test("counts failed tools and singularizes one", () => {
		const line = separatorLine({ turn: 4, tools: 1, failures: 1 }, 80, fakeTheme)[0] ?? "";
		expect(line).toContain("turn 4 · 1 tool · ✕1");
	});

	test("names an aborted run instead of its tool count", () => {
		const line = separatorLine({ turn: 4, tools: 3, failures: 2, aborted: true }, 80, fakeTheme)[0] ?? "";
		expect(line).toContain("turn 4 · 3 tools · aborted");
		expect(line).not.toContain("✕");
	});

	test("keeps a sub-second turn quiet", () => {
		const line = separatorLine({ turn: 4, durationMs: 400, tools: 2 }, 80, fakeTheme)[0] ?? "";
		expect(line).toContain("turn 4 · 2 tools");
		expect(line).not.toContain("400ms");
	});

	test("sheds tools, then duration, then the outcome as the line narrows", () => {
		const data = { turn: 4, durationMs: 72_000, tools: 7, failures: 1 };

		expect(separatorLine(data, 30, fakeTheme)[0]).toContain("turn 4 · 1m12s · ✕1");
		expect(separatorLine(data, 20, fakeTheme)[0]).toContain("turn 4 · ✕1");
		expect(separatorLine(data, 12, fakeTheme)[0]).toContain("turn 4");
	});

	test("colors a failed turn as an error and an aborted turn as a warning", () => {
		expect(separatorLine({ turn: 4, failures: 1 }, 80, coloringTheme)[0]).toContain("[error] turn 4 · ✕1 ");
		expect(separatorLine({ turn: 4, aborted: true }, 80, coloringTheme)[0]).toContain("[warning] turn 4 · aborted ");
	});

	test("fits the requested width with a receipt", () => {
		const data = { turn: 4, durationMs: 72_000, tools: 7, failures: 1, aborted: false };
		for (const target of [1, 5, 8, 12, 20, 30, 40, 100]) {
			const lines = separatorLine(data, target, fakeTheme);
			expect(lines).toHaveLength(1);
			expect(visibleWidth(lines[0] ?? "")).toBe(Math.max(1, target));
		}
	});

	test("receiptLabel keeps the outcome beside the turn longest", () => {
		expect(receiptLabel({ turn: 4, durationMs: 72_000, tools: 7, failures: 1 }, 20)).toContain("✕1");
		expect(receiptLabel({ turn: 4, durationMs: 72_000, tools: 7, failures: 1 }, 8)).toBe("turn 4");
	});
});

describe("SeparatorComponent", () => {
	test("renders the line for its width and pad and memoizes the frame", () => {
		const component = new SeparatorComponent({ turn: 3 }, fakeTheme, 1);
		const line = separatorLine({ turn: 3 }, 41, fakeTheme, 1);

		expect(component.render(41)).toEqual(line);
		expect(component.render(41)).toBe(component.render(41));
		expect(component.render(40)).not.toBe(component.render(41));
	});

	test("drops the memo when the host invalidates it", () => {
		const component = new SeparatorComponent({ turn: 2 }, coloringTheme, 0);
		const first = component.render(40);
		component.invalidate();
		expect(component.render(40)).not.toBe(first);
		expect(component.render(40).join("\n")).toBe(first.join("\n"));
	});

	test("keeps every memoized line inside the width", () => {
		const component = new SeparatorComponent({ turn: 42 }, fakeTheme, 2);
		for (const width of [1, 5, 20, 80]) {
			for (const line of component.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});
});

describe("registerTurnSeparator", () => {
	test("registers the bytefly-separator renderer and not the retired one", () => {
		const { pi, renderers } = createFakePi();
		registerTurnSeparator(pi);
		expect(renderers.has("bytefly-separator")).toBe(true);
		expect(renderers.has("turn-separator")).toBe(false);
	});

	test("appends the next turn when the agent settles", async () => {
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi);

		await emit(pi, "agent_settled", { type: "agent_settled" }, fakeCtx({ branch: [] }).ctx);
		await emit(
			pi,
			"agent_settled",
			{ type: "agent_settled" },
			fakeCtx({ branch: [{ type: "custom", customType: "bytefly-separator", data: { turn: 1 } }] }).ctx,
		);

		expect(appended).toEqual([
			{ customType: "bytefly-separator", data: { turn: 1 } },
			{ customType: "bytefly-separator", data: { turn: 2 } },
		]);
	});

	test("does not count the retired turn-separator entries", async () => {
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi);

		const legacy = { type: "custom", customType: "turn-separator", data: { turn: 9 } };
		await emit(pi, "agent_settled", { type: "agent_settled" }, fakeCtx({ branch: [legacy] }).ctx);

		expect(appended).toEqual([{ customType: "bytefly-separator", data: { turn: 1 } }]);
	});

	test("does nothing outside interactive mode", async () => {
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi);

		await emit(pi, "agent_settled", { type: "agent_settled" }, fakeCtx({ mode: "print" }).ctx);

		expect(appended).toHaveLength(0);
	});

	test("records the settled run's receipt", async () => {
		let time = 0;
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi, createPadStore(), { now: () => time });
		const { ctx } = fakeCtx({ branch: [] });

		await emit(pi, "agent_start", { type: "agent_start" }, ctx);
		time = 5000;
		await emit(pi, "tool_execution_start", { toolCallId: "1", toolName: "read" }, ctx);
		await emit(pi, "tool_execution_start", { toolCallId: "2", toolName: "edit" }, ctx);
		await emit(pi, "tool_execution_end", { toolCallId: "2", toolName: "edit", isError: true }, ctx);
		await emit(pi, "agent_settled", { type: "agent_settled", aborted: false }, ctx);

		expect(appended).toEqual([
			{ customType: "bytefly-separator", data: { turn: 1, durationMs: 5000, tools: 2, failures: 1 } },
		]);
	});

	test("keeps one duration across a retry's second agent_start", async () => {
		let time = 0;
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi, createPadStore(), { now: () => time });
		const { ctx } = fakeCtx({ branch: [] });

		await emit(pi, "agent_start", { type: "agent_start" }, ctx);
		time = 1000;
		await emit(pi, "agent_start", { type: "agent_start" }, ctx);
		time = 3000;
		await emit(pi, "agent_settled", { type: "agent_settled" }, ctx);

		expect((appended[0]?.data as { durationMs?: number }).durationMs).toBe(3000);
	});

	test("ignores nested tools in the receipt", async () => {
		let time = 0;
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi, createPadStore(), { now: () => time });
		const { ctx } = fakeCtx({ branch: [] });

		await emit(pi, "agent_start", { type: "agent_start" }, ctx);
		time = 1000;
		await emit(pi, "tool_execution_start", { toolCallId: "1", toolName: "read" }, ctx);
		await emit(pi, "tool_execution_start", { toolCallId: "2", toolName: "inner", parentToolCallId: "1" }, ctx);
		await emit(
			pi,
			"tool_execution_end",
			{ toolCallId: "2", toolName: "inner", parentToolCallId: "1", isError: true },
			ctx,
		);
		await emit(pi, "agent_settled", { type: "agent_settled" }, ctx);

		expect(appended).toEqual([{ customType: "bytefly-separator", data: { turn: 1, durationMs: 1000, tools: 1 } }]);
	});

	test("records an aborted run", async () => {
		let time = 0;
		const { pi, appended } = createFakePi();
		registerTurnSeparator(pi, createPadStore(), { now: () => time });
		const { ctx } = fakeCtx({ branch: [] });

		await emit(pi, "agent_start", { type: "agent_start" }, ctx);
		time = 1500;
		await emit(pi, "agent_settled", { type: "agent_settled", aborted: true }, ctx);

		expect(appended).toEqual([{ customType: "bytefly-separator", data: { turn: 1, durationMs: 1500, aborted: true } }]);
	});

	test("renders the stored turn number and receipt", () => {
		const { pi, renderers } = createFakePi();
		registerTurnSeparator(pi);
		const renderer = renderers.get("bytefly-separator");
		const component = renderer(
			{ type: "custom", customType: "bytefly-separator", data: { turn: 4, durationMs: 72_000, tools: 7, failures: 1 } },
			{ expanded: false },
			fakeTheme,
		);

		const text = component.render(80).join("\n");
		expect(text).toContain("turn 4 · 1m12s · 7 tools · ✕1");
	});

	test("ignores an entry without a turn number", () => {
		const { pi, renderers } = createFakePi();
		registerTurnSeparator(pi);
		const renderer = renderers.get("bytefly-separator");

		expect(
			renderer({ type: "custom", customType: "bytefly-separator" }, { expanded: false }, fakeTheme),
		).toBeUndefined();
	});
});

describe("user-message nameplate", () => {
	const at = (
		messageType: "user" | "assistant" | "assistant-thinking",
		availableWidth = 80,
	): {
		messageType: "user" | "assistant" | "assistant-thinking";
		isStreaming: boolean;
		availableWidth: number;
	} => ({ messageType, isStreaming: false, availableWidth });
	const user = (availableWidth = 80) => at("user", availableWidth);

	test("draws the label over a full-width rule", () => {
		const text = nameplate(20) ?? "";
		expect(text.startsWith("## You")).toBe(true);
		expect(text.endsWith("─".repeat(20))).toBe(true);
	});

	test("still draws the full-width rule when the label just fits", () => {
		expect(nameplate(3)?.endsWith("─".repeat(3))).toBe(true);
	});

	test("drops the nameplate when the label does not fit", () => {
		expect(nameplate(2)).toBeUndefined();
	});

	test("puts the nameplate above the message", () => {
		const text = styleUserMessage("hello", user(20));
		expect(text.startsWith("## You")).toBe(true);
		expect(text).toContain("hello");
		expect(text.indexOf("hello")).toBeGreaterThan(text.indexOf("## You"));
	});

	test("leaves non-user messages and empty text unchanged", () => {
		const blank = "   \n  ";
		expect(styleUserMessage("hello", at("assistant"))).toBe("hello");
		expect(styleUserMessage("hello", at("assistant-thinking"))).toBe("hello");
		expect(styleUserMessage(blank, user())).toBe(blank);
		expect(styleUserMessage("", user())).toBe("");
	});

	test("renders the label over the rule above the body without a hash prefix", () => {
		const component = new Markdown("hello", 0, 0, fakeMarkdownTheme(), undefined, {
			transform: (text, availableWidth) => styleUserMessage(text, user(availableWidth)),
		});
		const lines = component.render(40).map((line) => line.replace(/\s+$/, ""));

		expect(lines[0]).toBe("You");
		expect(lines[1]).toBe("─".repeat(40));
		const joined = lines.join("\n");
		expect(joined).not.toContain("#");
		expect(joined).not.toContain("❯");
		expect(joined).toContain("hello");
	});

	test("keeps a code-first message as code", () => {
		const component = new Markdown("```js\nconst x = 1;\n```", 0, 0, fakeMarkdownTheme(), undefined, {
			transform: (text, availableWidth) => styleUserMessage(text, user(availableWidth)),
		});
		expect(component.render(40).join("\n")).toContain("const x = 1;");
	});
});

describe("registerUserMessage", () => {
	test("registers exactly one transformer", () => {
		const { pi, markdownTransformers } = createFakePi();
		registerUserMessage(pi);
		expect(markdownTransformers).toHaveLength(1);
	});

	test("marks a user message and leaves an assistant one alone", () => {
		const { pi, markdownTransformers } = createFakePi();
		registerUserMessage(pi);
		const transform = markdownTransformers[0];

		const context = { messageType: "user" as const, isStreaming: false, availableWidth: 40 };
		expect(transform("hello", context)).toContain("You");
		expect(transform("hello", context)).not.toContain("❯");
		expect(transform("hello", { ...context, messageType: "assistant" })).toBe("hello");
	});
});
