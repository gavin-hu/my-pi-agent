/**
 * A minimal fake DOM and loader for the assembled team client.
 *
 * The browser bundle normally runs in a real browser; this fixture runs the same source over a
 * small tree of nodes so view suites can assert what a fragment draws instead of matching source
 * text. It supports only the DOM surface the board's client and kit actually touch.
 */

import { BOARD_DESK_JS, boardClientJs } from "../extensions/team/view/client.ts";
import { BOARD_KIT_MODULES } from "../extensions/team/view/kit.ts";

type Listener = (event: Record<string, unknown>) => void;

/** One element (or text/fragment) node in the fake document. */
export class FakeNode {
	readonly ownerDocument: FakeDocument;
	readonly tagName: string;
	readonly isText: boolean;
	className = "";
	id = "";
	title = "";
	hidden = false;
	href = "";
	type = "";
	style: Record<string, string> = {};
	scrollTop = 0;
	clientHeight = 0;
	scrollHeight = 0;
	readonly attrs = new Map<string, string>();
	readonly listeners = new Map<string, Listener[]>();
	parentNode: FakeNode | null = null;
	childrenNodes: FakeNode[] = [];
	private ownText = "";

	constructor(doc: FakeDocument, tag: string, text?: string, isText = false) {
		this.ownerDocument = doc;
		this.tagName = isText ? "#text" : tag.toUpperCase();
		this.isText = isText;
		if (text !== undefined) this.ownText = text;
	}

	readonly classList = {
		add: (name: string) => {
			const names = new Set(this.className.split(/\s+/).filter(Boolean));
			names.add(name);
			this.className = [...names].join(" ");
		},
		remove: (name: string) => {
			this.className = this.className
				.split(/\s+/)
				.filter((one) => one !== "" && one !== name)
				.join(" ");
		},
		contains: (name: string) => this.className.split(/\s+/).includes(name),
		toggle: (name: string, force?: boolean) => {
			const on = force === undefined ? !this.classList.contains(name) : force;
			if (on) this.classList.add(name);
			else this.classList.remove(name);
			return on;
		},
	};

	get textContent(): string {
		return this.ownText + this.childrenNodes.map((child) => child.textContent).join("");
	}

	set textContent(value: string | null) {
		this.ownText = value ?? "";
		this.childrenNodes = [];
	}

	get children(): FakeNode[] {
		return this.childrenNodes;
	}

	get childElementCount(): number {
		return this.childrenNodes.length;
	}

	get previousElementSibling(): FakeNode | null {
		const siblings = this.parentNode?.childrenNodes ?? [];
		const at = siblings.indexOf(this);
		return at > 0 ? (siblings[at - 1] ?? null) : null;
	}

	setAttribute(name: string, value: string): void {
		if (name === "id") this.id = value;
		else if (name === "class") this.className = value;
		else this.attrs.set(name, value);
	}

	getAttribute(name: string): string | null {
		if (name === "id") return this.id === "" ? null : this.id;
		if (name === "class") return this.className === "" ? null : this.className;
		return this.attrs.get(name) ?? null;
	}

	removeAttribute(name: string): void {
		if (name === "id") this.id = "";
		else if (name === "class") this.className = "";
		else this.attrs.delete(name);
	}

	appendChild(child: FakeNode): FakeNode {
		if (child.tagName === "#FRAGMENT") {
			const moved = [...child.childrenNodes];
			child.childrenNodes = [];
			for (const one of moved) this.appendChild(one);
			return child;
		}
		child.parentNode?.removeChild(child);
		child.parentNode = this;
		this.childrenNodes.push(child);
		return child;
	}

	insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
		if (before === null) return this.appendChild(node);
		node.parentNode?.removeChild(node);
		const at = this.childrenNodes.indexOf(before);
		if (at < 0) return this.appendChild(node);
		node.parentNode = this;
		this.childrenNodes.splice(at, 0, node);
		return node;
	}

	removeChild(child: FakeNode): FakeNode {
		const at = this.childrenNodes.indexOf(child);
		if (at >= 0) this.childrenNodes.splice(at, 1);
		child.parentNode = null;
		return child;
	}

	remove(): void {
		this.parentNode?.removeChild(this);
	}

	replaceChildren(...nodes: FakeNode[]): void {
		this.childrenNodes = [];
		this.ownText = "";
		for (const node of nodes) this.appendChild(node);
	}

	contains(other: FakeNode | null): boolean {
		if (other === null) return false;
		if (other === this) return true;
		return this.childrenNodes.some((child) => child.contains(other));
	}

	focus(): void {
		this.ownerDocument.activeElement = this;
	}

	blur(): void {
		if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
	}

	scrollIntoView(): void {}

	setSelectionRange(): void {}

	getBoundingClientRect(): { top: number; left: number; bottom: number; right: number; width: number; height: number } {
		return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 };
	}

	addEventListener(type: string, listener: Listener): void {
		const list = this.listeners.get(type) ?? [];
		list.push(listener);
		this.listeners.set(type, list);
	}

	removeEventListener(type: string, listener: Listener): void {
		const list = this.listeners.get(type);
		if (list === undefined) return;
		this.listeners.set(
			type,
			list.filter((one) => one !== listener),
		);
	}

	fire(type: string, event: Record<string, unknown> = {}): void {
		for (const listener of this.listeners.get(type) ?? []) listener(event);
	}

	matches(selector: string): boolean {
		return matchesSelector(this, selector);
	}

	closest(selector: string): FakeNode | null {
		let here: FakeNode | null = this;
		while (here !== null) {
			if (here.matches(selector)) return here;
			here = here.parentNode;
		}
		return null;
	}

	querySelector(selector: string): FakeNode | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}

	querySelectorAll(selector: string): FakeNode[] {
		const found: FakeNode[] = [];
		const visit = (node: FakeNode): void => {
			for (const child of node.childrenNodes) {
				if (child.matches(selector)) found.push(child);
				visit(child);
			}
		};
		visit(this);
		return found;
	}
}

/** One fake document: a body, an html root, and a lazy element registry. */
export class FakeDocument extends FakeNode {
	readonly body: FakeNode;
	readonly documentElement: FakeNode;
	readonly byId = new Map<string, FakeNode>();
	title = "";
	readyState = "loading";
	activeElement: FakeNode | null = null;
	readonly listeners = new Map<string, Listener[]>();

	constructor() {
		super(null as unknown as FakeDocument, "#document");
		this.documentElement = new FakeNode(this, "html");
		this.body = new FakeNode(this, "body");
		this.documentElement.appendChild(this.body);
	}

	createElement(tag: string): FakeNode {
		return new FakeNode(this, tag);
	}

	createTextNode(text: string): FakeNode {
		return new FakeNode(this, "#text", text, true);
	}

	createDocumentFragment(): FakeNode {
		return new FakeNode(this, "#fragment");
	}

	getElementById(id: string): FakeNode {
		const existing = this.byId.get(id);
		if (existing !== undefined) return existing;
		const node = new FakeNode(this, "div");
		node.id = id;
		this.byId.set(id, node);
		this.body.appendChild(node);
		return node;
	}

	override querySelector(selector: string): FakeNode | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}

	override querySelectorAll(selector: string): FakeNode[] {
		const found: FakeNode[] = [];
		const visit = (node: FakeNode): void => {
			if (node !== this && node.matches(selector)) found.push(node);
			for (const child of node.childrenNodes) visit(child);
		};
		visit(this.documentElement);
		return found;
	}

	addEventListener(type: string, listener: Listener): void {
		const list = this.listeners.get(type) ?? [];
		list.push(listener);
		this.listeners.set(type, list);
	}

	removeEventListener(type: string, listener: Listener): void {
		const list = this.listeners.get(type);
		if (list === undefined) return;
		this.listeners.set(
			type,
			list.filter((one) => one !== listener),
		);
	}
}

