/**
 * The board screen object: command/tool actions and the frame/record reads, with no assertions.
 *
 * Every action paints a real `pi-tui` component into the headless alt screen: a command's recorded
 * notice as `Text`, a tool call as the extension's own `renderCall`/`renderResult` components, and a
 * card's record as the `card show` text it returns.
 */

import { Text } from "@earendil-works/pi-tui";
import type { TuiHost, ToolExchange } from "../harness/host.ts";
import { FrameStack } from "../harness/screen.ts";

export class BoardScreen {
	private recordOpen = false;

	constructor(readonly host: TuiHost) {
		host.screen.tui.addInputListener((data) => {
			if (!this.recordOpen) return undefined;
			if (data === "\x1b" || data === "\u001b") {
				this.closeRecord();
				return { consume: true };
			}
			return undefined;
		});
	}

	/** Run one registered command, paint its last notice, and return the notices it added. */
	async command(name: string, args = ""): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		const outcome = await this.host.runCommand(name, args);
		const latest = outcome.notices.at(-1);
		this.host.screen.show(new Text(latest?.message ?? ""));
		return outcome;
	}

	/** `/board` — the board's screen body. */
	async board(): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("board");
	}

	/** `/team` — the round's text. */
	async team(): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("team");
	}

	/** `/board hold <id> --why <sentence>` — the person's brake on one card. */
	async hold(id: string, why: string): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("board", `hold ${id} --why ${why}`);
	}

	/** `/board lift <id>` — the person's release of their own hold. */
	async lift(id: string, why?: string): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("board", why === undefined ? `lift ${id}` : `lift ${id} --why ${why}`);
	}

	/** `/next` — the session boundary. */
	async next(): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("next");
	}

	/** Call the registered `card` tool and paint its real call and result components. */
	async callCard(args: Record<string, unknown>, options: { expanded?: boolean } = {}): Promise<ToolExchange> {
		const exchange = await this.host.callTool("card", args, options);
		this.host.screen.show(new FrameStack([exchange.call, exchange.resultComponent]));
		return exchange;
	}

	/** Call `card show`, and paint the record text it returns as the record view. */
	async showRecord(id: string): Promise<ToolExchange> {
		const exchange = await this.host.callTool("card", { action: "show", id });
		this.recordOpen = true;
		this.host.screen.show(new Text(exchange.text));
		return exchange;
	}

	/** Close the record view, leaving an empty frame. */
	closeRecord(): void {
		this.recordOpen = false;
		this.host.screen.show(new Text(""));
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
