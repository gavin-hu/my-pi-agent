/**
 * serve — the one loopback server a session serves its pages on.
 *
 * It registers one bus listener and closes what it opened; it draws no page of its
 * own. `plan`, `board`, and `file-browse` ask for a path prefix on
 * {@link HTTP_MOUNT_CHANNEL} and the registry answers with the session's origin, so
 * a session has one port, one close path, and one chip instead of one socket per
 * extension. Binding happens on the first page that asks, never in the factory, and the
 * port it binds is the project's own number unless `serve.port` pins another — so a
 * bookmarked page URL survives a restart.
 *
 * Load with:  pi --extension ./extensions/serve
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { HTTP_MOUNT_CHANNEL, type MountRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { loadServeConfig } from "@gavin-hu/pi-bytefly/lib/host/serve-config.ts";
import { GLYPHS, setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { createServeRegistry } from "./registry.ts";
import { withThemeScript } from "./theme.ts";

export default function serve(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("serve")) return;
	/** Each session's working directory, so its pin is read from its own config. */
	const cwds = new Map<string, string>();
	/** Each session's context, which is where the port chip is drawn. */
	const contexts = new Map<string, ExtensionContext>();

	/** The directory a session serves: its config and its port both come from it. */
	const cwdOf = (session: string): string => cwds.get(session) ?? process.cwd();

	/**
	 * Publish the session's port, or clear the chip with `undefined`. The chip belongs
	 * to the server, not to a page: one number, shown while anything is served on it.
	 */
	const publishChip = (session: string, port: number | undefined): void => {
		const ctx = contexts.get(session);
		let value: string | undefined;
		if (ctx !== undefined && port !== undefined) {
			try {
				value = `${paint(ctx.ui.theme, "ok", GLYPHS.http)} ${paint(ctx.ui.theme, "accent", String(port))}`;
			} catch {
				// A host without a status line is not a reason to keep a page from starting.
				return;
			}
		}
		// A session whose context is already gone cannot draw the chip, and `setChip` clears the claim
		// with it: releasing a port is a clear whether or not there is a UI left (#1401).
		setChip(ctx?.ui, STATUS_KEYS.http, value);
	};

	const registry = createServeRegistry({
		portFor: (session) => loadServeConfig(cwdOf(session)).port,
		pickPort: async (session) => {
			// The repository key is a git answer, so it is paid on the first bind rather than
			// at registration: a session that opens no page never asks for it.
			const [{ repoKeyFor }, { projectPort }] = await Promise.all([
				import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts"),
				import("./port.ts"),
			]);
			return projectPort((await repoKeyFor(pi, cwdOf(session))).key);
		},
		onPort: publishChip,
	});

	pi.events.on(HTTP_MOUNT_CHANNEL, (data) => {
		const request = data as Partial<MountRequest> | undefined;
		if (request?.spec === undefined) return;
		const mount = request as MountRequest;
		registry.handle({
			...mount,
			spec: { ...mount.spec, handler: withThemeScript(mount.spec.handler, () => pi.getSettings().theme) },
		});
	});

	pi.on("session_start", async (_event, ctx) => {
		const id = ctx.sessionManager.getSessionId();
		cwds.set(id, ctx.cwd);
		contexts.set(id, ctx);
	});

	pi.on("session_shutdown", (_event, ctx) => {
		const id = ctx.sessionManager.getSessionId();
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void registry.closeSession(id, (line) => ctx.ui.notify(line, "warning")).catch(() => {});
		cwds.delete(id);
		contexts.delete(id);
	});
}
