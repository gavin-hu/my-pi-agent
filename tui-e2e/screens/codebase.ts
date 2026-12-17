/**
 * The codebase screen object: the `/browse` and `/review` commands, the `code_review` tool's
 * rendered exchanges, requests through the captured page handler, and frame reads, with no
 * assertions.
 */

import { Text } from "@earendil-works/pi-tui";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { ToolExchange, TuiHost } from "../harness/host.ts";
import type { MountResponder, PageRequest } from "../harness/mount.ts";
import { FrameStack } from "../harness/screen.ts";

export class CodebaseScreen {
	constructor(
		readonly host: TuiHost,
		readonly mounts: MountResponder,
	) {}

	/** Run one registered command and paint its last notice into the frame. */
	async command(name: string, args = ""): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		const outcome = await this.host.runCommand(name, args);
		const latest = outcome.notices.at(-1);
		this.host.screen.show(new Text(latest?.message ?? ""));
		return outcome;
	}

	/** `/browse [path | status | stop]`. */
	async browse(args = ""): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("browse", args);
	}

	/** `/review [preset | status | stop]`. */
	async review(args = ""): Promise<{ notices: Array<{ message: string; kind?: string }> }> {
		return await this.command("review", args);
	}

	/** Call the registered `code_review` tool and paint its real call and result components. */
	async callReview(args: Record<string, unknown>, options: { expanded?: boolean } = {}): Promise<ToolExchange> {
		const exchange = await this.host.callTool("code_review", args, options);
		this.host.screen.show(new FrameStack([exchange.call, exchange.resultComponent]));
		return exchange;
	}

	/** Send one request through the most recently mounted page's captured handler. */
	async requestPage(input: PageRequest): Promise<ServeResponse> {
		return await this.mounts.latest().request(input);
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
