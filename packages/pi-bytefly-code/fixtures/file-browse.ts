import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPage, type Page, type PageOptions } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { BROWSE, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import type { FakePi } from "../../../test/helpers/fakes.ts";
import { fakeCtx } from "../../../test/helpers/context.ts";
import { testMountSource } from "../../../test/helpers/serve.ts";

/** A scratch tree with text, image, binary, nested, hidden, and symlink files. */
export interface Fixture {
	root: string;
	outside: string;
	/** False when the host refused to create symlinks (e.g. unprivileged Windows). */
	hasSymlinks: boolean;
	remove(): void;
}

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");

export function makeFixture(): Fixture {
	const base = mkdtempSync(join(tmpdir(), "pi-browse-"));
	const root = join(base, "root");
	const outside = join(base, "outside");
	mkdirSync(join(root, "sub"), { recursive: true });
	mkdirSync(outside, { recursive: true });
	writeFileSync(join(root, "a.txt"), "hello\nworld\n");
	writeFileSync(join(root, "sub", "b.md"), "# hi\n");
	writeFileSync(join(root, "image.png"), PNG);
	writeFileSync(join(root, ".hidden"), "secret\n");
	writeFileSync(join(root, "bin.dat"), Buffer.from([0, 1, 2, 3, 0, 4]));
	writeFileSync(join(root, "big.txt"), Array.from({ length: 10 }, (_, index) => `line ${index}`).join("\n"));
	writeFileSync(join(outside, "secret.txt"), "outside\n");
	let hasSymlinks = true;
	try {
		symlinkSync(join(root, "a.txt"), join(root, "link.txt"));
		symlinkSync(join(outside, "secret.txt"), join(root, "escape.txt"));
	} catch {
		// Symlinks may be unavailable (e.g. unprivileged Windows); tests skip.
		hasSymlinks = false;
	}
	// realpath so tests compare against the same form the server resolves.
	return {
		root: realpathSync.native(root),
		outside: realpathSync.native(outside),
		hasSymlinks,
		remove: () => rmSync(base, { recursive: true, force: true }),
	};
}

/**
 * The shipped page on a real socket: the mounts `serve` would have given it.
 *
 * A suite that drives the page's own HTTP surface asks for this rather than binding a
 * port itself. The page holds `/code` and nothing beside it, so the case owns the close.
 */
export async function servePage(
	root: string,
	config: PageOptions["config"],
	extra: Partial<PageOptions> = {},
): Promise<Page> {
	const outcome = await openPage({ root, config, mount: testMountSource(), session: "s1", ...extra });
	if (outcome.kind !== "served") throw new Error(outcome.reason);
	return outcome.page;
}

/**
 * The tree's routes, under the page's root.
 *
 * `Page.url` is the address the page hands a reader — the tree's own door, `/code/browse` — so a
 * case that wants a route asks the root for it instead of concatenating onto that address.
 */
export function treeBase(page: { origin: string }): string {
	return `${page.origin}${viewHref(BROWSE)}/`;
}

interface FakeCtx {
	ctx: any;
	notifications: Array<{ message: string; level: string }>;
	statuses: Map<string, string>;
}

interface FileBrowseCtxOptions {
	/** Theme double; defaults to identity `fg` so rendered text stays assertable. */
	theme?: { fg(color: string, text: string): string };
}

/** A minimal `ExtensionContext` double; no UI, so `ui.notify` just records. */
export function fileBrowseCtx(cwd: string, mode = "print", options: FileBrowseCtxOptions = {}): FakeCtx {
	const result = fakeCtx({ cwd, mode, hasUI: false, theme: options.theme });
	const notifications: Array<{ message: string; level: string }> = [];
	result.ctx.ui.notify = (message: string, level = "info") => {
		notifications.push({ message, level });
	};
	return { ctx: result.ctx, notifications, statuses: result.statuses as Map<string, string> };
}

/** Run a command handler registered on a fake pi. */
export async function runCommand(pi: FakePi, name: string, args: string, ctx: any): Promise<void> {
	const command = pi.commands.get(name);
	if (!command) throw new Error(`missing command: ${name}`);
	await command.handler(args, ctx);
}

/** Epoch ms for a local date/time, for deterministic `formatDate` tests. */
export function localTimeMs(year: number, month: number, day: number, hour: number, minute: number): number {
	return new Date(year, month, day, hour, minute).getTime();
}
