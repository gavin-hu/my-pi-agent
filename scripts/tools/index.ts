/**
 * Render every tool's call and result as the transcript draws it (dev tooling).
 *
 * The blocks are produced by the shipped code, not a mock: the built-ins come
 * from Pi's public `createXToolDefinition(cwd)` factories (which carry the real
 * renderers — diffs, syntax highlighting, previews), the package's tools are
 * registered on a fake `ExtensionAPI` exactly as Pi loads them, and both are
 * resolved through bytefly's own `registerToolBlocks` resolver — so the rail,
 * its status colour, and the generic fallback are the ones a session shows.
 *
 *   bun run render:tools list                     one line per rendering
 *   bun run render:tools render <name> [--width]  print one block's ANSI
 *   bun run render:tools html <out.html>          write the gallery page
 *   bun run render:tools gallery <out.png>        capture the gallery full-page
 *   bun run render:tools tools <dir>              one PNG per rendering
 *
 * Fixtures live in `fixtures/`, one module per tool family; this module is
 * the plumbing.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
	type AgentToolResult,
	type ExtensionAPI,
	type MarkdownTransformer,
	type ToolRendererResolver,
	createBashToolDefinition,
	createEditToolDefinition,
	createFindToolDefinition,
	createGrepToolDefinition,
	createLsToolDefinition,
	createReadToolDefinition,
	createWriteToolDefinition,
	getMarkdownTheme,
	keyHint,
	keyText,
	type Theme,
	type ToolRenderers,
} from "@earendil-works/pi-coding-agent";
import { Markdown, type Component } from "@earendil-works/pi-tui";
import { NoticeComponent } from "@gavin-hu/pi-bytefly/extensions/bytefly/notice/component.ts";
import { SeparatorComponent } from "@gavin-hu/pi-bytefly/extensions/bytefly/separator/component.ts";
import { nameplate } from "@gavin-hu/pi-bytefly/extensions/bytefly/message/format.ts";
import { registerRound as board } from "@gavin-hu/pi-bytefly-team/extensions/team/round.ts";
import bytefly from "@gavin-hu/pi-bytefly/extensions/bytefly/index.ts";
import codebase from "@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts";
import fileOpen from "@gavin-hu/pi-bytefly/extensions/file-open/index.ts";
import fileRead from "@gavin-hu/pi-bytefly/extensions/file-read/index.ts";
import git from "@gavin-hu/pi-bytefly/extensions/git/index.ts";
import goal from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import jobs from "@gavin-hu/pi-bytefly/extensions/job/index.ts";
import memory from "@gavin-hu/pi-bytefly/extensions/memory/index.ts";
import planMode from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import question from "@gavin-hu/pi-bytefly/extensions/question/index.ts";
import { registerMail as sessionBus } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/register.ts";
import subagent from "@gavin-hu/pi-bytefly/extensions/subagent/index.ts";
import todo from "@gavin-hu/pi-bytefly/extensions/todo/index.ts";
import webAccess from "@gavin-hu/pi-bytefly/extensions/web-access/index.ts";
import wechat from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/index.ts";
import { registerTools as registerWorktreeTools } from "@gavin-hu/pi-bytefly/extensions/git/worktree/tools.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { ansiLinesToHtml } from "../ansi-html.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { captureFullPage } from "../capture/chrome.ts";
import { numberArg } from "../cli.ts";
import { useDefaultKeybindings } from "../keybindings.ts";
import { setThemeInstance, pageColors, pageVars, theme as baseTheme } from "../theme.ts";
import { TRANSCRIPT_NOTICE } from "../transcript-fixture.ts";
import { FIXTURES, GALLERY_GROUPS, type ToolFixture } from "./fixtures/index.ts";
import { fixtureState } from "./fixtures/state.ts";

/** A handler any extension registers on the fake Pi. */
type AnyHandler = (...args: any[]) => any;

