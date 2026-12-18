/**
 * The terminal codebase fixture: one isolated temp workspace with a real file template, a pinned
 * loopback serve port with the browser switch off, and the real serve, pending and codebase
 * extensions in a real Pi session.
 */

import { freePort, openWorkspace, type Workspace } from "./workspace.ts";
import { withPi, type DriverTurn, type ExtensionName, type PiSession } from "./pi.ts";

export const APP_FILE = "src/app.ts";

export const MODIFIED_APP = "export const one = 1;\nexport const two = 2;\n";

export interface CodebaseSessionOptions {
	readonly caseName: string;
	readonly template: "codebase" | "real-git";
	readonly turns: DriverTurn[];
	readonly sessionId?: string;
	readonly extensions?: ExtensionName[];
	readonly prepare?: (workspace: Workspace) => Promise<void>;
	readonly activateTools?: string[];
}

export interface CodebaseFacts {
	readonly repo: string;
	readonly agentDir: string;
	readonly port: number;
	readonly origin: string;
}

export async function withCodebase<T>(
	options: CodebaseSessionOptions,
	fn: (session: PiSession, facts: CodebaseFacts) => Promise<T>,
): Promise<T> {
	const workspace = openWorkspace({ template: options.template });
	const port = await freePort();
	workspace.writeConfig({ serve: { autoOpen: false, port } });
	try {
		if (options.prepare !== undefined) await options.prepare(workspace);
		return await withPi(
			{
				cwd: workspace.repo,
				agentDir: workspace.agentDir,
				statePath: workspace.statePath,
				specPath: workspace.specPath,
				caseName: options.caseName,
				extensions: options.extensions ?? ["serve", "pending", "codebase"],
				spec: {
					fixture: {
						vars: { port },
						...(options.activateTools === undefined ? {} : { activateTools: options.activateTools }),
					},
					turns: options.turns,
				},
			},
			async (session) => {
				return await fn(session, {
					repo: workspace.repo,
					agentDir: workspace.agentDir,
					port,
					origin: `http://127.0.0.1:${port}`,
				});
			},
		);
	} finally {
		workspace.close();
	}
}
