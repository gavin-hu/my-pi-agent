/**
 * The terminal codebase fixture: one isolated temp git repository and agent directory, the real
 * codebase and pending extensions registered against the host, an in-process mount responder and
 * one headless frame.
 *
 * The repository opens with one committed file and one uncommitted added line, so a review has a
 * real diff with a line a comment can anchor to, and the recorded opener keeps every URL without
 * launching a browser.
 */

import codebase from "@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts";
import pending from "@gavin-hu/pi-bytefly/extensions/pending/index.ts";
import { createHost, type TuiHost } from "../harness/host.ts";
import { answerMounts, type MountResponder } from "../harness/mount.ts";
import { HeadlessScreen } from "../harness/screen.ts";
import { openTuiWorkspace, type TuiWorkspace } from "../harness/workspace.ts";
import { CodebaseScreen } from "../screens/codebase.ts";

/** The fixed clock every host action reads. */
export const CODEBASE_NOW = 1_760_000_000_000;

export const APP_FILE = "src/app.ts";

export interface TuiCodebaseFixture {
	readonly host: TuiHost;
	readonly screen: HeadlessScreen;
	readonly codebase: CodebaseScreen;
	readonly workspace: TuiWorkspace;
	readonly mounts: MountResponder;
	/** Every URL the extension asked its opener to show, in order. */
	readonly opened: string[];
	readonly repo: string;
	readonly agentDir: string;
	close: () => Promise<void>;
}

/** Build one isolated terminal codebase session with a real diff and the mount responder. */
export async function openTuiCodebase(): Promise<TuiCodebaseFixture> {
	const workspace = await openTuiWorkspace({
		files: { [APP_FILE]: "export const one = 1;\n" },
	});
	// One added line on the new side, so a review comment anchors to a real drawn row.
	workspace.write(APP_FILE, "export const one = 1;\nexport const two = 2;\n");

	const screen = new HeadlessScreen();
	const opened: string[] = [];
	let closed = false;
	let responder: MountResponder | undefined;
	try {
		const host = createHost({
			screen,
			cwd: workspace.repo,
			sessionId: "s-codebase",
			sessionName: "codebase-e2e",
			now: () => CODEBASE_NOW,
			exec: workspace.exec,
		});
		responder = answerMounts(host.pi);
		pending(host.pi);
		codebase(host.pi, {
			browse: { open: (url) => opened.push(url) },
			review: { open: (url) => opened.push(url) },
		});
		await host.emit("session_start", { reason: "startup" });
		const mounted = responder;
		return {
			host,
			screen,
			codebase: new CodebaseScreen(host, mounted),
			workspace,
			mounts: mounted,
			opened,
			repo: workspace.repo,
			agentDir: workspace.agentDir,
			close: async () => {
				if (closed) return;
				closed = true;
				await host.emit("session_shutdown", {});
				mounted.close();
				screen.close();
				workspace.close();
			},
		};
	} catch (error) {
		responder?.close();
		screen.close();
		workspace.close();
		throw error;
	}
}