/** Minimal synchronous event bus matching Pi's sync emit. */
function createFakeEventBus() {
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	return {
		emit: (channel: string, data: unknown) => {
			for (const handler of listeners.get(channel) ?? []) handler(data);
		},
		on: (channel: string, handler: (data: unknown) => void) => {
			const set = listeners.get(channel) ?? new Set();
			set.add(handler);
			listeners.set(channel, set);
			return () => set.delete(handler);
		},
	};
}

/** A superset `ExtensionAPI` double, the gallery's own local fake. */
function createGalleryPi(): { pi: any; tools: Map<string, any>; toolRenderers: ToolRendererResolver[] } {
	const tools = new Map<string, any>();
	const commands = new Map<string, any>();
	const shortcuts = new Map<string, any>();
	const flags = new Map<string, any>();
	const entries: Array<{ type: string; customType: string; data?: unknown }> = [];
	const handlers = new Map<string, AnyHandler[]>();
	const renderers = new Map<string, any>();
	const messageRenderers = new Map<string, any>();
	const toolRenderers: ToolRendererResolver[] = [];
	const markdownTransformers: MarkdownTransformer[] = [];
	const appended: Array<{ customType: string; data?: unknown }> = [];
	const sentMessages: Array<{ content: unknown; options: unknown }> = [];
	const customMessages: Array<{ message: any; options: unknown }> = [];
	let active: string[] = [];
	let sessionName: string | undefined;

	const pi: any = {
		handlers,
		tools,
		commands,
		flags,
		entries,
		allTools: [],
		registerTool: (tool: any) => tools.set(tool.name, tool),
		registerCommand: (name: string, opts: any) => commands.set(name, opts),
		registerShortcut: (key: string, opts: any) => shortcuts.set(String(key), opts),
		registerEntryRenderer: (customType: string, renderer: any) => renderers.set(customType, renderer),
		registerMessageRenderer: (customType: string, renderer: any) => messageRenderers.set(customType, renderer),
		registerToolRenderer: (resolver: ToolRendererResolver) => toolRenderers.push(resolver),
		registerMarkdownTransformer: (transformer: MarkdownTransformer) => markdownTransformers.push(transformer),
		registerFlag: (name: string, opts: any) => flags.set(name, opts),
		getFlag: (name: string) => flags.get(name)?.default ?? false,
		appendEntry: (customType: string, data?: unknown) => {
			entries.push({ type: "custom", customType, data });
			appended.push({ customType, data });
		},
		sendUserMessage: (content: unknown, sendOptions?: unknown) => sentMessages.push({ content, options: sendOptions }),
		sendMessage: (message: any, sendOptions?: unknown) => customMessages.push({ message, options: sendOptions }),
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			active = [...new Set(names)];
		},
		setSessionName: (name: string) => {
			sessionName = name;
		},
		getSessionName: () => sessionName,
		getAllTools: () => [...tools.values()],
		getSettings: () => ({ compaction: { enabled: true } }),
		events: createFakeEventBus(),
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
		on: (event: string, handler: AnyHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
	};

	return { pi, tools, toolRenderers };
}

/**
 * The theme wrapped so the terminal's SGR decorations survive the capture.
 *
 * Bold, italic, underline, strike, and reverse video all go through chalk, which
 * drops them when stdout is not a TTY — and the gallery is assembled from ANSI
 * in a captured process. Without this, a tool name loses its bold and a diff's
 * changed words lose the reverse video a session draws, so the image would not
 * show what the transcript does.
 */
function withDecorations(base: Theme): Theme {
	const facade = Object.create(base) as Theme;
	facade.bold = (text) => `\u001b[1m${text}\u001b[22m`;
	facade.italic = (text) => `\u001b[3m${text}\u001b[23m`;
	facade.underline = (text) => `\u001b[4m${text}\u001b[24m`;
	facade.strikethrough = (text) => `\u001b[9m${text}\u001b[29m`;
	facade.inverse = (text) => `\u001b[7m${text}\u001b[27m`;
	return facade;
}

