/**
 * The plan screen object: the `plan` tool's actions, `/plan` and `/plans`, key presses and frame
 * reads, with no assertions.
 *
 * A blocking tool call renders its real call and result components into the frame; a `present`
 * starts the call without waiting, because its review screen is mounted by the host while the tool
 * call is still in flight and the keys that answer it are pressed into that screen.
 */

import { FrameStack } from "../harness/screen.ts";
import type { FrameMatcher } from "../harness/screen.ts";
import type { PendingToolCall, ToolExchange, TuiHost } from "../harness/host.ts";

export class PlanScreen {
	constructor(readonly host: TuiHost) {}

	/** Run one `plan` tool action, paint its call and result, and return the exchange. */
	async call(args: Record<string, unknown>, options: { expanded?: boolean } = {}): Promise<ToolExchange> {
		const exchange = await this.host.callTool("plan", args, options);
		this.show(exchange);
		return exchange;
	}

	/** Paint one tool exchange as the frame's root. */
	show(exchange: ToolExchange): void {
		this.host.screen.show(new FrameStack([exchange.call, exchange.resultComponent]));
	}

	/** Start one `plan` action without waiting for its review to be answered. */
	start(args: Record<string, unknown>, options: { expanded?: boolean } = {}): PendingToolCall {
		return this.host.startTool("plan", args, options);
	}

	/** `plan` action `enter`. */
	async enter(): Promise<ToolExchange> {
		return await this.call({ action: "enter" });
	}

	/** `plan` action `write`, creating a plan or refining `file`. */
	async write(title: string, body: string, file?: string): Promise<ToolExchange> {
		return await this.call({ action: "write", title, body, ...(file === undefined ? {} : { file }) });
	}

	/** `plan` action `exit`. */
	async exit(): Promise<ToolExchange> {
		return await this.call({ action: "exit" });
	}

	/** `plan` action `present` in flight: the review screen owns the frame until answered. */
	startPresent(file: string): PendingToolCall {
		return this.start({ action: "present", file });
	}

	/** Run a registered command without waiting for a mounted screen to close. */
	startCommand(name: string, args = ""): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return this.host.runCommand(name, args);
	}

	/** Press one key or key sequence into the frame. */
	press(data: string): void {
		this.host.screen.press(data);
	}

	/** Type one character per key. */
	type(text: string): void {
		this.host.screen.type(text);
	}

	/** Wait until the frame carries a fragment, a pattern or a predicate. */
	async waitFor(want: FrameMatcher, options: { timeoutMs?: number } = {}): Promise<string[]> {
		return await this.host.screen.waitFor(want, options);
	}

	/** Wait until the frame changes from the text seen before an action. */
	async waitForChange(before: string, options: { timeoutMs?: number } = {}): Promise<string[]> {
		return await this.host.screen.waitForChange(before, options);
	}

	/** The current frame as stripped lines. */
	lines(): string[] {
		return this.host.screen.lines();
	}

	/** The current frame as one string. */
	text(): string {
		return this.host.screen.text();
	}
}
