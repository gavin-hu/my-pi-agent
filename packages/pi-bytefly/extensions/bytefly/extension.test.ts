import { describe, expect, test } from "bun:test";
import { type AutocompleteItem, getKeybindings } from "@earendil-works/pi-tui";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { PLAN_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi, emit, fakeTheme } from "../../../../test/helpers/fakes.ts";
import { bootBytefly, makeByteflyPi, OFFLINE_UPDATE } from "../../../../test/helpers/fixtures/boot.ts";
import { fakeFooterCtx } from "../../../../test/helpers/fixtures/footer.ts";
import { makeDiscovery, makeItem } from "../../../../test/helpers/fixtures/picker.ts";

describe("bytefly extension registration", () => {
	test("registers nothing when disabled through PI_DISABLED_EXTENSIONS", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "bytefly" }, () => {
			const { pi, tools, commands, handlers, markdownTransformers, messageRenderers, toolRenderers } = makeByteflyPi();
			bootBytefly(pi);
			expect(tools.size).toBe(0);
			expect(commands.size).toBe(0);
			expect(handlers.size).toBe(0);
			expect(markdownTransformers).toHaveLength(0);
			expect(messageRenderers.size).toBe(0);
			expect(toolRenderers).toHaveLength(0);
		});
	});

	test("registers one /bytefly command and no retired aliases", () => {
		const { pi, commands } = makeByteflyPi();
		bootBytefly(pi);
		expect(commands.has("bytefly")).toBe(true);
		expect(commands.has("extensions")).toBe(false);
	});

	test("completes the section words, not the retired chrome toggles", () => {
		const { pi, commands } = makeByteflyPi();
		bootBytefly(pi);
		const labels = commands
			.get("bytefly")
			.getArgumentCompletions("")
			.map((item: AutocompleteItem) => item.label);

		expect(labels).toContain("settings");
		expect(labels).not.toContain("header");
		expect(labels).not.toContain("footer");
		expect(labels).not.toContain("status");
	});

	test("registers the notify capability's hooks", () => {
		const { pi, handlers } = makeByteflyPi();
		bootBytefly(pi);
		// `ui_prompt_start` is notify's own hook; the separator shares `agent_settled`.
		expect(handlers.has("ui_prompt_start")).toBe(true);
	});

	test("registers the user-message transformer", () => {
		const { pi, markdownTransformers } = makeByteflyPi();
		bootBytefly(pi);
		expect(markdownTransformers).toHaveLength(1);
	});

	test("registers the notice renderer", () => {
		const { pi, messageRenderers } = makeByteflyPi();
		bootBytefly(pi);
		expect(messageRenderers.has(NOTICE_TYPE)).toBe(true);
	});

	test("registers the tool-block resolver", () => {
		const { pi, toolRenderers } = makeByteflyPi();
		bootBytefly(pi);
		expect(toolRenderers).toHaveLength(1);
	});
});