const theme: Theme = withDecorations(baseTheme);

/** The gallery draws every tool the pack registers, so the fake session it
 * builds loads the whole pack: nothing disabled. */
process.env[ENV_DISABLED_EXTENSIONS] = "";
/** Columns the gallery blocks are wrapped at. */
const DEFAULT_WIDTH = 100;
/** A synthetic cwd, so a capture never names the real workspace. */
const CWD = "/home/u/repo/project";

/** The extensions whose tools carry a renderer, in Pi's manifest order. */
const EXTENSIONS = [
	bytefly,
	fileRead,
	fileOpen,
	goal,
	jobs,
	memory,
	planMode,
	question,
	sessionBus,
	subagent,
	todo,
	webAccess,
	wechat,
	board,
	// `code_review` and `git` register tools and draw their own blocks; without them here the gallery
	// drew both through the generic fallback, and the "every registered tool has a fixture" gate could
	// not see it: it asks this list what the package registers, so a missing entry answered itself.
	codebase,
	git,
	// The worktree tool's own renderers, not the extension's root-tool wrappers: the gallery
	// draws tool blocks, and those wrappers shadow `edit`/`write`/`bash` for a session that is
	// isolated, which no fixture here is.
	(pi: ExtensionAPI) => registerWorktreeTools(pi),
];

/** Pi's built-in definitions, which carry the built-in renderers. */
function builtinDefinitions(): Record<string, ToolRenderers> {
	// Each definition is typed to its own args, which is narrower than the
	// resolver's `unknown`, so the renderers are taken as-is.
	return {
		read: createReadToolDefinition(CWD) as unknown as ToolRenderers,
		write: createWriteToolDefinition(CWD) as unknown as ToolRenderers,
		edit: createEditToolDefinition(CWD) as unknown as ToolRenderers,
		bash: createBashToolDefinition(CWD) as unknown as ToolRenderers,
		grep: createGrepToolDefinition(CWD) as unknown as ToolRenderers,
		find: createFindToolDefinition(CWD) as unknown as ToolRenderers,
		ls: createLsToolDefinition(CWD) as unknown as ToolRenderers,
	};
}

/**
 * Register every extension on a fake `pi` and hand back bytefly's resolver plus
 * the registered tools. Registration is all a factory does, so no session,
 * runtime, or disk is needed.
 */
function harness(): {
	resolve: (name: string, base: () => ToolRenderers | undefined) => ToolRenderers | undefined;
	tools: Map<string, ToolRenderers & { name?: string }>;
} {
	// A block that folds asks the keybinding registry for the key that unfolds it, and a
	// capture process installs no session's — the hint would draw its gap. The fake `pi`
	// below stands in for a default session, so this installs that session's keys too.
	useDefaultKeybindings();
	const fake = createGalleryPi();
	// The gallery draws tool blocks. `git` is one entry over three surfaces, and its checkout and undo
	// areas register root-tool wrappers and lifecycle handlers nothing here draws — so the entry loads
	// with those two names off, and the worktree tool's own renderers are registered below by
	// themselves. The names are the ones `isExtensionAreaEnabled` reads.
	const saved = process.env[ENV_DISABLED_EXTENSIONS];
	process.env[ENV_DISABLED_EXTENSIONS] = "worktree,rewind";
	try {
		for (const extension of EXTENSIONS) (extension as (pi: unknown) => void)(fake.pi);
	} finally {
		if (saved === undefined) delete process.env[ENV_DISABLED_EXTENSIONS];
		else process.env[ENV_DISABLED_EXTENSIONS] = saved;
	}
	const resolver = fake.toolRenderers[0];
	if (!resolver) throw new Error("bytefly registered no tool-renderer resolver");
	return { resolve: (name, base) => resolver(name, base), tools: fake.tools };
}