/** Whether one node matches one compound selector (tag, #id, .class, [attr="value"]). */
function matchesSimple(node: FakeNode, simple: string): boolean {
	const attrs = [...simple.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
	const rest = simple.replace(/\[[^\]]+\]/g, "");
	for (const [, name = "", expected] of attrs) {
		const value = node.getAttribute(name);
		if (value === null) return false;
		if (expected !== undefined && value !== expected) return false;
	}
	const tag = /^([A-Za-z][A-Za-z0-9-]*)/.exec(rest)?.[1];
	if (tag !== undefined && node.tagName.toLowerCase() !== tag.toLowerCase()) return false;
	const id = /#([A-Za-z0-9_-]+)/.exec(rest)?.[1];
	if (id !== undefined && node.id !== id) return false;
	for (const match of rest.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
		const name = match[1];
		if (name !== undefined && !node.className.split(/\s+/).includes(name)) return false;
	}
	return true;
}

/** Whether one node matches a selector, including descendant and child combinators. */
function matchesSelector(node: FakeNode, selector: string): boolean {
	for (const part of selector.split(",")) {
		const trimmed = part.trim();
		if (trimmed === "") continue;
		const tokens = trimmed.split(/\s+/);
		if (matchesChain(node, tokens, tokens.length - 1)) return true;
	}
	return false;
}

function matchesChain(node: FakeNode, tokens: readonly string[], at: number): boolean {
	const token = tokens[at];
	if (token === undefined) return false;
	if (token === ">") return matchesChain(node, tokens, at - 1);
	if (!matchesSimple(node, token)) return false;
	if (at === 0) return true;
	const parent = node.parentNode;
	if (parent === null) return false;
	if (tokens[at - 1] === ">") return matchesChain(parent, tokens, at - 2);
	return matchesChain(parent, tokens, at - 1);
}

/** Load one served kit module's exports in the fixture's function scope. */
function loadModule(source: string, deps: Readonly<Record<string, unknown>>): Record<string, unknown> {
	const names = new Set<string>();
	for (const match of source.matchAll(
		/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm,
	)) {
		if (match[1] !== undefined) names.add(match[1]);
	}
	for (const match of source.matchAll(/^export\s*\{([^}]*)\};?\s*$/gm)) {
		for (const item of (match[1] ?? "").split(",")) {
			const name = item
				.trim()
				.split(/\s+as\s+/)
				.pop();
			if (name !== undefined && name !== "") names.add(name);
		}
	}
	const code = source
		.replace(/^\s*import\b[^;\n]*;?\s*$/gm, "")
		.replace(/^export\s*\{[^}]*\};?\s*$/gm, "")
		.replace(/^(\s*)export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, "$1");
	const body = `${code}\nreturn { ${[...names].join(", ")} };`;
	const factory = new Function(...Object.keys(deps), body) as (...args: unknown[]) => Record<string, unknown>;
	return factory(...Object.values(deps));
}

/** What a loaded client exposes to a test. */
export interface PageHarness {
	readonly board: Record<string, unknown>;
	readonly document: FakeDocument;
	readonly window: Record<string, unknown>;
	readonly kit: Readonly<Record<string, unknown>>;
	loadDesk(): void;
	restore(): void;
}

interface SavedGlobal {
	key: string;
	descriptor: PropertyDescriptor | undefined;
}