describe("bytefly interactive surfaces", () => {
	test("drives the working line while the working indicator is up", async () => {
		const { pi } = makeByteflyPi();
		bootBytefly(pi);
		const { ctx, workingMessages } = fakeFooterCtx({ mode: "tui" });

		await emit(pi, "turn_start", {}, ctx);
		expect(workingMessages.at(-1)).toMatch(/^working · \d+s$/);

		// One word and one clock: the tool count is gone, on the same shift that gave the
		// border status its columns (#1769).
		await emit(pi, "tool_execution_start", { toolCallId: "1", toolName: "read" }, ctx);
		expect(workingMessages.at(-1)).toMatch(/^working · \d+s$/);

		await emit(pi, "agent_end", {}, ctx);
		expect(workingMessages.at(-1)).toBeUndefined();
	});

	test("shares one output pad between the notice and the turn separator", () => {
		const { pi, messageRenderers, renderers } = makeByteflyPi();
		bootBytefly(pi);

		// A notice is handed Pi's pad; it insets by it and records it for the rest.
		const notice = messageRenderers.get(NOTICE_TYPE);
		const lines = notice(
			{ details: { source: "job", title: "done", items: [{ label: "j1", severity: "ok" }] } },
			{ expanded: false, outputPad: 3 },
			fakeTheme,
		).render(80);
		expect(lines[0]?.indexOf("job")).toBe(3);

		// Pi hands an entry renderer no pad, so the separator follows the observed 3.
		const separator = renderers.get("bytefly-separator");
		const rule = separator({ data: { turn: 1 } }, { expanded: false }, fakeTheme).render(60)[0] ?? "";
		expect(rule.startsWith(" ".repeat(3))).toBe(true);
		expect(rule.startsWith(" ".repeat(4))).toBe(false);
	});

	test("installs the footer on session start and restores it on shutdown", async () => {
		const { pi } = makeByteflyPi();
		bootBytefly(pi);
		const { ctx, footers } = fakeFooterCtx({ mode: "tui" });

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		expect(footers).toHaveLength(1);
		expect(typeof footers[0]).toBe("function");

		await emit(pi, "session_shutdown", {}, ctx);
		expect(footers.at(-1)).toBeUndefined();
	});

	test("installs the header only with the bytefly startup TUI, and restores it", async () => {
		const { pi } = makeByteflyPi({ settings: { quietStartup: true } });
		bootBytefly(pi);
		const { ctx, headers } = fakeFooterCtx({ mode: "tui" });

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		expect(headers).toHaveLength(1);
		expect(typeof headers[0]).toBe("function");

		await emit(pi, "session_shutdown", {}, ctx);
		expect(headers.at(-1)).toBeUndefined();
	});

	test("does not install interactive chrome outside the tui mode", async () => {
		const { pi } = makeByteflyPi({ settings: { quietStartup: true } });
		bootBytefly(pi);
		const { ctx, footers, headers } = fakeFooterCtx({ mode: "print" });

		await emit(pi, "session_start", { reason: "startup" }, ctx);

		expect(footers).toHaveLength(0);
		expect(headers).toHaveLength(0);
	});

	test("installs the Shift+Tab mode editor only when plan is loaded", async () => {
		const { ctx, footers } = fakeFooterCtx({ mode: "tui" });
		let installed: unknown;
		ctx.ui.setEditorComponent = (factory?: unknown) => {
			installed = factory;
		};
		ctx.ui.getEditorComponent = () => installed;

		const bare = makeByteflyPi();
		bootBytefly(bare.pi);
		await emit(bare.pi, "session_start", { reason: "startup" }, ctx);
		expect(installed).toBeUndefined();

		const withPlan = createFakePi({ allTools: [{ name: PLAN_TOOL }] });
		bootBytefly(withPlan.pi);
		await emit(withPlan.pi, "session_start", { reason: "startup" }, ctx);
		expect(installed).toBeFunction();
		expect(footers).toHaveLength(2);

		await emit(withPlan.pi, "session_shutdown", {}, ctx);
		expect(installed).toBeUndefined();
	});

	test("installs the mode editor again after a session switch", async () => {
		// `/new`, `/resume` and `/fork` clear the extension editor at teardown (`resetExtensionUI`)
		// and re-emit `session_start` on the new session, so the install has to run a second time in
		// one process — the case nothing drove before, and the one the card was minted from.
		const { ctx } = fakeFooterCtx({ mode: "tui" });
		let current: unknown;
		ctx.ui.setEditorComponent = (factory?: unknown) => {
			current = factory;
		};
		ctx.ui.getEditorComponent = () => current;
		const chord = () => getKeybindings().getUserBindings()["app.thinking.cycle"];

		const { pi } = createFakePi({ allTools: [{ name: PLAN_TOOL }] });
		bootBytefly(pi);

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		expect(current).toBeFunction();
		expect(chord()).toEqual([]);

		await emit(pi, "session_shutdown", {}, ctx);
		expect(current).toBeUndefined();
		expect(chord()).toBeUndefined();

		await emit(pi, "session_start", { reason: "new" }, ctx);
		expect(current).toBeFunction();
		expect(chord()).toEqual([]);

		await emit(pi, "session_shutdown", {}, ctx);
	});

	test("installs once when two starts race, because the superseded one drops", async () => {
		// The install awaits a dynamic import and drops itself when a newer start bumped the epoch
		// meanwhile. Driving the handler twice without awaiting is the only way that branch is
		// reached, and the fact it protects is one editor rather than two.
		const { ctx } = fakeFooterCtx({ mode: "tui" });
		let installs = 0;
		let current: unknown;
		ctx.ui.setEditorComponent = (factory?: unknown) => {
			current = factory;
			if (factory !== undefined) installs += 1;
		};
		ctx.ui.getEditorComponent = () => current;

		const { pi } = createFakePi({ allTools: [{ name: PLAN_TOOL }] });
		bootBytefly(pi);
		// The mode key registers after every surface, so its handler is the last `session_start`.
		const start = (pi.handlers.get("session_start") ?? []).at(-1);
		const handler = start as unknown as (payload: unknown, context: unknown) => Promise<void>;

		await Promise.all([handler({}, ctx), handler({}, ctx)]);

		expect(installs).toBe(1);
		expect(current).toBeFunction();
		await emit(pi, "session_shutdown", {}, ctx);
	});
});

describe("bytefly command wiring", () => {
	test("reaches the update check from /bytefly update", async () => {
		const { pi, commands } = makeByteflyPi();
		// The injected list and version are what the command reports, so the wiring
		// is proven without a package-manager call or an agent-directory write.
		bootBytefly(pi, {
			update: {
				...OFFLINE_UPDATE,
				isOffline: () => false,
				readUpdates: async () => [
					{ source: "@gavin-hu/pi-bytefly", displayName: "@gavin-hu/pi-bytefly", type: "npm", scope: "user" },
				],
				fetchLatest: async () => "99.0.0",
			},
		});
		const { ctx, notifications } = fakeCtx({ mode: "print", extra: { isProjectTrusted: () => true } });
		await emit(pi, "session_start", {}, ctx);

		await commands.get("bytefly").handler("update", ctx);

		expect(notifications.at(-1)).toContain("1 package update available");
		expect(notifications.at(-1)).toContain("v99.0.0");
	});

	test("keeps the chrome installed when the panel runs", async () => {
		const { pi, commands } = makeByteflyPi({ settings: { quietStartup: true } });
		const discovery = makeDiscovery({ extensions: [makeItem({ path: "/agent/extensions/one.ts" })] }).discovery;
		bootBytefly(pi, { extensions: { discover: async () => discovery } });
		const { ctx, footers, headers } = fakeFooterCtx({ mode: "tui", trusted: true });

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		expect(typeof headers.at(-1)).toBe("function");
		expect(typeof footers.at(-1)).toBe("function");

		// `header` is now an unknown extension name, not a toggle.
		await commands.get("bytefly").handler("header", ctx);

		expect(typeof headers.at(-1)).toBe("function");
		expect(typeof footers.at(-1)).toBe("function");
	});
});