/** The render context a top-level tool row gets, as the host types it. */
type RenderContext = Parameters<NonNullable<ToolRenderers["renderCall"]>>[2];

/** One for `fixture`, with the fields its renderers read. */
function context(fixture: ToolFixture): RenderContext {
	const renderContext: RenderContext = {
		args: fixture.args ?? {},
		toolCallId: `call-${fixture.name}`,
		invalidate: () => {},
		lastComponent: undefined,
		state: fixtureState(fixture),
		cwd: CWD,
		executionStarted: true,
		argsComplete: fixture.options?.argsComplete ?? true,
		isPartial: fixture.options?.isPartial ?? false,
		expanded: fixture.options?.expanded ?? false,
		showImages: false,
		isError: fixture.result?.isError ?? false,
		// The gallery is a reference at the transcript margin, so it renders at the
		// host's pad of 0 and bytefly adds nothing on top.
		outputPad: 0,
		durationMs: fixture.options?.durationMs,
		keyText,
		keyHint,
	};
	return renderContext;
}

/**
 * The call and result components for one fixture, built once.
 *
 * A transcript keeps a tool row's components and re-renders them every frame, so
 * a consumer that measures frames needs the same: these are the components the
 * gallery renders once and the benchmark re-renders.
 */
function toolComponents(
	resolve: ReturnType<typeof harness>["resolve"],
	fixture: ToolFixture,
	base: ToolRenderers | undefined,
): { call?: Component; result?: Component } | undefined {
	// A variant fixture (`web_fetch-rejected`) renders the real tool's renderer;
	// its own name is only the gallery label.
	const wrapped = resolve(fixture.tool ?? fixture.name, () => base);
	if (!wrapped) return undefined;
	const ctx = context(fixture);
	// Build both components first: a result can update the call component it
	// shares state with (edit moves its diff onto the call), so the call is
	// rendered only after the result has had its say.
	const call = wrapped.renderCall?.(ctx.args, theme, ctx);
	let result: Component | undefined;
	if (wrapped.renderResult && fixture.result) {
		const resultArg = fixture.result as unknown as AgentToolResult<unknown>;
		const options = { expanded: ctx.expanded, isPartial: ctx.isPartial };
		result = wrapped.renderResult(resultArg, options, theme, ctx);
	}
	return { call, result };
}

/** A tool block: the call and its result, as the transcript shows them. */
function toolLines(
	resolve: ReturnType<typeof harness>["resolve"],
	fixture: ToolFixture,
	base: ToolRenderers | undefined,
	width: number,
): string[] {
	const built = toolComponents(resolve, fixture, base);
	if (!built) return [`(no renderer for ${fixture.name})`];
	const lines: string[] = [];
	if (built.call) lines.push(...built.call.render(width));
	if (built.result) lines.push(...built.result.render(width));
	return lines;
}

/** One fixture's retained components, for a consumer that renders frames. */
export interface RenderingComponents {
	name: string;
	group: ToolFixture["group"];
	/** A partial block, whose renderer may draw a live elapsed number. */
	running: boolean;
	components: Component[];
}

/**
 * Every tool fixture's retained components, in gallery order, built once.
 *
 * A running fixture comes back with `running: true`: a partial renderer may draw
 * a live elapsed number, so a consumer gating on repeat frames leaves it out —
 * `grep`'s partial draws no clock, but the flag is the state, not the guess.
 *
 * Transcript surfaces (`user-message`, `notice`, `turn-rule`) are excluded: they
 * are not tool rows, so a frame-by-frame benchmark of a tool transcript has
 * nothing to re-render there.
 */