/** Load the board client into a fresh fake document, optionally with the Mails desk. */
export function openBoardPage(): PageHarness {
	const saved: SavedGlobal[] = [];
	const setGlobal = (key: string, value: unknown): void => {
		const globals = globalThis as unknown as Record<string, unknown>;
		saved.push({ key, descriptor: Object.getOwnPropertyDescriptor(globals, key) });
		globals[key] = value;
	};
	const document = new FakeDocument();
	const window: Record<string, unknown> = {
		document,
		location: { search: "?view=works", href: "http://localhost/team?view=works", pathname: "/team" },
		history: { replaceState: () => undefined, pushState: () => undefined },
		matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
		addEventListener: () => undefined,
		removeEventListener: () => undefined,
		getSelection: () => null,
		setInterval: () => 1,
		clearInterval: () => undefined,
		setTimeout: () => 1,
		clearTimeout: () => undefined,
	};
	setGlobal("document", document);
	setGlobal("window", window);
	setGlobal("matchMedia", window.matchMedia);
	setGlobal("fetch", async () => {
		throw new Error("the fake page has no network");
	});
	setGlobal(
		"EventSource",
		class {
			onopen: Listener | null = null;
			onerror: Listener | null = null;
			onmessage: Listener | null = null;
			addEventListener(): void {}
			close(): void {}
		},
	);
	setGlobal("requestAnimationFrame", () => 1);
	setGlobal("cancelAnimationFrame", () => undefined);
	setGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
	setGlobal(
		"MutationObserver",
		class {
			observe(): void {}
			disconnect(): void {}
			takeRecords(): unknown[] {
				return [];
			}
		},
	);

	const classes = loadModule(BOARD_KIT_MODULES["classes.js"] ?? "", {});
	const base = loadModule(BOARD_KIT_MODULES["base.js"] ?? "", {});
	const runtime = loadModule(BOARD_KIT_MODULES["runtime.js"] ?? "", {});
	const shape = loadModule(BOARD_KIT_MODULES["shape.js"] ?? "", {});
	const inline = loadModule(BOARD_KIT_MODULES["inline.js"] ?? "", { el: runtime.el, shape: shape.shape });
	const kit = { ...classes, ...base, ...runtime, ...shape, ...inline };
	const bindings: Record<string, unknown> = {
		N: classes.N,
		pageBase: base.pageBase,
		chipNode: runtime.chipNode,
		drawKeyed: runtime.drawKeyed,
		el: runtime.el,
		getJson: runtime.getJson,
		liveBind: runtime.liveBind,
		liveStream: runtime.liveStream,
		next: runtime.next,
		paintLive: runtime.paintLive,
		paintLiveState: runtime.paintLiveState,
		paintStatus: runtime.paintStatus,
		postJson: runtime.postJson,
		tabItemNode: runtime.tabItemNode,
		typing: runtime.typing,
		renderInline: inline.renderInline,
		shape: shape.shape,
		window,
		document,
		matchMedia: window.matchMedia,
		URLSearchParams,
	};
	const runClient = (source: string, extra: Readonly<Record<string, unknown>> = {}): void => {
		const stripped = source.replace(/^import\s+.*$/gm, "");
		const names = [...new Set([...Object.keys(bindings), ...Object.keys(extra)])];
		const values = names.map((name) => (name in extra ? extra[name] : bindings[name]));
		const factory = new Function(...names, stripped) as (...args: unknown[]) => void;
		factory(...values);
	};
	runClient(boardClientJs());
	const board = (window.bfBoard ?? {}) as Record<string, unknown>;
	return {
		board,
		document,
		window,
		kit,
		loadDesk() {
			runClient(BOARD_DESK_JS);
		},
		restore() {
			const globals = globalThis as unknown as Record<string, unknown>;
			for (const { key, descriptor } of saved.reverse()) {
				if (descriptor === undefined) delete globals[key];
				else Object.defineProperty(globals, key, descriptor);
			}
		},
	};
}

/** A minimal snapshot the client's render helpers can draw. */
export function sampleView(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		lanes: [],
		total: 0,
		round: {
			owners: [],
			ready: [],
			shelved: [],
			unplanned: [],
			unapproved: [],
			unreviewed: [],
			blocked: [],
			untold: [],
			requested: [],
			untouched: [],
			done: [],
			archivable: [],
		},
		mail: { items: [], remaining: 0, unheld: 0 },
		human: [],
		activity: { entries: [], more: 0 },
		bytes: 0,
		skipped: [],
		sig: "s1",
		repo: "my-pi-agent",
		root: "/repo",
		where: "store",
		home: "/home",
		seat: { authority: "person" },
		...overrides,
	};
}