export function renderingComponents(): RenderingComponents[] {
	setThemeInstance(theme);
	const { resolve, tools } = harness();
	const builtins = builtinDefinitions();
	const out: RenderingComponents[] = [];
	for (const fixture of FIXTURES) {
		if (fixture.group === "transcript") continue;
		const name = fixture.tool ?? fixture.name;
		const base = fixture.group === "builtin" ? builtins[name] : tools.get(name);
		const built = toolComponents(resolve, fixture, base);
		if (!built) continue;
		const components = [built.call, built.result].filter(
			(component): component is Component => component !== undefined,
		);
		if (components.length === 0) continue;
		out.push({ name: fixture.name, group: fixture.group, running: fixture.options?.isPartial === true, components });
	}
	return out;
}

/** A transcript surface, drawn by bytefly's own component. */
function transcriptLines(name: string, width: number): string[] {
	if (name === "user-message") {
		const plate = nameplate(width);
		const lines: string[] = [];
		if (plate) lines.push(...new Markdown(plate, 0, 0, getMarkdownTheme()).render(width));
		lines.push("", theme.fg("text", "Which retry policy should I implement?"), "");
		return lines;
	}
	if (name === "notice") return new NoticeComponent(TRANSCRIPT_NOTICE, theme).render(width);
	if (name === "turn-rule") return new SeparatorComponent({ turn: 4, durationMs: 5000, tools: 2 }, theme).render(width);
	return [];
}

/** One rendering: the call and result (or the transcript surface) at a width. */
export interface Rendering {
	name: string;
	group: ToolFixture["group"];
	label: string;
	lines(width: number): string[];
}

/** The names of every tool the package's extensions register. */
export function registeredToolNames(): string[] {
	return [...harness().tools.keys()].sort();
}

/** A builder for one fixture's rendering, over one harness. */
function renderingBuilder(): (fixture: ToolFixture) => Rendering {
	setThemeInstance(theme);
	const { resolve, tools } = harness();
	const builtins = builtinDefinitions();
	return (fixture) => ({
		name: fixture.name,
		group: fixture.group,
		label: fixture.label,
		lines: (width: number): string[] => {
			setThemeInstance(theme);
			if (fixture.group === "transcript") return transcriptLines(fixture.name, width);
			const name = fixture.tool ?? fixture.name;
			const base = fixture.group === "builtin" ? builtins[name] : tools.get(name);
			return toolLines(resolve, fixture, base, width);
		},
	});
}

/** Every rendering, in gallery order. */
export function renderings(): Rendering[] {
	return FIXTURES.map(renderingBuilder());
}

/**
 * One fixture's rendering, built alone: a caller that draws a single block (the
 * hero's diff) needs no harness for the other thirty.
 */
export function renderingFor(name: string): Rendering | undefined {
	const fixture = FIXTURES.find((item) => item.name === name);
	return fixture === undefined ? undefined : renderingBuilder()(fixture);
}

/** The page chrome every capture shares: the document, the styles, and `body`. */
function shell(title: string, width: number, body: string): string {
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
	:root { color-scheme: dark; }
	body { margin: 0; background: ${pageColors.background}; color: ${pageColors.text};
		font: 13px/1.5 ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
	main { padding: 28px 32px 48px; }
	h1 { font-size: 15px; margin: 0; color: ${pageVars.accent}; }
	.sub { margin: 4px 0 0; color: ${pageVars.muted}; font-size: 12px; }
	section { margin-top: 26px; }
	h2 { font-size: 12px; letter-spacing: .10em; text-transform: uppercase;
		color: ${pageVars.muted}; margin: 0; border-bottom: 1px solid ${pageVars.borderMuted}; padding-bottom: 5px; }
	.block { margin: 14px 0 0; }
	figcaption { color: ${pageVars.accent}; font-size: 12px; }
	figcaption span { color: ${pageVars.border}; margin-left: 8px; }
	pre { margin: 5px 0 0; white-space: pre; font: inherit; width: ${width}ch; }
</style></head>
<body><main>${body}
</main></body></html>`;
}

/** The gallery page: a title, a subtitle, then the sections. */
function page(title: string, subtitle: string, width: number, body: string): string {
	return shell(title, width, `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(subtitle)}</p>\n${body}`);
}

/** The full gallery: one section per group. */
export function galleryHtml(width = DEFAULT_WIDTH): string {
	const all = renderings();
	const sections = GALLERY_GROUPS.map((group) => {
		const items = all.filter((rendering) => rendering.group === group.key);
		if (items.length === 0) return "";
		const blocks = items.map((rendering) => figureHtml(rendering, width)).join("\n");
		return `<section><h2>${escapeHtml(group.title)} — ${escapeHtml(group.note)}</h2>\n${blocks}\n</section>`;
	})
		.filter(Boolean)
		.join("\n");
	return page(
		"Tool call & result renderings",
		`Every tool block as the transcript draws it, wrapped at ${width} columns.`,
		width,
		sections,
	);
}

/**
 * One labelled block: the gallery's figure, and the unit a page is measured in.
 *
 * The block is the renderer's own output, drawn unchanged — the caption names the tool and the
 * fixture, so a reader can tell a real renderer from the generic fallback.
 */
export function figureHtml(rendering: Rendering, width: number): string {
	const body = ansiLinesToHtml(rendering.lines(width));
	return `<figure class="block"><figcaption>${escapeHtml(rendering.name)}<span>${escapeHtml(rendering.label)}</span></figcaption><pre>${body}</pre></figure>`;
}

/** A page holding exactly one block, for a per-tool capture. */
function singleHtml(rendering: Rendering, width = DEFAULT_WIDTH): string {
	return shell(rendering.name, width, figureHtml(rendering, width));
}

/** Write `html` to a temp file, capture it full-page, and remove the file. */
async function captureHtml(html: string, out: string, width: number): Promise<void> {
	const dir = mkdtempSync(`${tmpdir()}/tool-renderings-`);
	const file = join(dir, "page.html");
	mkdirSync(dirname(out), { recursive: true });
	try {
		writeFileSync(file, html);
		await captureFullPage({ url: `file://${file}`, origin: "file://", out, width });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function main(): Promise<void> {
	const args = process.argv.slice(2);
	const command = args[0];
	const width = numberArg(args, "--width", DEFAULT_WIDTH);
	if (command === "list") {
		for (const rendering of renderings()) {
			console.log(`${rendering.group.padEnd(10)} ${rendering.name.padEnd(18)} ${rendering.label}`);
		}
		return;
	}
	if (command === "render") {
		const rendering = renderings().find((item) => item.name === args[1]);
		if (!rendering) throw new Error(`unknown rendering "${args[1]}"`);
		process.stdout.write(`${rendering.lines(width).join("\n")}\n`);
		return;
	}
	if (command === "html") {
		const out = resolve(args[1] ?? "tool-renderings.html");
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, galleryHtml(width));
		console.log(out);
		return;
	}
	if (command === "gallery") {
		const out = resolve(args[1] ?? "tool-renderings.png");
		await captureHtml(galleryHtml(width), out, width);
		console.log(out);
		return;
	}
	if (command === "tools") {
		if (args[1] === undefined) throw new Error("usage: bun run render:tools tools <dir> [--width n]");
		const dir = resolve(args[1]);
		mkdirSync(dir, { recursive: true });
		for (const rendering of renderings()) {
			const out = join(dir, `${rendering.name}.png`);
			await captureHtml(singleHtml(rendering, width), out, width);
			console.log(out);
		}
		return;
	}
	throw new Error("usage: bun run render:tools <list|render|html|gallery|tools> [name|out|dir] [--width n]");
}

if (import.meta.main) {
	try {
		await main();
		// A running fixture (`bash-running`) starts the host's elapsed clock, and that
		// timer keeps the process alive after the block is already drawn; the CLI's work
		// ends with its output, so it does not wait for a number nobody will read.
		process.exit(0);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}
